package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.common.ModuleType;
import com.memory.dto.KnowledgeDtos.*;
import com.memory.entity.KnowledgeCard;
import com.memory.entity.KnowledgeDeck;
import com.memory.entity.SrsCard;
import com.memory.entity.SyncTombstone;
import com.memory.repository.KnowledgeCardRepository;
import com.memory.repository.KnowledgeDeckRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.history.HistoryTopics;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Question / answer decks studied with spaced repetition; the SrsCard item key is the card id. */
@Service
public class KnowledgeService {

    static final ModuleType MODULE = ModuleType.KNOWLEDGE;

    private final KnowledgeDeckRepository decks;
    private final KnowledgeCardRepository cards;
    private final SrsCardRepository srsCards;
    private final SrsService srsService;
    private final SyncTombstones tombstones;

    public KnowledgeService(KnowledgeDeckRepository decks, KnowledgeCardRepository cards, SrsCardRepository srsCards,
                            SrsService srsService, SyncTombstones tombstones) {
        this.decks = decks;
        this.cards = cards;
        this.srsCards = srsCards;
        this.srsService = srsService;
        this.tombstones = tombstones;
    }

    @Transactional(readOnly = true)
    public List<DeckView> listDecks() {
        Map<String, SrsCard> schedule = schedule();
        LocalDate today = LocalDate.now();
        Map<Long, List<KnowledgeCard>> byDeck = cards.findAll().stream()
                .filter(c -> !Boolean.TRUE.equals(c.getSuspended()))
                .collect(Collectors.groupingBy(KnowledgeCard::getDeckId));
        return decks.findAllByOrderByCreatedTimeAscIdAsc().stream().map(d -> {
            List<KnowledgeCard> list = byDeck.getOrDefault(d.getId(), List.of());
            long learned = list.stream().filter(c -> schedule.containsKey(key(c))).count();
            long due = list.stream().map(c -> schedule.get(key(c))).filter(Objects::nonNull)
                    .filter(s -> !s.getDueDate().isAfter(today)).count();
            return new DeckView(d.getId(), d.getName(), d.getDescription(), d.getTopic(), list.size(), list.size() - learned, learned, due);
        }).toList();
    }

    @Transactional
    public DeckView createDeck(DeckRequest req) {
        KnowledgeDeck deck = new KnowledgeDeck();
        apply(deck, req);
        deck = decks.save(deck);
        return new DeckView(deck.getId(), deck.getName(), deck.getDescription(), deck.getTopic(), 0, 0, 0, 0);
    }

    @Transactional
    public void updateDeck(Long id, DeckRequest req) {
        apply(deck(id), req);
    }

    /** Deletes the deck with its cards and their review schedule. */
    @Transactional
    public void deleteDeck(Long id) {
        KnowledgeDeck deck = deck(id);
        List<KnowledgeCard> list = cards.findByDeckIdOrderByIdAsc(id);
        forgetProgress(list);
        list.forEach(c -> tombstones.record(SyncTombstone.CARD, c.getUuid()));
        tombstones.record(SyncTombstone.DECK, deck.getUuid());
        cards.deleteAll(list);
        decks.deleteById(id);
    }

    @Transactional(readOnly = true)
    public List<CardView> listCards(Long deckId) {
        deck(deckId);
        Map<String, SrsCard> schedule = schedule();
        return cards.findByDeckIdOrderByIdAsc(deckId).stream().map(c -> view(c, schedule)).toList();
    }

    @Transactional
    public CardView addCard(Long deckId, CardRequest req) {
        deck(deckId);
        KnowledgeCard card = new KnowledgeCard();
        card.setDeckId(deckId);
        apply(card, req);
        return view(cards.save(card), Map.of());
    }

    @Transactional
    public CardView updateCard(Long id, CardRequest req) {
        KnowledgeCard card = card(id);
        apply(card, req);
        return view(card, schedule());
    }

    @Transactional
    public void deleteCard(Long id) {
        KnowledgeCard card = card(id);
        forgetProgress(List.of(card));
        tombstones.record(SyncTombstone.CARD, card.getUuid());
        cards.delete(card);
    }

    /** Forgets the review schedule, so the card is studied as new again. */
    @Transactional
    public void resetProgress(Long id) {
        forgetProgress(List.of(card(id)));
    }

