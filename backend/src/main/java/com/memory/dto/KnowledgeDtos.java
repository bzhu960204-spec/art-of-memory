package com.memory.dto;

import com.memory.entity.KnowledgeCard;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.util.List;

/** Request / response types of the knowledge cards (question / answer decks). */
public final class KnowledgeDtos {

    private KnowledgeDtos() {
    }

    public record DeckRequest(@NotBlank @Size(max = 100) String name, @Size(max = 500) String description,
                              @Size(max = 30) String topic) {
    }

    /** fresh = cards never studied; due = studied cards due today or earlier. */
    public record DeckView(Long id, String name, String description, String topic, long cards, long fresh, long learned, long due) {
    }

    public record CardRequest(@NotBlank @Size(max = 500) String question, @NotBlank @Size(max = 1000) String answer,
                              @Size(max = 1000) String note, Boolean suspended) {
    }

    /** dueDate is null for cards never studied. */
    public record CardView(Long id, Long deckId, String question, String answer, String note, boolean suspended,
                           LocalDate dueDate, Integer intervalDays) {
        public static CardView of(KnowledgeCard c, LocalDate dueDate, Integer intervalDays) {
            return new CardView(c.getId(), c.getDeckId(), c.getQuestion(), c.getAnswer(), c.getNote(),
                    Boolean.TRUE.equals(c.getSuspended()), dueDate, intervalDays);
        }
    }

    /** Cards of a study session: due reviews first, then new cards. */
    public record Session(List<CardView> due, List<CardView> fresh) {
    }

    /** rating: 1 = remembered, 2 = hesitant, 3 = forgot (same scale as the other spaced repetition modules). */
    public record Review(@NotNull Long cardId, @NotNull @Min(1) @Max(3) Integer rating) {
    }

    /** Import replaces the answer and note of a card with the same question, otherwise adds a card. */
    public record ImportResult(int added, int updated) {
    }
}
