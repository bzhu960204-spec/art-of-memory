package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * One real historical event in the dates question bank, synced from Wikidata / Wikipedia "On this day".
 * Identified by its Wikidata item so repeated syncs update instead of duplicating.
 */
@Entity
@Table(name = "history_events", indexes = @Index(name = "idx_history_status_importance", columnList = "status, importance"))
public class HistoryEvent {

    public enum Status { ACTIVE, UNIMPORTANT, WRONG }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "wikidata_id", nullable = false, unique = true, length = 20)
    private String wikidataId;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(length = 500)
    private String description;

    /** Historical numbering: 1949 = AD 1949, -221 = 221 BC (there is no year 0). */
    @Column(name = "event_year", nullable = false)
    private Integer year;

    /** Month and day are only set when the exact day is known. */
    @Column(name = "event_month")
    private Integer month;

    @Column(name = "event_day")
    private Integer day;

    /** Number of Wikipedia language editions with an article about the event (Wikidata sitelinks). */
    @Column(nullable = false)
    private Integer importance;

    @Column(nullable = false, length = 30)
    private String category;

    @Column(nullable = false)
    private Boolean china = false;

    /** Comma separated sources, e.g. "WIKIDATA,ONTHISDAY". */
    @Column(nullable = false, length = 40)
    private String source;

    /** Wikidata item this event is part of (P361), used to keep parent and child out of the same round. */
    @Column(name = "parent_wikidata_id", length = 20)
    private String parentWikidataId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.ACTIVE;

    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    @PrePersist
    @PreUpdate
    protected void touch() {
        this.updatedTime = LocalDateTime.now();
    }

    public HistoryEvent() {}

    public Long getId() { return id; }
    public String getWikidataId() { return wikidataId; }
    public void setWikidataId(String wikidataId) { this.wikidataId = wikidataId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Integer getYear() { return year; }
    public void setYear(Integer year) { this.year = year; }
    public Integer getMonth() { return month; }
    public void setMonth(Integer month) { this.month = month; }
    public Integer getDay() { return day; }
    public void setDay(Integer day) { this.day = day; }
    public Integer getImportance() { return importance; }
    public void setImportance(Integer importance) { this.importance = importance; }
    public String getCategory() { return category; }
    public void setCategory(String category) { this.category = category; }
    public Boolean getChina() { return china; }
    public void setChina(Boolean china) { this.china = china; }
    public String getSource() { return source; }
    public void setSource(String source) { this.source = source; }
    public String getParentWikidataId() { return parentWikidataId; }
    public void setParentWikidataId(String parentWikidataId) { this.parentWikidataId = parentWikidataId; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public LocalDateTime getUpdatedTime() { return updatedTime; }
}