    /** Adds cards, or updates the answer and note of an existing card with the same question. */
    @Transactional
    public ImportResult importCards(Long deckId, List<CardRequest> items) {
        deck(deckId);
        Map<String, KnowledgeCard> byQuestion = cards.findByDeckIdOrderByIdAsc(deckId).stream()
                .collect(Collectors.toMap(c -> c.getQuestion().trim(), Function.identity(), (a, b) -> a));
        int added = 0;
        int updated = 0;
        List<KnowledgeCard> toSave = new ArrayList<>();
        for (CardRequest item : items) {
            KnowledgeCard card = byQuestion.get(item.question().trim());
            if (card == null) {
                card = new KnowledgeCard();
                card.setDeckId(deckId);
                byQuestion.put(item.question().trim(), card);
                added++;
            } else if (!toSave.contains(card)) {
                updated++;
            }
            apply(card, item);
            if (!toSave.contains(card)) toSave.add(card);
        }
        cards.saveAll(toSave);
        return new ImportResult(added, updated);
    }

    /**
     * A study session: due cards (most overdue first), then up to {@code newLimit} cards never studied, in the order
     * they were added. deckId null = all decks.
     */
    @Transactional(readOnly = true)
    public Session session(Long deckId, int newLimit, int dueLimit) {
        if (deckId != null) deck(deckId);
        Map<String, SrsCard> schedule = schedule();
        LocalDate today = LocalDate.now();
        List<KnowledgeCard> active = (deckId == null ? cards.findAll() : cards.findByDeckIdOrderByIdAsc(deckId)).stream()
                .filter(c -> !Boolean.TRUE.equals(c.getSuspended()))
                .sorted(Comparator.comparing(KnowledgeCard::getId))
                .toList();
        List<CardView> due = active.stream()
                .filter(c -> schedule.containsKey(key(c)) && !schedule.get(key(c)).getDueDate().isAfter(today))
                .sorted(Comparator.comparing((KnowledgeCard c) -> schedule.get(key(c)).getDueDate())
                        .thenComparing(c -> schedule.get(key(c)).getEaseFactor()))
                .limit(dueLimit)
                .map(c -> view(c, schedule)).toList();
        List<CardView> fresh = active.stream().filter(c -> !schedule.containsKey(key(c)))
                .limit(newLimit).map(c -> view(c, schedule)).toList();
        return new Session(due, fresh);
    }

    /** Schedules the reviewed cards; only the first rating of a card in the list counts (later ones are re-tries). */
    @Transactional
    public void recordReviews(List<Review> reviews) {
        Set<Long> known = cards.findAllById(reviews.stream().map(Review::cardId).toList()).stream()
                .map(KnowledgeCard::getId).collect(Collectors.toSet());
        Map<String, Integer> ratings = new LinkedHashMap<>();
        reviews.stream().filter(r -> known.contains(r.cardId()))
                .forEach(r -> ratings.putIfAbsent(String.valueOf(r.cardId()), r.rating()));
        if (!ratings.isEmpty()) srsService.recordRatings(MODULE, ratings, LocalDate.now());
    }

    private Map<String, SrsCard> schedule() {
        return srsCards.findByModuleType(MODULE.name()).stream()
                .collect(Collectors.toMap(SrsCard::getItemKey, Function.identity(), (a, b) -> a));
    }

    private void forgetProgress(Collection<KnowledgeCard> list) {
        if (list.isEmpty()) return;
        srsCards.deleteAll(srsCards.findByModuleTypeAndItemKeyIn(MODULE.name(), list.stream().map(KnowledgeService::key).toList()));
    }

    private static String key(KnowledgeCard c) {
        return String.valueOf(c.getId());
    }

    private static CardView view(KnowledgeCard c, Map<String, SrsCard> schedule) {
        SrsCard s = c.getId() == null ? null : schedule.get(key(c));
        return CardView.of(c, s == null ? null : s.getDueDate(), s == null ? null : s.getIntervalDays());
    }

    private KnowledgeDeck deck(Long id) {
        return decks.findById(id).orElseThrow(() -> BusinessException.notFound("卡组不存在: " + id));
    }

    private KnowledgeCard card(Long id) {
        return cards.findById(id).orElseThrow(() -> BusinessException.notFound("卡片不存在: " + id));
    }

    private static void apply(KnowledgeDeck deck, DeckRequest req) {
        String topic = blankToNull(req.topic());
        if (topic != null && HistoryTopics.find(topic).isEmpty()) throw BusinessException.badRequest("未知的学习主题: " + topic);
        deck.setName(req.name().trim());
        deck.setDescription(blankToNull(req.description()));
        deck.setTopic(topic);
    }

    private static void apply(KnowledgeCard card, CardRequest req) {
        card.setQuestion(req.question().trim());
        card.setAnswer(req.answer().trim());
        card.setNote(blankToNull(req.note()));
        if (req.suspended() != null) card.setSuspended(req.suspended());
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
