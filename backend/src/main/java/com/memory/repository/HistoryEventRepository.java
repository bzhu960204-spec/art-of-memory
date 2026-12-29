package com.memory.repository;

import com.memory.entity.HistoryEvent;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface HistoryEventRepository extends JpaRepository<HistoryEvent, Long> {

    Optional<HistoryEvent> findByWikidataId(String wikidataId);

    List<HistoryEvent> findByWikidataIdIn(Collection<String> wikidataIds);

    List<HistoryEvent> findByStatus(HistoryEvent.Status status);

    List<HistoryEvent> findByStatusNot(HistoryEvent.Status status);
}
