package com.memory.dto;

import com.memory.entity.Locus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDateTime;
import java.util.List;

/** Request and response types of the memory palace (地点桩) endpoints. */
public final class MemoryPalaceDtos {

    /** Upper bound on loci per palace; marathon sheets need a few hundred at most. */
    public static final int MAX_LOCI = 2000;

    private MemoryPalaceDtos() {
    }

    public record PalaceRequest(@NotBlank @Size(max = 100) String name, @Size(max = 500) String note) {
    }

    /** One locus of a full ordered list; {@code id} is null for a new locus. */
    public record LocusItem(Long id, @NotBlank @Size(max = 100) String name, @Size(max = 255) String note, Long imageId) {
    }

    /**
     * Loci used in one training ({@code used}) and those with a mistake ({@code wrong}); ids of other palaces are ignored.
     */
    public record UsageRequest(@NotNull @Size(max = MAX_LOCI) List<Long> used, @Size(max = MAX_LOCI) List<Long> wrong) {
    }

    public record PalaceSummary(Long id, String name, String note, long lociCount, LocalDateTime createdTime) {
    }

    public record PalaceDetail(Long id, String name, String note, List<Locus> loci) {
    }
}
