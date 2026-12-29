package com.memory.service;

import com.memory.entity.HistoryEvent;
import com.memory.entity.Locus;
import com.memory.entity.PalaceImage;
import com.memory.repository.*;
import com.memory.service.history.HistoryTopics;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.info.BuildProperties;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Builds JSON-serialisable snapshots of the user data (uploaded image files themselves are not included).
 * Format 2 (docs/mobile-app-design.md ?4.2) wraps the sections in an envelope shared with the mobile app:
 * {formatVersion, kind, exportedAt, source, appVersion, data}. Format 1 put the sections at the top level.
 */
@Service
public class BackupService {

    public static final int FORMAT_VERSION = 2;
    public static final String KIND_FULL = "full-backup";
    public static final String KIND_HISTORY_BANK = "history-bank";
    /** Memory palaces with their loci and the pictures they use (image data included as base64 data URLs). */
    public static final String KIND_PALACES = "palace-pack";
    public static final java.util.Set<String> KINDS = java.util.Set.of(KIND_FULL, KIND_HISTORY_BANK, KIND_PALACES);

    private final TrainRecordRepository trainRecords;
    private final WrongItemRepository wrongItems;
    private final ObjectCodeRepository objectCodes;
    private final PaoCodeRepository paoCodes;
    private final WordRepository words;
    private final SrsCardRepository srsCards;
    private final AchievementRepository achievements;
    private final StreakRecordRepository streaks;
    private final DailyChallengeRepository dailyChallenges;
    private final PalaceImageRepository palaceImages;
    private final HistoryEventRepository historyEvents;
    private final CardCodeRepository cardCodes;
    private final MemoryPalaceRepository memoryPalaces;
    private final LocusRepository loci;
    private final KnowledgeDeckRepository knowledgeDecks;
    private final KnowledgeCardRepository knowledgeCards;
    private final PalaceService palaceService;
    private final String appVersion;

    public BackupService(TrainRecordRepository trainRecords, WrongItemRepository wrongItems,
                         ObjectCodeRepository objectCodes, PaoCodeRepository paoCodes, WordRepository words,
                         SrsCardRepository srsCards, AchievementRepository achievements,
                         StreakRecordRepository streaks, DailyChallengeRepository dailyChallenges,
                         PalaceImageRepository palaceImages, HistoryEventRepository historyEvents,
                         CardCodeRepository cardCodes, MemoryPalaceRepository memoryPalaces, LocusRepository loci,
                         KnowledgeDeckRepository knowledgeDecks, KnowledgeCardRepository knowledgeCards,
                         PalaceService palaceService, ObjectProvider<BuildProperties> buildProperties) {
        this.trainRecords = trainRecords;
        this.wrongItems = wrongItems;
        this.objectCodes = objectCodes;
        this.paoCodes = paoCodes;
        this.words = words;
        this.srsCards = srsCards;
        this.achievements = achievements;
        this.streaks = streaks;
        this.dailyChallenges = dailyChallenges;
        this.palaceImages = palaceImages;
        this.historyEvents = historyEvents;
        this.cardCodes = cardCodes;
        this.memoryPalaces = memoryPalaces;
        this.loci = loci;
        this.knowledgeDecks = knowledgeDecks;
        this.knowledgeCards = knowledgeCards;
        this.palaceService = palaceService;
        BuildProperties build = buildProperties.getIfAvailable();
        this.appVersion = build != null ? build.getVersion() : "dev";
    }

    /** All user data plus the history bank, so one file moves everything to the phone. */
    @Transactional(readOnly = true)
    public Map<String, Object> export() {
        Map<String, Object> data = userSections();
        data.put("historyEvents", historyEvents.findAll());
        data.put("historyTopics", historyTopics());
        return envelope(KIND_FULL, data);
    }

