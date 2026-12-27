package com.memory.service.history;

import com.memory.common.BusinessException;
import com.memory.entity.HistoryEvent;
import com.memory.repository.HistoryEventRepository;
import com.memory.repository.SrsCardRepository;
import com.memory.service.history.HistoryDates.EventDate;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

import java.time.LocalDateTime;
import java.time.Year;
import java.time.YearMonth;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Builds the question bank of important real events from two Wikimedia sources:
 * <ol>
 *   <li>Wikidata, queried per event class; importance = number of Wikipedia language editions (sitelinks).
 *       Chinese history is queried separately with a lower threshold because sitelinks favour Western / modern events.</li>
 *   <li>The editor-selected "On this day" events of the Chinese Wikipedia. Each entry links several pages
 *       (people, cities, countries…); the event's subject is the linked item that has a date in the event's year,
 *       and the entry is kept only if that subject is important enough.</li>
 * </ol>
 * Runs in the background; existing events are updated in place so user flags and review progress survive a re-sync.
 */
@Service
public class HistoryEventSyncService {

    private static final Logger log = LoggerFactory.getLogger(HistoryEventSyncService.class);

    record ClassQuery(String classId, String category, int minLinks, String dateProperties, boolean china) {
    }

    static final String EVENT_DATES = "P585|P580";
    static final String CATEGORY_ON_THIS_DAY = "综合";
    static final String FOUNDING_CATEGORY = "建国与独立";
    /** Country, sovereign state, historical country, state, Chinese dynasty: an "On this day" entry about one is a founding / independence. */
    static final Set<String> STATE_CLASSES = Set.of("Q6256", "Q3624078", "Q3024240", "Q7275", "Q12857432");

    static final List<ClassQuery> QUERIES = List.of(
            new ClassQuery("Q198", "战争", 30, EVENT_DATES, false),
            new ClassQuery("Q350604", "战争", 40, EVENT_DATES, false),
            new ClassQuery("Q1006311", "战争", 25, EVENT_DATES, false),
            new ClassQuery("Q178561", "战役", 40, EVENT_DATES, false),
            new ClassQuery("Q10931", "革命与起义", 25, EVENT_DATES, false),
            new ClassQuery("Q124734", "革命与起义", 25, EVENT_DATES, false),
            new ClassQuery("Q45382", "政变", 25, EVENT_DATES, false),
            new ClassQuery("Q131569", "条约与宣言", 30, EVENT_DATES, false),
            new ClassQuery("Q1464916", "条约与宣言", 15, EVENT_DATES, false),
            new ClassQuery("Q3199915", "屠杀", 25, EVENT_DATES, false),
            new ClassQuery("Q7944", "灾害", 35, EVENT_DATES, false),
            new ClassQuery("Q168247", "灾害", 20, EVENT_DATES, false),
            new ClassQuery("Q12184", "疫病", 20, EVENT_DATES, false),
            new ClassQuery("Q44512", "疫病", 25, EVENT_DATES, false),
            new ClassQuery("Q13418847", "历史事件", 30, EVENT_DATES, false),
            new ClassQuery("Q49773", "社会运动", 35, EVENT_DATES, false),
            new ClassQuery("Q3024240", FOUNDING_CATEGORY, 80, "P571", false),
            new ClassQuery("Q12857432", FOUNDING_CATEGORY, 10, "P571", false),
            // Chinese history: same classes, restricted to China / Chinese dynasties, lower threshold
            new ClassQuery("Q178561", "战役", 12, EVENT_DATES, true),
            new ClassQuery("Q198", "战争", 12, EVENT_DATES, true),
            new ClassQuery("Q350604", "战争", 12, EVENT_DATES, true),
            new ClassQuery("Q124734", "革命与起义", 12, EVENT_DATES, true),
            new ClassQuery("Q10931", "革命与起义", 12, EVENT_DATES, true),
            new ClassQuery("Q45382", "政变", 12, EVENT_DATES, true),
            new ClassQuery("Q131569", "条约与宣言", 12, EVENT_DATES, true),
            new ClassQuery("Q3199915", "屠杀", 12, EVENT_DATES, true),
            new ClassQuery("Q7944", "灾害", 20, EVENT_DATES, true),
            new ClassQuery("Q49773", "社会运动", 12, EVENT_DATES, true),
            new ClassQuery("Q13418847", "历史事件", 12, EVENT_DATES, true));

