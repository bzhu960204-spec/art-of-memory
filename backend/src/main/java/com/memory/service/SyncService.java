package com.memory.service;

import com.memory.common.ModuleType;
import com.memory.dto.BackupDtos.CardCodeItem;
import com.memory.dto.BackupDtos.DeckItem;
import com.memory.dto.BackupDtos.ImageItem;
import com.memory.dto.BackupDtos.ObjectItem;
import com.memory.dto.BackupDtos.PaoItem;
import com.memory.dto.BackupDtos.SectionCount;
import com.memory.dto.SyncDtos;
import com.memory.dto.SyncDtos.*;
import com.memory.entity.*;
import com.memory.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/**
 * Two-way sync with the phone app (docs/mobile-app-design.md §4.6); the phone's services/sync.js applies the same
 * rules, both checked against backend/src/test/resources/sync/.
 * <ul>
 *   <li>Content (codes, decks, cards, palaces): the later edit ({@code updatedTime}) wins. On equal times (including
 *       none, e.g. codes edited before edit times were recorded) the computer's version wins: this computer keeps its
 *       own, the phone takes the computer's. Code weights take the larger value; locus statistics take the larger
 *       value for loci with the same name at the same place.</li>
 *   <li>Deletions (tombstones): a deletion removes the item unless it was edited after the deletion; an item is not
 *       taken in when it was deleted here at or after its last edit.</li>
 *   <li>Items created separately on both sides (decks and palaces with the same name, cards with the same question in
 *       the same deck) are taken as one item, which keeps the smaller of the two uuids on both sides.</li>
 *   <li>Progress is merged with the import rules ({@link BackupImportService#mergeProgress}).</li>
 * </ul>
 */
@Service
public class SyncService {

    static final List<String> CONTENT_SECTIONS = List.of("paoCodes", "objectCodes", "cardCodes", "palaceImages",
            "knowledgeDecks", "knowledgeCards", "memoryPalaces");
    // Cards before decks, so a deck deletion that also lists its cards removes each card through its own tombstone
    private static final List<String> TOMBSTONE_ORDER = List.of(SyncTombstone.IMAGE, SyncTombstone.CARD,
            SyncTombstone.PALACE, SyncTombstone.DECK);
    private static final String KNOWLEDGE = ModuleType.KNOWLEDGE.name();

    private final PaoCodeRepository paoCodes;
    private final ObjectCodeRepository objectCodes;
    private final CardCodeRepository cardCodes;
    private final WordRepository words;
    private final KnowledgeDeckRepository decks;
    private final KnowledgeCardRepository cards;
    private final MemoryPalaceRepository palaces;
    private final LocusRepository loci;
    private final PalaceImageRepository images;
    private final SyncTombstoneRepository tombstoneRepository;
    private final SrsCardRepository srsCards;
    private final WrongItemRepository wrongItems;
    private final TrainRecordRepository trainRecords;
    private final DailyChallengeRepository challenges;
    private final AchievementRepository achievements;
    private final StreakRecordRepository streaks;
    private final HistoryEventRepository historyEvents;
    private final KnowledgeService knowledgeService;
    private final MemoryPalaceService palaceService;
    private final PalaceService imageService;
    private final SyncTombstones tombstones;
    private final BackupImportService importService;
    private final JsonMapper json;

    public SyncService(PaoCodeRepository paoCodes, ObjectCodeRepository objectCodes, CardCodeRepository cardCodes,
                       WordRepository words, KnowledgeDeckRepository decks, KnowledgeCardRepository cards,
                       MemoryPalaceRepository palaces, LocusRepository loci, PalaceImageRepository images,
                       SyncTombstoneRepository tombstoneRepository, SrsCardRepository srsCards,
                       WrongItemRepository wrongItems, TrainRecordRepository trainRecords,
                       DailyChallengeRepository challenges, AchievementRepository achievements,
                       StreakRecordRepository streaks, HistoryEventRepository historyEvents,
                       KnowledgeService knowledgeService, MemoryPalaceService palaceService, PalaceService imageService,
                       SyncTombstones tombstones, BackupImportService importService, JsonMapper json) {
        this.paoCodes = paoCodes;
        this.objectCodes = objectCodes;
        this.cardCodes = cardCodes;
        this.words = words;
        this.decks = decks;
        this.cards = cards;
        this.palaces = palaces;
        this.loci = loci;
        this.images = images;
        this.tombstoneRepository = tombstoneRepository;
        this.srsCards = srsCards;
        this.wrongItems = wrongItems;
        this.trainRecords = trainRecords;
        this.challenges = challenges;
        this.achievements = achievements;
        this.streaks = streaks;
        this.historyEvents = historyEvents;
        this.knowledgeService = knowledgeService;
        this.palaceService = palaceService;
        this.imageService = imageService;
        this.tombstones = tombstones;
        this.importService = importService;
        this.json = json;
    }

