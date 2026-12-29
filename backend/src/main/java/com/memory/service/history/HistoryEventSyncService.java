package com.memory.service.history;

import com.memory.common.BusinessException;
import com.memory.entity.HistoryEvent;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.history.HistoryDates.EventDate;
import com.memory.service.history.HistoryTopics.HistoryTopic;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.HtmlUtils;
import tools.jackson.databind.JsonNode;

import java.time.LocalDateTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Builds the question bank of important real events per learning topic ({@link HistoryTopics}) from two Wikimedia sources:
 * <ol>
 *   <li>Wikidata; importance = number of Wikipedia language editions (sitelinks). World history queries event classes
 *       world-wide, a country topic queries events in or of its states plus the founding / end of the states and the
 *       accession of its rulers, the technology topic queries inventions, spaceflight and computing.</li>
 *   <li>The editor-selected "On this day" events of the Chinese Wikipedia (world history). Each entry links several
 *       pages (people, cities, countries…); the event's subject is the linked item that has a date in the event's year,
 *       and the entry is kept only if that subject is important enough.</li>
 * </ol>
 * Runs in the background. Only the selected topics are synced; existing events are updated in place so user flags and
 * review progress survive a re-sync, and events of other topics are left alone.
 */
@Service
public class HistoryEventSyncService {

    private static final Logger log = LoggerFactory.getLogger(HistoryEventSyncService.class);

    static final String CATEGORY_ON_THIS_DAY = "综合";
    static final String FOUNDING_CATEGORY = "建国与独立";
    /** Country, sovereign state, historical country, state, Chinese dynasty: an "On this day" entry about one is a founding / independence. */
    static final Set<String> STATE_CLASSES = Set.of("Q6256", "Q3624078", "Q3024240", "Q7275", "Q12857432");

