package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;

@Entity
@Table(name = "pao_codes")
public class PaoCode {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "number_string", nullable = false, unique = true, length = 2)
    private String numberString;

    @Column(nullable = false, length = 50)
    private String person;

    @Column(nullable = false, length = 50)
    private String action;

    @Column(nullable = false, length = 50)
    private String object;

    /** Last edit of the text (not of the training weight), used to sync; null for codes never edited, e.g. the built-in ones. */
    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    public PaoCode() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getNumberString() { return numberString; }
    public void setNumberString(String numberString) { this.numberString = numberString; }
    public String getPerson() { return person; }
    public void setPerson(String person) { touch(this.person, person); this.person = person; }
    public String getAction() { return action; }
    public void setAction(String action) { touch(this.action, action); this.action = action; }
    public String getObject() { return object; }
    public void setObject(String object) { touch(this.object, object); this.object = object; }

    public LocalDateTime getUpdatedTime() { return updatedTime; }
    public void setUpdatedTime(LocalDateTime updatedTime) { this.updatedTime = updatedTime; }

    /** Stamps an edit of a saved code; values set before it is first saved are not edits. */
    private void touch(Object current, Object value) {
        if (id != null && !Objects.equals(current, value)) updatedTime = SyncTime.now();
    }
}
