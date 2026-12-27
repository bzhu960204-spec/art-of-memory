package com.memory.dto;

import com.memory.common.ModuleType;
import com.memory.common.TrainMode;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/**
 * Request body for saving a finished training session.
 * Deliberately excludes id / createdTime so clients cannot overwrite existing records.
 *
 * @param mode  optional, defaults to {@link TrainMode#PRACTICE}
 * @param score optional points under the module's scoring rules (e.g. competition row scoring)
 */
public record TrainRecordRequest(
        @NotNull ModuleType moduleType,
        @NotNull @Min(0) Integer durationSeconds,
        @NotNull Double accuracyRate,
        @Min(0) Integer avgResponseMs,
        @NotNull @Min(0) Integer totalItems,
        TrainMode mode,
        @Min(0) Integer score
) {
    public TrainRecordRequest(ModuleType moduleType, Integer durationSeconds, Double accuracyRate,
                              Integer avgResponseMs, Integer totalItems) {
        this(moduleType, durationSeconds, accuracyRate, avgResponseMs, totalItems, null, null);
    }
}
