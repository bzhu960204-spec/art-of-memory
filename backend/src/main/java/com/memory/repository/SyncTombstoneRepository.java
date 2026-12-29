package com.memory.repository;

import com.memory.entity.SyncTombstone;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SyncTombstoneRepository extends JpaRepository<SyncTombstone, Long> {

    Optional<SyncTombstone> findByEntityTypeAndSyncKey(String entityType, String syncKey);
}
