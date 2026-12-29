package com.memory.common;

import java.util.List;

/**
 * All training modules that can produce a {@link com.memory.entity.TrainRecord}.
 * Stored in the database by {@link #name()}.
 */
public enum ModuleType {
    PAO("数字编码"),
    OBJECT("物品编码"),
    WORDS("随机词组"),
    CARDS("扑克记忆"),
    NUMBERS("数字马拉松"),
    NUM_MEMORY("数字记忆"),
    NAMES("人脸名字"),
    TEXT("文章段落"),
    BINARY("二进制"),
    DATES("历史日期"),
    SPOKEN("听记数字"),
    IMAGES("抽象图形"),
    CARD_CODE("扑克编码"),
    BINARY_CODE("二进制编码"),
    /** N-back and Corsi blocks; always practice mode, so never part of the competition personal bests. */
    WARMUP("工作记忆热身"),
    KNOWLEDGE("知识卡片");

    // Order must stay stable so that past dates keep resolving to the same module (do not add modules here either:
    // the module of a date is picked by day-of-year modulo the list size)
    private static final List<ModuleType> DAILY_CHALLENGE_ROTATION = List.of(NUMBERS, WORDS, CARDS, PAO, OBJECT);

    private final String displayName;

    ModuleType(String displayName) {
        this.displayName = displayName;
    }

    public String getDisplayName() {
        return displayName;
    }

    /** Modules rotated through by the daily challenge, in rotation order. */
    public static List<ModuleType> dailyChallengeRotation() {
        return DAILY_CHALLENGE_ROTATION;
    }
}