    /** formatVersion 1: sections at the top level, only the user's flags of the history bank. */
    @Transactional(readOnly = true)
    public Map<String, Object> exportLegacy() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("formatVersion", 1);
        data.put("exportedAt", LocalDateTime.now());
        data.putAll(userSections());
        // The bank itself can be re-synced; only the user's flags on it are personal data
        data.put("historyEventFlags", historyEvents.findByStatusNot(HistoryEvent.Status.ACTIVE).stream()
                .map(e -> Map.of("wikidataId", e.getWikidataId(), "title", e.getTitle(), "status", e.getStatus().name(),
                        "topics", e.getTopicSet()))
                .toList());
        return data;
    }

    /** Only the history question bank (with the user's flags), for phones that cannot sync it themselves. */
    @Transactional(readOnly = true)
    public Map<String, Object> exportHistoryBank() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("historyEvents", historyEvents.findAll());
        data.put("historyTopics", historyTopics());
        return envelope(KIND_HISTORY_BANK, data);
    }

    /** Memory palaces, their loci and the pictures the loci use, each picture with its data as a base64 data URL. */
    @Transactional(readOnly = true)
    public Map<String, Object> exportPalacePack() throws java.io.IOException {
        List<Locus> allLoci = loci.findAllByOrderByPalaceIdAscPositionAsc();
        java.util.Set<Long> used = allLoci.stream().map(Locus::getImageId).filter(java.util.Objects::nonNull)
                .collect(java.util.stream.Collectors.toSet());
        List<Map<String, Object>> pictures = new ArrayList<>();
        for (PalaceImage image : palaceImages.findAllByOrderByCreatedTimeAsc()) {
            if (!used.contains(image.getId())) continue;
            byte[] bytes = palaceService.readBytes(image);
            if (bytes == null) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", image.getId());
            item.put("title", image.getTitle());
            item.put("fileName", image.getFileName());
            item.put("originalName", image.getOriginalName());
            item.put("contentType", image.getContentType());
            item.put("fileSize", image.getFileSize());
            item.put("createdTime", image.getCreatedTime());
            item.put("data", "data:" + (image.getContentType() != null ? image.getContentType() : "image/jpeg")
                    + ";base64," + Base64.getEncoder().encodeToString(bytes));
            pictures.add(item);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("palaceImages", pictures);
        data.put("memoryPalaces", memoryPalaces.findAllByOrderByCreatedTimeAscIdAsc());
        data.put("palaceLoci", allLoci);
        return envelope(KIND_PALACES, data);
    }

    private Map<String, Object> envelope(String kind, Map<String, Object> data) {
        Map<String, Object> file = new LinkedHashMap<>();
        file.put("formatVersion", FORMAT_VERSION);
        file.put("kind", kind);
        file.put("exportedAt", LocalDateTime.now());
        file.put("source", "desktop");
        file.put("appVersion", appVersion);
        file.put("data", data);
        return file;
    }

    private Map<String, Object> userSections() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("trainRecords", trainRecords.findAll());
        data.put("wrongItems", wrongItems.findAll());
        data.put("objectCodes", objectCodes.findAllByOrderByNumberStringAsc());
        data.put("paoCodes", paoCodes.findAll());
        data.put("cardCodes", cardCodes.findAll());
        data.put("words", words.findAll());
        data.put("srsCards", srsCards.findAll());
        data.put("achievements", achievements.findAll());
        data.put("streak", streaks.findFirstByOrderByIdAsc().orElse(null));
        data.put("dailyChallenges", dailyChallenges.findAll());
        data.put("palaceImages", palaceImages.findAll());
        data.put("memoryPalaces", memoryPalaces.findAllByOrderByCreatedTimeAscIdAsc());
        data.put("palaceLoci", loci.findAllByOrderByPalaceIdAscPositionAsc());
        data.put("knowledgeDecks", knowledgeDecks.findAllByOrderByCreatedTimeAscIdAsc());
        data.put("knowledgeCards", knowledgeCards.findAll());
        return data;
    }

    private static Object historyTopics() {
        return HistoryTopics.ALL.stream().map(t -> {
            Map<String, Object> topic = new LinkedHashMap<>();
            topic.put("key", t.key());
            topic.put("name", t.name());
            topic.put("description", t.description());
            return topic;
        }).toList();
    }
}
