package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * Remembers that a synced item was deleted, so the deletion reaches the phone instead of the item coming back.
 * {@code syncKey} is the item's id across devices: the uuid of a deck, card or palace, the file name of a picture.
 */
@Entity
@Table(name = "sync_tombstones", uniqueConstraints = @UniqueConstraint(name = "uk_sync_tombstone",
        columnNames = {"entity_type", "sync_key"}))
public class SyncTombstone {

    public static final String DECK = "deck";
    public static final String CARD = "card";
    public static final String PALACE = "palace";
    public static final String IMAGE = "image";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "entity_type", nullable = false, length = 20)
    private String entityType;

    @Column(name = "sync_key", nullable = false, length = 255)
    private String syncKey;

    @Column(name = "deleted_time", nullable = false)
    private LocalDateTime deletedTime;

    public SyncTombstone() {}

    public SyncTombstone(String entityType, String syncKey, LocalDateTime deletedTime) {
        this.entityType = entityType;
        this.syncKey = syncKey;
        this.deletedTime = deletedTime;
    }

    public Long getId() { return id; }
    public String getEntityType() { return entityType; }
    public String getSyncKey() { return syncKey; }
    public LocalDateTime getDeletedTime() { return deletedTime; }
    public void setDeletedTime(LocalDateTime deletedTime) { this.deletedTime = deletedTime; }
}
