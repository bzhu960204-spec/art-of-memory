package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.BackupDtos.ImportReport;
import com.memory.service.BackupImportService;
import com.memory.service.BackupService;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Map;

@RestController
@RequestMapping("/api/backup")
public class BackupController {

    private final BackupService backupService;
    private final BackupImportService importService;

    public BackupController(BackupService backupService, BackupImportService importService) {
        this.backupService = backupService;
        this.importService = importService;
    }

    /** Downloads all user data (and the history bank) as a JSON file; format=1 gives the old layout. */
    @GetMapping("/export")
    public ResponseEntity<Map<String, Object>> export(@RequestParam(defaultValue = "2") int format) {
        return download("art-of-memory-backup", format == 1 ? backupService.exportLegacy() : backupService.export());
    }

    /** Downloads the history question bank, for importing it on the phone (which cannot sync it itself). */
    @GetMapping("/history-bank")
    public ResponseEntity<Map<String, Object>> historyBank() {
        return download("history-bank", backupService.exportHistoryBank());
    }

    /** Downloads the memory palaces with their pictures, for the phone app (or another computer). */
    @GetMapping("/palaces")
    public ResponseEntity<Map<String, Object>> palaces() throws IOException {
        return download("palaces", backupService.exportPalacePack());
    }

    /** What importing the backup file (the request body) would add and update; nothing is changed. */
    @PostMapping(value = "/import/preview", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Result<ImportReport> preview(@RequestBody String body) {
        return Result.success(importService.preview(body));
    }

    /** Merges the backup file into the data, after saving a snapshot of the current data. */
    @PostMapping(value = "/import", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Result<ImportReport> importBackup(@RequestBody String body) {
        return Result.success(importService.importFile(body));
    }

    private static ResponseEntity<Map<String, Object>> download(String name, Map<String, Object> body) {
        String fileName = name + "-" + LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE) + ".json";
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(fileName).build().toString())
                .body(body);
    }
}
