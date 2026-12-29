package com.memory.repository;

import com.memory.entity.MemoryPalace;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MemoryPalaceRepository extends JpaRepository<MemoryPalace, Long> {
    List<MemoryPalace> findAllByOrderByCreatedTimeAscIdAsc();

    Optional<MemoryPalace> findByUuid(String uuid);
}
