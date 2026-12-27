package com.memory.service.history;

import com.memory.common.BusinessException;
import com.memory.common.ModuleType;
import com.memory.dto.HistoryDtos.*;
import com.memory.entity.HistoryEvent;
import com.memory.entity.SrsCard;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.SrsService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/** Training rounds, spaced-repetition review and user feedback on the history question bank. */
@Service
public class HistoryEventService {

    static final ModuleType MODULE = ModuleType.DATES;
    /** New events are drawn at random from the top-ranked unlearned ones, so the bank is learned in order of importance. */
    static final int MIN_POOL = 40;
    static final int POOL_FACTOR = 4;

    private final HistoryEventRepository repository;
    private final SrsCardRepository srsCards;
    private final SrsService srsService;
    private final Random random;

    @Autowired
    public HistoryEventService(HistoryEventRepository repository, SrsCardRepository srsCards, SrsService srsService) {
        this(repository, srsCards, srsService, new Random());
    }

    HistoryEventService(HistoryEventRepository repository, SrsCardRepository srsCards, SrsService srsService, Random random) {
        this.repository = repository;
        this.srsCards = srsCards;
        this.srsService = srsService;
        this.random = random;
    }

    /**
     * Events to memorise: important events not learned yet (no review card), parent and child events never together.
     * Falls back to learned events when not enough new ones match the filters.
     */
    @Transactional(readOnly = true)
    public Round round(int count, Scope scope, String category, boolean exactDay) {
        Predicate<HistoryEvent> filter = inScope(scope);
        if (category != null && !category.isBlank()) filter = filter.and(e -> category.equals(e.getCategory()));
        if (exactDay) filter = filter.and(e -> e.getDay() != null);

        Set<String> learned = srsCards.findItemKeysByModuleType(MODULE.name());
        List<HistoryEvent> matching = repository.findByStatus(HistoryEvent.Status.ACTIVE).stream().filter(filter).toList();

        List<HistoryEvent> fresh = new ArrayList<>(byCategoryRank(matching.stream()
                .filter(e -> !learned.contains(e.getWikidataId())).toList())
                .stream().limit(Math.max(MIN_POOL, (long) count * POOL_FACTOR)).toList());
        List<HistoryEvent> old = new ArrayList<>(matching.stream().filter(e -> learned.contains(e.getWikidataId())).toList());
        Collections.shuffle(fresh, random);
        Collections.shuffle(old, random);

        List<HistoryEvent> picked = new ArrayList<>();
        Set<String> pickedIds = new HashSet<>();
        Set<String> pickedParents = new HashSet<>();
        boolean includesLearned = false;
        for (List<HistoryEvent> source : List.of(fresh, old)) {
            for (HistoryEvent e : source) {
                if (picked.size() >= count) break;
                boolean related = pickedIds.contains(e.getParentWikidataId()) || pickedParents.contains(e.getWikidataId());
                if (related) continue;
                picked.add(e);
                pickedIds.add(e.getWikidataId());
                if (e.getParentWikidataId() != null) pickedParents.add(e.getParentWikidataId());
                includesLearned |= source == old;
            }
        }
        return new Round(picked.stream().map(EventView::of).toList(), includesLearned);
    }

    static Predicate<HistoryEvent> inScope(Scope scope) {
        return e -> switch (scope) {
            case CHINA -> Boolean.TRUE.equals(e.getChina());
            case WORLD -> !Boolean.TRUE.equals(e.getChina());
            case ALL -> true;
        };
    }

