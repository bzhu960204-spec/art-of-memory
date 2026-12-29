package com.memory.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/** A phone paired for syncing; it proves itself with a token of which only the SHA-256 hash is kept. */
@Entity
@Table(name = "paired_devices")
public class PairedDevice {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Id the phone generated for itself, so pairing again replaces the old entry. */
    @Column(name = "device_id", nullable = false, unique = true, length = 64)
    private String deviceId;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(name = "token_hash", nullable = false, unique = true, length = 64)
    private String tokenHash;

    @Column(name = "paired_time", nullable = false)
    private LocalDateTime pairedTime;

    @Column(name = "last_sync_time")
    private LocalDateTime lastSyncTime;

    @Column(name = "last_address", length = 64)
    private String lastAddress;

    public PairedDevice() {}

    public Long getId() { return id; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getTokenHash() { return tokenHash; }
    public void setTokenHash(String tokenHash) { this.tokenHash = tokenHash; }
    public LocalDateTime getPairedTime() { return pairedTime; }
    public void setPairedTime(LocalDateTime pairedTime) { this.pairedTime = pairedTime; }
    public LocalDateTime getLastSyncTime() { return lastSyncTime; }
    public void setLastSyncTime(LocalDateTime lastSyncTime) { this.lastSyncTime = lastSyncTime; }
    public String getLastAddress() { return lastAddress; }
    public void setLastAddress(String lastAddress) { this.lastAddress = lastAddress; }
}