    /** Wikidata class → category, also used to categorise "On this day" subjects. */
    static final Map<String, String> CATEGORY_BY_CLASS = QUERIES.stream()
            .collect(Collectors.toMap(ClassQuery::classId, ClassQuery::category, (a, b) -> a, LinkedHashMap::new));

    static final String CHINESE_DYNASTY = "Q12857432";
    /** People's Republic of China, China, Republic of China (1912–1949); Chinese dynasties are added at runtime. */
    static final Set<String> CHINA_STATES = Set.of("Q148", "Q29520", "Q13426199");
    static final int ON_THIS_DAY_MIN_LINKS = 25;
    static final int BATCH_SIZE = 250;
    private static final int ON_THIS_DAY_THREADS = 4;
    private static final Pattern MISSING_LABEL = Pattern.compile("^Q\\d+$");
    private static final Pattern IMAGE_NOTE = Pattern.compile("[（(]图[）)]");
    /** Calendar pages ("1949年", "前221年", "1940年代", "20世纪", "10月1日") carry dates and many sitelinks but are never the subject. */
    private static final Pattern CALENDAR_PAGE = Pattern.compile("^(公元前|前)?\\d+(年|年代|世纪)$|^\\d{1,2}月\\d{1,2}日$");
    /** Very recent events are not history yet; they stay only if they are clearly major. */
    static final int RECENT_YEARS = 5;
    static final int RECENT_MIN_LINKS = 60;

    public record SyncStatus(boolean running, String phase, int done, int total,
                             LocalDateTime startedAt, LocalDateTime finishedAt,
                             Integer added, Integer updated, Integer removed, Integer eventCount, int failedRequests, String error) {
        static SyncStatus idle() {
            return new SyncStatus(false, null, 0, 0, null, null, null, null, null, null, 0, null);
        }
    }

    /** Mutable accumulator of one event during a sync. */
    static final class Candidate {
        final String id;
        String title;
        String description;
        EventDate date;
        int importance;
        String category;
        boolean china;
        final Set<String> sources = new TreeSet<>();
        String parent;

        Candidate(String id) {
            this.id = id;
        }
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