    /**
     * Orders events by their importance rank within their own category (top of every category first).
     * Sitelink counts are not comparable across categories: an independence day is scored by the country's
     * article count, which would otherwise crowd out every battle, treaty and discovery.
     */
    static List<HistoryEvent> byCategoryRank(List<HistoryEvent> events) {
        Map<HistoryEvent, Double> rank = new HashMap<>();
        events.stream().collect(Collectors.groupingBy(HistoryEvent::getCategory)).values().forEach(group -> {
            List<HistoryEvent> sorted = group.stream()
                    .sorted(Comparator.comparingInt(HistoryEvent::getImportance).reversed()).toList();
            for (int i = 0; i < sorted.size(); i++) rank.put(sorted.get(i), (double) i / sorted.size());
        });
        return events.stream()
                .sorted(Comparator.comparingDouble((HistoryEvent e) -> rank.get(e))
                        .thenComparing(Comparator.comparingInt(HistoryEvent::getImportance).reversed()))
                .toList();
    }

    /** Events due for review today, most overdue first. */
    @Transactional(readOnly = true)
    public List<EventView> due(int limit) {
        List<String> ids = srsService.dueItems(MODULE, LocalDate.now(), limit);
        Map<String, HistoryEvent> events = repository.findByWikidataIdIn(ids).stream()
                .filter(e -> e.getStatus() == HistoryEvent.Status.ACTIVE)
                .collect(Collectors.toMap(HistoryEvent::getWikidataId, Function.identity()));
        return ids.stream().filter(events::containsKey).map(id -> EventView.of(events.get(id))).toList();
    }

    /** Schedules every answered event: correct / known = proficient, wrong = unknown. */
    @Transactional
    public void recordAnswers(List<Answer> answers) {
        Set<String> known = repository.findByWikidataIdIn(answers.stream().map(Answer::wikidataId).toList())
                .stream().map(HistoryEvent::getWikidataId).collect(Collectors.toSet());
        Map<String, Integer> ratings = new LinkedHashMap<>();
        answers.stream()
                .filter(a -> known.contains(a.wikidataId()))
                .forEach(a -> ratings.putIfAbsent(a.wikidataId(), a.outcome() == Outcome.WRONG ? 3 : 1));
        if (!ratings.isEmpty()) srsService.recordRatings(MODULE, ratings, LocalDate.now());

        // Remember which events were already known, so practice can leave them out; a wrong answer clears it
        Map<String, Outcome> firstOutcome = new HashMap<>();
        answers.forEach(a -> firstOutcome.putIfAbsent(a.wikidataId(), a.outcome()));
        srsCards.findByModuleTypeAndItemKeyIn(MODULE.name(), ratings.keySet()).forEach(card -> {
            Outcome outcome = firstOutcome.get(card.getItemKey());
            if (outcome == Outcome.KNOWN) card.setKnownBefore(true);
            else if (outcome == Outcome.WRONG) card.setKnownBefore(false);
        });
    }

    /**
     * Active events first learned within the last {@code days} days (today counts as day 1), most recent first.
     * wrongOnly keeps events whose last answer was wrong (the review card was reset to 0 repetitions).
     */
    @Transactional(readOnly = true)
    public List<EventView> recent(int days, Scope scope, boolean includeKnown, boolean wrongOnly, int limit) {
        LocalDateTime since = LocalDate.now().minusDays(days - 1L).atStartOfDay();
        List<SrsCard> cards = srsCards.findByModuleType(MODULE.name()).stream()
                .filter(c -> c.learnedTime() != null && !c.learnedTime().isBefore(since))
                .filter(c -> includeKnown || !c.isKnownBefore())
                .filter(c -> !wrongOnly || c.getRepetitions() == 0)
                .sorted(Comparator.comparing(SrsCard::learnedTime).reversed())
                .toList();
        Map<String, HistoryEvent> events = repository.findByWikidataIdIn(cards.stream().map(SrsCard::getItemKey).toList())
                .stream().filter(e -> e.getStatus() == HistoryEvent.Status.ACTIVE).filter(inScope(scope))
                .collect(Collectors.toMap(HistoryEvent::getWikidataId, Function.identity()));
        return cards.stream().map(c -> events.get(c.getItemKey())).filter(Objects::nonNull)
                .limit(limit).map(EventView::of).toList();
    }

