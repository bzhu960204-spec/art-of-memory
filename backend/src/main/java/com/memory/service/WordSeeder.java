package com.memory.service;

import com.memory.entity.Word;
import com.memory.repository.WordRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Keeps the word bank complete: adds words from {@code seed/words-zh.txt} that are missing (so existing databases
 * get new words too) and fills in the category of words that have none. Words added by the user are never removed.
 */
@Component
public class WordSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(WordSeeder.class);
    static final String RESOURCE = "seed/words-zh.txt";

    private final WordRepository repository;

    public WordSeeder(WordRepository repository) {
        this.repository = repository;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) throws IOException {
        Map<String, Word.Category> bank = load();
        Map<String, Word> existing = repository.findAll().stream()
                .collect(Collectors.toMap(Word::getWord, Function.identity(), (a, b) -> a));

        List<Word> changed = new ArrayList<>();
        bank.forEach((text, category) -> {
            Word word = existing.get(text);
            if (word == null) {
                word = new Word();
                word.setWord(text);
            } else if (word.getCategory() != null) {
                return;
            }
            word.setCategory(category);
            changed.add(word);
        });
        repository.saveAll(changed);
        if (!changed.isEmpty()) log.info("Word bank: {} words added or categorised", changed.size());
    }

    /** Word → category in file order; a word listed twice keeps its first category. */
    static Map<String, Word.Category> load() throws IOException {
        Map<String, Word.Category> words = new LinkedHashMap<>();
        try (InputStream in = new ClassPathResource(RESOURCE).getInputStream()) {
            Word.Category category = null;
            for (String line : new String(in.readAllBytes(), StandardCharsets.UTF_8).split("\\R")) {
                String trimmed = line.strip();
                if (trimmed.isEmpty() || trimmed.startsWith("#")) continue;
                if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
                    category = Word.Category.valueOf(trimmed.substring(1, trimmed.length() - 1));
                    continue;
                }
                if (category == null) throw new IllegalStateException(RESOURCE + ": words before the first [CATEGORY] header");
                for (String w : trimmed.split("\\s+")) words.putIfAbsent(w, category);
            }
        }
        return words;
    }
}
