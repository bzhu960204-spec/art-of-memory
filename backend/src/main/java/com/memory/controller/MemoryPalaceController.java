package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.MemoryPalaceDtos.LocusItem;
import com.memory.dto.MemoryPalaceDtos.PalaceDetail;
import com.memory.dto.MemoryPalaceDtos.PalaceRequest;
import com.memory.dto.MemoryPalaceDtos.PalaceSummary;
import com.memory.dto.MemoryPalaceDtos.UsageRequest;
import com.memory.service.MemoryPalaceService;
import jakarta.validation.Valid;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Memory palaces (地点桩). Gallery images stay under /api/palaces and can be attached to loci. */
@RestController
@RequestMapping("/api/memory-palaces")
@Validated
public class MemoryPalaceController {

    private final MemoryPalaceService service;

    public MemoryPalaceController(MemoryPalaceService service) {
        this.service = service;
    }

    @GetMapping
    public Result<List<PalaceSummary>> list() {
        return Result.success(service.list());
    }

    @PostMapping
    public Result<PalaceDetail> create(@Valid @RequestBody PalaceRequest req) {
        return Result.success(service.create(req));
    }

    @GetMapping("/{id}")
    public Result<PalaceDetail> get(@PathVariable Long id) {
        return Result.success(service.get(id));
    }

    @PutMapping("/{id}")
    public Result<PalaceDetail> update(@PathVariable Long id, @Valid @RequestBody PalaceRequest req) {
        return Result.success(service.update(id, req));
    }

    @DeleteMapping("/{id}")
    public Result<String> delete(@PathVariable Long id) {
        service.delete(id);
        return Result.success("已删除");
    }

    /** Saves the whole ordered route (add, edit, reorder and delete in one call). */
    @PutMapping("/{id}/loci")
    public Result<PalaceDetail> replaceLoci(@PathVariable Long id, @RequestBody List<@Valid LocusItem> items) {
        return Result.success(service.replaceLoci(id, items));
    }

    @PostMapping("/{id}/usage")
    public Result<String> recordUsage(@PathVariable Long id, @Valid @RequestBody UsageRequest req) {
        service.recordUsage(id, req.used(), req.wrong());
        return Result.success("已记录");
    }

    @PostMapping("/{id}/stats/reset")
    public Result<String> resetStats(@PathVariable Long id) {
        service.resetStats(id);
        return Result.success("已重置");
    }
}