    /** Starts a background sync; fails if one is already running. */
    public SyncStatus start() {
        if (!running.compareAndSet(false, true)) {
            throw new BusinessException(HttpStatus.CONFLICT, "题库正在同步中");
        }
        status = new SyncStatus(true, "准备中", 0, 0, LocalDateTime.now(), null, null, null, null, null, 0, null);
        executor.submit(() -> {
            try {
                runSync();
            } finally {
                running.set(false);
            }
        });
        return status;
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    /** Runs a complete sync synchronously and returns the final status. */
    SyncStatus runSync() {
        LocalDateTime startedAt = LocalDateTime.now();
        failedRequests.set(0);
        try {
            int currentYear = Year.now().getValue();
            Set<String> chinaStates = new HashSet<>(CHINA_STATES);
            Map<String, Candidate> candidates = new LinkedHashMap<>();

            progress(startedAt, "查询 Wikidata", 0, QUERIES.size() + 1);
            chinaStates.addAll(fetchChineseDynasties());
            String chinaValues = chinaStates.stream().sorted().map(id -> "wd:" + id).collect(Collectors.joining(" "));
            for (int i = 0; i < QUERIES.size(); i++) {
                progress(startedAt, "查询 Wikidata", i + 1, QUERIES.size() + 1);
                ClassQuery query = QUERIES.get(i);
                JsonNode result = trySparql(classQuery(query, chinaValues));
                if (result != null) addClassResults(candidates, query, result, currentYear);
            }

            addOnThisDay(candidates, startedAt, currentYear);
            candidates.values().removeIf(c -> c.date.year() > currentYear - RECENT_YEARS && c.importance < RECENT_MIN_LINKS);
            enrich(candidates, chinaStates, startedAt);

            if (candidates.isEmpty()) {
                throw new IllegalStateException("没有获取到任何事件，请检查网络连接后重试");
            }
            progress(startedAt, "保存", 0, 1);
            // Only a complete sync can tell which events dropped out of the sources
            boolean complete = failedRequests.get() == 0;
            int[] counts = save(candidates, complete);
            status = new SyncStatus(false, "完成", 1, 1, startedAt, LocalDateTime.now(),
                    counts[0], counts[1], counts[2], candidates.size(), failedRequests.get(), null);
            log.info("History sync finished: {} events ({} new, {} updated, {} removed), {} failed requests",
                    candidates.size(), counts[0], counts[1], counts[2], failedRequests.get());
        } catch (RuntimeException e) {
            log.warn("History sync failed", e);
            status = new SyncStatus(false, "失败", 0, 0, startedAt, LocalDateTime.now(),
                    null, null, null, null, failedRequests.get(), e.getMessage());
        }
        return status;
    }

    private void progress(LocalDateTime startedAt, String phase, int done, int total) {
        status = new SyncStatus(true, phase, done, total, startedAt, null, null, null, null, null, failedRequests.get(), null);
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

    private Set<String> fetchChineseDynasties() {
        JsonNode result = trySparql("SELECT ?c WHERE { ?c wdt:P31 wd:" + CHINESE_DYNASTY + " }");
        Set<String> ids = new HashSet<>();
        if (result != null) bindings(result).forEach(b -> ids.add(entityId(value(b, "c"))));
        return ids;
    }

    static String classQuery(ClassQuery q, String chinaValues) {
        String[] props = q.dateProperties().split("\\|");
        String statement = Arrays.stream(props).map(p -> "p:" + p).collect(Collectors.joining("|"));
        String valueNode = Arrays.stream(props).map(p -> "psv:" + p).collect(Collectors.joining("|"));
        String country = q.china() ? "VALUES ?c { " + chinaValues + " } ?item wdt:P17 ?c ." : "";
        return """
                SELECT ?item ?label ?desc ?time ?prec ?links WHERE {
                  %s
                  ?item wdt:P31 wd:%s ; wikibase:sitelinks ?links . FILTER(?links >= %d)
                  ?item %s ?st . ?st %s ?tv . ?tv wikibase:timeValue ?time ; wikibase:timePrecision ?prec .
                  SERVICE wikibase:label { bd:serviceParam wikibase:language "zh-hans,zh-cn,zh". ?item rdfs:label ?label . ?item schema:description ?desc . }
                }""".formatted(country, q.classId(), q.minLinks(), statement, valueNode);
    }

    static void addClassResults(Map<String, Candidate> candidates, ClassQuery query, JsonNode result, int currentYear) {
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

            Candidate c = candidates.computeIfAbsent(id, Candidate::new);
            boolean founding = query.dateProperties().equals("P571");
            if (c.title == null) {
                c.title = founding ? label + "建立" : label;
                c.description = value(first, "desc");
                c.date = date.get();
                c.category = query.category();
            }
            c.importance = Math.max(c.importance, intValue(first, "links"));
            c.china |= query.china() || CHINESE_DYNASTY.equals(query.classId());
            c.sources.add("WIKIDATA");
        });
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
    }

    /** Adds country (China flag), category for "On this day" subjects and the parent event (P361). */
    private void enrich(Map<String, Candidate> candidates, Set<String> chinaStates, LocalDateTime startedAt) {
        List<List<String>> batches = batches(candidates.keySet());
        for (int i = 0; i < batches.size(); i++) {
            progress(startedAt, "补充国家与分类", i, batches.size());
            JsonNode result = trySparql("""
                    SELECT ?item ?country ?parent ?cls WHERE {
                      VALUES ?item { %s }
                      OPTIONAL { ?item wdt:P17 ?country }
                      OPTIONAL { ?item wdt:P361 ?parent }
                      OPTIONAL { ?item wdt:P31 ?cls }
                    }""".formatted(values(batches.get(i))));
            if (result != null) applyEnrichment(candidates, chinaStates, result);
        }
        candidates.values().forEach(c -> {
            if (c.category == null) c.category = CATEGORY_ON_THIS_DAY;
            if (chinaStates.contains(c.id)) c.china = true;
        });
    }

