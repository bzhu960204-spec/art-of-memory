package com.memory.dto;

import com.memory.entity.HistoryEvent;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Request / response types of the history question bank. */
public final class HistoryDtos {

    private HistoryDtos() {
    }

    /** Learning topic filter value meaning "all topics". */
    public static final String ALL_TOPICS = "ALL";
    /** Event key: a Wikidata id, optionally with a suffix (e.g. "Q9683-END"). */
    public static final String EVENT_KEY = "Q\\d+(-[A-Z]+)?";

    public enum Outcome {
        CORRECT,
        WRONG,
        /** The user already knew the event before training; it is scheduled for review but not scored. */
        KNOWN
    }

    /** year uses historical numbering (negative = BC); month/day are null unless the exact day is known. */
    public record EventView(String wikidataId, String title, String description, int year, Integer month, Integer day,
                            int importance, String category, List<String> topics) {
        public static EventView of(HistoryEvent e) {
            return new EventView(e.getWikidataId(), e.getTitle(), e.getDescription(), e.getYear(), e.getMonth(), e.getDay(),
                    e.getImportance(), e.getCategory(), List.copyOf(e.getTopicSet()));
        }
    }

    /** includesLearned: there were not enough new events, so already learned ones were added. */
    public record Round(List<EventView> events, boolean includesLearned) {
    }

    public record CategoryCount(String category, long count) {
    }

    /** A learning topic with its number of active events. */
    public record TopicCount(String key, String name, String description, long count) {
    }

    /** Counts within the selected topic; topics lists every topic. */
    public record Stats(long active, long hidden, long learned, long due, List<CategoryCount> categories, List<TopicCount> topics) {
    }

    public record Answer(@NotNull @Pattern(regexp = EVENT_KEY) String wikidataId, @NotNull Outcome outcome) {
    }

    /** Topics to sync; empty = all. */
    public record SyncRequest(List<String> topics) {
    }

    public record StatusUpdate(@NotNull HistoryEvent.Status status) {
    }

    /** Filters of the event library. */
    public enum LibraryFilter { ALL, LEARNED, DUE, UNIMPORTANT, WRONG }

    /** An event in the library with its flag and learning progress; learnedAt / dueDate are null when not learned. */
    public record LibraryItem(EventView event, HistoryEvent.Status status, LocalDateTime learnedAt, LocalDate dueDate,
                              boolean knownBefore) {
    }

    public record LibraryPage(List<LibraryItem> items, long total, int page, int size) {
    }
}
