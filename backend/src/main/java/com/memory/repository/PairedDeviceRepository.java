package com.memory.repository;

import com.memory.entity.PairedDevice;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PairedDeviceRepository extends JpaRepository<PairedDevice, Long> {

    Optional<PairedDevice> findByDeviceId(String deviceId);

    Optional<PairedDevice> findByTokenHash(String tokenHash);

    List<PairedDevice> findAllByOrderByPairedTimeDesc();
}
