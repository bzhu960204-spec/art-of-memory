package com.memory.repository;

import com.memory.entity.KnowledgeCard;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface KnowledgeCardRepository extends JpaRepository<KnowledgeCard, Long> {

    List<KnowledgeCard> findByDeckIdOrderByIdAsc(Long deckId);

    void deleteByDeckId(Long deckId);
}
