package com.memory.repository;

import com.memory.entity.MemoryPalace;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MemoryPalaceRepository extends JpaRepository<MemoryPalace, Long> {
    List<MemoryPalace> findAllByOrderByCreatedTimeAscIdAsc();
}
