package com.memory;

import com.memory.entity.Word;
import com.memory.repository.ObjectCodeRepository;
import com.memory.repository.PaoCodeRepository;
import com.memory.repository.WordRepository;
import com.memory.service.WordService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class SeedDataTest {

    @Autowired
    private PaoCodeRepository paoCodeRepository;
    @Autowired
    private ObjectCodeRepository objectCodeRepository;
    @Autowired
    private WordRepository wordRepository;
    @Autowired
    private WordService wordService;

    @Test
    void seedsDefaultDataIntoEmptyDatabase() {
        assertThat(paoCodeRepository.count()).isEqualTo(100);
        assertThat(objectCodeRepository.count()).isEqualTo(100);
        // 60 words from data.sql plus the categorised word bank (words in both are stored once)
        assertThat(wordRepository.count()).isGreaterThan(1200);
        assertThat(wordRepository.findAll()).extracting(Word::getWord).doesNotHaveDuplicates();
    }

    @Test
    void mixedWordListsAreMostlyConcreteNounsWithoutRepeats() {
        Map<String, Word.Category> categories = wordRepository.findAll().stream()
                .collect(Collectors.toMap(Word::getWord, w -> w.getCategory() == null ? Word.Category.CONCRETE : w.getCategory()));

        List<String> words = wordService.getRandomWords(100, true);

        assertThat(words).hasSize(100).doesNotHaveDuplicates();
        Map<Word.Category, Long> counts = words.stream().collect(Collectors.groupingBy(categories::get, Collectors.counting()));
        assertThat(counts).containsEntry(Word.Category.ABSTRACT, 10L).containsEntry(Word.Category.VERB, 10L)
                .containsEntry(Word.Category.CONCRETE, 80L);
    }

    @Test
    void seedDataKeepsChineseCharactersIntact() {
        assertThat(objectCodeRepository.findByNumberString("00"))
                .hasValueSatisfying(code -> assertThat(code.getObjectName()).isEqualTo("铃铛"));
    }
}
