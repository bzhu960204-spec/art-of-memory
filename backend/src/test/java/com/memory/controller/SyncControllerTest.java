package com.memory.controller;

import com.memory.repository.KnowledgeDeckRepository;
import com.memory.repository.PairedDeviceRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class SyncControllerTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String PHONE = "192.168.1.20";

    @Autowired
    private MockMvc mvc;
    @Autowired
    private PairedDeviceRepository devices;
    @Autowired
    private KnowledgeDeckRepository decks;

    @BeforeEach
    void clean() {
        devices.deleteAll();
    }

    @Test
    void aPhonePairsWithTheCodeShownOnTheComputerAndThenUsesItsToken() throws Exception {
        String code = startPairing().path("code").asString();

        mvc.perform(fromPhone(get("/api/sync/status"))).andExpect(status().isUnauthorized());
        mvc.perform(fromPhone(pair(code.equals("000000") ? "111111" : "000000"))).andExpect(status().isBadRequest());
        String token = data(mvc.perform(fromPhone(pair(code))).andExpect(status().isOk()).andReturn()
                .getResponse().getContentAsString()).path("token").asString();

        mvc.perform(fromPhone(get("/api/sync/status")).header("X-Sync-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.images").isArray());
        // The code works once
        mvc.perform(fromPhone(pair(code))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/sync/overview"))
                .andExpect(jsonPath("$.data.devices[0].name").value("Pixel"));
    }

    @Test
    void tooManyWrongCodesEndThePairing() throws Exception {
        String code = startPairing().path("code").asString();
        String wrong = code.equals("000000") ? "111111" : "000000";
        for (int i = 0; i < 5; i++) mvc.perform(fromPhone(pair(wrong))).andExpect(status().isBadRequest());

        mvc.perform(fromPhone(pair(code))).andExpect(status().isBadRequest());
    }

    @Test
    void otherComputersOnlyReachTheOpenSyncEndpoints() throws Exception {
        mvc.perform(fromPhone(get("/api/sync/hello")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.app").value("art-of-memory"));
        mvc.perform(fromPhone(get("/api/objects/all"))).andExpect(status().isForbidden());
        mvc.perform(fromPhone(post("/api/sync/pairing"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/objects/all")).andExpect(status().isOk());
    }

    @Test
    void theExchangeAppliesThePhonesChangesAndReturnsTheComputers() throws Exception {
        String token = pairedToken();
        String body = """
                {"since":null,"haveImages":[],"changes":{"syncFormat":1,"knowledgeDecks":[
                  {"uuid":"phone-deck","name":"From phone","createdTime":"2026-01-01T10:00:00","updatedTime":"2026-01-01T10:00:00"}]}}""";

        JsonNode response = data(mvc.perform(fromPhone(post("/api/sync/exchange")).header("X-Sync-Token", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());

        assertThat(response.path("report").path("content").path("knowledgeDecks").path("added").asInt()).isEqualTo(1);
        assertThat(response.path("changes").path("knowledgeDecks").findValuesAsString("uuid")).contains("phone-deck");
        assertThat(response.path("watermark").isString()).isTrue();
        assertThat(decks.findAll()).anyMatch(d -> d.getName().equals("From phone"));
        assertThat(devices.findAll().get(0).getLastSyncTime()).isNotNull();
    }

    @Test
    void aRemovedPhoneCanNoLongerSync() throws Exception {
        String token = pairedToken();
        long id = devices.findAll().get(0).getId();

        mvc.perform(delete("/api/sync/devices/" + id)).andExpect(status().isOk());

        mvc.perform(fromPhone(get("/api/sync/status")).header("X-Sync-Token", token)).andExpect(status().isUnauthorized());
    }

    private String pairedToken() throws Exception {
        String code = startPairing().path("code").asString();
        return data(mvc.perform(fromPhone(pair(code))).andReturn().getResponse().getContentAsString()).path("token").asString();
    }

    private JsonNode startPairing() throws Exception {
        JsonNode info = data(mvc.perform(post("/api/sync/pairing")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(info.path("pairingUrl").asString()).startsWith("aom-sync://pair?v=1&id=").contains("&code=" + info.path("code").asString());
        return info;
    }

    private static MockHttpServletRequestBuilder pair(String code) {
        return post("/api/sync/pair").contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"" + code + "\",\"deviceId\":\"phone-1\",\"deviceName\":\"Pixel\"}");
    }

    private static MockHttpServletRequestBuilder fromPhone(MockHttpServletRequestBuilder request) {
        return request.with(r -> {
            r.setRemoteAddr(PHONE);
            return r;
        });
    }

    private static JsonNode data(String body) {
        return JSON.readTree(body).path("data");
    }
}
