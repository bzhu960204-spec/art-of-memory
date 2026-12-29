package com.memory.service.history;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * Learning topics of the history bank. Every event belongs to one or more topics, so the user can focus on one
 * country or field. A country topic is defined by the states it covers; adding a country is one more entry here.
 */
public final class HistoryTopics {

    public static final String WORLD = "WORLD";
    public static final String CHINA = "CHINA";
    public static final String TECH = "TECH";

    static final String RULER_CATEGORY = "统治者";
    static final String STATE_CATEGORY = "政权兴亡";

    /** Ruler whose accession is an event of a country topic. */
    public record Ruler(String positionId, int minLinks, String titleFormat) {
    }

    /**
     * A class of events searched in every country topic (instances of the class or a subclass); an event belongs to a
     * country when its country (P17), location (P276), the location's country or its period (P2348) is one of the states.
     *
     * @param linkFactor multiplies the topic's threshold, e.g. 2 for disasters so only major ones remain
     * @param byParties  also a country's event when the country took part in it or signed it (P710 / P1891), e.g. a
     *                   treaty signed abroad; not used for wars, whose participants span the world
     */
    public record EventClass(String classId, String category, String titleFormat, int linkFactor, boolean byParties) {

        EventClass(String classId, String category, String titleFormat, int linkFactor) {
            this(classId, category, titleFormat, linkFactor, false);
        }
    }

    /**
     * @param states        country items; events in or of one of them belong to the topic, their founding / end too
     * @param stateClasses  members of these classes are added to {@code states} at sync time (e.g. Chinese dynasties)
     * @param minLinks      minimum Wikipedia language editions of an event of the country
     * @param stateMinLinks minimum language editions of a state whose founding / end becomes an event
     * @param queries       topic-specific queries (used by topics that are not about a country)
     * @param global        world-wide event classes and the "On this day" feed
     */
    public record HistoryTopic(String key, String name, String description, List<String> states, List<String> stateClasses,
                               int minLinks, int stateMinLinks, List<Ruler> rulers, List<ItemQuery> queries, boolean global) {

        boolean isCountry() {
            return !states.isEmpty() || !stateClasses.isEmpty();
        }

        /**
         * Wikidata queries of the topic, in priority order: the first query that finds an item names and categorises it.
         * Events of the country's {@link #COUNTRY_EVENT_CLASSES} are found separately, for all country topics at once.
         */
        List<ItemQuery> itemQueries(Collection<String> allStates) {
            List<ItemQuery> result = new ArrayList<>(queries);
            if (!isCountry()) return result;
            result.add(ItemQuery.states(allStates, false, STATE_CATEGORY, stateMinLinks));
            result.add(ItemQuery.states(allStates, true, STATE_CATEGORY, stateMinLinks));
            rulers.forEach(r -> result.add(ItemQuery.ruler(r.positionId(), r.minLinks(), r.titleFormat())));
            return result;
        }
    }

    /** Event classes of country topics, in priority order (an event in several classes gets the first category). */
    static final List<EventClass> COUNTRY_EVENT_CLASSES = List.of(
            new EventClass("Q1323572", "改革与变法", "%s", 1),
            new EventClass("Q131569", "条约与宣言", "%s", 1, true),
            new EventClass("Q45382", "政变", "%s", 1),
            new EventClass("Q3199915", "屠杀", "%s", 1),
            new EventClass("Q10931", "革命与起义", "%s", 1),
            new EventClass("Q124734", "革命与起义", "%s", 1),
            new EventClass("Q178561", "战役", "%s", 1),
            new EventClass("Q198", "战争", "%s", 1),
            new EventClass("Q350604", "战争", "%s", 1),
            new EventClass("Q645883", "战争", "%s", 1),
            new EventClass("Q49773", "社会运动", "%s", 1),
            new EventClass("Q273120", "社会运动", "%s", 1),
            new EventClass("Q6056746", "社会运动", "%s", 1),
            new EventClass("Q2401485", "探险与远征", "%s", 1),
            new EventClass("Q3241045", "疫病", "%s", 1),
            new EventClass("Q3839081", "灾害", "%s", 2),
            new EventClass("Q8065", "灾害", "%s", 2),
            new EventClass("Q7944", "灾害", "%s", 2),
            new EventClass("Q8068", "灾害", "%s", 2),
            new EventClass("Q168247", "灾害", "%s", 2),
            new EventClass("Q13418847", "历史事件", "%s", 1),
            new EventClass("Q12890393", "历史事件", "%s", 1),
            new EventClass("Q11514315", "历史时期", "%s开始", 1));

    /**
     * Broad class matches also catch these; an item that is also one of them is left out
     * (sporting event, sports season, election, accident, academic conference, festival).
     */
    static final List<String> EXCLUDED_CLASSES = List.of("Q16510064", "Q27020041", "Q40231", "Q171558", "Q2020153", "Q132241");

