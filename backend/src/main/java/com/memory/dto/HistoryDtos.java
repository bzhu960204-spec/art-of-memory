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

    public enum Scope { ALL, CHINA, WORLD }

    public enum Outcome {
        CORRECT,
        WRONG,
        /** The user already knew the event before training; it is scheduled for review but not scored. */
        KNOWN
    }

    /** year uses historical numbering (negative = BC); month/day are null unless the exact day is known. */
    public record EventView(String wikidataId, String title, String description, int year, Integer month, Integer day,
                            int importance, String category, boolean china) {
        public static EventView of(HistoryEvent e) {
            return new EventView(e.getWikidataId(), e.getTitle(), e.getDescription(), e.getYear(), e.getMonth(), e.getDay(),
                    e.getImportance(), e.getCategory(), Boolean.TRUE.equals(e.getChina()));
        }
    }

    /** includesLearned: there were not enough new events, so already learned ones were added. */
    public record Round(List<EventView> events, boolean includesLearned) {
    }

    public record CategoryCount(String category, long count) {
    }

    public record Stats(long active, long china, long hidden, long learned, long due, List<CategoryCount> categories) {
    }

    public record Answer(@NotNull @Pattern(regexp = "Q\\d+") String wikidataId, @NotNull Outcome outcome) {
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
