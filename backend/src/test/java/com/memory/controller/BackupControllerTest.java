package com.memory.controller;

import com.memory.entity.HistoryEvent;
import com.memory.entity.ObjectCode;
import com.memory.entity.PaoCode;
import com.memory.entity.SrsCard;
import com.memory.repository.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Not @Transactional: the import manages its own transactions, and a preview must be seen to roll back. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BackupControllerTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired private MockMvc mvc;
    @Autowired private PaoCodeRepository paoCodes;
    @Autowired private ObjectCodeRepository objectCodes;
    @Autowired private WordRepository words;
    @Autowired private KnowledgeDeckRepository decks;
    @Autowired private KnowledgeCardRepository cards;
    @Autowired private SrsCardRepository srsCards;
    @Autowired private WrongItemRepository wrongItems;
    @Autowired private TrainRecordRepository trainRecords;
    @Autowired private DailyChallengeRepository challenges;
    @Autowired private AchievementRepository achievements;
    @Autowired private StreakRecordRepository streaks;
    @Autowired private MemoryPalaceRepository palaces;
    @Autowired private LocusRepository loci;
    @Autowired private HistoryEventRepository historyEvents;
    @Autowired private PalaceImageRepository palaceImages;
    @Value("${app.data-dir}") private String dataDir;
    @Value("${app.palace-upload-dir}") private String uploadDir;

    private PaoCode pao00;
    private ObjectCode object00;

    @BeforeEach
    void clearUserData() {
        cards.deleteAll();
        decks.deleteAll();
        srsCards.deleteAll();
        wrongItems.deleteAll();
        trainRecords.deleteAll();
        challenges.deleteAll();
        achievements.deleteAll();
        streaks.deleteAll();
        loci.deleteAll();
        palaces.deleteAll();
        palaceImages.deleteAll();
        historyEvents.deleteAll();
        words.findAll().stream().filter(w -> w.getWord().equals("测试新词")).forEach(words::delete);
        pao00 = copy(paoCodes.findByNumberStringIn(List.of("00")).get(0));
        object00 = objectCodes.findByNumberString("00").orElseThrow();
        object00 = copyObject(object00);
    }

    @AfterEach
    void restoreSeedCodes() {
        PaoCode code = paoCodes.findByNumberStringIn(List.of("00")).get(0);
        code.setPerson(pao00.getPerson());
        paoCodes.save(code);
        ObjectCode object = objectCodes.findByNumberString("00").orElseThrow();
        object.setWeight(object00.getWeight());
        objectCodes.save(object);
        clearUserData();
    }

    @Test
    void importsTheSharedFixtureWithTheReportTheMobileAppAlsoProduces() throws Exception {
        String file = resource("backup/desktop-v1.json");
        JsonNode expected = JSON.readTree(resource("backup/expected-reports.json"));

        assertReport(file, expected.path("first"));

        assertThat(paoCodes.findByNumberStringIn(List.of("00")).get(0).getPerson()).isEqualTo("天文学家");
        assertThat(objectCodes.findByNumberString("00").orElseThrow().getWeight()).isEqualTo(3);
        // The knowledge review follows its card, whose id differs from the file's
        Long cardId = cards.findAll().get(0).getId();
        assertThat(srsCards.findByModuleTypeAndItemKeyIn("KNOWLEDGE", List.of(String.valueOf(cardId)))).hasSize(1);
        assertThat(decks.findAll().get(0).getUuid()).isNotBlank();
        var palace = palaces.findAll().get(0);
        assertThat(loci.findByPalaceIdOrderByPositionAsc(palace.getId()))
                .extracting(l -> l.getName() + ":" + l.getUseCount() + ":" + l.getImageId())
                .containsExactly("门口:3:null", "鞋柜:2:null");
        var streak = streaks.findFirstByOrderByIdAsc().orElseThrow();
        assertThat(List.of(streak.getCurrentStreak(), streak.getLongestStreak())).containsExactly(5, 9);
        assertThat(streak.getLastTrainDate()).isEqualTo(LocalDate.of(2026, 12, 19));

        // Importing the same file again changes nothing
        assertReport(file, expected.path("again"));
        assertThat(trainRecords.count()).isEqualTo(2);
    }

    @Test
    void previewReportsTheChangesWithoutApplyingThem() throws Exception {
        mvc.perform(post("/api/backup/import/preview").contentType(MediaType.APPLICATION_JSON)
                        .content(resource("backup/desktop-v1.json")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sections.trainRecords.added").value(2))
                .andExpect(jsonPath("$.data.snapshot").doesNotExist());

        assertThat(trainRecords.count()).isZero();
        assertThat(decks.count()).isZero();
        assertThat(paoCodes.findByNumberStringIn(List.of("00")).get(0).getPerson()).isEqualTo(pao00.getPerson());
    }

    @Test
    void anImportFirstSavesASnapshotOfTheCurrentData() throws Exception {
        String body = mvc.perform(post("/api/backup/import").contentType(MediaType.APPLICATION_JSON)
                        .content(resource("backup/desktop-v1.json")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);

        Path snapshot = Path.of(JSON.readTree(body).path("data").path("snapshot").asString());
        assertThat(snapshot).startsWith(Path.of(dataDir, "backups").toAbsolutePath()).exists();
        assertThat(JSON.readTree(Files.readString(snapshot)).path("data").path("trainRecords").size()).isZero();
    }

    @Test
    void theNewerReviewWinsAndLocalFlagsOnHistoryEventsAreKept() throws Exception {
        SrsCard card = new SrsCard();
        card.setModuleType("PAO");
        card.setItemKey("12");
        card.setDueDate(LocalDate.of(2027, 1, 30));
        card.setIntervalDays(40);
        card.setLastReviewed(LocalDateTime.of(2026, 12, 21, 8, 0));
        srsCards.save(card);
        HistoryEvent flagged = event("Q100", "UNIMPORTANT");
        HistoryEvent active = event("Q200", "ACTIVE");
        historyEvents.saveAll(List.of(flagged, active));

        mvc.perform(post("/api/backup/import").contentType(MediaType.APPLICATION_JSON).content("""
                {"formatVersion":2,"kind":"history-bank","source":"desktop","data":{"historyEvents":[
                  {"wikidataId":"Q100","title":"新标题","year":1900,"status":"ACTIVE","topics":"CHINA"},
                  {"wikidataId":"Q200","title":"事件","year":1901,"status":"WRONG","topics":"WORLD"},
                  {"wikidataId":"Q300","title":"新事件","year":-221,"category":"政权兴亡","importance":80,"topics":"CHINA"}
                ]}}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.kind").value("history-bank"))
                .andExpect(jsonPath("$.data.sections.historyEvents.added").value(1))
                .andExpect(jsonPath("$.data.sections.historyEvents.updated").value(2));
        mvc.perform(post("/api/backup/import").contentType(MediaType.APPLICATION_JSON)
                        .content(resource("backup/desktop-v1.json")))
                .andExpect(status().isOk());

        assertThat(historyEvents.findByWikidataId("Q100").orElseThrow())
                .extracting(HistoryEvent::getTitle, HistoryEvent::getStatus, HistoryEvent::getTopics)
                .containsExactly("新标题", HistoryEvent.Status.UNIMPORTANT, "CHINA,WORLD");
        assertThat(historyEvents.findByWikidataId("Q200").orElseThrow().getStatus()).isEqualTo(HistoryEvent.Status.WRONG);
        // The file's review of "12" is older than the local one
        assertThat(srsCards.findByModuleTypeAndItemKeyIn("PAO", List.of("12")).get(0).getIntervalDays()).isEqualTo(40);
    }

    @Test
    void exportsFormat2WithTheHistoryBankAndStableDeckIds() throws Exception {
        mvc.perform(post("/api/knowledge/decks").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"英语\"}"))
                .andExpect(status().isOk());
        historyEvents.save(event("Q100", "WRONG"));

        mvc.perform(get("/api/backup/export"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.formatVersion").value(2))
                .andExpect(jsonPath("$.kind").value("full-backup"))
                .andExpect(jsonPath("$.source").value("desktop"))
                .andExpect(jsonPath("$.data.knowledgeDecks[0].uuid", matchesPattern("[0-9a-f-]{36}")))
                .andExpect(jsonPath("$.data.historyEvents[0].wikidataId").value("Q100"))
                .andExpect(jsonPath("$.data.historyTopics[*].key", hasItem("CHINA")));
        mvc.perform(get("/api/backup/export").param("format", "1"))
                .andExpect(jsonPath("$.formatVersion").value(1))
                .andExpect(jsonPath("$.historyEventFlags[0].status").value("WRONG"))
                .andExpect(jsonPath("$.data").doesNotExist());
        mvc.perform(get("/api/backup/history-bank"))
                .andExpect(jsonPath("$.kind").value("history-bank"))
                .andExpect(jsonPath("$.data.historyEvents", hasSize(1)))
                .andExpect(jsonPath("$.data.trainRecords").doesNotExist());
    }

    @Test
    void palacePacksBringTheirPicturesAndAPreviewWritesNoFile() throws Exception {
        String file = resource("backup/palace-pack.json");
        JsonNode expected = JSON.readTree(resource("backup/expected-reports.json"));
        Path picture = Path.of(uploadDir, "3f1c2a9e-1111-4c2b-9d7e-aaaaaaaaaaaa.png");
        Files.deleteIfExists(picture);

        mvc.perform(post("/api/backup/import/preview").contentType(MediaType.APPLICATION_JSON).content(file))
                .andExpect(jsonPath("$.data.sections.palaceImages.added").value(1));
        assertThat(picture).doesNotExist();

        assertReport(file, expected.path("palacePackFirst"));
        assertThat(picture).exists();
        var image = palaceImages.findAll().stream().filter(i -> i.getFileName().equals(picture.getFileName().toString())).findFirst().orElseThrow();
        var route = loci.findByPalaceIdOrderByPositionAsc(palaces.findAll().get(0).getId());
        assertThat(route).extracting(l -> l.getName() + ":" + l.getImageId())
                .containsExactly("电梯:null", "鞋柜:" + image.getId(), "前台:null");

        assertReport(file, expected.path("palacePackAgain"));

        mvc.perform(get("/api/backup/palaces"))
                .andExpect(jsonPath("$.kind").value("palace-pack"))
                .andExpect(jsonPath("$.data.palaceImages", hasSize(1)))
                .andExpect(jsonPath("$.data.palaceImages[0].data", startsWith("data:image/png;base64,iVBORw0KGgo")))
                .andExpect(jsonPath("$.data.palaceLoci", hasSize(3)));
        Files.deleteIfExists(picture);
    }

    @Test
    void rejectsFilesItCannotImport() throws Exception {
        expectRejected("not json", "有效的 JSON");
        expectRejected("{\"hello\":1}", "不是闪电记忆大师的备份文件");
        expectRejected("{\"formatVersion\":9,\"data\":{}}", "版本过新");
        expectRejected("{\"formatVersion\":2,\"kind\":\"knowledge-deck\",\"data\":{}}", "不支持导入这类文件");
        expectRejected("{\"formatVersion\":1,\"paoCodes\":{\"x\":1}}", "paoCodes 格式错误");
    }

    private void expectRejected(String body, String message) throws Exception {
        mvc.perform(post("/api/backup/import/preview").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.msg", containsString(message)));
    }

    private void assertReport(String file, JsonNode expected) throws Exception {
        ResultActions result = mvc.perform(post("/api/backup/import").contentType(MediaType.APPLICATION_JSON).content(file))
                .andExpect(status().isOk());
        JsonNode sections = JSON.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8))
                .path("data").path("sections");
        List<String> actual = new ArrayList<>();
        List<String> wanted = new ArrayList<>();
        for (Map.Entry<String, JsonNode> e : sections.properties()) {
            JsonNode c = e.getValue();
            actual.add(e.getKey() + "=" + List.of(c.path("added").asInt(), c.path("updated").asInt(),
                    c.path("unchanged").asInt(), c.path("skipped").asInt()));
        }
        for (Map.Entry<String, JsonNode> e : expected.properties()) {
            List<Integer> counts = new ArrayList<>();
            e.getValue().forEach(n -> counts.add(n.asInt()));
            wanted.add(e.getKey() + "=" + counts);
        }
        assertThat(actual).containsExactlyInAnyOrderElementsOf(wanted);
    }

    private static HistoryEvent event(String id, String status) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setTitle("事件");
        e.setYear(1900);
        e.setImportance(50);
        e.setCategory("战争");
        e.setTopics("WORLD");
        e.setSource("WIKIDATA");
        e.setStatus(HistoryEvent.Status.valueOf(status));
        return e;
    }

    private static PaoCode copy(PaoCode code) {
        PaoCode c = new PaoCode();
        c.setPerson(code.getPerson());
        return c;
    }

    private static ObjectCode copyObject(ObjectCode code) {
        ObjectCode c = new ObjectCode();
        c.setWeight(code.getWeight());
        return c;
    }

    private static String resource(String path) throws IOException {
        return new ClassPathResource(path).getContentAsString(StandardCharsets.UTF_8);
    }
}
