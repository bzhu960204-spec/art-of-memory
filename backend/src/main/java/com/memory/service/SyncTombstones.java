package com.memory.service;

import com.memory.common.SyncTime;
import com.memory.entity.SyncTombstone;
import com.memory.repository.SyncTombstoneRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Records deletions of synced items (see {@link SyncTombstone}). */
@Service
public class SyncTombstones {

    private final SyncTombstoneRepository repository;

    public SyncTombstones(SyncTombstoneRepository repository) {
        this.repository = repository;
    }

    @Transactional
    public void record(String entityType, String syncKey) {
        if (syncKey == null) return;
        SyncTombstone tombstone = repository.findByEntityTypeAndSyncKey(entityType, syncKey)
                .orElseGet(() -> new SyncTombstone(entityType, syncKey, null));
        tombstone.setDeletedTime(SyncTime.now());
        repository.save(tombstone);
    }
}