    /** Browses the whole bank, including hidden events, so flags and learning progress can be corrected. */
    @Transactional(readOnly = true)
    public LibraryPage library(LibraryFilter filter, Scope scope, String query, int page, int size) {
        Map<String, SrsCard> cards = srsCards.findByModuleType(MODULE.name()).stream()
                .collect(Collectors.toMap(SrsCard::getItemKey, Function.identity()));
        LocalDate today = LocalDate.now();
        String q = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);

        Predicate<HistoryEvent> matches = switch (filter) {
            case ALL -> e -> true;
            case LEARNED -> e -> cards.containsKey(e.getWikidataId());
            case DUE -> e -> e.getStatus() == HistoryEvent.Status.ACTIVE && cards.containsKey(e.getWikidataId())
                    && !cards.get(e.getWikidataId()).getDueDate().isAfter(today);
            case UNIMPORTANT -> e -> e.getStatus() == HistoryEvent.Status.UNIMPORTANT;
            case WRONG -> e -> e.getStatus() == HistoryEvent.Status.WRONG;
        };
        matches = matches.and(inScope(scope));
        if (!q.isEmpty()) {
            matches = matches.and(e -> e.getTitle().toLowerCase(Locale.ROOT).contains(q)
                    || (e.getDescription() != null && e.getDescription().toLowerCase(Locale.ROOT).contains(q))
                    || String.valueOf(e.getYear()).equals(q));
        }
        Comparator<HistoryEvent> order = switch (filter) {
            case LEARNED -> Comparator.comparing((HistoryEvent e) -> cards.get(e.getWikidataId()).learnedTime(),
                    Comparator.nullsLast(Comparator.reverseOrder()));
            case DUE -> Comparator.comparing((HistoryEvent e) -> cards.get(e.getWikidataId()).getDueDate());
            default -> Comparator.comparingInt(HistoryEvent::getImportance).reversed();
        };
        List<HistoryEvent> all = repository.findAll().stream().filter(matches).sorted(order).toList();
        List<LibraryItem> items = all.stream().skip((long) page * size).limit(size).map(e -> {
            SrsCard card = cards.get(e.getWikidataId());
            return card == null
                    ? new LibraryItem(EventView.of(e), e.getStatus(), null, null, false)
                    : new LibraryItem(EventView.of(e), e.getStatus(), card.learnedTime(), card.getDueDate(), card.isKnownBefore());
        }).toList();
        return new LibraryPage(items, all.size(), page, size);
    }

    /** Forgets the learning progress of an event, e.g. after marking it "already known" by mistake. */
    @Transactional
    public void resetProgress(String wikidataId) {
        if (repository.findByWikidataId(wikidataId).isEmpty()) throw BusinessException.notFound("事件不存在: " + wikidataId);
        srsCards.deleteByModuleTypeAndItemKey(MODULE.name(), wikidataId);
    }

    @Transactional
    public EventView updateStatus(String wikidataId, HistoryEvent.Status status) {
        HistoryEvent event = repository.findByWikidataId(wikidataId)
                .orElseThrow(() -> BusinessException.notFound("事件不存在: " + wikidataId));
        event.setStatus(status);
        return EventView.of(repository.save(event));
    }

    @Transactional(readOnly = true)
    public Stats stats() {
        long active = repository.countByStatus(HistoryEvent.Status.ACTIVE);
        SrsService.SrsStats srs = srsService.stats(MODULE, LocalDate.now());
        List<CategoryCount> categories = repository.countActiveByCategory().stream()
                .map(row -> new CategoryCount((String) row[0], ((Number) row[1]).longValue()))
                .toList();
        return new Stats(active, repository.countByStatusAndChinaTrue(HistoryEvent.Status.ACTIVE),
                repository.count() - active, srs.learned(), srs.due(), categories);
    }
}
