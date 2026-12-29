package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;
import java.util.UUID;

/** A deck of question / answer cards, e.g. "科技常识". topic optionally links it to a history learning topic. */
@Entity
@Table(name = "knowledge_decks")
public class KnowledgeDeck {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(length = 500)
    private String description;

    @Column(length = 30)
    private String topic;

    @Column(name = "created_time")
    private LocalDateTime createdTime = LocalDateTime.now();

    /** Stable id across devices, so backups merge into the same deck even after it is renamed. */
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

    public KnowledgeDeck() {}

    public Long getId() { return id; }
    public String getUuid() { return uuid; }
    public void setUuid(String uuid) { this.uuid = uuid; }
    public String getName() { return name; }
    public void setName(String name) { touch(this.name, name); this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { touch(this.description, description); this.description = description; }
    public String getTopic() { return topic; }
    public void setTopic(String topic) { touch(this.topic, topic); this.topic = topic; }
    public LocalDateTime getCreatedTime() { return createdTime; }
    public void setCreatedTime(LocalDateTime createdTime) { this.createdTime = createdTime; }

    public LocalDateTime getUpdatedTime() { return updatedTime; }
    public void setUpdatedTime(LocalDateTime updatedTime) { this.updatedTime = updatedTime; }

    /** Stamps an edit of a saved KnowledgeDeck; values set before it is first saved are not edits. */
    private void touch(Object current, Object value) {
        if (id != null && !Objects.equals(current, value)) updatedTime = SyncTime.now();
    }
}
