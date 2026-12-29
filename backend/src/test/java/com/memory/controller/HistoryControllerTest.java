package com.memory.controller;

import com.memory.entity.HistoryEvent;
import com.memory.entity.SrsCard;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class HistoryControllerTest {

    @Autowired
    private MockMvc mvc;
    @Autowired
    private HistoryEventRepository repository;
    @Autowired
    private SrsCardRepository srsCards;

    @BeforeEach
    void seed() {
        repository.deleteAll();
        srsCards.deleteAll();
        event("Q101", "辛亥革命", 1911, 100, "CHINA,WORLD", null, HistoryEvent.Status.ACTIVE);
        event("Q102", "武昌起义", 1911, 90, "WORLD", "Q101", HistoryEvent.Status.ACTIVE);
        event("Q103", "法国大革命", 1789, 80, "WORLD,FRANCE", null, HistoryEvent.Status.ACTIVE);
        event("Q104", "琐碎事件", 1890, 200, "WORLD", null, HistoryEvent.Status.UNIMPORTANT);
    }

    @Test
    void roundSkipsHiddenEventsAndNeverPairsParentWithChild() throws Exception {
        mvc.perform(get("/api/history/round?count=10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.events.length()").value(2))
                .andExpect(jsonPath("$.data.events[*].wikidataId", hasItem("Q103")))
                .andExpect(jsonPath("$.data.events[*].wikidataId", not(hasItem("Q104"))))
                .andExpect(jsonPath("$.data.events[*].wikidataId", either(hasItem("Q101")).or(hasItem("Q102"))))
                .andExpect(jsonPath("$.data.includesLearned").value(false));

        mvc.perform(get("/api/history/round?count=10&topic=CHINA"))
                .andExpect(jsonPath("$.data.events[*].wikidataId", contains("Q101")));
    }

    @Test
    void answeredEventsAreScheduledAndNewEventsComeFirst() throws Exception {
        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON).content("""
                        [{"wikidataId":"Q101","outcome":"WRONG"},{"wikidataId":"Q103","outcome":"KNOWN"},
                         {"wikidataId":"Q999","outcome":"CORRECT"}]
                        """))
                .andExpect(status().isOk());

        assertThat(srsCards.findItemKeysByModuleType("DATES")).containsExactlyInAnyOrder("Q101", "Q103");

        // Q102 is the only unlearned event; its parent Q101 must not join it, so a learned one fills the round
        mvc.perform(get("/api/history/round?count=10"))
                .andExpect(jsonPath("$.data.events[*].wikidataId", contains("Q102", "Q103")))
                .andExpect(jsonPath("$.data.includesLearned").value(true));

        mvc.perform(get("/api/history/stats"))
                .andExpect(jsonPath("$.data.learned").value(2))
                .andExpect(jsonPath("$.data.due").value(0));
    }

    @Test
    void flaggingHidesAnEventFromStatsAndRounds() throws Exception {
        mvc.perform(get("/api/history/stats"))
                .andExpect(jsonPath("$.data.active").value(3))
                .andExpect(jsonPath("$.data.hidden").value(1))
                .andExpect(jsonPath("$.data.categories[0].category").value("革命与起义"))
                .andExpect(jsonPath("$.data.topics[0].key").value("WORLD"))
                .andExpect(jsonPath("$.data.topics[0].count").value(3))
                .andExpect(jsonPath("$.data.topics[1].key").value("CHINA"))
                .andExpect(jsonPath("$.data.topics[1].count").value(1));
        mvc.perform(get("/api/history/stats?topic=FRANCE"))
                .andExpect(jsonPath("$.data.active").value(1))
                .andExpect(jsonPath("$.data.hidden").value(0));

        mvc.perform(put("/api/history/events/Q103/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"WRONG\"}"))
                .andExpect(status().isOk());

        mvc.perform(get("/api/history/stats")).andExpect(jsonPath("$.data.active").value(2));
        mvc.perform(get("/api/history/round?count=10"))
                .andExpect(jsonPath("$.data.events[*].wikidataId", not(hasItem("Q103"))));
    }

    @Test
    void recentPracticeListsRecentlyLearnedEvents() throws Exception {
        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON).content("""
                        [{"wikidataId":"Q101","outcome":"WRONG"},{"wikidataId":"Q102","outcome":"CORRECT"},
                         {"wikidataId":"Q103","outcome":"KNOWN"}]
                        """))
                .andExpect(status().isOk());

        mvc.perform(get("/api/history/recent?days=1"))
                .andExpect(jsonPath("$.data[*].wikidataId", containsInAnyOrder("Q101", "Q102")));
        mvc.perform(get("/api/history/recent?days=1&includeKnown=true"))
                .andExpect(jsonPath("$.data[*].wikidataId", containsInAnyOrder("Q101", "Q102", "Q103")));
        mvc.perform(get("/api/history/recent?days=1&wrongOnly=true"))
                .andExpect(jsonPath("$.data[*].wikidataId", contains("Q101")));
        mvc.perform(get("/api/history/recent?days=1&topic=CHINA"))
                .andExpect(jsonPath("$.data[*].wikidataId", contains("Q101")));
        mvc.perform(get("/api/history/recent?days=1&topic=FRANCE&includeKnown=true"))
                .andExpect(jsonPath("$.data[*].wikidataId", contains("Q103")));

        // Learned before the range or hidden later: left out
        SrsCard old = srsCards.findByModuleTypeAndItemKeyIn("DATES", List.of("Q101")).get(0);
        old.setCreatedTime(LocalDateTime.now().minusDays(10));
        srsCards.save(old);
        mvc.perform(put("/api/history/events/Q102/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"UNIMPORTANT\"}"));
        mvc.perform(get("/api/history/recent?days=7&includeKnown=true"))
                .andExpect(jsonPath("$.data[*].wikidataId", contains("Q103")));
        mvc.perform(get("/api/history/recent?days=14&includeKnown=true"))
                .andExpect(jsonPath("$.data[*].wikidataId", contains("Q103", "Q101")));
    }

    @Test
    void libraryCorrectsFlagsAndLearningProgress() throws Exception {
        mvc.perform(get("/api/history/events?filter=UNIMPORTANT"))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].event.wikidataId").value("Q104"))
                .andExpect(jsonPath("$.data.items[0].status").value("UNIMPORTANT"));
        mvc.perform(put("/api/history/events/Q104/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"ACTIVE\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/history/events?filter=UNIMPORTANT")).andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get("/api/history/events?q=革命&size=1"))
                .andExpect(jsonPath("$.data.total").value(2))
                .andExpect(jsonPath("$.data.items.length()").value(1));
        mvc.perform(get("/api/history/events?topic=CHINA"))
                .andExpect(jsonPath("$.data.items[*].event.wikidataId", contains("Q101")));
        mvc.perform(get("/api/history/events?topic=WORLD")).andExpect(jsonPath("$.data.total").value(4));

        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON)
                .content("[{\"wikidataId\":\"Q103\",\"outcome\":\"KNOWN\"}]"));
        mvc.perform(get("/api/history/events?filter=LEARNED"))
                .andExpect(jsonPath("$.data.items[*].event.wikidataId", contains("Q103")))
                .andExpect(jsonPath("$.data.items[0].knownBefore").value(true))
                .andExpect(jsonPath("$.data.items[0].learnedAt").isNotEmpty());

        mvc.perform(delete("/api/history/events/Q103/progress")).andExpect(status().isOk());
        mvc.perform(get("/api/history/events?filter=LEARNED")).andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(delete("/api/history/events/Q999/progress")).andExpect(status().isNotFound());
        mvc.perform(get("/api/history/events?filter=NOPE")).andExpect(status().isBadRequest());
    }

    @Test
    void dueReviewsFollowTheTopicAndSuffixedKeysAreAccepted() throws Exception {
        event("Q9683-END", "唐朝灭亡", 907, 100, "CHINA", null, HistoryEvent.Status.ACTIVE);
        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON).content("""
                        [{"wikidataId":"Q9683-END","outcome":"WRONG"},{"wikidataId":"Q103","outcome":"WRONG"}]
                        """))
                .andExpect(status().isOk());
        srsCards.findAll().forEach(c -> {
            c.setDueDate(LocalDate.now());
            srsCards.save(c);
        });

        mvc.perform(get("/api/history/due?topic=CHINA")).andExpect(jsonPath("$.data[*].wikidataId", contains("Q9683-END")));
        mvc.perform(get("/api/history/due")).andExpect(jsonPath("$.data.length()").value(2));
        mvc.perform(get("/api/history/stats?topic=CHINA"))
                .andExpect(jsonPath("$.data.learned").value(1))
                .andExpect(jsonPath("$.data.due").value(1));
        mvc.perform(put("/api/history/events/Q9683-END/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"UNIMPORTANT\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/history/due?topic=CHINA")).andExpect(jsonPath("$.data.length()").value(0));
    }

    @Test
    void rejectsInvalidRequests() throws Exception {
        mvc.perform(put("/api/history/events/Q999/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"WRONG\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON).content("[{\"wikidataId\":\"abc\",\"outcome\":\"CORRECT\"}]"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/history/round?count=0")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/history/round?topic=MARS")).andExpect(status().isBadRequest());
    }

    private void event(String id, String title, int year, int importance, String topics, String parent, HistoryEvent.Status status) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setTitle(title);
        e.setYear(year);
        e.setImportance(importance);
        e.setCategory("革命与起义");
        e.setTopics(topics);
        e.setSource("WIKIDATA");
        e.setParentWikidataId(parent);
        e.setStatus(status);
        repository.save(e);
    }
}
