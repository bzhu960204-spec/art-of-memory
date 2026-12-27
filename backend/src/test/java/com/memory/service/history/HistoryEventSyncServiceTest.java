package com.memory.service.history;

import com.memory.common.ModuleType;
import com.memory.entity.HistoryEvent;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.SrsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDate;
import java.time.Year;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class HistoryEventSyncServiceTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    private HistoryEventRepository repository;
    @Autowired
    private SrsCardRepository srsCards;
    @Autowired
    private SrsService srsService;
    @Autowired
    private TransactionTemplate transaction;

    private final List<String> queries = new ArrayList<>();
    private HistoryEventSyncService service;

    /** Canned Wikimedia responses, chosen by what the query asks for. */
    private final WikimediaSource fake = new WikimediaSource() {
        @Override
        public JsonNode sparql(String query) {
            queries.add(query);
            if (query.contains("SELECT ?c WHERE")) {
                return bindings("{\"c\":" + uri("Q9683") + "}");
            }
            if (query.contains("wdt:P31 wd:Q178561") && !query.contains("wdt:P17")) {
                return bindings(
                        row("Q48314", "滑铁卢战役", "1815-06-18T00:00:00Z", 11, 95),
                        row("Q48314", "滑铁卢战役", "1815-06-01T00:00:00Z", 10, 95),
                        row("Q1", "未来的战役", "2100-01-01T00:00:00Z", 9, 120),
                        row("Q2", "模糊的战役", "1970-01-01T00:00:00Z", 8, 100),
                        row("Q3", "Q3", "1900-01-01T00:00:00Z", 9, 100),
                        row("Q4", "最近的小冲突", (Year.now().getValue() - 1) + "-05-01T00:00:00Z", 11, 30));
            }
            if (query.contains("?item ?label ?links ?time ?prec")) {
                return bindings(
                        row("Q10872057", "开国大典", "1949-10-01T00:00:00Z", 11, 20),
                        row("Q148", "中华人民共和国", "1949-10-01T00:00:00Z", 11, 300),
                        row("Q956", "北京市", "-1044-01-01T00:00:00Z", 9, 250),
                        // Calendar-year items have a date in their year and many sitelinks, but are never the subject
                        row("Q5188", "1949年", "1949-01-01T00:00:00Z", 9, 400));
            }
            if (query.contains("?item ?country ?parent ?cls")) {
                return bindings(
                        "{\"item\":" + uri("Q148") + ",\"country\":" + uri("Q148") + ",\"cls\":" + uri("Q1250791") + "}",
                        "{\"item\":" + uri("Q148") + ",\"country\":" + uri("Q148") + ",\"cls\":" + uri("Q3624078") + "}");
            }
            return bindings();
        }

        @Override
        public JsonNode onThisDay(int month, int day) {
            if (month == 10 && day == 1) {
                return JSON.readTree("""
                        {"selected":[{"year":1949,"text":"毛泽东在开国大典上宣布中华人民共和国成立（图）。",
                          "pages":[{"wikibase_item":"Q5188"},{"wikibase_item":"Q956"},{"wikibase_item":"Q10872057"},{"wikibase_item":"Q148"}]}]}
                        """);
            }
            return JSON.readTree("{\"selected\":[]}");
        }
    };

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        srsCards.deleteAll();
        service = new HistoryEventSyncService(fake, repository, srsCards, transaction);
    }

    @Test
    void buildsTheBankFromWikidataAndOnThisDay() {
        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.error()).isNull();
        assertThat(status.eventCount()).isEqualTo(2);
        assertThat(repository.findAll()).extracting(HistoryEvent::getWikidataId).containsExactlyInAnyOrder("Q48314", "Q148");

        HistoryEvent waterloo = repository.findByWikidataId("Q48314").orElseThrow();
        assertThat(waterloo.getTitle()).isEqualTo("滑铁卢战役");
        assertThat(List.of(waterloo.getYear(), waterloo.getMonth(), waterloo.getDay())).containsExactly(1815, 6, 18);
        assertThat(waterloo.getImportance()).isEqualTo(95);
        assertThat(waterloo.getCategory()).isEqualTo("战役");
        assertThat(waterloo.getChina()).isFalse();

        // The subject is the most linked page with a date in 1949; the year page and Beijing do not match
        HistoryEvent founding = repository.findByWikidataId("Q148").orElseThrow();
        assertThat(founding.getTitle()).isEqualTo("毛泽东在开国大典上宣布中华人民共和国成立。");
        assertThat(List.of(founding.getYear(), founding.getMonth(), founding.getDay())).containsExactly(1949, 10, 1);
        assertThat(founding.getImportance()).isEqualTo(300);
        assertThat(founding.getChina()).isTrue();
        assertThat(founding.getCategory()).isEqualTo("建国与独立");
        assertThat(founding.getSource()).isEqualTo("ONTHISDAY");
    }

    @Test
    void chineseHistoryQueriesAreRestrictedToChinaAndDiscoveredDynasties() {
        service.runSync();

        assertThat(queries).anySatisfy(q -> assertThat(q)
                .contains("wdt:P31 wd:Q178561").contains("wdt:P17").contains("wd:Q9683").contains("wd:Q148")
                .contains("FILTER(?links >= 12)"));
    }

    @Test
    void resyncUpdatesInPlaceAndKeepsUserFlags() {
        service.runSync();
        HistoryEvent waterloo = repository.findByWikidataId("Q48314").orElseThrow();
        waterloo.setStatus(HistoryEvent.Status.UNIMPORTANT);
        repository.save(waterloo);

        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.added()).isZero();
        assertThat(status.updated()).isEqualTo(2);
        assertThat(repository.count()).isEqualTo(2);
        assertThat(repository.findByWikidataId("Q48314").orElseThrow().getStatus()).isEqualTo(HistoryEvent.Status.UNIMPORTANT);
    }

    @Test
    void completeSyncRemovesDroppedEventsUnlessFlaggedOrLearned() {
        stored("Q777", HistoryEvent.Status.ACTIVE);
        stored("Q778", HistoryEvent.Status.UNIMPORTANT);
        stored("Q779", HistoryEvent.Status.ACTIVE);
        srsService.recordRatings(ModuleType.DATES, Map.of("Q779", 1), LocalDate.now());

        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.removed()).isEqualTo(1);
        assertThat(repository.findAll()).extracting(HistoryEvent::getWikidataId)
                .containsExactlyInAnyOrder("Q48314", "Q148", "Q778", "Q779");
    }

    @Test
    void reportsAnErrorWhenNothingCouldBeFetched() {
        service = new HistoryEventSyncService(new WikimediaSource() {
            @Override
            public JsonNode sparql(String query) {
                throw new IllegalStateException("offline");
            }

            @Override
            public JsonNode onThisDay(int month, int day) {
                throw new IllegalStateException("offline");
            }
        }, repository, srsCards, transaction);

        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.running()).isFalse();
        assertThat(status.error()).contains("网络");
        assertThat(status.failedRequests()).isGreaterThan(366);
        assertThat(repository.count()).isZero();
    }

    private void stored(String id, HistoryEvent.Status status) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setTitle("旧事件 " + id);
        e.setYear(1900);
        e.setImportance(50);
        e.setCategory("战争");
        e.setSource("WIKIDATA");
        e.setStatus(status);
        repository.save(e);
    }

    private static String uri(String id) {
        return "{\"value\":\"http://www.wikidata.org/entity/" + id + "\"}";
    }

    private static String row(String id, String label, String time, int precision, int links) {
        String date = time == null ? "" : ",\"time\":{\"value\":\"" + time + "\"},\"prec\":{\"value\":\"" + precision + "\"}";
        return "{\"item\":" + uri(id) + ",\"label\":{\"value\":\"" + label + "\"},\"links\":{\"value\":\"" + links + "\"}" + date + "}";
    }

    private static JsonNode bindings(String... rows) {
        return JSON.readTree("{\"results\":{\"bindings\":[" + String.join(",", rows) + "]}}");
    }
}
