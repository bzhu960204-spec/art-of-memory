package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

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

    public KnowledgeDeck() {}

    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public String getTopic() { return topic; }
    public void setTopic(String topic) { this.topic = topic; }
    public LocalDateTime getCreatedTime() { return createdTime; }
}
