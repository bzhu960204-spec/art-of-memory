package com.memory.service.history;

import com.memory.common.ModuleType;
import com.memory.entity.HistoryEvent;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.SrsService;
import com.memory.service.history.HistoryEventSyncService.ClassMatch;
import com.memory.service.history.HistoryTopics.EventClass;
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
import java.util.*;
import java.util.stream.IntStream;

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

    private final List<String> queries = Collections.synchronizedList(new ArrayList<>());
    private HistoryEventSyncService service;

    /** Labels and dates of the country events, returned by the detail query for the requested items. */
    private static final Map<String, String> DETAILS = Map.of(
            "Q830059", row("Q830059", "赤壁之战", "0208-01-01T00:00:00Z", 9, 38),
            "Q5000", row("Q5000", "北京马拉松", "1981-09-27T00:00:00Z", 11, 40),
            "Q238262", row("Q238262", "南京條約", "1842-08-29T00:00:00Z", 11, 53),
            "Q672556", row("Q672556", "國際公約", "1950-01-01T00:00:00Z", 9, 90));

    /** Canned Wikimedia responses, chosen by what the query asks for. */
    private final WikimediaSource fake = new WikimediaSource() {
        @Override
        public JsonNode sparql(String query) {
            queries.add(query);
            if (query.startsWith("SELECT DISTINCT ?c WHERE")) {
                return bindings("{\"c\":" + uri("Q9683") + "}");
            }
            // World history: exact class
            if (query.contains("wdt:P31 wd:Q178561 .")) {
                return bindings(
                        row("Q48314", "滑铁卢战役", "1815-06-18T00:00:00Z", 11, 95),
                        row("Q48314", "滑铁卢战役", "1815-06-01T00:00:00Z", 10, 95),
                        row("Q1", "未来的战役", "2100-01-01T00:00:00Z", 9, 120),
                        row("Q2", "模糊的战役", "1970-01-01T00:00:00Z", 8, 100),
                        row("Q3", "Q3", "1900-01-01T00:00:00Z", 9, 100),
                        row("Q4", "最近的小冲突", (Year.now().getValue() - 1) + "-05-01T00:00:00Z", 11, 30));
            }
            // Founding / end of the Chinese states (the discovered dynasty is included)
            if (query.contains("wd:Q9683") && query.contains("p:P571")) {
                return bindings(row("Q9683", "唐朝", "0618-06-18T00:00:00Z", 9, 120));
            }
            if (query.contains("wd:Q9683") && query.contains("p:P576")) {
                return bindings(row("Q9683", "唐朝", "0907-01-01T00:00:00Z", 9, 120));
            }
            if (query.contains("ps:P39/wdt:P279* wd:Q268218")) {
                return bindings(row("Q9701", "唐太宗", "0626-09-04T00:00:00Z", 9, 70),
                        row("Q9701", "唐太宗", "0627-01-01T00:00:00Z", 9, 70));
            }
            // Country events: world-wide class members, then their places, then details
            if (query.contains("wdt:P31/wdt:P279* wd:Q178561 ;")) {
                return bindings(links("Q830059", 38), links("Q5000", 40), links("Q5001", 12));
            }
            if (query.contains("wdt:P31/wdt:P279* wd:Q131569 ;")) {
                return bindings(links("Q238262", 53), links("Q672556", 90));
            }
            if (query.contains("SELECT ?item ?c ?party")) {
                List<String> rows = new ArrayList<>(List.of(place("Q830059", "Q148"), place("Q5000", "Q148"), place("Q5001", "Q30"),
                        party("Q238262", "Q145"), party("Q238262", "Q9683")));
                // A world-wide convention: China is one of many parties
                IntStream.range(0, 40).forEach(i -> rows.add(party("Q672556", "Q" + (900000 + i))));
                rows.add(party("Q672556", "Q148"));
                return bindings(rows.toArray(String[]::new));
            }
            if (query.startsWith("SELECT ?item ?label ?desc ?time ?prec")) {
                return bindings(DETAILS.entrySet().stream().filter(e -> query.contains("wd:" + e.getKey() + " ") || query.contains("wd:" + e.getKey() + "}"))
                        .map(Map.Entry::getValue).toArray(String[]::new));
            }
            if (query.startsWith("SELECT ?item ?cls WHERE")) {
                return bindings("{\"item\":" + uri("Q5000") + ",\"cls\":" + uri("Q99") + "}",
                        "{\"item\":" + uri("Q830059") + ",\"cls\":" + uri("Q178561") + "}");
            }
            if (query.startsWith("SELECT DISTINCT ?cls WHERE")) {
                return query.contains("wd:Q99") ? bindings("{\"cls\":" + uri("Q99") + "}") : bindings();
            }
            if (query.contains("?item ?label ?links ?time ?prec")) {
                return bindings(
                        row("Q10872057", "开国大典", "1949-10-01T00:00:00Z", 11, 20),
                        row("Q148", "中华人民共和国", "1949-10-01T00:00:00Z", 11, 300),
                        row("Q956", "北京市", "-1044-01-01T00:00:00Z", 9, 250),
                        // Calendar-year items have a date in their year and many sitelinks, but are never the subject
                        row("Q5188", "1949年", "1949-01-01T00:00:00Z", 9, 400));
            }
            if (query.contains("?item ?parent ?cls")) {
                return bindings(
                        "{\"item\":" + uri("Q148") + ",\"cls\":" + uri("Q1250791") + "}",
                        "{\"item\":" + uri("Q148") + ",\"cls\":" + uri("Q3624078") + "}");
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

        /** Converts the Traditional characters used in the test data, inside the HTML the real parser returns. */
        @Override
        public JsonNode parseSimplified(String wikitext) {
            String html = "<div class=\"mw-parser-output\">" + wikitext.replace("-{}-", "").replace("條", "条").replace("約", "约") + "</div>";
            return JSON.createObjectNode().set("parse", JSON.createObjectNode().put("text", html));
        }
    };

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        srsCards.deleteAll();
        queries.clear();
        service = new HistoryEventSyncService(fake, repository, srsCards, transaction);
    }

    @Test
    void buildsTheBankOfEveryTopic() {
        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.error()).isNull();
        assertThat(status.topics()).containsExactly("WORLD", "CHINA", "USA", "UK", "FRANCE", "RUSSIA", "TECH");
        assertThat(repository.findAll()).extracting(HistoryEvent::getWikidataId)
                .containsExactlyInAnyOrder("Q48314", "Q148", "Q9683", "Q9683-END", "Q9701-RULE", "Q830059", "Q238262");

        HistoryEvent waterloo = repository.findByWikidataId("Q48314").orElseThrow();
        assertThat(waterloo.getTitle()).isEqualTo("滑铁卢战役");
        assertThat(List.of(waterloo.getYear(), waterloo.getMonth(), waterloo.getDay())).containsExactly(1815, 6, 18);
        assertThat(waterloo.getImportance()).isEqualTo(95);
        assertThat(waterloo.getCategory()).isEqualTo("战役");
        assertThat(waterloo.getTopicSet()).containsExactly("WORLD");

        // The subject is the most linked page with a date in 1949; the year page and Beijing do not match
        HistoryEvent founding = repository.findByWikidataId("Q148").orElseThrow();
        assertThat(founding.getTitle()).isEqualTo("毛泽东在开国大典上宣布中华人民共和国成立。");
        assertThat(List.of(founding.getYear(), founding.getMonth(), founding.getDay())).containsExactly(1949, 10, 1);
        assertThat(founding.getCategory()).isEqualTo("建国与独立");
        assertThat(founding.getTopicSet()).containsExactly("WORLD");
    }

    @Test
    void countryTopicsGetStatesRulersAndEventsInTheCountry() {
        service.runSync(List.of("CHINA", "USA"));

        HistoryEvent tang = repository.findByWikidataId("Q9683").orElseThrow();
        assertThat(List.of(tang.getTitle(), tang.getCategory(), tang.getYear())).containsExactly("唐朝建立", "政权兴亡", 618);
        assertThat(tang.getTopicSet()).containsExactly("CHINA");
        assertThat(repository.findByWikidataId("Q9683-END").orElseThrow().getTitle()).isEqualTo("唐朝灭亡");
        // A ruler's first accession
        HistoryEvent ruler = repository.findByWikidataId("Q9701-RULE").orElseThrow();
        assertThat(List.of(ruler.getTitle(), ruler.getCategory(), ruler.getYear())).containsExactly("唐太宗即位", "统治者", 626);

        HistoryEvent chibi = repository.findByWikidataId("Q830059").orElseThrow();
        assertThat(List.of(chibi.getTitle(), chibi.getCategory(), chibi.getYear())).containsExactly("赤壁之战", "战役", 208);
        assertThat(chibi.getTopicSet()).containsExactly("CHINA");
        // Signed by a Chinese state: a treaty counts by its parties, and its Traditional label is converted
        HistoryEvent nanking = repository.findByWikidataId("Q238262").orElseThrow();
        assertThat(nanking.getTitle()).isEqualTo("南京条约");
        assertThat(nanking.getTopicSet()).containsExactly("CHINA");

        // Q5000 is also a sports event, Q5001 is below the US threshold, Q672556 is a world-wide convention
        assertThat(repository.findAll()).extracting(HistoryEvent::getWikidataId).doesNotContain("Q5000", "Q5001", "Q672556");
        // Discovered dynasties join the topic's states; the country filter runs outside the slow class query
        assertThat(queries).anySatisfy(q -> assertThat(q).contains("p:P571").contains("wd:Q9683").contains("wd:Q148").contains("FILTER(?links >= 35)"));
        assertThat(queries).noneMatch(q -> q.contains("wdt:P31/wdt:P279*") && q.contains("wdt:P17"));
    }

    @Test
    void syncingSomeTopicsLeavesTheOthersAlone() {
        stored("Q777", HistoryEvent.Status.ACTIVE, "CHINA,USA");
        stored("Q778", HistoryEvent.Status.ACTIVE, "CHINA");
        stored("Q779", HistoryEvent.Status.ACTIVE, "WORLD");

        HistoryEventSyncService.SyncStatus status = service.runSync(List.of("CHINA"));

        assertThat(status.removed()).isEqualTo(1);
        assertThat(repository.findByWikidataId("Q777").orElseThrow().getTopicSet()).containsExactly("USA");
        assertThat(repository.findByWikidataId("Q778")).isEmpty();
        assertThat(repository.findByWikidataId("Q779").orElseThrow().getTopicSet()).containsExactly("WORLD");
        assertThat(queries).noneMatch(q -> q.contains("wdt:P31 wd:Q178561 ."));
    }

    @Test
    void resyncUpdatesInPlaceAndKeepsUserFlags() {
        service.runSync(List.of("WORLD"));
        HistoryEvent waterloo = repository.findByWikidataId("Q48314").orElseThrow();
        waterloo.setStatus(HistoryEvent.Status.UNIMPORTANT);
        repository.save(waterloo);

        HistoryEventSyncService.SyncStatus status = service.runSync(List.of("WORLD"));

        assertThat(status.added()).isZero();
        assertThat(status.updated()).isEqualTo(2);
        assertThat(repository.count()).isEqualTo(2);
        assertThat(repository.findByWikidataId("Q48314").orElseThrow().getStatus()).isEqualTo(HistoryEvent.Status.UNIMPORTANT);
    }

    @Test
    void completeSyncRemovesDroppedEventsUnlessFlaggedOrLearned() {
        stored("Q777", HistoryEvent.Status.ACTIVE, "WORLD");
        stored("Q778", HistoryEvent.Status.UNIMPORTANT, "WORLD");
        stored("Q779", HistoryEvent.Status.ACTIVE, "WORLD");
        srsService.recordRatings(ModuleType.DATES, Map.of("Q779", 1), LocalDate.now());

        HistoryEventSyncService.SyncStatus status = service.runSync(List.of("WORLD"));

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

            @Override
            public JsonNode parseSimplified(String wikitext) {
                throw new IllegalStateException("offline");
            }
        }, repository, srsCards, transaction);

        HistoryEventSyncService.SyncStatus status = service.runSync();

        assertThat(status.running()).isFalse();
        assertThat(status.error()).contains("网络");
        assertThat(status.failedRequests()).isGreaterThan(366);
        assertThat(repository.count()).isZero();
    }

    @Test
    void conversionKeepsOneTextPerLineAndRejectsUnexpectedShapes() {
        String wikitext = HistoryEventSyncService.simplifyWikitext(List.of("美國 & <b>", ""));
        assertThat(wikitext).isEqualTo("<pre>-{}-美國 &amp; &lt;b&gt;\n</pre>");

        JsonNode result = JSON.readTree("{\"parse\":{\"text\":\"<div><pre>美国 &amp; &lt;b&gt;\\n</pre></div>\"}}");
        assertThat(HistoryEventSyncService.convertedLines(result, 2)).containsExactly("美国 & <b>", "");
        assertThat(HistoryEventSyncService.convertedLines(result, 3)).isNull();
    }

    @Test
    void unknownTopicsAreRejected() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> HistoryEventSyncService.validTopics(List.of("MARS")))
                .hasMessageContaining("MARS");
        assertThat(HistoryEventSyncService.validTopics(List.of("TECH", "CHINA"))).containsExactly("CHINA", "TECH");
    }

    @Test
    void treatiesCountByTheirPartiesButWarsDoNot() {
        HistoryTopics.HistoryTopic china = HistoryTopics.find("CHINA").orElseThrow();
        EventClass war = HistoryTopics.COUNTRY_EVENT_CLASSES.stream().filter(c -> c.classId().equals("Q198")).findFirst().orElseThrow();
        EventClass treaty = HistoryTopics.COUNTRY_EVENT_CLASSES.stream().filter(c -> c.classId().equals("Q131569")).findFirst().orElseThrow();
        Map<String, ClassMatch> matches = Map.of("Q1", new ClassMatch(war, 50), "Q2", new ClassMatch(treaty, 50));
        JsonNode places = bindings(party("Q1", "Q148"), party("Q2", "Q148"));

        Map<String, Set<String>> topics = HistoryEventSyncService.topicsOfPlaces(List.of(places), matches, List.of(china),
                Map.of("CHINA", Set.of("Q148")));

        assertThat(topics).containsOnlyKeys("Q2");
    }

    private void stored(String id, HistoryEvent.Status status, String topics) {
        HistoryEvent e = new HistoryEvent();
        e.setWikidataId(id);
        e.setTitle("旧事件 " + id);
        e.setYear(1900);
        e.setImportance(50);
        e.setCategory("战争");
        e.setSource("WIKIDATA");
        e.setTopics(topics);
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

    private static String links(String id, int links) {
        return "{\"item\":" + uri(id) + ",\"links\":{\"value\":\"" + links + "\"}}";
    }

    private static String place(String id, String country) {
        return "{\"item\":" + uri(id) + ",\"c\":" + uri(country) + "}";
    }

    private static String party(String id, String country) {
        return "{\"item\":" + uri(id) + ",\"c\":" + uri(country) + ",\"party\":{\"value\":\"true\"}}";
    }

    private static JsonNode bindings(String... rows) {
        return JSON.readTree("{\"results\":{\"bindings\":[" + String.join(",", rows) + "]}}");
    }
}