    // ---- collect ----

    /**
     * The changes after {@code since} (everything when null). Codes, decks, palaces and picture details are small and
     * always sent whole, so weights, locus statistics and separately created items are matched every time; cards,
     * deletions and progress only after {@code since}.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> collect(LocalDateTime since) {
        return collect(since, Set.of());
    }

    /** Like {@link #collect(LocalDateTime)}, with the data of the pictures in {@code withImages} (the other side lacks them). */
    @Transactional(readOnly = true)
    public Map<String, Object> collect(LocalDateTime since, Set<String> withImages) {
        Predicate<LocalDateTime> after = t -> since == null || (t != null && t.isAfter(since));
        Map<Long, String> deckUuids = decks.findAll().stream()
                .collect(Collectors.toMap(KnowledgeDeck::getId, KnowledgeDeck::getUuid));
        Map<Long, String> fileNames = images.findAll().stream()
                .collect(Collectors.toMap(PalaceImage::getId, PalaceImage::getFileName));
        List<KnowledgeCard> allCards = cards.findAll();
        Map<String, String> cardUuids = allCards.stream()
                .collect(Collectors.toMap(c -> String.valueOf(c.getId()), KnowledgeCard::getUuid));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("syncFormat", SyncDtos.SYNC_FORMAT);
        out.put("since", since);
        out.put("paoCodes", paoCodes.findAll().stream().sorted(Comparator.comparing(PaoCode::getNumberString))
                .map(c -> new PaoItem(c.getNumberString(), c.getPerson(), c.getAction(), c.getObject(), c.getUpdatedTime()))
                .toList());
        out.put("objectCodes", objectCodes.findAllByOrderByNumberStringAsc().stream()
                .map(c -> new ObjectItem(c.getNumberString(), c.getObjectName(), c.getHint(), c.getWeight(), c.getUpdatedTime()))
                .toList());
        out.put("cardCodes", cardCodes.findAll().stream().sorted(Comparator.comparing(CardCode::getCardKey))
                .map(c -> new CardCodeItem(c.getCardKey(), c.getImageName(), c.getHint(), c.getWeight(), c.getUpdatedTime()))
                .toList());
        out.put("palaceImages", images.findAll().stream().sorted(Comparator.comparing(PalaceImage::getFileName))
                .map(i -> imageItem(i, withImages.contains(i.getFileName()) ? readBytes(i) : null)).toList());
        out.put("knowledgeDecks", decks.findAll().stream().sorted(Comparator.comparing(KnowledgeDeck::getUuid))
                .map(d -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("uuid", d.getUuid());
                    m.put("name", d.getName());
                    m.put("description", d.getDescription());
                    m.put("topic", d.getTopic());
                    m.put("createdTime", d.getCreatedTime());
                    m.put("updatedTime", d.getUpdatedTime());
                    return m;
                })
                .toList());
        out.put("knowledgeCards", allCards.stream().filter(c -> after.test(c.getUpdatedTime()))
                .sorted(Comparator.comparing(KnowledgeCard::getUuid))
                .map(c -> new SyncCard(c.getUuid(), deckUuids.get(c.getDeckId()), c.getQuestion(), c.getAnswer(), c.getNote(),
                        Boolean.TRUE.equals(c.getSuspended()), c.getCreatedTime(), c.getUpdatedTime()))
                .toList());
        Map<Long, List<Locus>> lociByPalace = loci.findAllByOrderByPalaceIdAscPositionAsc().stream()
                .collect(Collectors.groupingBy(Locus::getPalaceId));
        out.put("memoryPalaces", palaces.findAll().stream().sorted(Comparator.comparing(MemoryPalace::getUuid))
                .map(p -> new SyncPalace(p.getUuid(), p.getName(), p.getNote(), p.getCreatedTime(), p.getUpdatedTime(),
                        lociByPalace.getOrDefault(p.getId(), List.of()).stream()
                                .map(l -> new SyncLocus(l.getName(), l.getNote(),
                                        l.getImageId() == null ? null : fileNames.get(l.getImageId()), l.getUseCount(),
                                        l.getErrorCount()))
                                .toList()))
                .toList());
        out.put("tombstones", tombstoneRepository.findAll().stream().filter(t -> after.test(t.getDeletedTime()))
                .sorted(Comparator.comparing(SyncTombstone::getEntityType).thenComparing(SyncTombstone::getSyncKey))
                .map(t -> new SyncTombstoneItem(t.getEntityType(), t.getSyncKey(), t.getDeletedTime()))
                .toList());

