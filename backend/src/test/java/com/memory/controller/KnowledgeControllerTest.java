package com.memory.controller;

import com.memory.repository.KnowledgeCardRepository;
import com.memory.repository.KnowledgeDeckRepository;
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
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class KnowledgeControllerTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    private MockMvc mvc;
    @Autowired
    private KnowledgeDeckRepository decks;
    @Autowired
    private KnowledgeCardRepository cards;
    @Autowired
    private SrsCardRepository srsCards;

    private long deckId;

    @BeforeEach
    void createDeck() throws Exception {
        cards.deleteAll();
        decks.deleteAll();
        srsCards.deleteAll();
        String body = mvc.perform(post("/api/knowledge/decks").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"科技常识\",\"topic\":\"TECH\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        deckId = JSON.readTree(body).path("data").path("id").asLong();
    }

    @Test
    void importAddsNewCardsAndUpdatesCardsWithTheSameQuestion() throws Exception {
        importCards("""
                [{"question":"HTTP 默认端口？","answer":"80"},{"question":"TCP 握手几次？","answer":"2"}]""");
        mvc.perform(post("/api/knowledge/decks/" + deckId + "/import").contentType(MediaType.APPLICATION_JSON).content("""
                        [{"question":" TCP 握手几次？ ","answer":"3","note":"SYN, SYN-ACK, ACK"},{"question":"HTTPS 默认端口？","answer":"443"}]"""))
                .andExpect(jsonPath("$.data.added").value(1))
                .andExpect(jsonPath("$.data.updated").value(1));

        mvc.perform(get("/api/knowledge/decks/" + deckId + "/cards"))
                .andExpect(jsonPath("$.data.length()").value(3))
                .andExpect(jsonPath("$.data[1].answer").value("3"))
                .andExpect(jsonPath("$.data[1].note").value("SYN, SYN-ACK, ACK"));
        mvc.perform(get("/api/knowledge/decks"))
                .andExpect(jsonPath("$.data[0].cards").value(3))
                .andExpect(jsonPath("$.data[0].fresh").value(3))
                .andExpect(jsonPath("$.data[0].topic").value("TECH"));
    }

    @Test
    void studiedCardsLeaveTheNewPileAndComeBackWhenDue() throws Exception {
        importCards("""
                [{"question":"Q1","answer":"A1"},{"question":"Q2","answer":"A2"},{"question":"Q3","answer":"A3"}]""");
        long first = cards.findByDeckIdOrderByIdAsc(deckId).get(0).getId();
        long second = cards.findByDeckIdOrderByIdAsc(deckId).get(1).getId();

        mvc.perform(get("/api/knowledge/session?deckId=" + deckId + "&newLimit=2"))
                .andExpect(jsonPath("$.data.fresh[*].question", contains("Q1", "Q2")))
                .andExpect(jsonPath("$.data.due.length()").value(0));

        // Only the first rating of a card counts: Q1 is forgotten, then remembered on the retry
        mvc.perform(post("/api/knowledge/reviews").contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"cardId\":" + first + ",\"rating\":3},{\"cardId\":" + second + ",\"rating\":1},{\"cardId\":" + first + ",\"rating\":1}]"))
                .andExpect(status().isOk());
        assertThat(srsCards.findByModuleTypeAndItemKeyIn("KNOWLEDGE", java.util.List.of(String.valueOf(first))).get(0).getRepetitions()).isZero();

        mvc.perform(get("/api/knowledge/session?deckId=" + deckId))
                .andExpect(jsonPath("$.data.fresh[*].question", contains("Q3")))
                .andExpect(jsonPath("$.data.due.length()").value(0));
        srsCards.findAll().forEach(c -> {
            c.setDueDate(LocalDate.now());
            srsCards.save(c);
        });
        mvc.perform(get("/api/knowledge/session"))
                .andExpect(jsonPath("$.data.due.length()").value(2));
        mvc.perform(get("/api/knowledge/decks"))
                .andExpect(jsonPath("$.data[0].learned").value(2))
                .andExpect(jsonPath("$.data[0].due").value(2));

        // Deleting a card or resetting it forgets its schedule
        mvc.perform(delete("/api/knowledge/cards/" + first + "/progress")).andExpect(status().isOk());
        mvc.perform(delete("/api/knowledge/cards/" + second)).andExpect(status().isOk());
        assertThat(srsCards.findItemKeysByModuleType("KNOWLEDGE")).isEmpty();
    }

    @Test
    void suspendedCardsAreNotStudied() throws Exception {
        importCards("[{\"question\":\"Q1\",\"answer\":\"A1\"}]");
        long id = cards.findByDeckIdOrderByIdAsc(deckId).get(0).getId();
        mvc.perform(put("/api/knowledge/cards/" + id).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Q1\",\"answer\":\"A1\",\"suspended\":true}"))
                .andExpect(jsonPath("$.data.suspended").value(true));
        mvc.perform(get("/api/knowledge/session")).andExpect(jsonPath("$.data.fresh.length()").value(0));
    }

    @Test
    void deletingADeckDeletesItsCardsAndSchedules() throws Exception {
        importCards("[{\"question\":\"Q1\",\"answer\":\"A1\"}]");
        long id = cards.findByDeckIdOrderByIdAsc(deckId).get(0).getId();
        mvc.perform(post("/api/knowledge/reviews").contentType(MediaType.APPLICATION_JSON).content("[{\"cardId\":" + id + ",\"rating\":1}]"));

        mvc.perform(delete("/api/knowledge/decks/" + deckId)).andExpect(status().isOk());

        assertThat(cards.count()).isZero();
        assertThat(srsCards.findItemKeysByModuleType("KNOWLEDGE")).isEmpty();
    }

    @Test
    void rejectsInvalidRequests() throws Exception {
        mvc.perform(post("/api/knowledge/decks").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"X\",\"topic\":\"MARS\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/knowledge/decks").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\" \"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/knowledge/decks/" + deckId + "/import").contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"question\":\"Q\",\"answer\":\"\"}]"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/knowledge/reviews").contentType(MediaType.APPLICATION_JSON).content("[{\"cardId\":1,\"rating\":4}]"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/knowledge/decks/999999/cards")).andExpect(status().isNotFound());
    }

    private void importCards(String json) throws Exception {
        mvc.perform(post("/api/knowledge/decks/" + deckId + "/import").contentType(MediaType.APPLICATION_JSON).content(json))
                .andExpect(status().isOk());
    }
}
