package com.memory.repository;

import com.memory.entity.HistoryEvent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface HistoryEventRepository extends JpaRepository<HistoryEvent, Long> {

    Optional<HistoryEvent> findByWikidataId(String wikidataId);

    List<HistoryEvent> findByWikidataIdIn(Collection<String> wikidataIds);

    List<HistoryEvent> findByStatus(HistoryEvent.Status status);

    List<HistoryEvent> findByStatusNot(HistoryEvent.Status status);

    long countByStatus(HistoryEvent.Status status);

    long countByStatusAndChinaTrue(HistoryEvent.Status status);

    /** Rows of [category, count] over active events. */
    @Query("SELECT e.category, COUNT(e) FROM HistoryEvent e WHERE e.status = com.memory.entity.HistoryEvent.Status.ACTIVE GROUP BY e.category ORDER BY COUNT(e) DESC")
    List<Object[]> countActiveByCategory();
}
