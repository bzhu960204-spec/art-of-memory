package com.memory.service.history;

import java.util.Collection;
import java.util.Comparator;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Parsing and selection of Wikidata dates. */
public final class HistoryDates {

    /** Wikidata time precision: 9 = year, 10 = month, 11 = day. Anything coarser (decade, century) is too vague. */
    static final int PRECISION_YEAR = 9;
    static final int PRECISION_DAY = 11;
    /** Wikidata normalises dates to the Gregorian calendar; before its adoption that day differs from the conventional (Julian) date. */
    static final int FIRST_GREGORIAN_YEAR = 1583;

    private static final Pattern TIME = Pattern.compile("^([+-]?)(\\d+)-(\\d{2})-(\\d{2})");

    private HistoryDates() {
    }

    /** Year in historical numbering (negative = BC, no year 0); month and day are null unless the exact day is known. */
    public record EventDate(int year, Integer month, Integer day) {
    }

    /**
     * Parses a SPARQL time value such as {@code 1789-07-14T00:00:00Z} or {@code -0479-08-06T00:00:00Z}.
     * SPARQL results use astronomical year numbering (year 0 = 1 BC), so BC years are shifted by one.
     */
    public static Optional<EventDate> parse(String timeValue, int precision) {
        if (timeValue == null || precision < PRECISION_YEAR) return Optional.empty();
        Matcher m = TIME.matcher(timeValue.trim());
        if (!m.find()) return Optional.empty();
        int astronomical = Integer.parseInt(m.group(2)) * ("-".equals(m.group(1)) ? -1 : 1);
        int year = astronomical <= 0 ? astronomical - 1 : astronomical;
        if (precision >= PRECISION_DAY && year >= FIRST_GREGORIAN_YEAR) {
            return Optional.of(new EventDate(year, Integer.parseInt(m.group(3)), Integer.parseInt(m.group(4))));
        }
        return Optional.of(new EventDate(year, null, null));
    }

    /** The earliest plausible date (an event's start); on the same year the one with a known day wins. Future dates are data errors. */
    public static Optional<EventDate> pick(Collection<EventDate> dates, int currentYear) {
        return dates.stream()
                .filter(d -> d.year() <= currentYear)
                .min(Comparator.comparingInt(EventDate::year).thenComparing(d -> d.day() == null));
    }
}
