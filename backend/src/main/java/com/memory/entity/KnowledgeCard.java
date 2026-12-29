package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/** One question / answer card of a {@link KnowledgeDeck}; its review schedule is an SrsCard keyed by the card id. */
@Entity
@Table(name = "knowledge_cards", indexes = @Index(name = "idx_knowledge_card_deck", columnList = "deck_id"))
public class KnowledgeCard {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "deck_id", nullable = false)
    private Long deckId;

    @Column(nullable = false, length = 500)
    private String question;

    @Column(nullable = false, length = 1000)
    private String answer;

    /** Optional mnemonic or background shown with the answer. */
    @Column(length = 1000)
    private String note;

    /** Suspended cards are never shown in study sessions. */
    @Column(nullable = false)
    private Boolean suspended = false;

    @Column(name = "created_time")
    private LocalDateTime createdTime = LocalDateTime.now();

    public KnowledgeCard() {}

    public Long getId() { return id; }
    public Long getDeckId() { return deckId; }
    public void setDeckId(Long deckId) { this.deckId = deckId; }
    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question = question; }
    public String getAnswer() { return answer; }
    public void setAnswer(String answer) { this.answer = answer; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Boolean getSuspended() { return suspended; }
    public void setSuspended(Boolean suspended) { this.suspended = suspended; }
    public LocalDateTime getCreatedTime() { return createdTime; }
}
