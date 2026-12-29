package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.KnowledgeDtos.*;
import com.memory.service.KnowledgeService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Knowledge cards: question / answer decks studied with spaced repetition. */
@RestController
@RequestMapping("/api/knowledge")
@Validated
public class KnowledgeController {

    private final KnowledgeService service;

    public KnowledgeController(KnowledgeService service) {
        this.service = service;
    }

    @GetMapping("/decks")
    public Result<List<DeckView>> decks() {
        return Result.success(service.listDecks());
    }

    @PostMapping("/decks")
    public Result<DeckView> createDeck(@Valid @RequestBody DeckRequest req) {
        return Result.success(service.createDeck(req));
    }

    @PutMapping("/decks/{id}")
    public Result<Void> updateDeck(@PathVariable Long id, @Valid @RequestBody DeckRequest req) {
        service.updateDeck(id, req);
        return Result.success(null);
    }

    @DeleteMapping("/decks/{id}")
    public Result<Void> deleteDeck(@PathVariable Long id) {
        service.deleteDeck(id);
        return Result.success(null);
    }

    @GetMapping("/decks/{id}/cards")
    public Result<List<CardView>> cards(@PathVariable Long id) {
        return Result.success(service.listCards(id));
    }

    @PostMapping("/decks/{id}/cards")
    public Result<CardView> addCard(@PathVariable Long id, @Valid @RequestBody CardRequest req) {
        return Result.success(service.addCard(id, req));
    }

    @PostMapping("/decks/{id}/import")
    public Result<ImportResult> importCards(@PathVariable Long id,
                                            @RequestBody @Size(min = 1, max = 5000) List<@Valid CardRequest> items) {
        return Result.success(service.importCards(id, items));
    }

    @PutMapping("/cards/{id}")
    public Result<CardView> updateCard(@PathVariable Long id, @Valid @RequestBody CardRequest req) {
        return Result.success(service.updateCard(id, req));
    }

    @DeleteMapping("/cards/{id}")
    public Result<Void> deleteCard(@PathVariable Long id) {
        service.deleteCard(id);
        return Result.success(null);
    }

    @DeleteMapping("/cards/{id}/progress")
    public Result<Void> resetProgress(@PathVariable Long id) {
        service.resetProgress(id);
        return Result.success(null);
    }

    /** deckId omitted = all decks. */
    @GetMapping("/session")
    public Result<Session> session(@RequestParam(required = false) Long deckId,
                                   @RequestParam(defaultValue = "10") @Min(0) @Max(100) int newLimit,
                                   @RequestParam(defaultValue = "100") @Min(0) @Max(500) int dueLimit) {
        return Result.success(service.session(deckId, newLimit, dueLimit));
    }

    @PostMapping("/reviews")
    public Result<Void> reviews(@RequestBody @Size(min = 1) List<@Valid Review> reviews) {
        service.recordReviews(reviews);
        return Result.success(null);
    }
}
