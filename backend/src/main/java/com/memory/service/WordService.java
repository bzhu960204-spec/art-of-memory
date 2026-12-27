package com.memory.service;

import com.memory.entity.Word;
import com.memory.repository.WordRepository;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;

@Service
public class WordService {

    /** Share of each category in a mixed (competition style) list: mostly concrete nouns. */
    static final double ABSTRACT_SHARE = 0.1;
    static final double VERB_SHARE = 0.1;

    private final WordRepository wordRepository;

    public WordService(WordRepository wordRepository) {
        this.wordRepository = wordRepository;
    }

    /** Distinct random words; {@code mixed} draws 80% concrete nouns, 10% abstract nouns and 10% verbs, shuffled. */
    public List<String> getRandomWords(int limit, boolean mixed) {
        if (!mixed) {
            return wordRepository.findRandom(limit).stream().map(Word::getWord).collect(Collectors.toList());
        }
        int abstractCount = (int) Math.round(limit * ABSTRACT_SHARE);
        int verbCount = (int) Math.round(limit * VERB_SHARE);
        List<String> words = new ArrayList<>();
        words.addAll(random(Word.Category.ABSTRACT, abstractCount));
        words.addAll(random(Word.Category.VERB, verbCount));
        // Concrete words fill the rest, also covering a shortage in the smaller categories
        words.addAll(random(Word.Category.CONCRETE, limit - words.size()));
        Collections.shuffle(words);
        return words;
    }

    private List<String> random(Word.Category category, int limit) {
        if (limit <= 0) return List.of();
        return wordRepository.findRandomByCategory(category.name(), limit).stream().map(Word::getWord).toList();
    }
}
