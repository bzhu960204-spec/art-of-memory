package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.dto.MemoryPalaceDtos.LocusItem;
import com.memory.dto.MemoryPalaceDtos.PalaceDetail;
import com.memory.dto.MemoryPalaceDtos.PalaceRequest;
import com.memory.dto.MemoryPalaceDtos.PalaceSummary;
import com.memory.entity.Locus;
import com.memory.entity.MemoryPalace;
import com.memory.entity.SyncTombstone;
import com.memory.repository.LocusRepository;
import com.memory.repository.MemoryPalaceRepository;
import com.memory.repository.PalaceImageRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.memory.dto.MemoryPalaceDtos.MAX_LOCI;

/** Memory palaces and their ordered loci, plus per-locus mistake statistics from trainings. */
@Service
public class MemoryPalaceService {

    private final MemoryPalaceRepository palaces;
    private final LocusRepository loci;
    private final PalaceImageRepository images;
    private final SyncTombstones tombstones;

    public MemoryPalaceService(MemoryPalaceRepository palaces, LocusRepository loci, PalaceImageRepository images,
                               SyncTombstones tombstones) {
        this.palaces = palaces;
        this.loci = loci;
        this.images = images;
        this.tombstones = tombstones;
    }

    @Transactional(readOnly = true)
    public List<PalaceSummary> list() {
        return palaces.findAllByOrderByCreatedTimeAscIdAsc().stream()
                .map(p -> new PalaceSummary(p.getId(), p.getName(), p.getNote(), loci.countByPalaceId(p.getId()), p.getCreatedTime()))
                .toList();
    }

    @Transactional(readOnly = true)
    public PalaceDetail get(Long id) {
        return detail(find(id));
    }

    @Transactional
    public PalaceDetail create(PalaceRequest req) {
        MemoryPalace palace = new MemoryPalace();
        apply(palace, req);
        palace.setCreatedTime(LocalDateTime.now());
        return detail(palaces.save(palace));
    }

    @Transactional
    public PalaceDetail update(Long id, PalaceRequest req) {
        MemoryPalace palace = find(id);
        apply(palace, req);
        return detail(palace);
    }

    @Transactional
    public void delete(Long id) {
        MemoryPalace palace = find(id);
        loci.deleteByPalaceId(id);
        tombstones.record(SyncTombstone.PALACE, palace.getUuid());
        palaces.delete(palace);
    }

    /**
     * Replaces the route with the given ordered list. Items whose id is an existing locus of this palace keep
     * their statistics; other items are created; loci missing from the list are deleted.
     */
    @Transactional
    public PalaceDetail replaceLoci(Long id, List<LocusItem> items) {
        MemoryPalace palace = find(id);
        if (items.size() > MAX_LOCI) {
            throw BusinessException.badRequest("每个宫殿最多 " + MAX_LOCI + " 个地点");
        }
        Set<Long> imageIds = items.stream().map(LocusItem::imageId).filter(Objects::nonNull).collect(Collectors.toSet());
        if (!imageIds.isEmpty() && images.findAllById(imageIds).size() != imageIds.size()) {
            throw BusinessException.badRequest("地点图片不存在");
        }

        Map<Long, Locus> existing = loci.findByPalaceIdOrderByPositionAsc(id).stream()
                .collect(Collectors.toMap(Locus::getId, Function.identity()));
        List<Locus> result = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            LocusItem item = items.get(i);
            Locus locus = item.id() != null ? existing.remove(item.id()) : null;
            if (locus == null) {
                locus = new Locus();
                locus.setPalaceId(id);
            }
            locus.setPosition(i);
            locus.setName(item.name().trim());
            locus.setNote(blankToNull(item.note()));
            locus.setImageId(item.imageId());
            result.add(locus);
        }
        loci.deleteAll(existing.values());
        loci.saveAll(result);
        palace.touch();
        return new PalaceDetail(palace.getId(), palace.getName(), palace.getNote(), result);
    }

    /** Counts one training on the used loci and one mistake on the wrong ones (wrong loci count as used). */
    @Transactional
    public void recordUsage(Long id, Collection<Long> used, Collection<Long> wrong) {
        find(id);
        Set<Long> usedIds = new HashSet<>(used);
        Set<Long> wrongIds = wrong == null ? Set.of() : new HashSet<>(wrong);
        usedIds.addAll(wrongIds);
        for (Locus locus : loci.findByPalaceIdOrderByPositionAsc(id)) {
            if (usedIds.contains(locus.getId())) locus.setUseCount(locus.getUseCount() + 1);
            if (wrongIds.contains(locus.getId())) locus.setErrorCount(locus.getErrorCount() + 1);
        }
    }

    @Transactional
    public void resetStats(Long id) {
        find(id);
        for (Locus locus : loci.findByPalaceIdOrderByPositionAsc(id)) {
            locus.setUseCount(0);
            locus.setErrorCount(0);
        }
    }

    private MemoryPalace find(Long id) {
        return palaces.findById(id).orElseThrow(() -> BusinessException.notFound("宫殿不存在"));
    }

    private PalaceDetail detail(MemoryPalace p) {
        return new PalaceDetail(p.getId(), p.getName(), p.getNote(), loci.findByPalaceIdOrderByPositionAsc(p.getId()));
    }

    private static void apply(MemoryPalace palace, PalaceRequest req) {
        palace.setName(req.name().trim());
        palace.setNote(blankToNull(req.note()));
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
