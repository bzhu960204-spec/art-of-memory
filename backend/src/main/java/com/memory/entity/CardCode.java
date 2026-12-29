package com.memory.entity;

import com.memory.common.SyncTime;
import jakarta.persistence.*;

import java.time.LocalDateTime;
import java.util.Objects;

/** The image of one playing card, e.g. card key "SA" (♠A) → "筷子". See {@link com.memory.service.CardCodes}. */
@Entity
@Table(name = "card_codes")
public class CardCode {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "card_key", nullable = false, unique = true, length = 3)
    private String cardKey;

    @Column(name = "image_name", nullable = false, length = 100)
    private String imageName;

    @Column(length = 255)
    private String hint;

    @Column(nullable = false)
    private Integer weight = 1;

    /** Last edit of the text (not of the training weight), used to sync; null for codes never edited, e.g. the built-in ones. */
    @Column(name = "updated_time")
    private LocalDateTime updatedTime;

    public CardCode() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getCardKey() { return cardKey; }
    public void setCardKey(String cardKey) { this.cardKey = cardKey; }
    public String getImageName() { return imageName; }
    public void setImageName(String imageName) { touch(this.imageName, imageName); this.imageName = imageName; }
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
