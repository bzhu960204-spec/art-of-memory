package com.memory.repository;

import com.memory.entity.CardCode;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface CardCodeRepository extends JpaRepository<CardCode, Long> {
    Optional<CardCode> findByCardKey(String cardKey);

    List<CardCode> findAllByCardKeyIn(Collection<String> cardKeys);
}
