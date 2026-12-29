package com.memory.controller;

import com.memory.repository.LocusRepository;
import com.memory.repository.MemoryPalaceRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class MemoryPalaceControllerTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    private MockMvc mvc;
    @Autowired
    private MemoryPalaceRepository palaces;
    @Autowired
    private LocusRepository loci;

    @BeforeEach
    void clean() {
        loci.deleteAll();
        palaces.deleteAll();
    }

    @Test
    void reorderingKeepsLocusStatisticsAndDropsRemovedLoci() throws Exception {
        long palaceId = createPalace("家");
        JsonNode created = putLoci(palaceId, "[{\"name\":\"门口\"},{\"name\":\" 鞋柜 \"},{\"name\":\"沙发\"}]");
        long door = created.get(0).get("id").asLong();
        long shoes = created.get(1).get("id").asLong();
        long sofa = created.get(2).get("id").asLong();

        mvc.perform(post("/api/memory-palaces/" + palaceId + "/usage").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"used\":[" + door + "," + shoes + "],\"wrong\":[" + shoes + "]}"))
                .andExpect(status().isOk());

        // Move the shoe cabinet first, drop the sofa, add a new locus
        putLoci(palaceId, "[{\"id\":" + shoes + ",\"name\":\"鞋柜\"},{\"id\":" + door + ",\"name\":\"大门\"},{\"name\":\"餐桌\",\"note\":\" \"}]");

        mvc.perform(get("/api/memory-palaces/" + palaceId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.loci[*].name", contains("鞋柜", "大门", "餐桌")))
                .andExpect(jsonPath("$.data.loci[*].position", contains(0, 1, 2)))
                .andExpect(jsonPath("$.data.loci[0].useCount").value(1))
                .andExpect(jsonPath("$.data.loci[0].errorCount").value(1))
                .andExpect(jsonPath("$.data.loci[1].useCount").value(1))
                .andExpect(jsonPath("$.data.loci[1].errorCount").value(0))
                .andExpect(jsonPath("$.data.loci[2].useCount").value(0))
                .andExpect(jsonPath("$.data.loci[2].note").doesNotExist());
        assertThat(loci.existsById(sofa)).isFalse();

        mvc.perform(get("/api/memory-palaces"))
                .andExpect(jsonPath("$.data[0].lociCount").value(3));

        mvc.perform(post("/api/memory-palaces/" + palaceId + "/stats/reset")).andExpect(status().isOk());
        mvc.perform(get("/api/memory-palaces/" + palaceId))
                .andExpect(jsonPath("$.data.loci[0].errorCount").value(0))
                .andExpect(jsonPath("$.data.loci[0].useCount").value(0));
    }

    @Test
    void lociOfAnotherPalaceAreNeitherMovedNorCounted() throws Exception {
        long home = createPalace("家");
        long office = createPalace("办公室");
        long desk = putLoci(office, "[{\"name\":\"工位\"}]").get(0).get("id").asLong();

        // An id from another palace is treated as a new locus of this palace
        putLoci(home, "[{\"id\":" + desk + ",\"name\":\"门口\"}]");
        mvc.perform(post("/api/memory-palaces/" + home + "/usage").contentType(MediaType.APPLICATION_JSON)
                .content("{\"used\":[" + desk + "],\"wrong\":[" + desk + "]}"));

        mvc.perform(get("/api/memory-palaces/" + office))
                .andExpect(jsonPath("$.data.loci[0].name").value("工位"))
                .andExpect(jsonPath("$.data.loci[0].errorCount").value(0));
        assertThat(loci.findByPalaceIdOrderByPositionAsc(home)).hasSize(1);
    }

    @Test
    void deletingPalaceDeletesItsLoci() throws Exception {
        long palaceId = createPalace("家");
        putLoci(palaceId, "[{\"name\":\"门口\"}]");

        mvc.perform(delete("/api/memory-palaces/" + palaceId)).andExpect(status().isOk());

        assertThat(loci.count()).isZero();
        mvc.perform(get("/api/memory-palaces/" + palaceId)).andExpect(status().isNotFound());
    }

    @Test
    void rejectsBlankNamesAndUnknownImages() throws Exception {
        mvc.perform(post("/api/memory-palaces").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\" \"}"))
                .andExpect(status().isBadRequest());

        long palaceId = createPalace("家");
        mvc.perform(put("/api/memory-palaces/" + palaceId + "/loci").contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"name\":\"\"}]"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/memory-palaces/" + palaceId + "/loci").contentType(MediaType.APPLICATION_JSON)
                        .content("[{\"name\":\"门口\",\"imageId\":999999}]"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg").value("地点图片不存在"));
    }

    private long createPalace(String name) throws Exception {
        String body = mvc.perform(post("/api/memory-palaces").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body).get("data").get("id").asLong();
    }

    private JsonNode putLoci(long palaceId, String items) throws Exception {
        String body = mvc.perform(put("/api/memory-palaces/" + palaceId + "/loci").contentType(MediaType.APPLICATION_JSON)
                        .content(items))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return JSON.readTree(body).get("data").get("loci");
    }
}