    /** Wikidata class → category, used to categorise "On this day" subjects. */
    static final Map<String, String> CATEGORY_BY_CLASS = Stream.concat(
                    HistoryTopics.COUNTRY_EVENT_CLASSES.stream().map(c -> Map.entry(c.classId(), c.category())),
                    Stream.of(Map.entry("Q1006311", "战争"), Map.entry("Q1464916", "条约与宣言"),
                            Map.entry("Q12184", "疫病"), Map.entry("Q44512", "疫病")))
            .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue, (a, b) -> a, LinkedHashMap::new));

    static final int ON_THIS_DAY_MIN_LINKS = 25;
    static final int BATCH_SIZE = 250;
    /** A treaty with more parties and signatories than this is a world-wide convention, not part of a country's history. */
    static final int MAX_PARTIES = 30;
    /** Texts per request to the Chinese Wikipedia converter (two per event: title and description). */
    static final int CONVERT_BATCH_SIZE = 200;
    private static final int ON_THIS_DAY_THREADS = 4;
    /** The Wikidata Query Service allows a few parallel queries per client. */
    private static final int QUERY_THREADS = 3;
    private static final Pattern MISSING_LABEL = Pattern.compile("^Q\\d+$");
    private static final Pattern IMAGE_NOTE = Pattern.compile("[（(]图[）)]");
    /** Calendar pages ("1949年", "前221年", "1940年代", "20世纪", "10月1日") carry dates and many sitelinks but are never the subject. */
    private static final Pattern CALENDAR_PAGE = Pattern.compile("^(公元前|前)?\\d+(年|年代|世纪)$|^\\d{1,2}月\\d{1,2}日$");
    /** Very recent events are not history yet; they stay only if they are clearly major. */
    static final int RECENT_YEARS = 5;
    static final int RECENT_MIN_LINKS = 60;

    /** topics: keys of the topics being synced. */
    public record SyncStatus(boolean running, String phase, int done, int total,
                             LocalDateTime startedAt, LocalDateTime finishedAt,
                             Integer added, Integer updated, Integer removed, Integer eventCount, int failedRequests, String error,
                             List<String> topics) {
        static SyncStatus idle() {
            return new SyncStatus(false, null, 0, 0, null, null, null, null, null, null, 0, null, List.of());
        }
    }

    /** Mutable accumulator of one event during a sync. */
    static final class Candidate {
        /** Event key: the Wikidata id, with a suffix when the item stands for several events (e.g. "Q9683-END"). */
        final String id;
        /** Wikidata item the event is about. */
        String itemId;
        String title;
        String description;
        EventDate date;
        int importance;
        String category;
        final Set<String> topics = new TreeSet<>();
        final Set<String> sources = new TreeSet<>();
        String parent;
        /** Found by a query that needs no check against {@link HistoryTopics#EXCLUDED_CLASSES} (all but country event classes). */
        boolean trusted;

        Candidate(String id) {
            this.id = id;
            this.itemId = id;
        }
    }

    private record TopicQuery(String topic, ItemQuery query) {
    }

    private final WikimediaSource source;
    private final HistoryEventRepository repository;
    private final SrsCardRepository srsCards;
    private final TransactionTemplate transaction;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "history-sync");
        t.setDaemon(true);
        return t;
    });
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final AtomicInteger failedRequests = new AtomicInteger();
    private volatile SyncStatus status = SyncStatus.idle();
    private volatile List<String> syncing = List.of();

    public HistoryEventSyncService(WikimediaSource source, HistoryEventRepository repository, SrsCardRepository srsCards,
                                   TransactionTemplate transaction) {
        this.source = source;
        this.repository = repository;
        this.srsCards = srsCards;
        this.transaction = transaction;
    }

    public SyncStatus status() {
        return status;
    }

    /** Starts a background sync of the given topics (all when empty); fails if one is already running. */
    public SyncStatus start(Collection<String> topicKeys) {
        List<String> topics = validTopics(topicKeys);
        if (!running.compareAndSet(false, true)) {
            throw new BusinessException(HttpStatus.CONFLICT, "题库正在同步中");
        }
        syncing = topics;
        status = new SyncStatus(true, "准备中", 0, 0, LocalDateTime.now(), null, null, null, null, null, 0, null, topics);
        executor.submit(() -> {
            try {
                runSync(topics);
            } finally {
                running.set(false);
            }
        });
        return status;
    }

    static List<String> validTopics(Collection<String> keys) {
        if (keys == null || keys.isEmpty()) return HistoryTopics.ALL.stream().map(HistoryTopic::key).toList();
        for (String key : keys) {
            if (HistoryTopics.find(key).isEmpty()) throw BusinessException.badRequest("未知的学习主题: " + key);
        }
        // Registry order, so query priority does not depend on the request
        return HistoryTopics.ALL.stream().map(HistoryTopic::key).filter(keys::contains).toList();
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    /** Runs a complete sync of all topics synchronously and returns the final status. */
    SyncStatus runSync() {
        return runSync(validTopics(List.of()));
    }

    /** Runs a sync of the given topics synchronously and returns the final status. */
    SyncStatus runSync(List<String> topicKeys) {
        LocalDateTime startedAt = LocalDateTime.now();
        syncing = topicKeys;
        failedRequests.set(0);
        try {
            int currentYear = Year.now().getValue();
            List<HistoryTopic> topics = topicKeys.stream().map(k -> HistoryTopics.find(k).orElseThrow()).toList();
            Map<String, Candidate> candidates = new LinkedHashMap<>();

            progress(startedAt, "查询国家与朝代", 0, 1);
            List<TopicQuery> queries = new ArrayList<>();
            Map<String, Set<String>> statesByTopic = new LinkedHashMap<>();
            for (HistoryTopic topic : topics) {
                Set<String> states = new TreeSet<>(topic.states());
                if (!topic.stateClasses().isEmpty()) states.addAll(fetchStates(topic.stateClasses()));
                if (topic.isCountry()) statesByTopic.put(topic.key(), states);
                topic.itemQueries(states).forEach(q -> queries.add(new TopicQuery(topic.key(), q)));
            }
            List<JsonNode> results = runQueries(queries.stream().map(q -> q.query().sparql()).toList(), "查询 Wikidata", startedAt);
            for (int i = 0; i < queries.size(); i++) {
                if (results.get(i) != null) addResults(candidates, queries.get(i).query(), results.get(i), currentYear, queries.get(i).topic());
            }
            if (!statesByTopic.isEmpty()) {
                addCountryEvents(candidates, topics.stream().filter(HistoryTopic::isCountry).toList(), statesByTopic, currentYear, startedAt);
                removeExcluded(candidates, startedAt);
            }

            if (topicKeys.contains(HistoryTopics.WORLD)) addOnThisDay(candidates, startedAt, currentYear);
            candidates.values().removeIf(c -> c.date.year() > currentYear - RECENT_YEARS && c.importance < RECENT_MIN_LINKS);
            enrich(candidates, startedAt);
            toSimplified(candidates, startedAt);

            if (candidates.isEmpty()) {
                throw new IllegalStateException("没有获取到任何事件，请检查网络连接后重试");
            }
            progress(startedAt, "保存", 0, 1);
            // Only a complete sync can tell which events dropped out of the sources
            boolean complete = failedRequests.get() == 0;
            int[] counts = save(candidates, new HashSet<>(topicKeys), complete);
            status = new SyncStatus(false, "完成", 1, 1, startedAt, LocalDateTime.now(),
                    counts[0], counts[1], counts[2], candidates.size(), failedRequests.get(), null, topicKeys);
            log.info("History sync of {} finished: {} events ({} new, {} updated, {} removed), {} failed requests",
                    topicKeys, candidates.size(), counts[0], counts[1], counts[2], failedRequests.get());
        } catch (RuntimeException e) {
            log.warn("History sync failed", e);
            status = new SyncStatus(false, "失败", 0, 0, startedAt, LocalDateTime.now(),
                    null, null, null, null, failedRequests.get(), e.getMessage(), topicKeys);
        }
        return status;
    }

    private void progress(LocalDateTime startedAt, String phase, int done, int total) {
        status = new SyncStatus(true, phase, done, total, startedAt, null, null, null, null, null, failedRequests.get(), null, syncing);
    }

    private JsonNode trySparql(String query) {
        try {
            return source.sparql(query);
        } catch (RuntimeException e) {
            failedRequests.incrementAndGet();
            log.warn("Wikidata query failed: {}", e.getMessage());
            return null;
        }
    }

    /** Runs the queries a few at a time; results are in query order, null for failed queries. */
    private List<JsonNode> runQueries(List<String> queries, String phase, LocalDateTime startedAt) {
        AtomicInteger done = new AtomicInteger();
        progress(startedAt, phase, 0, queries.size());
        ExecutorService pool = Executors.newFixedThreadPool(QUERY_THREADS);
        try {
            List<Future<JsonNode>> futures = queries.stream().map(q -> pool.submit(() -> {
                JsonNode result = trySparql(q);
                progress(startedAt, phase, done.incrementAndGet(), queries.size());
                return result;
            })).toList();
            List<JsonNode> results = new ArrayList<>();
            for (Future<JsonNode> f : futures) results.add(f.get());
            return results;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("同步被中断", e);
        } catch (ExecutionException e) {
            throw new IllegalStateException(e.getCause());
        } finally {
            pool.shutdownNow();
        }
    }

    /** Members of the given classes, e.g. all Chinese dynasties. */
    private Set<String> fetchStates(List<String> classes) {
        JsonNode result = trySparql("SELECT DISTINCT ?c WHERE { VALUES ?k { " + values(classes) + " } ?c wdt:P31 ?k }");
        Set<String> ids = new HashSet<>();
        if (result != null) bindings(result).forEach(b -> ids.add(entityId(value(b, "c"))));
        return ids;
    }

    static void addResults(Map<String, Candidate> candidates, ItemQuery query, JsonNode result, int currentYear, String topic) {
        Map<String, List<JsonNode>> byItem = new LinkedHashMap<>();
        bindings(result).forEach(b -> byItem.computeIfAbsent(entityId(value(b, "item")), k -> new ArrayList<>()).add(b));

        byItem.forEach((id, rows) -> {
            JsonNode first = rows.get(0);
            String label = value(first, "label");
            if (label == null || MISSING_LABEL.matcher(label).matches()) return;
            List<EventDate> dates = rows.stream()
                    .map(b -> HistoryDates.parse(value(b, "time"), intValue(b, "prec")))
                    .flatMap(Optional::stream).toList();
            Optional<EventDate> date = HistoryDates.pick(dates, currentYear);
            if (date.isEmpty()) return;

            Candidate c = candidates.computeIfAbsent(query.key(id), Candidate::new);
            if (c.title == null) {
                c.itemId = id;
                c.title = query.title(label);
                c.description = value(first, "desc");
                c.date = date.get();
                c.category = query.category();
            }
            c.importance = Math.max(c.importance, intValue(first, "links"));
            c.topics.add(topic);
            c.sources.add("WIKIDATA");
            c.trusted = true;
        });
    }

    /** An item of one of the country event classes: the first class in priority order decides category and threshold. */
    record ClassMatch(HistoryTopics.EventClass eventClass, int links) {
    }

    /**
     * Events of the country event classes for all country topics at once. Filtering by country inside the class query
     * times out for big countries, so: (1) all items of each class above the lowest threshold, world-wide; (2) their
     * countries, locations and periods in batches; (3) labels and dates of the items that belong to a topic.
     */
    private void addCountryEvents(Map<String, Candidate> candidates, List<HistoryTopic> topics, Map<String, Set<String>> statesByTopic,
                                  int currentYear, LocalDateTime startedAt) {
        int minLinks = topics.stream().mapToInt(HistoryTopic::minLinks).min().orElseThrow();
        List<HistoryTopics.EventClass> classes = HistoryTopics.COUNTRY_EVENT_CLASSES;
        List<JsonNode> classResults = runQueries(classes.stream().map(c -> """
                SELECT DISTINCT ?item ?links WHERE { ?item wdt:P31/wdt:P279* wd:%s ; wikibase:sitelinks ?links . FILTER(?links >= %d) }"""
                .formatted(c.classId(), minLinks * c.linkFactor())).toList(), "查询各国事件", startedAt);
        Map<String, ClassMatch> matches = new LinkedHashMap<>();
        for (int i = 0; i < classes.size(); i++) {
            if (classResults.get(i) == null) continue;
            for (JsonNode b : bindings(classResults.get(i))) {
                matches.putIfAbsent(entityId(value(b, "item")), new ClassMatch(classes.get(i), intValue(b, "links")));
            }
        }

        List<List<String>> itemBatches = batches(matches.keySet());
        List<JsonNode> placeResults = runQueries(itemBatches.stream().map(batch -> """
                SELECT ?item ?c ?party WHERE { VALUES ?item { %s }
                  { ?item wdt:P17 ?c } UNION { ?item wdt:P276 ?c } UNION { ?item wdt:P276/wdt:P17 ?c } UNION { ?item wdt:P2348 ?c }
                  UNION { ?item wdt:P710|wdt:P1891 ?c BIND(true AS ?party) } }"""
                .formatted(values(batch))).toList(), "匹配事件所属国家", startedAt);
        Map<String, Set<String>> topicsByItem = topicsOfPlaces(placeResults, matches, topics, statesByTopic);

        List<List<String>> detailBatches = batches(topicsByItem.keySet());
        List<JsonNode> details = runQueries(detailBatches.stream().map(batch -> """
                SELECT ?item ?label ?desc ?time ?prec WHERE {
                  VALUES ?item { %s }
                  ?item p:P585|p:P580 ?st . ?st psv:P585|psv:P580 ?tv . ?tv wikibase:timeValue ?time ; wikibase:timePrecision ?prec .
                  SERVICE wikibase:label { bd:serviceParam wikibase:language "%s". ?item rdfs:label ?label . ?item schema:description ?desc . }
                }""".formatted(values(batch), ItemQuery.ZH)).toList(), "获取各国事件详情", startedAt);
        for (JsonNode result : details) {
            if (result != null) addCountryResults(candidates, result, matches, topicsByItem, currentYear);
        }
    }

    /**
     * The country topics each item belongs to, by its places and (for classes counted by parties) its parties.
     * Multilateral conventions signed by most of the world are nobody's national history, so parties only count when few.
     */
    static Map<String, Set<String>> topicsOfPlaces(List<JsonNode> placeResults, Map<String, ClassMatch> matches,
                                                   List<HistoryTopic> topics, Map<String, Set<String>> statesByTopic) {
        Map<String, Set<String>> places = new LinkedHashMap<>();
        Map<String, Set<String>> parties = new HashMap<>();
        for (JsonNode result : placeResults) {
            if (result == null) continue;
            for (JsonNode b : bindings(result)) {
                String item = entityId(value(b, "item"));
                if (!matches.containsKey(item)) continue;
                (value(b, "party") == null ? places : parties).computeIfAbsent(item, k -> new TreeSet<>()).add(entityId(value(b, "c")));
                places.computeIfAbsent(item, k -> new TreeSet<>());
            }
        }
        Map<String, Set<String>> topicsByItem = new LinkedHashMap<>();
        places.forEach((item, itemPlaces) -> {
            ClassMatch match = matches.get(item);
            Set<String> all = new HashSet<>(itemPlaces);
            Set<String> itemParties = parties.getOrDefault(item, Set.of());
            if (match.eventClass().byParties() && itemParties.size() <= MAX_PARTIES) all.addAll(itemParties);
            for (HistoryTopic topic : topics) {
                if (match.links() >= topic.minLinks() * match.eventClass().linkFactor()
                        && all.stream().anyMatch(statesByTopic.get(topic.key())::contains)) {
                    topicsByItem.computeIfAbsent(item, k -> new TreeSet<>()).add(topic.key());
                }
            }
        });
        return topicsByItem;
    }

    static void addCountryResults(Map<String, Candidate> candidates, JsonNode result, Map<String, ClassMatch> matches,
                                  Map<String, Set<String>> topicsByItem, int currentYear) {
        Map<String, List<JsonNode>> byItem = new LinkedHashMap<>();
        bindings(result).forEach(b -> byItem.computeIfAbsent(entityId(value(b, "item")), k -> new ArrayList<>()).add(b));
        byItem.forEach((id, rows) -> {
            String label = value(rows.get(0), "label");
            if (label == null || MISSING_LABEL.matcher(label).matches()) return;
            Optional<EventDate> date = HistoryDates.pick(rows.stream()
                    .map(b -> HistoryDates.parse(value(b, "time"), intValue(b, "prec")))
                    .flatMap(Optional::stream).toList(), currentYear);
            if (date.isEmpty()) return;
            ClassMatch match = matches.get(id);
            Candidate c = candidates.computeIfAbsent(id, Candidate::new);
            if (c.title == null) {
                c.title = match.eventClass().titleFormat().formatted(label);
                c.description = value(rows.get(0), "desc");
                c.date = date.get();
                c.category = match.eventClass().category();
            }
            c.importance = Math.max(c.importance, match.links());
            c.topics.addAll(topicsByItem.get(id));
            c.sources.add("WIKIDATA");
        });
    }

    /** Drops country events that are also sports events, elections, accidents… (broad class matches catch some). */
    private void removeExcluded(Map<String, Candidate> candidates, LocalDateTime startedAt) {
        List<String> ids = candidates.values().stream().filter(c -> !c.trusted).map(c -> c.itemId).distinct().toList();
        if (ids.isEmpty()) return;
        Map<String, Set<String>> classesByItem = new HashMap<>();
        List<List<String>> itemBatches = batches(ids);
        for (int i = 0; i < itemBatches.size(); i++) {
            progress(startedAt, "排除体育赛事等", i, itemBatches.size());
            JsonNode result = trySparql("SELECT ?item ?cls WHERE { VALUES ?item { " + values(itemBatches.get(i)) + " } ?item wdt:P31 ?cls }");
            if (result == null) continue;
            bindings(result).forEach(b -> classesByItem.computeIfAbsent(entityId(value(b, "item")), k -> new HashSet<>()).add(entityId(value(b, "cls"))));
        }
        Set<String> classes = classesByItem.values().stream().flatMap(Set::stream).collect(Collectors.toCollection(TreeSet::new));
        Set<String> excluded = new HashSet<>();
        for (List<String> batch : batches(classes)) {
            JsonNode result = trySparql("SELECT DISTINCT ?cls WHERE { VALUES ?cls { " + values(batch) + " } VALUES ?bad { "
                    + values(HistoryTopics.EXCLUDED_CLASSES) + " } ?cls wdt:P279* ?bad }");
            if (result != null) bindings(result).forEach(b -> excluded.add(entityId(value(b, "cls"))));
        }
        candidates.values().removeIf(c -> !c.trusted
                && classesByItem.getOrDefault(c.itemId, Set.of()).stream().anyMatch(excluded::contains));
    }

    record DayEvent(int year, int month, int day, String text, List<String> items) {
    }

    private void addOnThisDay(Map<String, Candidate> candidates, LocalDateTime startedAt, int currentYear) {
        List<int[]> days = new ArrayList<>();
        for (int m = 1; m <= 12; m++) {
            int length = YearMonth.of(2024, m).lengthOfMonth(); // leap year, so 29 February is included
            for (int d = 1; d <= length; d++) days.add(new int[]{m, d});
        }
        AtomicInteger done = new AtomicInteger();
        progress(startedAt, "获取历史上的今天", 0, days.size());
        ExecutorService pool = Executors.newFixedThreadPool(ON_THIS_DAY_THREADS);
        List<DayEvent> events = Collections.synchronizedList(new ArrayList<>());
        try {
            List<Future<?>> futures = days.stream().map(md -> pool.submit(() -> {
                try {
                    events.addAll(parseOnThisDay(source.onThisDay(md[0], md[1]), md[0], md[1]));
                } catch (RuntimeException e) {
                    failedRequests.incrementAndGet();
                    log.warn("On this day {}-{} failed: {}", md[0], md[1], e.getMessage());
                }
                progress(startedAt, "获取历史上的今天", done.incrementAndGet(), days.size());
            })).collect(Collectors.toList());
            for (Future<?> f : futures) f.get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("同步被中断", e);
        } catch (ExecutionException e) {
            throw new IllegalStateException(e.getCause());
        } finally {
            pool.shutdownNow();
        }

        Set<String> itemIds = events.stream().flatMap(e -> e.items().stream()).collect(Collectors.toCollection(TreeSet::new));
        Map<String, ItemInfo> info = fetchItemInfo(itemIds, startedAt);
        events.sort(Comparator.comparingInt(DayEvent::month).thenComparingInt(DayEvent::day).thenComparingInt(DayEvent::year));
        for (DayEvent event : events) {
            if (event.year() > currentYear) continue;
            mergeDayEvent(candidates, event, info);
        }
    }

    static List<DayEvent> parseOnThisDay(JsonNode feed, int month, int day) {
        List<DayEvent> result = new ArrayList<>();
        for (JsonNode item : feed.path("selected")) {
            if (!item.path("year").isNumber()) continue;
            String text = IMAGE_NOTE.matcher(item.path("text").asString("")).replaceAll("").trim();
            if (text.isEmpty()) continue;
            List<String> ids = new ArrayList<>();
            for (JsonNode page : item.path("pages")) {
                String id = page.path("wikibase_item").asString("");
                if (!id.isEmpty()) ids.add(id);
            }
            result.add(new DayEvent(item.path("year").asInt(), month, day, text, ids));
        }
        return result;
    }

    record ItemInfo(String label, int links, Set<Integer> years) {
    }

    /** Sitelinks, label and the years of all dates of the given items. */
    private Map<String, ItemInfo> fetchItemInfo(Collection<String> ids, LocalDateTime startedAt) {
        Map<String, ItemInfo> info = new HashMap<>();
        List<List<String>> batches = batches(ids);
        for (int i = 0; i < batches.size(); i++) {
            progress(startedAt, "匹配事件主体", i, batches.size());
            JsonNode result = trySparql("""
                    SELECT ?item ?label ?links ?time ?prec WHERE {
                      VALUES ?item { %s }
                      ?item wikibase:sitelinks ?links .
                      OPTIONAL { ?item p:P585|p:P580|p:P571|p:P1619|p:P577|p:P575 ?st .
                                 ?st psv:P585|psv:P580|psv:P571|psv:P1619|psv:P577|psv:P575 ?tv .
                                 ?tv wikibase:timeValue ?time ; wikibase:timePrecision ?prec . }
                      SERVICE wikibase:label { bd:serviceParam wikibase:language "zh-hans,zh-cn,zh". ?item rdfs:label ?label . }
                    }""".formatted(values(batches.get(i))));
            if (result == null) continue;
            for (JsonNode b : bindings(result)) {
                String id = entityId(value(b, "item"));
                ItemInfo existing = info.computeIfAbsent(id, k -> new ItemInfo(value(b, "label"), intValue(b, "links"), new HashSet<>()));
                HistoryDates.parse(value(b, "time"), intValue(b, "prec")).ifPresent(d -> existing.years().add(d.year()));
            }
        }
        return info;
    }

    /** Keeps the entry if one of its linked items has a date in the event's year and enough sitelinks; that item is the subject. */
    static void mergeDayEvent(Map<String, Candidate> candidates, DayEvent event, Map<String, ItemInfo> info) {
        Optional<Map.Entry<String, ItemInfo>> subject = event.items().stream()
                .filter(info::containsKey)
                .map(id -> Map.entry(id, info.get(id)))
                .filter(e -> e.getValue().label() == null || !CALENDAR_PAGE.matcher(e.getValue().label()).matches())
                .filter(e -> e.getValue().years().contains(event.year()) && e.getValue().links() >= ON_THIS_DAY_MIN_LINKS)
                .max(Comparator.comparingInt(e -> e.getValue().links()));
        if (subject.isEmpty()) return;

        String id = subject.get().getKey();
        Candidate c = candidates.get(id);
        if (c == null) {
            c = new Candidate(id);
            c.title = truncate(event.text(), 200);
            c.date = new EventDate(event.year(), event.month(), event.day());
            c.importance = subject.get().getValue().links();
            c.trusted = true;
            candidates.put(id, c);
        } else if (c.date.year() != event.year() || c.sources.contains("ONTHISDAY")) {
            // A different event about the same subject; the bank holds one event per subject
            return;
        } else if (c.date.day() == null) {
            c.date = new EventDate(event.year(), event.month(), event.day());
        }
        if (c.sources.contains("WIKIDATA")) {
            c.description = truncate(event.text(), 500);
        }
        c.sources.add("ONTHISDAY");
        c.topics.add(HistoryTopics.WORLD);
    }

    /** Adds the category of "On this day" subjects and the parent event (P361). */
    private void enrich(Map<String, Candidate> candidates, LocalDateTime startedAt) {
        List<List<String>> batches = batches(candidates.values().stream().map(c -> c.itemId).distinct().toList());
        for (int i = 0; i < batches.size(); i++) {
            progress(startedAt, "补充分类与上级事件", i, batches.size());
            JsonNode result = trySparql("""
                    SELECT ?item ?parent ?cls WHERE {
                      VALUES ?item { %s }
                      OPTIONAL { ?item wdt:P361 ?parent }
                      OPTIONAL { ?item wdt:P31 ?cls }
                    }""".formatted(values(batches.get(i))));
            if (result != null) applyEnrichment(candidates, result);
        }
        candidates.values().forEach(c -> {
            if (c.category == null) c.category = CATEGORY_ON_THIS_DAY;
        });
    }

    static void applyEnrichment(Map<String, Candidate> candidates, JsonNode result) {
        Map<String, List<Candidate>> byItem = candidates.values().stream().collect(Collectors.groupingBy(c -> c.itemId));
        Map<Candidate, Set<String>> classes = new HashMap<>();
        for (JsonNode b : bindings(result)) {
            for (Candidate c : byItem.getOrDefault(entityId(value(b, "item")), List.of())) {
                String parent = entityId(value(b, "parent"));
                // Suffixed events (a dynasty's end, a ruler's accession) are not part of anything
                if (c.parent == null && c.id.equals(c.itemId) && parent != null && candidates.containsKey(parent) && !parent.equals(c.id)) {
                    c.parent = parent;
                }
                String cls = entityId(value(b, "cls"));
                if (cls != null) classes.computeIfAbsent(c, k -> new HashSet<>()).add(cls);
            }
        }
        // Categories of "On this day" subjects; a state wins over other classes (the entry is about its founding)
        classes.forEach((c, cls) -> {
            if (c.category != null) return;
            if (cls.stream().anyMatch(STATE_CLASSES::contains)) c.category = FOUNDING_CATEGORY;
            else cls.stream().filter(CATEGORY_BY_CLASS::containsKey).findFirst().ifPresent(k -> c.category = CATEGORY_BY_CLASS.get(k));
        });
    }

    /**
     * Wikidata labels often only exist in Traditional Chinese; titles and descriptions are converted with the Chinese
     * Wikipedia's own converter. Optional: on failure the original text stays and the sync is not marked incomplete.
     */
    private void toSimplified(Map<String, Candidate> candidates, LocalDateTime startedAt) {
        List<Candidate> list = candidates.values().stream().filter(c -> c.sources.contains("WIKIDATA")).toList();
        List<String> texts = new ArrayList<>();
        list.forEach(c -> {
            texts.add(c.title);
            texts.add(c.description == null ? "" : c.description);
        });
        List<List<String>> batches = batches(texts, CONVERT_BATCH_SIZE);
        AtomicInteger done = new AtomicInteger();
        progress(startedAt, "转换为简体中文", 0, batches.size());
        ExecutorService pool = Executors.newFixedThreadPool(QUERY_THREADS);
        try {
            List<Future<List<String>>> futures = batches.stream().map(batch -> pool.submit(() -> {
                List<String> converted = null;
                try {
                    converted = convertedLines(source.parseSimplified(simplifyWikitext(batch)), batch.size());
                } catch (RuntimeException e) {
                    log.warn("Conversion to Simplified Chinese failed: {}", e.getMessage());
                }
                progress(startedAt, "转换为简体中文", done.incrementAndGet(), batches.size());
                return converted == null ? batch : converted;
            })).toList();
            int i = 0;
            for (Future<List<String>> f : futures) {
                for (String text : f.get()) {
                    Candidate c = list.get(i / 2);
                    if (i % 2 == 0) c.title = text;
                    else if (c.description != null) c.description = text;
                    i++;
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("同步被中断", e);
        } catch (ExecutionException e) {
            throw new IllegalStateException(e.getCause());
        } finally {
            pool.shutdownNow();
        }
    }

    /**
     * One text per line inside {@code <pre>}, so the parser converts the script but leaves the text otherwise alone.
     * The parser only converts text that contains conversion markup, hence the empty {@code -{}-}.
     */
    static String simplifyWikitext(List<String> texts) {
        return "<pre>-{}-" + texts.stream()
                .map(t -> t.replace('\n', ' ').replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
                .collect(Collectors.joining("\n")) + "</pre>";
    }

    /** The converted lines of a parse result, or null when the result does not have the expected shape. */
    static List<String> convertedLines(JsonNode result, int expected) {
        String html = result == null ? null : result.path("parse").path("text").asString(null);
        if (html == null) return null;
        int start = html.indexOf("<pre>");
        int end = html.lastIndexOf("</pre>");
        if (start < 0 || end < start) return null;
        String[] lines = html.substring(start + "<pre>".length(), end).split("\n", -1);
        if (lines.length != expected) return null;
        return Arrays.stream(lines).map(HtmlUtils::htmlUnescape).toList();
    }

    /**
     * Upserts by event key without touching the user's status flag. The synced topics of an event are replaced by the
     * ones it was found in now and its other topics are kept. When the sync was complete, events that dropped out of
     * all their topics are removed unless the user flagged them or is reviewing them. Returns [added, updated, removed].
     */
    private int[] save(Map<String, Candidate> byId, Set<String> synced, boolean prune) {
        return transaction.execute(tx -> {
            Map<String, HistoryEvent> existing = repository.findAll().stream()
                    .collect(Collectors.toMap(HistoryEvent::getWikidataId, Function.identity()));
            int added = 0;
            List<HistoryEvent> toSave = new ArrayList<>();
            for (Candidate c : byId.values()) {
                HistoryEvent e = existing.get(c.id);
                Set<String> others = new TreeSet<>();
                if (e == null) {
                    e = new HistoryEvent();
                    e.setWikidataId(c.id);
                    added++;
                } else {
                    others.addAll(e.getTopicSet());
                    others.removeAll(synced);
                }
                // "On this day" gives a written sentence and the exact day; a sync without it must not replace them
                boolean keepOnThisDay = e.getSource() != null && e.getSource().contains("ONTHISDAY") && !c.sources.contains("ONTHISDAY");
                if (!keepOnThisDay) {
                    e.setTitle(truncate(c.title, 200));
                    e.setDescription(c.description == null || c.description.isBlank() ? null : truncate(c.description, 500));
                    e.setYear(c.date.year());
                    e.setMonth(c.date.month());
                    e.setDay(c.date.day());
                    e.setCategory(c.category);
                    e.setSource(String.join(",", c.sources));
                    e.setParentWikidataId(c.parent);
                }
                e.setImportance(others.isEmpty() ? c.importance : Math.max(c.importance, e.getImportance()));
                Set<String> topics = new TreeSet<>(others);
                topics.addAll(c.topics);
                e.setTopicSet(topics);
                toSave.add(e);
            }

            int removed = 0;
            if (prune) {
                Set<String> learned = srsCards.findItemKeysByModuleType(HistoryEventService.MODULE.name());
                List<HistoryEvent> stale = new ArrayList<>();
                for (HistoryEvent e : existing.values()) {
                    if (byId.containsKey(e.getWikidataId())) continue;
                    Set<String> remaining = new TreeSet<>(e.getTopicSet());
                    if (!remaining.removeAll(synced)) continue;
                    if (!remaining.isEmpty()) {
                        e.setTopicSet(remaining);
                        toSave.add(e);
                    } else if (e.getStatus() == HistoryEvent.Status.ACTIVE && !learned.contains(e.getWikidataId())) {
                        stale.add(e);
                    }
                    // Flagged or learned events keep their topics, so they stay where the user met them
                }
                repository.deleteAll(stale);
                removed = stale.size();
            }
            repository.saveAll(toSave);
            return new int[]{added, byId.size() - added, removed};
        });
    }

    // ---- JSON helpers ----

    static Iterable<JsonNode> bindings(JsonNode result) {
        return result.path("results").path("bindings");
    }

    static String value(JsonNode binding, String field) {
        JsonNode node = binding.get(field);
        return node == null ? null : node.path("value").asString(null);
    }

    static int intValue(JsonNode binding, String field) {
        String v = value(binding, field);
        return v == null ? 0 : Integer.parseInt(v);
    }

    /** "http://www.wikidata.org/entity/Q42" → "Q42". */
    static String entityId(String uri) {
        return uri == null ? null : uri.substring(uri.lastIndexOf('/') + 1);
    }

    private static String values(Collection<String> ids) {
        return ids.stream().map(id -> "wd:" + id).collect(Collectors.joining(" "));
    }

    private static <T> List<List<T>> batches(Collection<T> items) {
        return batches(items, BATCH_SIZE);
    }

    private static <T> List<List<T>> batches(Collection<T> items, int size) {
        List<T> list = new ArrayList<>(items);
        List<List<T>> result = new ArrayList<>();
        for (int i = 0; i < list.size(); i += size) {
            result.add(list.subList(i, Math.min(list.size(), i + size)));
        }
        return result;
    }

    private static String truncate(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
