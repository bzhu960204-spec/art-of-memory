package com.memory.dto;

import com.memory.service.CardCodes;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Request types of the card code (扑克编码) endpoints. Cards are identified by keys such as "SA" or "H10". */
public final class CardCodeDtos {

    private CardCodeDtos() {
    }

    /** Partial update; null fields are left unchanged. */
    public record UpdateRequest(@Size(min = 1, max = 100) String imageName, @Size(max = 255) String hint) {
    }

    /** Bulk import entry; entries whose card key does not exist are ignored. */
    public record ImportItem(String cardKey, @Size(max = 100) String imageName, @Size(max = 255) String hint) {
    }

    /** Relative weight change; the resulting weight is clamped to 1..10. */
    public record WeightUpdate(@NotNull @Pattern(regexp = CardCodes.KEY_PATTERN) String cardKey,
                               @Min(-100) @Max(100) int delta) {
    }

    /** rating: 1 = proficient, 2 = rusty, 3 = unknown. */
    public record ReviewItem(@NotNull @Pattern(regexp = CardCodes.KEY_PATTERN) String cardKey,
                             @Min(1) @Max(3) int rating, @Min(0) long responseMs) {
    }
}
