package com.memory.entity;

import jakarta.persistence.*;

/**
 * One locus (地点桩) of a memory palace. {@code position} is its 0-based place on the route.
 * {@code useCount} / {@code errorCount} count the trainings that used it and those with a mistake on it,
 * which shows the "bad" loci.
 */
@Entity
@Table(name = "palace_loci", indexes = @Index(name = "idx_palace_loci_palace", columnList = "palace_id, position"))
public class Locus {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "palace_id", nullable = false)
    private Long palaceId;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(length = 255)
    private String note;

    /** Optional picture from the palace image gallery ({@link PalaceImage}). */
    @Column(name = "image_id")
    private Long imageId;

    @Column(name = "use_count", nullable = false)
    private int useCount;

    @Column(name = "error_count", nullable = false)
    private int errorCount;

    public Locus() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getPalaceId() { return palaceId; }
    public void setPalaceId(Long palaceId) { this.palaceId = palaceId; }
    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public Long getImageId() { return imageId; }
    public void setImageId(Long imageId) { this.imageId = imageId; }
    public int getUseCount() { return useCount; }
    public void setUseCount(int useCount) { this.useCount = useCount; }
    public int getErrorCount() { return errorCount; }
    public void setErrorCount(int errorCount) { this.errorCount = errorCount; }
}
