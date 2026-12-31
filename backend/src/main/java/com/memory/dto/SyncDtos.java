package com.memory.dto;

import com.memory.dto.BackupDtos.CardCodeItem;
import com.memory.dto.BackupDtos.DeckItem;
import com.memory.dto.BackupDtos.ImageItem;
import com.memory.dto.BackupDtos.ObjectItem;
import com.memory.dto.BackupDtos.PaoItem;
import com.memory.dto.BackupDtos.SectionCount;
import com.memory.service.UsbBridgeService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import tools.jackson.databind.JsonNode;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Changes exchanged when the phone syncs with the computer (docs/mobile-app-design.md §4.6). Items are identified
 * across devices by uuid (decks, cards, palaces), number / card key (codes) or file name (pictures), never by id.
 */
public final class SyncDtos {

    private SyncDtos() {}

    public static final int SYNC_FORMAT = 1;

    public record SyncCard(String uuid, String deckUuid, String question, String answer, String note, Boolean suspended,
                           LocalDateTime createdTime, LocalDateTime updatedTime) {}

    /** {@code imageFileName} links the picture by its file name, the same on both devices. */
    public record SyncLocus(String name, String note, String imageFileName, Integer useCount, Integer errorCount) {}

    public record SyncPalace(String uuid, String name, String note, LocalDateTime createdTime, LocalDateTime updatedTime,
                             List<SyncLocus> loci) {}

    public record SyncTombstoneItem(String entityType, String syncKey, LocalDateTime deletedTime) {}

    /**
     * @param progress training progress in backup-file sections, merged with the import rules; knowledge reviews
     *                 ({@code srsCards} of module KNOWLEDGE) are keyed by card uuid
     */
    public record SyncChanges(Integer syncFormat, LocalDateTime since, List<PaoItem> paoCodes,
                              List<ObjectItem> objectCodes, List<CardCodeItem> cardCodes, List<ImageItem> palaceImages,
                              List<DeckItem> knowledgeDecks, List<SyncCard> knowledgeCards,
                              List<SyncPalace> memoryPalaces, List<SyncTombstoneItem> tombstones, JsonNode progress) {}

    public record SyncCount(int added, int updated, int deleted, int unchanged, int skipped) {}

    /**
     * @param content       outcome per synced kind of item, including the deletions the changes carried
     * @param progress      outcome per progress section, as in an import report
     * @param missingImages pictures the changes use but did not include, to be fetched separately
     * @param snapshot      backup of the data before the sync
     */
    public record SyncReport(Map<String, SyncCount> content, Map<String, SectionCount> progress,
                             List<String> missingImages, String snapshot) {}

    // ---- pairing and the HTTP exchange (docs/mobile-app-design.md §4.7) ----

    /**
     * A pairing offer shown on the computer as a QR code ({@code pairingUrl}) and as the code to type in.
     * @param addresses LAN IPv4 addresses of this computer, most likely first
     */
    public record PairingInfo(String code, LocalDateTime expiresAt, String desktopId, String desktopName,
                              List<String> addresses, int port, String pairingUrl) {}

    public record PairRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 64) String deviceId,
                              @NotBlank @Size(max = 100) String deviceName) {}

    public record PairResponse(String token, String desktopId, String desktopName, LocalDateTime serverTime) {}

    /** Answer to anyone on the network, so the phone can find the computer and check it is the paired one. */
    public record Hello(String app, String desktopId, String desktopName, int syncFormat, LocalDateTime serverTime) {}

    /**
     * What the phone needs before sending its changes.
     * @param images             file names of the pictures here, so the phone only sends the data of the others
     * @param historyBankVersion changes when the history question bank changes, so the phone only downloads it then
     */
    public record SyncStatus(LocalDateTime serverTime, List<String> images, String historyBankVersion) {}

    /**
     * @param since      the watermark of the previous exchange (null the first time): this computer's changes after it
     *                   are returned
     * @param haveImages file names of the pictures on the phone; the data of the others is returned
     */
    public record ExchangeRequest(LocalDateTime since, List<String> haveImages, SyncChanges changes) {}

    /** @param watermark send as {@code since} next time */
    public record ExchangeResponse(SyncReport report, Map<String, Object> changes, LocalDateTime watermark) {}

    public record DeviceView(Long id, String name, LocalDateTime pairedTime, LocalDateTime lastSyncTime, String lastAddress) {}

    /** @param usb phones connected with USB debugging, which sync through the cable (UsbBridgeService) */
    public record SyncOverview(String desktopId, String desktopName, List<String> addresses, int port, boolean lanApiAccess,
                               List<DeviceView> devices, UsbBridgeService.UsbStatus usb) {}
}
