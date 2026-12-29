package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;
import java.util.UUID;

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

    /** Last edit, used to sync with the phone (newer edit wins). */
    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    /** Stable id across devices, so a card keeps matching after its question is edited. */
    @Column(length = 36, unique = true)
    private String uuid;

    @PrePersist
    protected void assignSyncFields() {
        if (uuid == null) uuid = UUID.randomUUID().toString();
        if (updatedTime == null) updatedTime = SyncTime.now();
    }

    public KnowledgeCard() {}

    public Long getId() { return id; }
    public String getUuid() { return uuid; }
    public void setUuid(String uuid) { this.uuid = uuid; }
    public Long getDeckId() { return deckId; }
    public void setDeckId(Long deckId) { touch(this.deckId, deckId); this.deckId = deckId; }
    public String getQuestion() { return question; }
    public void setQuestion(String question) { touch(this.question, question); this.question = question; }
    public String getAnswer() { return answer; }
    public void setAnswer(String answer) { touch(this.answer, answer); this.answer = answer; }
    public String getNote() { return note; }
    public void setNote(String note) { touch(this.note, note); this.note = note; }
    public Boolean getSuspended() { return suspended; }
    public void setSuspended(Boolean suspended) { touch(this.suspended, suspended); this.suspended = suspended; }
    public LocalDateTime getCreatedTime() { return createdTime; }
    public void setCreatedTime(LocalDateTime createdTime) { this.createdTime = createdTime; }

    public LocalDateTime getUpdatedTime() { return updatedTime; }
    public void setUpdatedTime(LocalDateTime updatedTime) { this.updatedTime = updatedTime; }

    /** Stamps an edit of a saved KnowledgeCard; values set before it is first saved are not edits. */
    private void touch(Object current, Object value) {
        if (id != null && !Objects.equals(current, value)) updatedTime = SyncTime.now();
    }
}
