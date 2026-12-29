package com.memory.controller;

import com.memory.common.Result;
import com.memory.common.SyncTime;
import com.memory.config.SyncAccessFilter;
import com.memory.dto.SyncDtos.*;
import com.memory.entity.PairedDevice;
import com.memory.entity.PalaceImage;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.PalaceImageRepository;
import com.memory.service.BackupService;
import com.memory.service.SyncPairingService;
import com.memory.service.SyncService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Syncing with the phone app (docs/mobile-app-design.md §4.7). Access is checked by {@link SyncAccessFilter}:
 * {@code hello} and {@code pair} are open to the network, {@code status}, {@code exchange} and {@code history-bank}
 * need a paired phone's token, the rest (pairing and device management) only answer this computer.
 */
@RestController
@RequestMapping("/api/sync")
public class SyncController {

    private final SyncService sync;
    private final SyncPairingService pairing;
    private final PalaceImageRepository images;
    private final HistoryEventRepository historyEvents;
    private final BackupService backupService;

    public SyncController(SyncService sync, SyncPairingService pairing, PalaceImageRepository images,
                          HistoryEventRepository historyEvents, BackupService backupService) {
        this.sync = sync;
        this.pairing = pairing;
        this.images = images;
        this.historyEvents = historyEvents;
        this.backupService = backupService;
    }

    // ---- open to the network ----

    @GetMapping("/hello")
    public Result<Hello> hello() {
        return Result.success(pairing.hello());
    }

    @PostMapping("/pair")
    public Result<PairResponse> pair(@Valid @RequestBody PairRequest request) {
        return Result.success(pairing.pair(request));
    }

    // ---- paired phones ----

    @GetMapping("/status")
    public Result<SyncStatus> status() {
        LocalDateTime latest = historyEvents.findLatestUpdate();
        return Result.success(new SyncStatus(SyncTime.now(),
                images.findAll().stream().map(PalaceImage::getFileName).sorted().toList(),
                historyEvents.count() + ":" + Objects.toString(latest, "")));
    }

    /**
     * Applies the phone's changes, then returns this computer's changes since the previous exchange, with the data of
     * the pictures the phone does not have.
     */
    @PostMapping("/exchange")
    public Result<ExchangeResponse> exchange(@RequestBody ExchangeRequest request, HttpServletRequest http) {
        SyncReport report = sync.apply(request.changes() != null ? request.changes() : emptyChanges());
        // One second of overlap: an edit in the same second as the watermark but after the collect still comes next time
        LocalDateTime watermark = SyncTime.now().minusSeconds(1);
        Set<String> phoneImages = new HashSet<>(request.haveImages() != null ? request.haveImages() : List.of());
        Set<String> missingOnPhone = images.findAll().stream().map(PalaceImage::getFileName)
                .filter(name -> !phoneImages.contains(name)).collect(Collectors.toSet());
        Map<String, Object> changes = sync.collect(request.since(), missingOnPhone);
        PairedDevice device = (PairedDevice) http.getAttribute(SyncAccessFilter.DEVICE_ATTRIBUTE);
        if (device != null) pairing.recordSync(device.getId(), http.getRemoteAddr());
        return Result.success(new ExchangeResponse(report, changes, watermark));
    }

    /** The history question bank, which the phone cannot download from Wikimedia itself. */
    @GetMapping("/history-bank")
    public Result<Map<String, Object>> historyBank() {
        return Result.success(backupService.exportHistoryBank());
    }

    // ---- this computer only ----

    @GetMapping("/overview")
    public Result<SyncOverview> overview() {
        return Result.success(pairing.overview());
    }

    @PostMapping("/pairing")
    public Result<PairingInfo> startPairing() {
        return Result.success(pairing.startPairing());
    }

    @DeleteMapping("/pairing")
    public Result<Void> cancelPairing() {
        pairing.cancelPairing();
        return Result.success(null);
    }

    @DeleteMapping("/devices/{id}")
    public Result<Void> removeDevice(@PathVariable Long id) {
        pairing.remove(id);
        return Result.success(null);
    }

    private static SyncChanges emptyChanges() {
        return new SyncChanges(null, null, null, null, null, null, null, null, null, null, null);
    }
}