    /** World-wide event classes; importance thresholds are high because the whole world competes. */
    static final List<ItemQuery> WORLD_QUERIES = List.of(
            ItemQuery.ofClass("Q198", "战争", 30),
            ItemQuery.ofClass("Q350604", "战争", 40),
            ItemQuery.ofClass("Q1006311", "战争", 25),
            ItemQuery.ofClass("Q178561", "战役", 40),
            ItemQuery.ofClass("Q10931", "革命与起义", 25),
            ItemQuery.ofClass("Q124734", "革命与起义", 25),
            ItemQuery.ofClass("Q45382", "政变", 25),
            ItemQuery.ofClass("Q131569", "条约与宣言", 30),
            ItemQuery.ofClass("Q1464916", "条约与宣言", 15),
            ItemQuery.ofClass("Q3199915", "屠杀", 25),
            ItemQuery.ofClass("Q7944", "灾害", 35),
            ItemQuery.ofClass("Q168247", "灾害", 20),
            ItemQuery.ofClass("Q12184", "疫病", 20),
            ItemQuery.ofClass("Q44512", "疫病", 25),
            ItemQuery.ofClass("Q13418847", "历史事件", 30),
            ItemQuery.ofClass("Q49773", "社会运动", 35),
            ItemQuery.founding("Q3024240", "建国与独立", 80));

    /** Inventions and discoveries (places and sports, which also have such a date, are left out), spaceflight, computing, companies. */
    static final List<ItemQuery> TECH_QUERIES = List.of(
            ItemQuery.dated("航天", "", "P619", 40, "%s发射"),
            ItemQuery.dated("计算机与互联网", "?item wdt:P31 wd:Q9143 .", "P571|P577", 60, "%s诞生"),
            ItemQuery.dated("计算机与互联网", "?item wdt:P31/wdt:P279? wd:Q9135 .", "P577|P571", 50, "%s发布"),
            ItemQuery.dated("科技企业", "?item wdt:P31/wdt:P279? wd:Q18388277 .", "P571", 80, "%s成立"),
            ItemQuery.dated("发明与发现", "FILTER NOT EXISTS { ?item wdt:P625 [] } FILTER NOT EXISTS { ?item wdt:P31 wd:Q31629 }", "P575", 85, "%s"))
            .stream().map(q -> q.withLanguages(ItemQuery.ZH_EN)).toList();

    public static final List<HistoryTopic> ALL = List.of(
            new HistoryTopic(WORLD, "世界史", "全球范围的重大事件和维基百科“历史上的今天”精选",
                    List.of(), List.of(), 0, 0, List.of(), WORLD_QUERIES, true),
            new HistoryTopic(CHINA, "中国史", "中国及历代王朝的事件、朝代兴亡、皇帝即位",
                    List.of("Q148", "Q29520", "Q13426199"),
                    // Chinese dynasty, historical Chinese state, the twelve vassal states of the Zhou
                    List.of("Q12857432", "Q50068795", "Q10904438"),
                    10, 35, List.of(new Ruler("Q268218", 30, "%s即位")), List.of(), false),
            new HistoryTopic("USA", "美国史", "美国（含十三殖民地、南方邦联）的事件与历任总统",
                    List.of("Q30", "Q179997", "Q81931"), List.of(),
                    25, 25, List.of(new Ruler("Q11696", 30, "%s就任美国总统")), List.of(), false),
            new HistoryTopic("UK", "英国史", "英格兰、苏格兰、大不列颠及联合王国的事件、君主与首相",
                    List.of("Q145", "Q174193", "Q161885", "Q179876", "Q230791", "Q330362", "Q105313"), List.of(),
                    20, 25, List.of(
                            new Ruler("Q18810062", 40, "%s即位"),
                            new Ruler("Q110324075", 40, "%s即位"),
                            new Ruler("Q111722535", 40, "%s即位"),
                            new Ruler("Q9134365", 40, "%s即位"),
                            new Ruler("Q14211", 70, "%s出任英国首相")), List.of(), false),
            new HistoryTopic("FRANCE", "法国史", "法兰克王国至法兰西第五共和国的事件、君主与总统",
                    List.of("Q142", "Q70972", "Q58296", "Q71084", "Q207162", "Q58202", "Q58326", "Q71092", "Q70802",
                            "Q69808", "Q69829", "Q200686", "Q146246", "Q46370"), List.of(),
                    20, 25, List.of(
                            new Ruler("Q18384454", 40, "%s即位"),
                            new Ruler("Q5373953", 40, "%s称帝"),
                            new Ruler("Q191954", 30, "%s就任法国总统")), List.of(), false),
            new HistoryTopic("RUSSIA", "俄罗斯史", "基辅罗斯、沙俄、俄罗斯帝国、苏联及俄罗斯联邦的事件与领导人",
                    List.of("Q159", "Q34266", "Q15180", "Q2305208", "Q186096", "Q1108445", "Q139319", "Q170770"), List.of(),
                    20, 25, List.of(
                            new Ruler("Q12370489", 30, "%s即位"),
                            new Ruler("Q2618625", 30, "%s即位"),
                            new Ruler("Q1048744", 30, "%s出任苏共最高领导人"),
                            new Ruler("Q218295", 30, "%s就任俄罗斯总统")), List.of(), false),
            new HistoryTopic(TECH, "科技史", "重要发明与发现、航天任务、编程语言与操作系统、科技企业",
                    List.of(), List.of(), 0, 0, List.of(), TECH_QUERIES, false));

    private HistoryTopics() {
    }

    public static Optional<HistoryTopic> find(String key) {
        return ALL.stream().filter(t -> t.key().equals(key)).findFirst();
    }
}
