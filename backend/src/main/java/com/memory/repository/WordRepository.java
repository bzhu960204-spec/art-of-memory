package com.memory.repository;

import com.memory.entity.Word;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.List;

public interface WordRepository extends JpaRepository<Word, Long> {
    @Query(value = "SELECT * FROM words ORDER BY RAND() LIMIT :limit", nativeQuery = true)
    List<Word> findRandom(@Param("limit") int limit);

    /** Random words of one category; uncategorised words count as concrete. */
    @Query(value = "SELECT * FROM words WHERE category = :category OR (:category = 'CONCRETE' AND category IS NULL) ORDER BY RAND() LIMIT :limit",
            nativeQuery = true)
    List<Word> findRandomByCategory(@Param("category") String category, @Param("limit") int limit);
}
