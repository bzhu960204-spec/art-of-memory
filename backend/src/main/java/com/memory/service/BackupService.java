package com.memory.service;

import com.memory.entity.HistoryEvent;
import com.memory.repository.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

/** Builds a JSON-serialisable snapshot of all user data (uploaded image files themselves are not included). */
@Service
public class BackupService {

    static final int FORMAT_VERSION = 1;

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

    public BackupService(TrainRecordRepository trainRecords, WrongItemRepository wrongItems,
                         ObjectCodeRepository objectCodes, PaoCodeRepository paoCodes, WordRepository words,
                         SrsCardRepository srsCards, AchievementRepository achievements,
                         StreakRecordRepository streaks, DailyChallengeRepository dailyChallenges,
                         PalaceImageRepository palaceImages, HistoryEventRepository historyEvents,
                         CardCodeRepository cardCodes, MemoryPalaceRepository memoryPalaces, LocusRepository loci,
                         KnowledgeDeckRepository knowledgeDecks, KnowledgeCardRepository knowledgeCards) {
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
    }

    @Transactional(readOnly = true)
    public Map<String, Object> export() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("formatVersion", FORMAT_VERSION);
        data.put("exportedAt", LocalDateTime.now());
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
        // The bank itself can be re-synced; only the user's flags on it are personal data
        data.put("historyEventFlags", historyEvents.findByStatusNot(HistoryEvent.Status.ACTIVE).stream()
                .map(e -> Map.of("wikidataId", e.getWikidataId(), "title", e.getTitle(), "status", e.getStatus().name(),
                        "topics", e.getTopicSet()))
                .toList());
        return data;
    }
}
