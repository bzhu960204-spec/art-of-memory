package com.memory.common;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;

/**
 * Timestamps used to sync with the phone app: whole seconds, like the phone's 'YYYY-MM-DDTHH:mm:ss' strings, so the
 * two sides compare equal for the same edit time.
 */
public final class SyncTime {

    private SyncTime() {}

    public static LocalDateTime now() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);
    }
}