    static void applyEnrichment(Map<String, Candidate> candidates, Set<String> chinaStates, JsonNode result) {
        Map<Candidate, Set<String>> classes = new HashMap<>();
        for (JsonNode b : bindings(result)) {
            Candidate c = candidates.get(entityId(value(b, "item")));
            if (c == null) continue;
            String country = entityId(value(b, "country"));
            if (country != null && chinaStates.contains(country)) c.china = true;
            String parent = entityId(value(b, "parent"));
            if (c.parent == null && parent != null && candidates.containsKey(parent) && !parent.equals(c.id)) c.parent = parent;
            String cls = entityId(value(b, "cls"));
            if (cls != null) classes.computeIfAbsent(c, k -> new HashSet<>()).add(cls);
        }
        // Categories of "On this day" subjects; a state wins over other classes (the entry is about its founding)
        classes.forEach((c, cls) -> {
            if (c.category != null) return;
            if (cls.stream().anyMatch(STATE_CLASSES::contains)) c.category = FOUNDING_CATEGORY;
            else cls.stream().filter(CATEGORY_BY_CLASS::containsKey).findFirst().ifPresent(k -> c.category = CATEGORY_BY_CLASS.get(k));
        });
    }

    /**
     * Upserts by Wikidata id without touching the user's status flag. When the sync was complete, also removes
     * events that are no longer in the sources unless the user flagged them or is reviewing them.
     * Returns [added, updated, removed].
     */
    private int[] save(Map<String, Candidate> byId, boolean prune) {
        Collection<Candidate> candidates = byId.values();
        return transaction.execute(tx -> {
            Map<String, HistoryEvent> existing = new HashMap<>();
            repository.findAll().forEach(e -> existing.put(e.getWikidataId(), e));
            int added = 0;
            List<HistoryEvent> toSave = new ArrayList<>();
            for (Candidate c : candidates) {
                HistoryEvent e = existing.get(c.id);
                if (e == null) {
                    e = new HistoryEvent();
                    e.setWikidataId(c.id);
                    added++;
                }
                e.setTitle(truncate(c.title, 200));
                e.setDescription(c.description == null || c.description.isBlank() ? null : truncate(c.description, 500));
                e.setYear(c.date.year());
                e.setMonth(c.date.month());
                e.setDay(c.date.day());
                e.setImportance(c.importance);
                e.setCategory(c.category);
                e.setChina(c.china);
                e.setSource(String.join(",", c.sources));
                e.setParentWikidataId(c.parent);
                toSave.add(e);
            }
            repository.saveAll(toSave);

            int removed = 0;
            if (prune) {
                Set<String> learned = srsCards.findItemKeysByModuleType(HistoryEventService.MODULE.name());
                List<HistoryEvent> stale = existing.values().stream()
                        .filter(e -> !byId.containsKey(e.getWikidataId()))
                        .filter(e -> e.getStatus() == HistoryEvent.Status.ACTIVE && !learned.contains(e.getWikidataId()))
                        .toList();
                repository.deleteAll(stale);
                removed = stale.size();
            }
            return new int[]{added, toSave.size() - added, removed};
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

    private static String values(List<String> ids) {
        return ids.stream().map(id -> "wd:" + id).collect(Collectors.joining(" "));
    }

    private static <T> List<List<T>> batches(Collection<T> items) {
        List<T> list = new ArrayList<>(items);
        List<List<T>> result = new ArrayList<>();
        for (int i = 0; i < list.size(); i += BATCH_SIZE) {
            result.add(list.subList(i, Math.min(list.size(), i + BATCH_SIZE)));
        }
        return result;
    }

    private static String truncate(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
