package com.memory.dto;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Sections of a backup file as read by the import (docs/mobile-app-design.md §4). Field names match the exported
 * entities, so files from older desktop exports (formatVersion 1) and from the mobile app read the same way.
 * Ids are only meaningful inside one file: they link cards to decks, loci to palaces and knowledge reviews to cards.
 */
public final class BackupDtos {

    private BackupDtos() {}

    public record PaoItem(String numberString, String person, String action, String object, LocalDateTime updatedTime) {}

    public record ObjectItem(String numberString, String objectName, String hint, Integer weight, LocalDateTime updatedTime) {}

    public record CardCodeItem(String cardKey, String imageName, String hint, Integer weight, LocalDateTime updatedTime) {}

    public record WordItem(String word, String category) {}

    public record SrsItem(String moduleType, String itemKey, Double easeFactor, Integer intervalDays, Integer repetitions,
                          LocalDate dueDate, LocalDateTime lastReviewed, LocalDateTime createdTime, Boolean knownBefore) {}

    public record WrongItemEntry(String moduleType, String itemContent, Integer errorCount, LocalDateTime lastFailedTime) {}

    public record RecordItem(String moduleType, Integer durationSeconds, Double accuracyRate, Integer avgResponseMs,
                             Integer totalItems, String mode, Integer score, LocalDateTime createdTime) {}

    public record ChallengeItem(LocalDate challengeDate, String moduleType, Long seed, Double bestAccuracy,
                                Integer bestTimeSeconds, Integer attempts) {}

    public record AchievementItem(String achievementKey, LocalDateTime unlockedTime, Integer progress, Integer target) {}

    public record StreakItem(LocalDate lastTrainDate, Integer currentStreak, Integer longestStreak) {}

    public record DeckItem(Long id, String uuid, String name, String description, String topic, LocalDateTime createdTime,
                           LocalDateTime updatedTime) {}

    public record KnowledgeCardItem(Long id, String uuid, Long deckId, String question, String answer, String note, Boolean suspended,
                                    LocalDateTime createdTime, LocalDateTime updatedTime) {}

    public record PalaceItem(Long id, String uuid, String name, String note, LocalDateTime createdTime,
                             LocalDateTime updatedTime) {}

    public record LocusEntry(Long palaceId, Integer position, String name, String note, Long imageId, Integer useCount,
                             Integer errorCount) {}

    public record ImageItem(Long id, String fileName, String title, String originalName, String contentType,
                            LocalDateTime createdTime, String data) {}

    public record EventItem(String wikidataId, String title, String description, Integer year, Integer month, Integer day,
                            Integer importance, String category, String topics, String source, String parentWikidataId,
                            String status) {}

    /** formatVersion 1 only carried the user's flags on the (re-syncable) history bank. */
    public record EventFlag(String wikidataId, String status, List<String> topics) {}

    /** Outcome of one section; `skipped` entries could not be applied, e.g. a review of a card missing from the file. */
    public record SectionCount(int added, int updated, int unchanged, int skipped) {}

    /**
     * @param kind     full-backup or history-bank
     * @param sections section key (e.g. "paoCodes") → outcome, in import order; sections absent from the file are left out
     * @param snapshot backup of the data before the import (only set when the import was applied)
     */
    public record ImportReport(String kind, String source, Map<String, SectionCount> sections, String snapshot) {}
}
