package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;
import java.util.UUID;

/** A memory palace: a named route whose ordered loci (see {@link Locus}) hold the images during training. */
@Entity
@Table(name = "memory_palaces")
public class MemoryPalace {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(length = 500)
    private String note;

    @Column(name = "created_time")
    private LocalDateTime createdTime = LocalDateTime.now();

    /** Stable id across devices, so backups merge into the same palace even after it is renamed. */
    @Column(length = 36, unique = true)
    private String uuid;

    @PrePersist
    protected void assignUuid() {
        if (uuid == null) uuid = UUID.randomUUID().toString();
        if (updatedTime == null) updatedTime = SyncTime.now();
    }

    /** Last edit, used to sync with the phone (newer edit wins). */
    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    public MemoryPalace() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getUuid() { return uuid; }
    public void setUuid(String uuid) { this.uuid = uuid; }
    public String getName() { return name; }
    public void setName(String name) { touch(this.name, name); this.name = name; }
    public String getNote() { return note; }
    public void setNote(String note) { touch(this.note, note); this.note = note; }
    public LocalDateTime getCreatedTime() { return createdTime; }
    public void setCreatedTime(LocalDateTime createdTime) { this.createdTime = createdTime; }

    public LocalDateTime getUpdatedTime() { return updatedTime; }
    public void setUpdatedTime(LocalDateTime updatedTime) { this.updatedTime = updatedTime; }

    /** Marks an edit of the route: the loci are synced as part of the palace. */
    public void touch() { updatedTime = SyncTime.now(); }

    /** Stamps an edit of a saved MemoryPalace; values set before it is first saved are not edits. */
    private void touch(Object current, Object value) {
        if (id != null && !Objects.equals(current, value)) updatedTime = SyncTime.now();
    }
}
