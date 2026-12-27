package com.memory.controller;

import com.memory.entity.HistoryEvent;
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
        event("Q101", "辛亥革命", 1911, 100, true, null, HistoryEvent.Status.ACTIVE);
        event("Q102", "武昌起义", 1911, 90, false, "Q101", HistoryEvent.Status.ACTIVE);
        event("Q103", "法国大革命", 1789, 80, false, null, HistoryEvent.Status.ACTIVE);
        event("Q104", "琐碎事件", 1890, 200, false, null, HistoryEvent.Status.UNIMPORTANT);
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

        mvc.perform(get("/api/history/round?count=10&scope=CHINA"))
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
                .andExpect(jsonPath("$.data.china").value(1))
                .andExpect(jsonPath("$.data.hidden").value(1))
                .andExpect(jsonPath("$.data.categories[0].category").value("革命与起义"));

        mvc.perform(put("/api/history/events/Q103/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"WRONG\"}"))
                .andExpect(status().isOk());

        mvc.perform(get("/api/history/stats")).andExpect(jsonPath("$.data.active").value(2));
        mvc.perform(get("/api/history/round?count=10"))
                .andExpect(jsonPath("$.data.events[*].wikidataId", not(hasItem("Q103"))));
    }

    @Test
    void rejectsInvalidRequests() throws Exception {
        mvc.perform(put("/api/history/events/Q999/status").contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"WRONG\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/history/answers").contentType(MediaType.APPLICATION_JSON).content("[{\"wikidataId\":\"abc\",\"outcome\":\"CORRECT\"}]"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/history/round?count=0")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/history/round?scope=MARS")).andExpect(status().isBadRequest());
    }

    private void event(String id, String title, int year, int importance, boolean china, String parent, HistoryEvent.Status status) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setTitle(title);
        e.setYear(year);
        e.setImportance(importance);
        e.setCategory("革命与起义");
        e.setChina(china);
        e.setSource("WIKIDATA");
        e.setParentWikidataId(parent);
        e.setStatus(status);
        repository.save(e);
    }
}
