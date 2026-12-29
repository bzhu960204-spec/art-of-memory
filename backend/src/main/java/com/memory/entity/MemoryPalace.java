package com.memory.entity;

import jakarta.persistence.*;
import java.time.LocalDateTime;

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

    public MemoryPalace() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public LocalDateTime getCreatedTime() { return createdTime; }
    public void setCreatedTime(LocalDateTime createdTime) { this.createdTime = createdTime; }
}
