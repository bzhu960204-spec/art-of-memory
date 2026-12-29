package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;

@Entity
@Table(name = "object_codes")
public class ObjectCode {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "number_string", nullable = false, unique = true, length = 2)
    private String numberString;

    @Column(name = "object_name", nullable = false, length = 100)
    private String objectName;

    @Column(length = 255)
    private String hint;

    @Column(nullable = false)
    private Integer weight = 1;

    /** Last edit of the text (not of the training weight), used to sync; null for codes never edited, e.g. the built-in ones. */
    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    public ObjectCode() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getNumberString() { return numberString; }
    public void setNumberString(String numberString) { this.numberString = numberString; }
    public String getObjectName() { return objectName; }
    public void setObjectName(String objectName) { touch(this.objectName, objectName); this.objectName = objectName; }
    public String getHint() { return hint; }
    public void setHint(String hint) { touch(this.hint, hint); this.hint = hint; }
    public Integer getWeight() { return weight; }
    public void setWeight(Integer weight) { this.weight = weight; }

    public LocalDateTime getUpdatedTime() { return updatedTime; }
    public void setUpdatedTime(LocalDateTime updatedTime) { this.updatedTime = updatedTime; }

    /** Stamps an edit of a saved code; values set before it is first saved are not edits. */
    private void touch(Object current, Object value) {
        if (id != null && !Objects.equals(current, value)) updatedTime = SyncTime.now();
    }
}
