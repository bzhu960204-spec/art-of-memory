package com.memory.repository;

import com.memory.entity.Locus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface LocusRepository extends JpaRepository<Locus, Long> {

    List<Locus> findByPalaceIdOrderByPositionAsc(Long palaceId);

    List<Locus> findAllByOrderByPalaceIdAscPositionAsc();

    long countByPalaceId(Long palaceId);

    void deleteByPalaceId(Long palaceId);

    @Modifying
    @Query("update Locus l set l.imageId = null where l.imageId = :imageId")
    int clearImage(@Param("imageId") Long imageId);
}
