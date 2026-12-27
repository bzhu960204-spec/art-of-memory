package com.memory.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "words")
public class Word {

    /** Kind of word; competition word lists are mostly concrete nouns with some abstract nouns and verbs. */
    public enum Category { CONCRETE, ABSTRACT, VERB }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 20)
    private String word;

    /** Null for words added before categories existed; those count as concrete. */
    @Enumerated(EnumType.STRING)
    @Column(length = 10)
    private Category category;

    public Word() {}

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getWord() { return word; }
    public void setWord(String word) { this.word = word; }
    public Category getCategory() { return category; }
    public void setCategory(Category category) { this.category = category; }
}
