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

import static com.memory.dto.HistoryDtos.EVENT_KEY;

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
    public Result<Stats> stats(@RequestParam(defaultValue = "ALL") String topic) {
        return Result.success(historyService.stats(topic));
    }

    @GetMapping("/round")
    public Result<Round> round(@RequestParam(defaultValue = "10") @Min(1) @Max(50) int count,
                               @RequestParam(defaultValue = "ALL") String topic,
                               @RequestParam(required = false) String category,
                               @RequestParam(defaultValue = "false") boolean exactDay) {
        return Result.success(historyService.round(count, topic, category, exactDay));
    }

    @GetMapping("/due")
    public Result<List<EventView>> due(@RequestParam(defaultValue = "20") @Min(1) @Max(100) int limit,
                                       @RequestParam(defaultValue = "ALL") String topic) {
        return Result.success(historyService.due(limit, topic));
    }

    @PostMapping("/answers")
    public Result<Void> answers(@RequestBody @Valid List<@Valid Answer> answers) {
        historyService.recordAnswers(answers);
        return Result.success(null);
    }

    @PutMapping("/events/{wikidataId}/status")
    public Result<EventView> updateStatus(@PathVariable @Pattern(regexp = EVENT_KEY) String wikidataId,
                                          @RequestBody @Valid StatusUpdate body) {
        return Result.success(historyService.updateStatus(wikidataId, body.status()));
    }

    @GetMapping("/events")
    public Result<LibraryPage> library(@RequestParam(defaultValue = "ALL") LibraryFilter filter,
                                       @RequestParam(defaultValue = "ALL") String topic,
                                       @RequestParam(required = false) String q,
                                       @RequestParam(defaultValue = "0") @Min(0) int page,
                                       @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return Result.success(historyService.library(filter, topic, q, page, size));
    }

    @DeleteMapping("/events/{wikidataId}/progress")
    public Result<Void> resetProgress(@PathVariable @Pattern(regexp = EVENT_KEY) String wikidataId) {
        historyService.resetProgress(wikidataId);
        return Result.success(null);
    }

    @GetMapping("/recent")
    public Result<List<EventView>> recent(@RequestParam(defaultValue = "7") @Min(1) @Max(365) int days,
                                          @RequestParam(defaultValue = "ALL") String topic,
                                          @RequestParam(defaultValue = "false") boolean includeKnown,
                                          @RequestParam(defaultValue = "false") boolean wrongOnly,
                                          @RequestParam(defaultValue = "100") @Min(1) @Max(500) int limit) {
        return Result.success(historyService.recent(days, topic, includeKnown, wrongOnly, limit));
    }

    /** Syncs the given topics; without a body (or with an empty list) all topics. */
    @PostMapping("/sync")
    public Result<HistoryEventSyncService.SyncStatus> sync(@RequestBody(required = false) SyncRequest body) {
        return Result.success(syncService.start(body == null ? List.of() : body.topics()));
    }

    @GetMapping("/sync/status")
    public Result<HistoryEventSyncService.SyncStatus> syncStatus() {
        return Result.success(syncService.status());
    }
}
