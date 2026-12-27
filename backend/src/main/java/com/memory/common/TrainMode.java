package com.memory.common;

/**
 * How a session was trained. Competition sessions use standard timings and scoring,
 * so their {@code score} is comparable across sessions and tracked as a separate personal best.
 * Records saved before modes existed have no mode and count as {@link #PRACTICE}.
 */
public enum TrainMode {
    PRACTICE,
    COMPETITION
}
