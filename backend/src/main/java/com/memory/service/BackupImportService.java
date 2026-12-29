package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.common.ModuleType;
import com.memory.dto.BackupDtos.*;
import com.memory.entity.*;
import com.memory.repository.*;
import jakarta.persistence.EntityManager;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.Base64;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Merges a backup file (desktop formatVersion 1 / 2, or a mobile export) into the database without deleting anything.
 * Rules (docs/mobile-app-design.md §4.3, shared with the mobile app's importer): codes take the file's text and the
 * higher weight; review schedules keep the more recently reviewed side; decks / palaces match by uuid, then name;
 * training records and challenges are unions; streak and achievements are recomputed. Importing the same file twice
 * changes nothing the second time. A preview runs the same merge and rolls it back.
 */
@Service
public class BackupImportService {

    static final int KEEP_SNAPSHOTS = 3;
    private static final DateTimeFormatter SNAPSHOT_TIME = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    private static final Set<String> MODULES = Arrays.stream(ModuleType.values()).map(Enum::name).collect(Collectors.toSet());

    private final PaoCodeRepository paoCodes;
    private final ObjectCodeRepository objectCodes;
    private final CardCodeRepository cardCodes;
    private final WordRepository words;
    private final KnowledgeDeckRepository decks;
    private final KnowledgeCardRepository cards;
    private final SrsCardRepository srsCards;
    private final WrongItemRepository wrongItems;
    private final TrainRecordRepository trainRecords;
    private final DailyChallengeRepository challenges;
    private final AchievementRepository achievements;
    private final StreakRecordRepository streaks;
    private final PalaceImageRepository images;
    private final MemoryPalaceRepository palaces;
    private final LocusRepository loci;
    private final HistoryEventRepository historyEvents;
    private final BackupService backupService;
    private final PalaceService palaceService;
    private final AchievementService achievementService;
    private final TransactionTemplate transactions;
    private final TransactionTemplate previewTransactions;
    private final EntityManager entityManager;
    private final JsonMapper writer;
    private final JsonMapper reader;
    private final Path snapshotDir;

    public BackupImportService(PaoCodeRepository paoCodes, ObjectCodeRepository objectCodes, CardCodeRepository cardCodes,
                               WordRepository words, KnowledgeDeckRepository decks, KnowledgeCardRepository cards,
                               SrsCardRepository srsCards, WrongItemRepository wrongItems,
                               TrainRecordRepository trainRecords, DailyChallengeRepository challenges,
                               AchievementRepository achievements, StreakRecordRepository streaks,
                               PalaceImageRepository images, MemoryPalaceRepository palaces, LocusRepository loci,
                               HistoryEventRepository historyEvents, BackupService backupService, PalaceService palaceService,
                               AchievementService achievementService, PlatformTransactionManager transactionManager,
                               EntityManager entityManager, JsonMapper jsonMapper,
                               @Value("${app.data-dir}") String dataDir) {
        this.paoCodes = paoCodes;
        this.objectCodes = objectCodes;
        this.cardCodes = cardCodes;
        this.words = words;
        this.decks = decks;
        this.cards = cards;
        this.srsCards = srsCards;
        this.wrongItems = wrongItems;
        this.trainRecords = trainRecords;
        this.challenges = challenges;
        this.achievements = achievements;
        this.streaks = streaks;
        this.images = images;
        this.palaces = palaces;
        this.loci = loci;
        this.historyEvents = historyEvents;
        this.backupService = backupService;
        this.palaceService = palaceService;
        this.achievementService = achievementService;
        this.transactions = new TransactionTemplate(transactionManager);
        // A preview always rolls back its own transaction, never one the caller might have open
        this.previewTransactions = new TransactionTemplate(transactionManager);
        this.previewTransactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.entityManager = entityManager;
        this.writer = jsonMapper;
        this.reader = jsonMapper.rebuild().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
        this.snapshotDir = Path.of(dataDir, "backups");
    }

    /** What importing the file would change, without changing anything. */
    public ImportReport preview(String body) {
        BackupFile file = parse(body);
        try {
            return previewTransactions.execute(status -> {
                status.setRollbackOnly();
                return merge(file, null, true);
            });
        } finally {
            // Entities touched by the rolled-back merge must not leak into the rest of the request
            entityManager.clear();
        }
    }

    /** Saves a snapshot of the current data, then merges the file. */
    public ImportReport importFile(String body) {
        BackupFile file = parse(body);
        String snapshot = writeSnapshot("before-import-");
        return transactions.execute(status -> merge(file, snapshot, false));
    }

    // ---- file parsing ----

    private record BackupFile(String kind, String source, JsonNode data) {}

    private BackupFile parse(String body) {
        JsonNode root;
        try {
            root = reader.readTree(body);
        } catch (JacksonException e) {
            throw BusinessException.badRequest("文件不是有效的 JSON");
        }
        if (root == null || !root.isObject()) throw BusinessException.badRequest("不是闪电记忆大师的备份文件");
        int version = root.path("formatVersion").asInt(0);
        if (version == 1) return new BackupFile(BackupService.KIND_FULL, "desktop", root);
        if (version > BackupService.FORMAT_VERSION) {
            throw BusinessException.badRequest("备份文件版本过新（formatVersion " + version + "），请先升级程序");
        }
        if (version != 2 || !root.path("data").isObject()) throw BusinessException.badRequest("不是闪电记忆大师的备份文件");
        String kind = root.path("kind").asString("");
        if (!BackupService.KINDS.contains(kind)) {
            throw BusinessException.badRequest("电脑端不支持导入这类文件（" + kind + "），请在对应页面导入");
        }
        return new BackupFile(kind, root.path("source").asString(""), root.path("data"));
    }

    /** The section as a list, or null when the file does not have it. */
    private <T> List<T> section(BackupFile file, String key, Class<T> type) {
        JsonNode node = file.data().get(key);
        if (node == null || node.isNull()) return null;
        if (!node.isArray()) throw BusinessException.badRequest("备份文件中的 " + key + " 格式错误");
        try {
            return reader.convertValue(node, reader.getTypeFactory().constructCollectionType(List.class, type));
        } catch (JacksonException | IllegalArgumentException e) {
            throw BusinessException.badRequest("备份文件中的 " + key + " 格式错误");
        }
    }

    private <T> T object(BackupFile file, String key, Class<T> type) {
        JsonNode node = file.data().get(key);
        if (node == null || node.isNull()) return null;
        try {
            return reader.convertValue(node, type);
        } catch (JacksonException | IllegalArgumentException e) {
            throw BusinessException.badRequest("备份文件中的 " + key + " 格式错误");
        }
    }

    // ---- merge ----

    /** Mutable counter behind a {@link SectionCount}. */
    private static final class Count {
        int added, updated, unchanged, skipped;

        void changed(boolean changed) {
            if (changed) updated++;
            else unchanged++;
        }

        SectionCount done() {
            return new SectionCount(added, updated, unchanged, skipped);
        }
    }

    /**
     * Merges the training progress a sync carries (srsCards, wrongItems, trainRecords, dailyChallenges, achievements,
     * streak, words, historyEventFlags) with the same rules as an import, inside the caller's transaction. Knowledge
     * reviews are keyed by local card id.
     */
    public Map<String, SectionCount> mergeProgress(JsonNode data, Set<Long> localCardIds) {
        Map<Long, Long> cardIds = new HashMap<>();
        localCardIds.forEach(id -> cardIds.put(id, id));
        return merge(new BackupFile("sync", "", data), null, false, cardIds).sections();
    }

    /** Saves the current data to the data directory before a sync changes it; returns the file name. */
    public String snapshotBeforeSync() {
        return writeSnapshot("before-sync-");
    }

    private ImportReport merge(BackupFile file, String snapshot, boolean dryRun) {
        return merge(file, snapshot, dryRun, new HashMap<>());
    }

    private ImportReport merge(BackupFile file, String snapshot, boolean dryRun, Map<Long, Long> cardIds) {
        Map<String, SectionCount> report = new LinkedHashMap<>();
        run(report, "paoCodes", section(file, "paoCodes", PaoItem.class), this::mergePao);
        run(report, "objectCodes", section(file, "objectCodes", ObjectItem.class), this::mergeObjects);
        run(report, "cardCodes", section(file, "cardCodes", CardCodeItem.class), this::mergeCardCodes);
        run(report, "words", section(file, "words", WordItem.class), this::mergeWords);

        Map<Long, Long> deckIds = new HashMap<>();
        run(report, "knowledgeDecks", section(file, "knowledgeDecks", DeckItem.class), (items, c) -> mergeDecks(items, c, deckIds));
        run(report, "knowledgeCards", section(file, "knowledgeCards", KnowledgeCardItem.class),
                (items, c) -> mergeKnowledgeCards(items, c, deckIds, cardIds));
        run(report, "srsCards", section(file, "srsCards", SrsItem.class), (items, c) -> mergeSrs(items, c, cardIds));
        run(report, "wrongItems", section(file, "wrongItems", WrongItemEntry.class), this::mergeWrongItems);
        List<RecordItem> records = section(file, "trainRecords", RecordItem.class);
        run(report, "trainRecords", records, this::mergeRecords);
        run(report, "dailyChallenges", section(file, "dailyChallenges", ChallengeItem.class), this::mergeChallenges);
        run(report, "achievements", section(file, "achievements", AchievementItem.class), this::mergeAchievements);
        StreakItem streak = object(file, "streak", StreakItem.class);
        if (records != null || streak != null) {
            Count count = new Count();
            count.changed(mergeStreak(streak));
            report.put("streak", count.done());
        }

        Map<Long, Long> imageIds = new HashMap<>();
        run(report, "palaceImages", section(file, "palaceImages", ImageItem.class), (items, c) -> mapImages(items, c, imageIds, dryRun));
        List<LocusEntry> fileLoci = Objects.requireNonNullElse(section(file, "palaceLoci", LocusEntry.class), List.of());
        run(report, "memoryPalaces", section(file, "memoryPalaces", PalaceItem.class),
                (items, c) -> mergePalaces(items, c, fileLoci, imageIds));
        run(report, "historyEvents", section(file, "historyEvents", EventItem.class), this::mergeHistoryEvents);
        run(report, "historyEventFlags", section(file, "historyEventFlags", EventFlag.class), this::mergeHistoryFlags);

        if (report.containsKey("trainRecords") || report.containsKey("achievements")) achievementService.refresh();
        return new ImportReport(file.kind(), file.source(), report, snapshot);
    }

    private interface SectionMerge<T> {
        void merge(List<T> items, Count count);
    }

    private static <T> void run(Map<String, SectionCount> report, String key, List<T> items, SectionMerge<T> merge) {
        if (items == null) return;
        Count count = new Count();
        merge.merge(items, count);
        report.put(key, count.done());
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    private static <K, V> Map<K, V> index(List<V> list, Function<V, K> key) {
        return list.stream().collect(Collectors.toMap(key, Function.identity(), (a, b) -> a, HashMap::new));
    }

    /** Sets the value when it differs; returns whether it did. */
    private static <T> boolean set(T current, T value, java.util.function.Consumer<T> setter) {
        if (Objects.equals(current, value)) return false;
        setter.accept(value);
        return true;
    }

    private static <T extends Comparable<? super T>> T max(T a, T b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.compareTo(b) >= 0 ? a : b;
    }

    private static <T extends Comparable<? super T>> T min(T a, T b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.compareTo(b) <= 0 ? a : b;
    }

    private void mergePao(List<PaoItem> items, Count count) {
        Map<String, PaoCode> existing = index(paoCodes.findAll(), PaoCode::getNumberString);
        for (PaoItem item : items) {
            if (blank(item.numberString()) || blank(item.person()) || blank(item.action()) || blank(item.object())) {
                count.skipped++;
                continue;
            }
            PaoCode code = existing.get(item.numberString());
            if (code == null) {
                code = new PaoCode();
                code.setNumberString(item.numberString());
                code.setPerson(item.person());
                code.setAction(item.action());
                code.setObject(item.object());
                code.setUpdatedTime(item.updatedTime());
                existing.put(item.numberString(), paoCodes.save(code));
                count.added++;
                continue;
            }
            PaoCode c = code;
            count.changed(set(c.getPerson(), item.person(), c::setPerson)
                    | set(c.getAction(), item.action(), c::setAction)
                    | set(c.getObject(), item.object(), c::setObject));
        }
    }

    private void mergeObjects(List<ObjectItem> items, Count count) {
        Map<String, ObjectCode> existing = index(objectCodes.findAll(), ObjectCode::getNumberString);
        for (ObjectItem item : items) {
            if (blank(item.numberString()) || blank(item.objectName())) {
                count.skipped++;
                continue;
            }
            int weight = Objects.requireNonNullElse(item.weight(), 1);
            ObjectCode code = existing.get(item.numberString());
            if (code == null) {
                code = new ObjectCode();
                code.setNumberString(item.numberString());
                code.setObjectName(item.objectName());
                code.setHint(item.hint());
                code.setWeight(weight);
                code.setUpdatedTime(item.updatedTime());
                existing.put(item.numberString(), objectCodes.save(code));
                count.added++;
                continue;
            }
            ObjectCode c = code;
            count.changed(set(c.getObjectName(), item.objectName(), c::setObjectName)
                    | set(c.getHint(), item.hint(), c::setHint)
                    | set(c.getWeight(), Math.max(c.getWeight(), weight), c::setWeight));
        }
    }

    private void mergeCardCodes(List<CardCodeItem> items, Count count) {
        Map<String, CardCode> existing = index(cardCodes.findAll(), CardCode::getCardKey);
        for (CardCodeItem item : items) {
            if (blank(item.cardKey()) || blank(item.imageName())) {
                count.skipped++;
                continue;
            }
            int weight = Objects.requireNonNullElse(item.weight(), 1);
            CardCode code = existing.get(item.cardKey());
            if (code == null) {
                code = new CardCode();
                code.setCardKey(item.cardKey());
                code.setImageName(item.imageName());
                code.setHint(item.hint());
                code.setWeight(weight);
                code.setUpdatedTime(item.updatedTime());
                existing.put(item.cardKey(), cardCodes.save(code));
                count.added++;
                continue;
            }
            CardCode c = code;
            count.changed(set(c.getImageName(), item.imageName(), c::setImageName)
                    | set(c.getHint(), item.hint(), c::setHint)
                    | set(c.getWeight(), Math.max(c.getWeight(), weight), c::setWeight));
        }
    }

    private static Word.Category category(String name) {
        if (name == null) return null;
        try {
            return Word.Category.valueOf(name);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private void mergeWords(List<WordItem> items, Count count) {
        Map<String, Word> existing = index(words.findAll(), Word::getWord);
        for (WordItem item : items) {
            if (blank(item.word())) {
                count.skipped++;
                continue;
            }
            Word word = existing.get(item.word());
            Word.Category category = category(item.category());
            if (word == null) {
                word = new Word();
                word.setWord(item.word());
                word.setCategory(category);
                existing.put(item.word(), words.save(word));
                count.added++;
            } else {
                Word w = word;
                count.changed(w.getCategory() == null && category != null && set(null, category, w::setCategory));
            }
        }
    }

    private void mergeDecks(List<DeckItem> items, Count count, Map<Long, Long> deckIds) {
        List<KnowledgeDeck> local = decks.findAll();
        Map<String, KnowledgeDeck> byUuid = index(local.stream().filter(d -> d.getUuid() != null).toList(), KnowledgeDeck::getUuid);
        Map<String, KnowledgeDeck> byName = index(local, KnowledgeDeck::getName);
        for (DeckItem item : items) {
            if (blank(item.name())) {
                count.skipped++;
                continue;
            }
            KnowledgeDeck deck = item.uuid() != null ? byUuid.get(item.uuid()) : null;
            if (deck == null) deck = byName.get(item.name());
            if (deck == null) {
                deck = new KnowledgeDeck();
                deck.setUuid(item.uuid());
                deck.setName(item.name());
                deck.setDescription(item.description());
                deck.setTopic(item.topic());
                if (item.createdTime() != null) deck.setCreatedTime(item.createdTime());
                deck.setUpdatedTime(item.updatedTime());
                deck = decks.save(deck);
                byUuid.put(deck.getUuid(), deck);
                byName.put(deck.getName(), deck);
                count.added++;
            } else {
                KnowledgeDeck d = deck;
                count.changed(set(d.getName(), item.name(), d::setName)
                        | set(d.getDescription(), item.description(), d::setDescription)
                        | set(d.getTopic(), item.topic(), d::setTopic));
            }
            if (item.id() != null) deckIds.put(item.id(), deck.getId());
        }
    }

    private void mergeKnowledgeCards(List<KnowledgeCardItem> items, Count count, Map<Long, Long> deckIds,
                                     Map<Long, Long> cardIds) {
        Map<Long, Map<String, KnowledgeCard>> byDeck = new HashMap<>();
        Map<String, KnowledgeCard> byUuid = index(cards.findAll().stream().filter(c -> c.getUuid() != null).toList(),
                KnowledgeCard::getUuid);
        for (KnowledgeCardItem item : items) {
            Long deckId = item.deckId() == null ? null : deckIds.get(item.deckId());
            if (deckId == null || blank(item.question()) || item.answer() == null) {
                count.skipped++;
                continue;
            }
            Map<String, KnowledgeCard> deckCards = byDeck.computeIfAbsent(deckId,
                    id -> index(cards.findByDeckIdOrderByIdAsc(id), KnowledgeCard::getQuestion));
            KnowledgeCard byId = item.uuid() != null ? byUuid.get(item.uuid()) : null;
            KnowledgeCard card = byId != null ? byId : deckCards.get(item.question());
            boolean suspended = Boolean.TRUE.equals(item.suspended());
            if (card == null) {
                card = new KnowledgeCard();
                card.setUuid(item.uuid());
                card.setDeckId(deckId);
                card.setQuestion(item.question());
                card.setAnswer(item.answer());
                card.setNote(item.note());
                card.setSuspended(suspended);
                if (item.createdTime() != null) card.setCreatedTime(item.createdTime());
                card.setUpdatedTime(item.updatedTime());
                card = cards.save(card);
                deckCards.put(card.getQuestion(), card);
                byUuid.put(card.getUuid(), card);
                count.added++;
            } else {
                KnowledgeCard c = card;
                // Matched by uuid, the card takes the file's question and deck too (it was edited or moved)
                boolean moved = byId != null && (set(c.getQuestion(), item.question(), c::setQuestion)
                        | set(c.getDeckId(), deckId, c::setDeckId));
                if (moved) deckCards.put(c.getQuestion(), c);
                count.changed(moved | set(c.getAnswer(), item.answer(), c::setAnswer)
                        | set(c.getNote(), item.note(), c::setNote)
                        | set(c.getSuspended(), suspended, c::setSuspended));
            }
            if (item.id() != null) cardIds.put(item.id(), card.getId());
        }
    }

    private void mergeSrs(List<SrsItem> items, Count count, Map<Long, Long> cardIds) {
        Map<String, SrsCard> existing = index(srsCards.findAll(), c -> c.getModuleType() + "|" + c.getItemKey());
        for (SrsItem item : items) {
            String key = item.itemKey();
            if (item.moduleType() == null || key == null || item.dueDate() == null) {
                count.skipped++;
                continue;
            }
            if (ModuleType.KNOWLEDGE.name().equals(item.moduleType())) {
                // Knowledge reviews are keyed by card id, which only means something inside the file
                Long local = parseId(key) == null ? null : cardIds.get(parseId(key));
                if (local == null) {
                    count.skipped++;
                    continue;
                }
                key = String.valueOf(local);
            }
            SrsCard card = existing.get(item.moduleType() + "|" + key);
            if (card == null) {
                card = new SrsCard();
                card.setModuleType(item.moduleType());
                card.setItemKey(key);
                card.setEaseFactor(Objects.requireNonNullElse(item.easeFactor(), 2.5));
                card.setIntervalDays(Objects.requireNonNullElse(item.intervalDays(), 0));
                card.setRepetitions(Objects.requireNonNullElse(item.repetitions(), 0));
                card.setDueDate(item.dueDate());
                card.setLastReviewed(item.lastReviewed());
                card.setCreatedTime(item.createdTime());
                card.setKnownBefore(Boolean.TRUE.equals(item.knownBefore()));
                existing.put(item.moduleType() + "|" + key, srsCards.save(card));
                count.added++;
                continue;
            }
            SrsCard c = card;
            boolean changed = false;
            if (item.lastReviewed() != null && (c.getLastReviewed() == null || item.lastReviewed().isAfter(c.getLastReviewed()))) {
                c.setEaseFactor(Objects.requireNonNullElse(item.easeFactor(), c.getEaseFactor()));
                c.setIntervalDays(Objects.requireNonNullElse(item.intervalDays(), c.getIntervalDays()));
                c.setRepetitions(Objects.requireNonNullElse(item.repetitions(), c.getRepetitions()));
                c.setDueDate(item.dueDate());
                c.setLastReviewed(item.lastReviewed());
                if (item.knownBefore() != null) c.setKnownBefore(item.knownBefore());
                changed = true;
            }
            changed |= set(c.getCreatedTime(), min(c.getCreatedTime(), item.createdTime()), c::setCreatedTime);
            count.changed(changed);
        }
    }

    private static Long parseId(String key) {
        try {
            return Long.valueOf(key);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private void mergeWrongItems(List<WrongItemEntry> items, Count count) {
        Map<String, WrongItem> existing = index(wrongItems.findAll(), w -> w.getModuleType() + "|" + w.getItemContent());
        for (WrongItemEntry item : items) {
            if (item.moduleType() == null || blank(item.itemContent())) {
                count.skipped++;
                continue;
            }
            int errors = Objects.requireNonNullElse(item.errorCount(), 1);
            WrongItem wrong = existing.get(item.moduleType() + "|" + item.itemContent());
            if (wrong == null) {
                wrong = new WrongItem();
                wrong.setModuleType(item.moduleType());
                wrong.setItemContent(item.itemContent());
                wrong.setErrorCount(errors);
                wrong.setLastFailedTime(item.lastFailedTime());
                existing.put(item.moduleType() + "|" + item.itemContent(), wrongItems.save(wrong));
                count.added++;
                continue;
            }
            WrongItem w = wrong;
            count.changed(set(w.getErrorCount(), Math.max(Objects.requireNonNullElse(w.getErrorCount(), 0), errors), w::setErrorCount)
                    | set(w.getLastFailedTime(), max(w.getLastFailedTime(), item.lastFailedTime()), w::setLastFailedTime));
        }
    }

    private static String recordKey(String module, LocalDateTime created, Integer duration, Integer total) {
        return module + "|" + created + "|" + duration + "|" + total;
    }

    private void mergeRecords(List<RecordItem> items, Count count) {
        Set<String> existing = trainRecords.findAll().stream()
                .map(r -> recordKey(r.getModuleType(), r.getCreatedTime(), r.getDurationSeconds(), r.getTotalItems()))
                .collect(Collectors.toCollection(HashSet::new));
        for (RecordItem item : items) {
            if (!MODULES.contains(item.moduleType()) || item.createdTime() == null || item.durationSeconds() == null
                    || item.accuracyRate() == null || item.totalItems() == null) {
                count.skipped++;
                continue;
            }
            if (!existing.add(recordKey(item.moduleType(), item.createdTime(), item.durationSeconds(), item.totalItems()))) {
                count.unchanged++;
                continue;
            }
            TrainRecord record = new TrainRecord();
            record.setModuleType(item.moduleType());
            record.setDurationSeconds(item.durationSeconds());
            record.setAccuracyRate(Math.max(0, Math.min(1, item.accuracyRate())));
            record.setAvgResponseMs(item.avgResponseMs());
            record.setTotalItems(item.totalItems());
            record.setMode(item.mode() != null ? item.mode() : "PRACTICE");
            record.setScore(item.score());
            record.setCreatedTime(item.createdTime());
            trainRecords.save(record);
            count.added++;
        }
    }

    private void mergeChallenges(List<ChallengeItem> items, Count count) {
        for (ChallengeItem item : items) {
            if (item.challengeDate() == null || item.moduleType() == null) {
                count.skipped++;
                continue;
            }
            Optional<DailyChallenge> found = challenges.findByChallengeDate(item.challengeDate());
            if (found.isEmpty()) {
                DailyChallenge challenge = new DailyChallenge();
                challenge.setChallengeDate(item.challengeDate());
                challenge.setModuleType(item.moduleType());
                challenge.setSeed(Objects.requireNonNullElse(item.seed(), item.challengeDate().toEpochDay()));
                challenge.setBestAccuracy(item.bestAccuracy());
                challenge.setBestTimeSeconds(item.bestTimeSeconds());
                challenge.setAttempts(Objects.requireNonNullElse(item.attempts(), 0));
                challenges.save(challenge);
                count.added++;
                continue;
            }
            DailyChallenge c = found.get();
            count.changed(set(c.getAttempts(), Math.max(Objects.requireNonNullElse(c.getAttempts(), 0),
                    Objects.requireNonNullElse(item.attempts(), 0)), c::setAttempts)
                    | set(c.getBestAccuracy(), max(c.getBestAccuracy(), item.bestAccuracy()), c::setBestAccuracy)
                    | set(c.getBestTimeSeconds(), min(c.getBestTimeSeconds(), item.bestTimeSeconds()), c::setBestTimeSeconds));
        }
    }

    private void mergeAchievements(List<AchievementItem> items, Count count) {
        for (AchievementItem item : items) {
            if (blank(item.achievementKey())) {
                count.skipped++;
                continue;
            }
            Optional<Achievement> found = achievements.findByAchievementKey(item.achievementKey());
            if (found.isEmpty()) {
                Achievement achievement = new Achievement();
                achievement.setAchievementKey(item.achievementKey());
                achievement.setProgress(Objects.requireNonNullElse(item.progress(), 0));
                achievement.setTarget(item.target());
                achievement.setUnlockedTime(item.unlockedTime());
                achievements.save(achievement);
                count.added++;
                continue;
            }
            Achievement a = found.get();
            count.changed(set(a.getProgress(), Math.max(Objects.requireNonNullElse(a.getProgress(), 0),
                    Objects.requireNonNullElse(item.progress(), 0)), a::setProgress)
                    | set(a.getUnlockedTime(), min(a.getUnlockedTime(), item.unlockedTime()), a::setUnlockedTime)
                    | (a.getTarget() == null && set(null, item.target(), a::setTarget)));
        }
    }

    /**
     * Recomputes the streak from the (merged) training days, keeping the longer of the stored and imported values
     * where the records cannot tell (e.g. days trained on a device whose records were not exported).
     */
    private boolean mergeStreak(StreakItem imported) {
        StreakRecord streak = streaks.findFirstByOrderByIdAsc().orElseGet(() -> {
            StreakRecord s = new StreakRecord();
            s.setCurrentStreak(0);
            s.setLongestStreak(0);
            return s;
        });
        TreeSet<LocalDate> days = trainRecords.findAll().stream()
                .map(TrainRecord::getCreatedTime).filter(Objects::nonNull).map(LocalDateTime::toLocalDate)
                .collect(Collectors.toCollection(TreeSet::new));
        int longest = 0;
        int run = 0;
        LocalDate previous = null;
        for (LocalDate day : days) {
            run = previous != null && day.equals(previous.plusDays(1)) ? run + 1 : 1;
            longest = Math.max(longest, run);
            previous = day;
        }
        LocalDate importedLast = imported == null ? null : imported.lastTrainDate();
        LocalDate last = max(max(streak.getLastTrainDate(), importedLast), previous);
        int current = previous != null && previous.equals(last) ? run : 0;
        if (last != null && last.equals(streak.getLastTrainDate())) current = Math.max(current, streak.getCurrentStreak());
        if (last != null && last.equals(importedLast)) {
            current = Math.max(current, Objects.requireNonNullElse(imported.currentStreak(), 0));
        }
        int importedLongest = imported == null ? 0 : Objects.requireNonNullElse(imported.longestStreak(), 0);
        longest = Stream.of(longest, current, streak.getLongestStreak(), importedLongest).max(Integer::compare).orElse(0);

        StreakRecord s = streak;
        boolean changed = set(s.getLastTrainDate(), last, s::setLastTrainDate)
                | set(s.getCurrentStreak(), current, s::setCurrentStreak)
                | set(s.getLongestStreak(), longest, s::setLongestStreak);
        if (changed && last != null) streaks.save(s);
        return changed && last != null;
    }

    /**
     * Pictures match by file name. A picture missing here is stored when the file carries it (palace packages have
     * `data`, a base64 data URL); otherwise loci keep a picture only when this machine has the same file.
     * A preview (dryRun) records the picture without writing the file, as its transaction is rolled back.
     */
    private void mapImages(List<ImageItem> items, Count count, Map<Long, Long> imageIds, boolean dryRun) {
        Map<String, PalaceImage> byFile = index(images.findAll(), PalaceImage::getFileName);
        for (ImageItem item : items) {
            PalaceImage local = item.fileName() == null ? null : byFile.get(item.fileName());
            if (local != null && item.id() != null) {
                imageIds.put(item.id(), local.getId());
                count.unchanged++;
                continue;
            }
            byte[] bytes = local == null && item.id() != null ? decodeDataUrl(item.data()) : null;
            if (bytes == null) {
                count.skipped++;
                continue;
            }
            try {
                PalaceImage stored = palaceService.storeImported(item.fileName(), item.title(), item.originalName(),
                        item.createdTime(), bytes, dryRun);
                byFile.put(stored.getFileName(), stored);
                imageIds.put(item.id(), stored.getId());
                count.added++;
            } catch (IOException e) {
                throw new UncheckedIOException("Could not store an imported picture", e);
            }
        }
    }

    static byte[] decodeDataUrl(String dataUrl) {
        if (dataUrl == null || !dataUrl.startsWith("data:image/") || !dataUrl.contains(";base64,")) return null;
        try {
            return Base64.getDecoder().decode(dataUrl.substring(dataUrl.indexOf(',') + 1));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private void mergePalaces(List<PalaceItem> items, Count count, List<LocusEntry> fileLoci, Map<Long, Long> imageIds) {
        Map<Long, List<LocusEntry>> lociByPalace = fileLoci.stream().filter(l -> l.palaceId() != null && !blank(l.name()))
                .sorted(Comparator.comparing(l -> Objects.requireNonNullElse(l.position(), 0)))
                .collect(Collectors.groupingBy(LocusEntry::palaceId));
        List<MemoryPalace> local = palaces.findAll();
        Map<String, MemoryPalace> byUuid = index(local.stream().filter(p -> p.getUuid() != null).toList(), MemoryPalace::getUuid);
        Map<String, MemoryPalace> byName = index(local, MemoryPalace::getName);
        for (PalaceItem item : items) {
            if (blank(item.name())) {
                count.skipped++;
                continue;
            }
            MemoryPalace palace = item.uuid() != null ? byUuid.get(item.uuid()) : null;
            if (palace == null) palace = byName.get(item.name());
            boolean added = palace == null;
            boolean changed = false;
            if (added) {
                palace = new MemoryPalace();
                palace.setUuid(item.uuid());
                palace.setName(item.name());
                palace.setNote(item.note());
                if (item.createdTime() != null) palace.setCreatedTime(item.createdTime());
                palace.setUpdatedTime(item.updatedTime());
                palace = palaces.save(palace);
                byUuid.put(palace.getUuid(), palace);
                byName.put(palace.getName(), palace);
            } else {
                MemoryPalace p = palace;
                changed = set(p.getName(), item.name(), p::setName) | set(p.getNote(), item.note(), p::setNote);
            }
            List<LocusEntry> route = item.id() == null ? List.of() : lociByPalace.getOrDefault(item.id(), List.of());
            changed |= replaceRoute(palace, route, imageIds, !added);
            if (added) count.added++;
            else count.changed(changed);
        }
    }

    /**
     * The palace takes the file's route (with its statistics); returns whether anything differed. A different route
     * (not just different statistics) counts as an edit of an existing palace when {@code stampEdit} is set.
     */
    private boolean replaceRoute(MemoryPalace palace, List<LocusEntry> route, Map<Long, Long> imageIds, boolean stampEdit) {
        Long palaceId = palace.getId();
        List<Locus> current = loci.findByPalaceIdOrderByPositionAsc(palaceId);
        List<Locus> wanted = new ArrayList<>();
        for (int i = 0; i < route.size(); i++) {
            LocusEntry entry = route.get(i);
            Locus locus = new Locus();
            locus.setPalaceId(palaceId);
            locus.setPosition(i);
            locus.setName(entry.name());
            locus.setNote(entry.note());
            locus.setImageId(entry.imageId() == null ? null : imageIds.get(entry.imageId()));
            locus.setUseCount(Objects.requireNonNullElse(entry.useCount(), 0));
            locus.setErrorCount(Objects.requireNonNullElse(entry.errorCount(), 0));
            wanted.add(locus);
        }
        boolean sameRoute = current.size() == wanted.size();
        boolean same = sameRoute;
        for (int i = 0; sameRoute && i < wanted.size(); i++) {
            Locus a = current.get(i);
            Locus b = wanted.get(i);
            sameRoute = Objects.equals(a.getName(), b.getName()) && Objects.equals(a.getNote(), b.getNote())
                    && Objects.equals(a.getImageId(), b.getImageId());
            same &= sameRoute && a.getUseCount() == b.getUseCount() && a.getErrorCount() == b.getErrorCount();
        }
        if (same) return false;
        if (!sameRoute && stampEdit) palace.touch();
        loci.deleteAll(current);
        loci.flush();
        loci.saveAll(wanted);
        return true;
    }

    private static HistoryEvent.Status status(String name) {
        try {
            return name == null ? HistoryEvent.Status.ACTIVE : HistoryEvent.Status.valueOf(name);
        } catch (IllegalArgumentException e) {
            return HistoryEvent.Status.ACTIVE;
        }
    }

    private void mergeHistoryEvents(List<EventItem> items, Count count) {
        Map<String, HistoryEvent> existing = index(historyEvents.findAll(), HistoryEvent::getWikidataId);
        List<HistoryEvent> created = new ArrayList<>();
        for (EventItem item : items) {
            if (blank(item.wikidataId()) || blank(item.title()) || item.year() == null) {
                count.skipped++;
                continue;
            }
            HistoryEvent event = existing.get(item.wikidataId());
            Set<String> topics = topicSet(item.topics());
            if (event == null) {
                event = new HistoryEvent();
                event.setWikidataId(item.wikidataId());
                event.setTitle(item.title());
                event.setDescription(item.description());
                event.setYear(item.year());
                event.setMonth(item.month());
                event.setDay(item.day());
                event.setImportance(Objects.requireNonNullElse(item.importance(), 0));
                event.setCategory(Objects.requireNonNullElse(item.category(), "其他"));
                event.setTopicSet(topics);
                event.setSource(Objects.requireNonNullElse(item.source(), "IMPORT"));
                event.setParentWikidataId(item.parentWikidataId());
                event.setStatus(status(item.status()));
                existing.put(item.wikidataId(), event);
                created.add(event);
                count.added++;
                continue;
            }
            HistoryEvent e = event;
            Set<String> mergedTopics = new TreeSet<>(e.getTopicSet());
            mergedTopics.addAll(topics);
            boolean changed = set(e.getTitle(), item.title(), e::setTitle)
                    | set(e.getDescription(), item.description(), e::setDescription)
                    | set(e.getYear(), item.year(), e::setYear)
                    | set(e.getMonth(), item.month(), e::setMonth)
                    | set(e.getDay(), item.day(), e::setDay)
                    | (item.importance() != null && set(e.getImportance(), item.importance(), e::setImportance))
                    | (item.category() != null && set(e.getCategory(), item.category(), e::setCategory))
                    | set(e.getTopicSet(), mergedTopics, e::setTopicSet)
                    | set(e.getParentWikidataId(), item.parentWikidataId(), e::setParentWikidataId)
                    // A local "unimportant / wrong" flag wins; otherwise the file's flag is taken over
                    | (e.getStatus() == HistoryEvent.Status.ACTIVE && set(e.getStatus(), status(item.status()), e::setStatus));
            count.changed(changed);
        }
        historyEvents.saveAll(created);
    }

    private static Set<String> topicSet(String topics) {
        if (topics == null || topics.isBlank()) return new TreeSet<>();
        return Arrays.stream(topics.split(",")).map(String::trim).filter(t -> !t.isEmpty())
                .collect(Collectors.toCollection(TreeSet::new));
    }

    private void mergeHistoryFlags(List<EventFlag> items, Count count) {
        Map<String, HistoryEvent> existing = index(
                historyEvents.findByWikidataIdIn(items.stream().map(EventFlag::wikidataId).filter(Objects::nonNull).toList()),
                HistoryEvent::getWikidataId);
        for (EventFlag item : items) {
            HistoryEvent event = item.wikidataId() == null ? null : existing.get(item.wikidataId());
            if (event == null) {
                count.skipped++;
                continue;
            }
            count.changed(event.getStatus() == HistoryEvent.Status.ACTIVE
                    && set(event.getStatus(), status(item.status()), event::setStatus));
        }
    }

    // ---- snapshots ----

    private String writeSnapshot(String prefix) {
        try {
            Files.createDirectories(snapshotDir);
            Path file = snapshotDir.resolve(prefix + LocalDateTime.now().format(SNAPSHOT_TIME) + ".json");
            Files.writeString(file, writer.writeValueAsString(backupService.export()));
            try (Stream<Path> old = Files.list(snapshotDir)) {
                List<Path> snapshots = old.filter(p -> p.getFileName().toString().startsWith(prefix))
                        .sorted(Comparator.reverseOrder()).toList();
                for (Path stale : snapshots.subList(Math.min(KEEP_SNAPSHOTS, snapshots.size()), snapshots.size())) {
                    Files.deleteIfExists(stale);
                }
            }
            return file.toAbsolutePath().toString();
        } catch (IOException e) {
            throw new UncheckedIOException("Could not save the pre-import snapshot", e);
        }
    }
}
