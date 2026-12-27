package com.memory.repository;

import com.memory.entity.SrsCard;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Set;

public interface SrsCardRepository extends JpaRepository<SrsCard, Long> {

    List<SrsCard> findByModuleTypeAndItemKeyIn(String moduleType, Collection<String> itemKeys);

    List<SrsCard> findByModuleTypeAndDueDateLessThanEqualOrderByDueDateAscEaseFactorAsc(
            String moduleType, LocalDate date, Pageable pageable);

    long countByModuleTypeAndDueDateLessThanEqual(String moduleType, LocalDate date);

    long countByModuleType(String moduleType);

    @Query("SELECT c.itemKey FROM SrsCard c WHERE c.moduleType = :module")
    Set<String> findItemKeysByModuleType(@Param("module") String moduleType);

    List<SrsCard> findByModuleType(String moduleType);

    long deleteByModuleTypeAndItemKey(String moduleType, String itemKey);
}
