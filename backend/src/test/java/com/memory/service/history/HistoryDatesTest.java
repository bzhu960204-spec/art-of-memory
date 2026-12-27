package com.memory.service.history;

import com.memory.service.history.HistoryDates.EventDate;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

class HistoryDatesTest {

    @Test
    void parsesDaysAfterGregorianAdoptionAndYearsBefore() {
        assertThat(HistoryDates.parse("1789-07-14T00:00:00Z", 11)).contains(new EventDate(1789, 7, 14));
        // Wikidata normalises old dates to the proleptic Gregorian calendar, so the day is not the conventional one
        assertThat(HistoryDates.parse("1066-10-20T00:00:00Z", 11)).contains(new EventDate(1066, null, null));
        assertThat(HistoryDates.parse("1815-06-01T00:00:00Z", 10)).contains(new EventDate(1815, null, null));
    }

    @Test
    void convertsAstronomicalBcYearsToHistoricalNumbering() {
        assertThat(HistoryDates.parse("-0479-08-06T00:00:00Z", 11)).contains(new EventDate(-480, null, null));
        assertThat(HistoryDates.parse("0000-01-01T00:00:00Z", 9)).contains(new EventDate(-1, null, null));
    }

    @Test
    void rejectsVagueDates() {
        assertThat(HistoryDates.parse("1970-01-01T00:00:00Z", 8)).isEmpty();
        assertThat(HistoryDates.parse(null, 11)).isEmpty();
    }

    @Test
    void picksTheEarliestPlausibleDatePreferringAKnownDay() {
        List<EventDate> dates = List.of(new EventDate(2100, null, null), new EventDate(1922, null, null),
                new EventDate(1922, 12, 30), new EventDate(1923, 7, 6));
        assertThat(HistoryDates.pick(dates, 2026)).contains(new EventDate(1922, 12, 30));
        assertThat(HistoryDates.pick(List.of(new EventDate(2100, null, null)), 2026)).isEqualTo(Optional.empty());
    }
}
