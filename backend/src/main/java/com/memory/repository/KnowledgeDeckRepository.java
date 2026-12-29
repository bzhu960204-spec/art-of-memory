package com.memory.repository;

import com.memory.entity.KnowledgeDeck;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface KnowledgeDeckRepository extends JpaRepository<KnowledgeDeck, Long> {

    List<KnowledgeDeck> findAllByOrderByCreatedTimeAscIdAsc();
}
