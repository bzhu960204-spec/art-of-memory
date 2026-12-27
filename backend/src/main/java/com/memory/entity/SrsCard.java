package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** Spaced-repetition (SM-2) scheduling state of one item, e.g. PAO code "42". */
@Entity
@Table(name = "srs_cards", uniqueConstraints = @UniqueConstraint(columnNames = {"module_type", "item_key"}))
public class SrsCard {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "module_type", nullable = false, length = 30)
    private String moduleType;

    @Column(name = "item_key", nullable = false, length = 50)
    private String itemKey;

    @Column(name = "ease_factor", nullable = false)
    private Double easeFactor = 2.5;

    @Column(name = "interval_days", nullable = false)
    private Integer intervalDays = 0;

    @Column(nullable = false)
    private Integer repetitions = 0;

    @Column(name = "due_date", nullable = false)
    private LocalDate dueDate;

    @Column(name = "last_reviewed")
    private LocalDateTime lastReviewed;

    /** When the item was first learned; null for cards created before this column existed. */
    @Column(name = "created_time")
    private LocalDateTime createdTime;

    /** The user already knew the item when meeting it in training (only used by history events). */
    @Column(name = "known_before")
    private Boolean knownBefore;

    @PrePersist
    protected void onCreate() {
        if (createdTime == null) createdTime = LocalDateTime.now();
    }

    public SrsCard() {}

    public Long getId() { return id; }
    public String getModuleType() { return moduleType; }
    public void setModuleType(String moduleType) { this.moduleType = moduleType; }
    public String getItemKey() { return itemKey; }
    public void setItemKey(String itemKey) { this.itemKey = itemKey; }
    public Double getEaseFactor() { return easeFactor; }
    public void setEaseFactor(Double easeFactor) { this.easeFactor = easeFactor; }
    public Integer getIntervalDays() { return intervalDays; }
    public void setIntervalDays(Integer intervalDays) { this.intervalDays = intervalDays; }
    public Integer getRepetitions() { return repetitions; }
    public void setRepetitions(Integer repetitions) { this.repetitions = repetitions; }
    public LocalDate getDueDate() { return dueDate; }
    public void setDueDate(LocalDate dueDate) { this.dueDate = dueDate; }
    public LocalDateTime getLastReviewed() { return lastReviewed; }
    public void setLastReviewed(LocalDateTime lastReviewed) { this.lastReviewed = lastReviewed; }
    public LocalDateTime getCreatedTime() { return createdTime; }
    public void setCreatedTime(LocalDateTime createdTime) { this.createdTime = createdTime; }
    public boolean isKnownBefore() { return Boolean.TRUE.equals(knownBefore); }
    public void setKnownBefore(boolean knownBefore) { this.knownBefore = knownBefore; }
    /** First-learned time, falling back to the last review for cards created before it was recorded. */
    public LocalDateTime learnedTime() { return createdTime != null ? createdTime : lastReviewed; }
}