        Map<String, Object> progress = new LinkedHashMap<>();
        // The word list only changes through imports, so it is only sent with everything
        if (since == null) progress.put("words", words.findAll());
        progress.put("srsCards", srsCards.findAll().stream()
                .filter(s -> after.test(s.getLastReviewed()) || after.test(s.getCreatedTime()))
                .filter(s -> !KNOWLEDGE.equals(s.getModuleType()) || cardUuids.containsKey(s.getItemKey()))
                .sorted(Comparator.comparing(SrsCard::getModuleType).thenComparing(SrsCard::getItemKey))
                .map(s -> srsItem(s, KNOWLEDGE.equals(s.getModuleType()) ? cardUuids.get(s.getItemKey()) : s.getItemKey()))
                .toList());
        progress.put("wrongItems", wrongItems.findAll().stream().filter(w -> after.test(w.getLastFailedTime())).toList());
        progress.put("trainRecords", trainRecords.findAll().stream().filter(r -> after.test(r.getCreatedTime())).toList());
        progress.put("dailyChallenges", challenges.findAll());
        progress.put("achievements", achievements.findAll());
        progress.put("streak", streaks.findFirstByOrderByIdAsc().orElse(null));
        progress.put("historyEventFlags", historyEvents.findByStatusNot(HistoryEvent.Status.ACTIVE).stream()
                .sorted(Comparator.comparing(HistoryEvent::getWikidataId))
                .map(e -> Map.of("wikidataId", e.getWikidataId(), "status", e.getStatus().name()))
                .toList());
        out.put("progress", progress);
        return out;
    }

    /** A picture's details, with its data as a base64 data URL when {@code bytes} are given. */
    static Map<String, Object> imageItem(PalaceImage i, byte[] bytes) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("fileName", i.getFileName());
        m.put("title", i.getTitle());
        m.put("originalName", i.getOriginalName());
        m.put("contentType", i.getContentType());
        m.put("createdTime", i.getCreatedTime());
        if (bytes != null) {
            m.put("data", "data:" + Objects.requireNonNullElse(i.getContentType(), "image/jpeg") + ";base64,"
                    + Base64.getEncoder().encodeToString(bytes));
        }
        return m;
    }

    private byte[] readBytes(PalaceImage image) {
        try {
            return imageService.readBytes(image);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read a picture to sync", e);
        }
    }

    private static Map<String, Object> srsItem(SrsCard s, String itemKey) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("moduleType", s.getModuleType());
        m.put("itemKey", itemKey);
        m.put("easeFactor", s.getEaseFactor());
        m.put("intervalDays", s.getIntervalDays());
        m.put("repetitions", s.getRepetitions());
        m.put("dueDate", s.getDueDate());
        m.put("lastReviewed", s.getLastReviewed());
        m.put("createdTime", s.getCreatedTime());
        m.put("knownBefore", s.isKnownBefore());
        return m;
    }

    // ---- apply ----

    /** Applies the other side's changes after saving a snapshot of the current data. */
    @Transactional
    public SyncReport apply(SyncChanges changes) {
        String snapshot = importService.snapshotBeforeSync();
        Apply run = new Apply(changes);
        run.tombstones(list(changes.tombstones()));
        run.images(list(changes.palaceImages()));
        run.codes(changes);
        run.decks(list(changes.knowledgeDecks()));
        run.cards(list(changes.knowledgeCards()));
        run.palaces(list(changes.memoryPalaces()));
        Map<String, SectionCount> progress = run.progress(changes.progress());
        Map<String, SyncCount> content = new LinkedHashMap<>();
        CONTENT_SECTIONS.forEach(key -> content.put(key, run.counts.get(key).done()));
        return new SyncReport(content, progress, run.missingImages, snapshot);
    }

    private static <T> List<T> list(List<T> items) {
        return items == null ? List.of() : items;
    }

    private static final class Count {
        int added, updated, deleted, unchanged, skipped;

        void changed(boolean changed) {
            if (changed) updated++;
            else unchanged++;
        }

        SyncCount done() {
            return new SyncCount(added, updated, deleted, unchanged, skipped);
        }
    }

    /** One run of {@link #apply}: the lookups built while applying. */
    private final class Apply {
        final Map<String, Count> counts = new HashMap<>();
        final List<String> missingImages = new ArrayList<>();
        final Map<String, KnowledgeDeck> deckByUuid = new HashMap<>();
        final Map<String, KnowledgeCard> cardByUuid = new HashMap<>();
        final Map<String, PalaceImage> imageByFile = new HashMap<>();
        final Map<String, SyncTombstone> deleted = new HashMap<>();
        final Set<String> incomingDeckUuids;
        final Set<String> incomingCardUuids;
        final Set<String> incomingPalaceUuids;

        Apply(SyncChanges changes) {
            CONTENT_SECTIONS.forEach(key -> counts.put(key, new Count()));
            decks.findAll().forEach(d -> deckByUuid.put(d.getUuid(), d));
            cards.findAll().forEach(c -> cardByUuid.put(c.getUuid(), c));
            images.findAll().forEach(i -> imageByFile.put(i.getFileName(), i));
            tombstoneRepository.findAll().forEach(t -> deleted.put(t.getEntityType() + "|" + t.getSyncKey(), t));
            incomingDeckUuids = list(changes.knowledgeDecks()).stream().map(DeckItem::uuid).collect(Collectors.toSet());
            incomingCardUuids = list(changes.knowledgeCards()).stream().map(SyncCard::uuid).collect(Collectors.toSet());
            incomingPalaceUuids = list(changes.memoryPalaces()).stream().map(SyncPalace::uuid).collect(Collectors.toSet());
        }

        /** Whether this side deleted the item at or after the incoming edit, so it stays deleted. */
        boolean deletedHere(String type, String key, LocalDateTime edited) {
            SyncTombstone t = deleted.get(type + "|" + key);
            return t != null && compare(t.getDeletedTime(), edited) >= 0;
        }

        void forgetDeletion(String type, String key) {
            SyncTombstone t = deleted.remove(type + "|" + key);
            if (t != null) tombstoneRepository.delete(t);
        }

        void remember(SyncTombstoneItem item) {
            String id = item.entityType() + "|" + item.syncKey();
            SyncTombstone t = deleted.get(id);
            if (t == null) {
                // A deletion just made through a service recorded the current time; the item was deleted earlier
                t = tombstoneRepository.findByEntityTypeAndSyncKey(item.entityType(), item.syncKey())
                        .orElseGet(() -> new SyncTombstone(item.entityType(), item.syncKey(), null));
                t.setDeletedTime(item.deletedTime());
                deleted.put(id, t);
            } else if (compare(item.deletedTime(), t.getDeletedTime()) > 0) {
                t.setDeletedTime(item.deletedTime());
            }
            tombstoneRepository.save(t);
        }

        void tombstones(List<SyncTombstoneItem> items) {
            List<SyncTombstoneItem> ordered = items.stream()
                    .filter(t -> TOMBSTONE_ORDER.contains(t.entityType()) && t.syncKey() != null && t.deletedTime() != null)
                    .sorted(Comparator.comparingInt(t -> TOMBSTONE_ORDER.indexOf(t.entityType())))
                    .toList();
            for (SyncTombstoneItem t : ordered) {
                boolean kept = switch (t.entityType()) {
                    case SyncTombstone.CARD -> deleteCard(t);
                    case SyncTombstone.DECK -> deleteDeck(t);
                    case SyncTombstone.PALACE -> deletePalace(t);
                    default -> deleteImage(t);
                };
                if (!kept) remember(t);
            }
        }

        /** Each returns whether the item is kept because it was edited after the deletion. */
        private boolean deleteCard(SyncTombstoneItem t) {
            KnowledgeCard card = cardByUuid.get(t.syncKey());
            if (card == null) return false;
            if (compare(card.getUpdatedTime(), t.deletedTime()) > 0) {
                counts.get("knowledgeCards").skipped++;
                return true;
            }
            knowledgeService.deleteCard(card.getId());
            cardByUuid.remove(t.syncKey());
            counts.get("knowledgeCards").deleted++;
            return false;
        }

        private boolean deleteDeck(SyncTombstoneItem t) {
            KnowledgeDeck deck = deckByUuid.get(t.syncKey());
            if (deck == null) return false;
            if (compare(deck.getUpdatedTime(), t.deletedTime()) > 0) {
                counts.get("knowledgeDecks").skipped++;
                return true;
            }
            List<KnowledgeCard> inDeck = cards.findByDeckIdOrderByIdAsc(deck.getId());
            knowledgeService.deleteDeck(deck.getId());
            inDeck.forEach(c -> cardByUuid.remove(c.getUuid()));
            counts.get("knowledgeCards").deleted += inDeck.size();
            deckByUuid.remove(t.syncKey());
            counts.get("knowledgeDecks").deleted++;
            return false;
        }

        private boolean deletePalace(SyncTombstoneItem t) {
            MemoryPalace palace = palaces.findByUuid(t.syncKey()).orElse(null);
            if (palace == null) return false;
            if (compare(palace.getUpdatedTime(), t.deletedTime()) > 0) {
                counts.get("memoryPalaces").skipped++;
                return true;
            }
            palaceService.delete(palace.getId());
            counts.get("memoryPalaces").deleted++;
            return false;
        }

        private boolean deleteImage(SyncTombstoneItem t) {
            PalaceImage image = imageByFile.remove(t.syncKey());
            if (image == null) return false;
            try {
                imageService.delete(image.getId());
            } catch (IOException e) {
                throw new UncheckedIOException("Could not delete a synced picture", e);
            }
            counts.get("palaceImages").deleted++;
            return false;
        }

        void images(List<ImageItem> items) {
            Count count = counts.get("palaceImages");
            for (ImageItem item : items) {
                if (item.fileName() == null) {
                    count.skipped++;
                } else if (imageByFile.containsKey(item.fileName())) {
                    count.unchanged++;
                } else if (deletedHere(SyncTombstone.IMAGE, item.fileName(), item.createdTime())) {
                    count.skipped++;
                } else {
                    byte[] bytes = BackupImportService.decodeDataUrl(item.data());
                    if (bytes == null) {
                        missingImages.add(item.fileName());
                        count.skipped++;
                        continue;
                    }
                    try {
                        PalaceImage stored = imageService.storeImported(item.fileName(), item.title(), item.originalName(),
                                item.createdTime(), bytes, false);
                        forgetDeletion(SyncTombstone.IMAGE, item.fileName());
                        imageByFile.put(stored.getFileName(), stored);
                        count.added++;
                    } catch (IOException e) {
                        throw new UncheckedIOException("Could not store a synced picture", e);
                    }
                }
            }
        }

        void codes(SyncChanges changes) {
            Map<String, PaoCode> pao = index(paoCodes.findAll(), PaoCode::getNumberString);
            Count count = counts.get("paoCodes");
            for (PaoItem item : list(changes.paoCodes())) {
                if (blank(item.numberString()) || blank(item.person()) || blank(item.action()) || blank(item.object())) {
                    count.skipped++;
                    continue;
                }
                PaoCode c = pao.get(item.numberString());
                if (c == null) {
                    c = new PaoCode();
                    c.setNumberString(item.numberString());
                    c.setPerson(item.person());
                    c.setAction(item.action());
                    c.setObject(item.object());
                    c.setUpdatedTime(item.updatedTime());
                    pao.put(item.numberString(), paoCodes.save(c));
                    count.added++;
                    continue;
                }
                PaoCode code = c;
                count.changed(lww(c.getUpdatedTime(), content(c.getPerson(), c.getAction(), c.getObject()),
                        item.updatedTime(), content(item.person(), item.action(), item.object()),
                        () -> {
                            code.setPerson(item.person());
                            code.setAction(item.action());
                            code.setObject(item.object());
                        }, code::setUpdatedTime));
            }

            Map<String, ObjectCode> objects = index(objectCodes.findAll(), ObjectCode::getNumberString);
            count = counts.get("objectCodes");
            for (ObjectItem item : list(changes.objectCodes())) {
                if (blank(item.numberString()) || blank(item.objectName())) {
                    count.skipped++;
                    continue;
                }
                int weight = Objects.requireNonNullElse(item.weight(), 1);
                ObjectCode c = objects.get(item.numberString());
                if (c == null) {
                    c = new ObjectCode();
                    c.setNumberString(item.numberString());
                    c.setObjectName(item.objectName());
                    c.setHint(item.hint());
                    c.setWeight(weight);
                    c.setUpdatedTime(item.updatedTime());
                    objects.put(item.numberString(), objectCodes.save(c));
                    count.added++;
                    continue;
                }
                ObjectCode code = c;
                boolean text = lww(c.getUpdatedTime(), content(c.getObjectName(), c.getHint()),
                        item.updatedTime(), content(item.objectName(), item.hint()),
                        () -> {
                            code.setObjectName(item.objectName());
                            code.setHint(item.hint());
                        }, code::setUpdatedTime);
                boolean heavier = weight > c.getWeight();
                if (heavier) c.setWeight(weight);
                count.changed(text || heavier);
            }

            Map<String, CardCode> cardImages = index(cardCodes.findAll(), CardCode::getCardKey);
            count = counts.get("cardCodes");
            for (CardCodeItem item : list(changes.cardCodes())) {
                if (blank(item.cardKey()) || blank(item.imageName())) {
                    count.skipped++;
                    continue;
                }
                int weight = Objects.requireNonNullElse(item.weight(), 1);
                CardCode c = cardImages.get(item.cardKey());
                if (c == null) {
                    c = new CardCode();
                    c.setCardKey(item.cardKey());
                    c.setImageName(item.imageName());
                    c.setHint(item.hint());
                    c.setWeight(weight);
                    c.setUpdatedTime(item.updatedTime());
                    cardImages.put(item.cardKey(), cardCodes.save(c));
                    count.added++;
                    continue;
                }
                CardCode code = c;
                boolean text = lww(c.getUpdatedTime(), content(c.getImageName(), c.getHint()),
                        item.updatedTime(), content(item.imageName(), item.hint()),
                        () -> {
                            code.setImageName(item.imageName());
                            code.setHint(item.hint());
                        }, code::setUpdatedTime);
                boolean heavier = weight > c.getWeight();
                if (heavier) c.setWeight(weight);
                count.changed(text || heavier);
            }
        }

        void decks(List<DeckItem> items) {
            Count count = counts.get("knowledgeDecks");
            for (DeckItem item : items) {
                if (blank(item.uuid()) || blank(item.name())) {
                    count.skipped++;
                    continue;
                }
                KnowledgeDeck deck = deckByUuid.get(item.uuid());
                if (deck == null) {
                    deck = decks.findAllByOrderByCreatedTimeAscIdAsc().stream()
                            .filter(d -> d.getName().equals(item.name()) && !incomingDeckUuids.contains(d.getUuid()))
                            .findFirst().orElse(null);
                    if (deck != null) adoptUuid(deck.getUuid(), item.uuid(), deck::setUuid, deckByUuid, deck);
                }
                if (deck == null) {
                    if (deletedHere(SyncTombstone.DECK, item.uuid(), item.updatedTime())) {
                        count.skipped++;
                        continue;
                    }
                    forgetDeletion(SyncTombstone.DECK, item.uuid());
                    deck = new KnowledgeDeck();
                    deck.setUuid(item.uuid());
                    deck.setName(item.name());
                    deck.setDescription(item.description());
                    deck.setTopic(item.topic());
                    if (item.createdTime() != null) deck.setCreatedTime(item.createdTime());
                    deck.setUpdatedTime(item.updatedTime());
                    deckByUuid.put(item.uuid(), decks.save(deck));
                    count.added++;
                    continue;
                }
                KnowledgeDeck d = deck;
                count.changed(lww(d.getUpdatedTime(), content(d.getName(), d.getDescription(), d.getTopic()),
                        item.updatedTime(), content(item.name(), item.description(), item.topic()),
                        () -> {
                            d.setName(item.name());
                            d.setDescription(item.description());
                            d.setTopic(item.topic());
                        }, d::setUpdatedTime));
            }
        }

        void cards(List<SyncCard> items) {
            Count count = counts.get("knowledgeCards");
            for (SyncCard item : items) {
                KnowledgeDeck deck = item.deckUuid() == null ? null : deckByUuid.get(item.deckUuid());
                if (blank(item.uuid()) || deck == null || blank(item.question()) || item.answer() == null) {
                    count.skipped++;
                    continue;
                }
                boolean suspended = Boolean.TRUE.equals(item.suspended());
                KnowledgeCard card = cardByUuid.get(item.uuid());
                if (card == null) {
                    card = cards.findByDeckIdOrderByIdAsc(deck.getId()).stream()
                            .filter(c -> c.getQuestion().equals(item.question()) && !incomingCardUuids.contains(c.getUuid()))
                            .findFirst().orElse(null);
                    if (card != null) adoptUuid(card.getUuid(), item.uuid(), card::setUuid, cardByUuid, card);
                }
                if (card == null) {
                    if (deletedHere(SyncTombstone.CARD, item.uuid(), item.updatedTime())) {
                        count.skipped++;
                        continue;
                    }
                    forgetDeletion(SyncTombstone.CARD, item.uuid());
                    card = new KnowledgeCard();
                    card.setUuid(item.uuid());
                    card.setDeckId(deck.getId());
                    card.setQuestion(item.question());
                    card.setAnswer(item.answer());
                    card.setNote(item.note());
                    card.setSuspended(suspended);
                    if (item.createdTime() != null) card.setCreatedTime(item.createdTime());
                    card.setUpdatedTime(item.updatedTime());
                    cardByUuid.put(item.uuid(), cards.save(card));
                    count.added++;
                    continue;
                }
                KnowledgeCard c = card;
                String localDeckUuid = decks.findById(c.getDeckId()).map(KnowledgeDeck::getUuid).orElse(null);
                count.changed(lww(c.getUpdatedTime(),
                        content(localDeckUuid, c.getQuestion(), c.getAnswer(), c.getNote(), Boolean.TRUE.equals(c.getSuspended())),
                        item.updatedTime(), content(deck.getUuid(), item.question(), item.answer(), item.note(), suspended),
                        () -> {
                            c.setDeckId(deck.getId());
                            c.setQuestion(item.question());
                            c.setAnswer(item.answer());
                            c.setNote(item.note());
                            c.setSuspended(suspended);
                        }, c::setUpdatedTime));
            }
        }

        void palaces(List<SyncPalace> items) {
            Count count = counts.get("memoryPalaces");
            Map<String, MemoryPalace> byUuid = index(palaces.findAll(), MemoryPalace::getUuid);
            for (SyncPalace item : items) {
                if (blank(item.uuid()) || blank(item.name())) {
                    count.skipped++;
                    continue;
                }
                List<SyncLocus> route = list(item.loci()).stream().filter(l -> !blank(l.name())).toList();
                MemoryPalace palace = byUuid.get(item.uuid());
                if (palace == null) {
                    palace = palaces.findAllByOrderByCreatedTimeAscIdAsc().stream()
                            .filter(p -> p.getName().equals(item.name()) && !incomingPalaceUuids.contains(p.getUuid()))
                            .findFirst().orElse(null);
                    if (palace != null) adoptUuid(palace.getUuid(), item.uuid(), palace::setUuid, byUuid, palace);
                }
                if (palace == null) {
                    if (deletedHere(SyncTombstone.PALACE, item.uuid(), item.updatedTime())) {
                        count.skipped++;
                        continue;
                    }
                    forgetDeletion(SyncTombstone.PALACE, item.uuid());
                    palace = new MemoryPalace();
                    palace.setUuid(item.uuid());
                    palace.setName(item.name());
                    palace.setNote(item.note());
                    if (item.createdTime() != null) palace.setCreatedTime(item.createdTime());
                    palace.setUpdatedTime(item.updatedTime());
                    palace = palaces.save(palace);
                    byUuid.put(item.uuid(), palace);
                    writeRoute(palace.getId(), route, List.of());
                    count.added++;
                    continue;
                }
                MemoryPalace p = palace;
                List<Locus> current = loci.findByPalaceIdOrderByPositionAsc(p.getId());
                String localContent = palaceContent(p.getName(), p.getNote(), current.stream()
                        .map(l -> new SyncLocus(l.getName(), l.getNote(), fileName(l.getImageId()), null, null)).toList());
                String incomingContent = palaceContent(item.name(), item.note(), route);
                boolean[] routeTaken = {false};
                boolean changed = lww(p.getUpdatedTime(), localContent, item.updatedTime(), incomingContent,
                        () -> {
                            p.setName(item.name());
                            p.setNote(item.note());
                            routeTaken[0] = true;
                        }, p::setUpdatedTime);
                if (routeTaken[0]) {
                    writeRoute(p.getId(), route, current);
                } else {
                    changed |= mergeStats(current, route);
                }
                count.changed(changed);
            }
        }

        /** Replaces the route; a locus with the same name at the same place keeps the larger statistics. */
        private void writeRoute(Long palaceId, List<SyncLocus> route, List<Locus> current) {
            loci.deleteAll(current);
            loci.flush();
            List<Locus> wanted = new ArrayList<>();
            for (int i = 0; i < route.size(); i++) {
                SyncLocus item = route.get(i);
                Locus old = i < current.size() && current.get(i).getName().equals(item.name()) ? current.get(i) : null;
                Locus locus = new Locus();
                locus.setPalaceId(palaceId);
                locus.setPosition(i);
                locus.setName(item.name());
                locus.setNote(item.note());
                PalaceImage image = item.imageFileName() == null ? null : imageByFile.get(item.imageFileName());
                locus.setImageId(image == null ? null : image.getId());
                int uses = Objects.requireNonNullElse(item.useCount(), 0);
                int errors = Objects.requireNonNullElse(item.errorCount(), 0);
                locus.setUseCount(old == null ? uses : Math.max(uses, old.getUseCount()));
                locus.setErrorCount(old == null ? errors : Math.max(errors, old.getErrorCount()));
                wanted.add(locus);
            }
            loci.saveAll(wanted);
        }

        /** The kept route takes the larger statistics of incoming loci with the same name at the same place. */
        private boolean mergeStats(List<Locus> current, List<SyncLocus> route) {
            boolean changed = false;
            for (int i = 0; i < Math.min(current.size(), route.size()); i++) {
                Locus l = current.get(i);
                SyncLocus item = route.get(i);
                if (!l.getName().equals(item.name())) continue;
                int uses = Math.max(l.getUseCount(), Objects.requireNonNullElse(item.useCount(), 0));
                int errors = Math.max(l.getErrorCount(), Objects.requireNonNullElse(item.errorCount(), 0));
                if (uses != l.getUseCount() || errors != l.getErrorCount()) {
                    l.setUseCount(uses);
                    l.setErrorCount(errors);
                    changed = true;
                }
            }
            return changed;
        }

        private String fileName(Long imageId) {
            if (imageId == null) return null;
            return imageByFile.values().stream().filter(i -> i.getId().equals(imageId)).map(PalaceImage::getFileName)
                    .findFirst().orElse(null);
        }

        Map<String, SectionCount> progress(JsonNode progress) {
            if (progress == null || !progress.isObject()) return new LinkedHashMap<>();
            ObjectNode data = ((ObjectNode) progress).deepCopy();
            Set<Long> cardIds = new HashSet<>();
            JsonNode srs = data.get("srsCards");
            if (srs != null && srs.isArray()) {
                // Knowledge reviews travel keyed by card uuid; the import merge wants the local card id
                ArrayNode mapped = json.createArrayNode();
                for (JsonNode item : srs) {
                    if (item.isObject() && KNOWLEDGE.equals(item.path("moduleType").asString(""))) {
                        KnowledgeCard card = cardByUuid.get(item.path("itemKey").asString(""));
                        ObjectNode copy = ((ObjectNode) item).deepCopy();
                        if (card != null) {
                            copy.put("itemKey", String.valueOf(card.getId()));
                            cardIds.add(card.getId());
                        } else {
                            copy.put("itemKey", "unknown");
                        }
                        mapped.add(copy);
                    } else {
                        mapped.add(item);
                    }
                }
                data.set("srsCards", mapped);
            }
            return importService.mergeProgress(data, cardIds);
        }
    }

    /**
     * Applies the incoming version when it wins (see the class comment); returns whether anything changed. When only
     * the edit time differs, the later one is kept so both sides agree.
     */
    private static boolean lww(LocalDateTime localTime, String localContent, LocalDateTime incomingTime,
                               String incomingContent, Runnable take, java.util.function.Consumer<LocalDateTime> setTime) {
        int byTime = compare(incomingTime, localTime);
        if (localContent.equals(incomingContent)) {
            if (byTime > 0) setTime.accept(incomingTime);
            return false;
        }
        if (byTime <= 0) return false;
        take.run();
        // After the setters, which stamp the edit with the current time
        setTime.accept(incomingTime);
        return true;
    }

    /** The two items become one: both sides keep the smaller uuid. */
    private static <T> void adoptUuid(String local, String incoming, java.util.function.Consumer<String> setUuid,
                                      Map<String, T> byUuid, T item) {
        if (incoming.compareTo(local) < 0) setUuid.accept(incoming);
        byUuid.put(incoming, item);
        byUuid.put(local, item);
    }

    /** Null times count as before any time. */
    static int compare(LocalDateTime a, LocalDateTime b) {
        if (a == null) return b == null ? 0 : -1;
        if (b == null) return 1;
        return a.compareTo(b);
    }

    /** Content in a form compared the same way on both apps: \u0001 between fields, \u0000 for null. */
    static String content(Object... values) {
        return Arrays.stream(values).map(v -> v == null ? "\u0000" : String.valueOf(v)).collect(Collectors.joining("\u0001"));
    }

    private static String palaceContent(String name, String note, List<SyncLocus> route) {
        return content(name, note) + "\u0002" + route.stream().map(l -> content(l.name(), l.note(), l.imageFileName()))
                .collect(Collectors.joining("\u0002"));
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    private static <K, V> Map<K, V> index(List<V> list, Function<V, K> key) {
        return list.stream().collect(Collectors.toMap(key, Function.identity(), (a, b) -> a, HashMap::new));
    }
}
