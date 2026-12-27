package com.memory.controller;

import com.memory.common.Result;
import com.memory.service.WordService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/words")
@Validated
public class WordController {

    private final WordService wordService;

    public WordController(WordService wordService) {
        this.wordService = wordService;
    }

    /** {@code mixed}: competition style list (mostly concrete nouns, some abstract nouns and verbs). */
    @GetMapping("/random")
    public Result<List<String>> getRandomWords(@RequestParam(defaultValue = "20") @Min(1) @Max(300) int limit,
                                               @RequestParam(defaultValue = "false") boolean mixed) {
        return Result.success(wordService.getRandomWords(limit, mixed));
    }
}
