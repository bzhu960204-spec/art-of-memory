package com.memory.service.history;

import com.memory.entity.HistoryEvent;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class HistoryEventServiceTest {

    @Test
    void ranksEventsWithinTheirCategorySoHighlyLinkedCategoriesDoNotCrowdOutOthers() {
        List<HistoryEvent> events = new ArrayList<>();
        for (int i = 0; i < 60; i++) events.add(event("Q" + (1000 + i), "建国与独立", 300 + i));
        events.add(event("Q1", "战役", 20));
        events.add(event("Q2", "战役", 22));
        events.add(event("Q3", "战役", 21));

        List<String> ordered = HistoryEventService.byCategoryRank(events).stream().map(HistoryEvent::getWikidataId).toList();

        // Rank 0 of both categories first, most linked first
        assertThat(ordered.subList(0, 2)).containsExactly("Q1059", "Q2");
        // The second battle (rank 1/3) comes before two thirds of the independence days
        assertThat(ordered.indexOf("Q3")).isLessThan(25);
        assertThat(ordered).hasSize(63);
    }

    private static HistoryEvent event(String id, String category, int importance) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setCategory(category);
        e.setImportance(importance);
        return e;
    }
}
