package com.memory.service;

import com.memory.dto.SyncDtos.SyncChanges;
import com.memory.dto.SyncDtos.SyncReport;
import com.memory.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/** The sync rules, checked against the fixture shared with the phone app (frontend sync.test.js). */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class SyncServiceTest {

    @Autowired
    private SyncService sync;
    @Autowired
    private JsonMapper json;
    @Autowired
    private KnowledgeDeckRepository decks;
    @Autowired
    private KnowledgeCardRepository cards;
    @Autowired
    private MemoryPalaceRepository palaces;
    @Autowired
    private LocusRepository loci;
    @Autowired
    private SyncTombstoneRepository tombstones;
    @Autowired
    private SrsCardRepository srsCards;

    @BeforeEach
    void clean() {
        loci.deleteAll();
        palaces.deleteAll();
        cards.deleteAll();
        decks.deleteAll();
        tombstones.deleteAll();
        srsCards.deleteAll();
    }

    @Test
    void appliesTheSharedFixtureLikeThePhone() throws IOException {
        JsonNode expected = fixture("expected.json");
        sync.apply(changes("local.json"));

        SyncReport report = sync.apply(changes("incoming.json"));

        ObjectNode actualReport = json.valueToTree(report);
        actualReport.remove("snapshot");
        assertThat(actualReport).isEqualTo(expected.get("report"));
        assertThat(state()).isEqualTo(expected.get("state"));
    }

    @Test
    void applyingTheSameChangesAgainChangesNothing() throws IOException {
        sync.apply(changes("local.json"));
        sync.apply(changes("incoming.json"));

        SyncReport again = sync.apply(changes("incoming.json"));

        assertThat(again.content().values()).allSatisfy(c -> {
            assertThat(c.added()).isZero();
            assertThat(c.updated()).isZero();
            assertThat(c.deleted()).isZero();
        });
        assertThat(again.progress().get("srsCards").updated()).isZero();
    }

    @Test
    void collectingSinceATimeOnlySendsLaterCardsAndDeletions() throws IOException {
        sync.apply(changes("local.json"));

        JsonNode changes = json.valueToTree(sync.collect(java.time.LocalDateTime.parse("2026-01-12T00:00:00")));

        assertThat(changes.get("knowledgeCards").findValuesAsString("uuid")).containsExactly("c5");
        assertThat(changes.get("tombstones").findValuesAsString("syncKey")).containsExactly("c-dead");
        assertThat(changes.get("knowledgeDecks")).hasSize(2);
        assertThat(changes.path("progress").has("words")).isFalse();
    }

    /** The sections of everything collected that the fixture checks. */
    private JsonNode state() {
        JsonNode all = json.valueToTree(sync.collect(null));
        ObjectNode state = json.createObjectNode();
        ArrayNode codes = state.putArray("objectCodes");
        all.get("objectCodes").forEach(c -> {
            if (Set.of("01", "02").contains(c.get("numberString").asString())) codes.add(c);
        });
        for (String key : new String[]{"palaceImages", "knowledgeDecks", "knowledgeCards", "memoryPalaces", "tombstones"}) {
            state.set(key, all.get(key));
        }
        ArrayNode srs = state.putArray("srsCards");
        all.path("progress").get("srsCards").forEach(s -> {
            if ("KNOWLEDGE".equals(s.get("moduleType").asString())) srs.add(s);
        });
        return state;
    }

    private SyncChanges changes(String name) throws IOException {
        return json.treeToValue(fixture(name), SyncChanges.class);
    }

    private JsonNode fixture(String name) throws IOException {
        try (var in = new ClassPathResource("sync/" + name).getInputStream()) {
            return json.readTree(in);
        }
    }
}
