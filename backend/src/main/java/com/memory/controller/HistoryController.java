package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.HistoryDtos.*;
import com.memory.service.history.HistoryEventService;
import com.memory.service.history.HistoryEventSyncService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Question bank of important real historical events (synced from Wikidata / Wikipedia). */
@RestController
@RequestMapping("/api/history")
@Validated
public class HistoryController {

    private final HistoryEventService historyService;
    private final HistoryEventSyncService syncService;

    public HistoryController(HistoryEventService historyService, HistoryEventSyncService syncService) {
        this.historyService = historyService;
        this.syncService = syncService;
    }

    @GetMapping("/stats")
    public Result<Stats> stats() {
        return Result.success(historyService.stats());
    }

    @GetMapping("/round")
    public Result<Round> round(@RequestParam(defaultValue = "10") @Min(1) @Max(50) int count,
                               @RequestParam(defaultValue = "ALL") Scope scope,
                               @RequestParam(required = false) String category,
                               @RequestParam(defaultValue = "false") boolean exactDay) {
        return Result.success(historyService.round(count, scope, category, exactDay));
    }

    @GetMapping("/due")
    public Result<List<EventView>> due(@RequestParam(defaultValue = "20") @Min(1) @Max(100) int limit) {
        return Result.success(historyService.due(limit));
    }

    @PostMapping("/answers")
    public Result<Void> answers(@RequestBody @Valid List<@Valid Answer> answers) {
        historyService.recordAnswers(answers);
        return Result.success(null);
    }

    @PutMapping("/events/{wikidataId}/status")
    public Result<EventView> updateStatus(@PathVariable @Pattern(regexp = "Q\\d+") String wikidataId,
                                          @RequestBody @Valid StatusUpdate body) {
        return Result.success(historyService.updateStatus(wikidataId, body.status()));
    }

    @GetMapping("/events")
    public Result<LibraryPage> library(@RequestParam(defaultValue = "ALL") LibraryFilter filter,
                                       @RequestParam(defaultValue = "ALL") Scope scope,
                                       @RequestParam(required = false) String q,
                                       @RequestParam(defaultValue = "0") @Min(0) int page,
                                       @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return Result.success(historyService.library(filter, scope, q, page, size));
    }

    @DeleteMapping("/events/{wikidataId}/progress")
    public Result<Void> resetProgress(@PathVariable @Pattern(regexp = "Q\\d+") String wikidataId) {
        historyService.resetProgress(wikidataId);
        return Result.success(null);
    }

    @GetMapping("/recent")
    public Result<List<EventView>> recent(@RequestParam(defaultValue = "7") @Min(1) @Max(365) int days,
                                          @RequestParam(defaultValue = "ALL") Scope scope,
                                          @RequestParam(defaultValue = "false") boolean includeKnown,
                                          @RequestParam(defaultValue = "false") boolean wrongOnly,
                                          @RequestParam(defaultValue = "100") @Min(1) @Max(500) int limit) {
        return Result.success(historyService.recent(days, scope, includeKnown, wrongOnly, limit));
    }

    @PostMapping("/sync")
    public Result<HistoryEventSyncService.SyncStatus> sync() {
        return Result.success(syncService.start());
    }

    @GetMapping("/sync/status")
    public Result<HistoryEventSyncService.SyncStatus> syncStatus() {
        return Result.success(syncService.status());
    }
}
