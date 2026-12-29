package com.memory.service.history;

import java.util.Arrays;
import java.util.Collection;
import java.util.stream.Collectors;

/**
 * One Wikidata query of the history bank: items matching {@code pattern} with a date, each becoming one event.
 *
 * @param category       category of the events found
 * @param pattern        SPARQL graph pattern binding {@code ?item}
 * @param dateStatement  pattern binding {@code ?st}, the statement that holds the date
 * @param dateValue      property path from {@code ?st} to the full time value
 * @param minLinks       minimum number of Wikipedia language editions (sitelinks)
 * @param titleFormat    event title, {@code %s} is the item label
 * @param keySuffix      appended to the Wikidata id when the item already stands for another event (e.g. a dynasty's end), or null
 * @param languages      label languages in order of preference
 */
public record ItemQuery(String category, String pattern, String dateStatement, String dateValue, int minLinks,
                        String titleFormat, String keySuffix, String languages) {

    /** Chinese labels in any script; items without one are left out. */
    static final String ZH = "zh-hans,zh-cn,zh,zh-sg,zh-hant,zh-tw,zh-hk";
    /** Chinese, falling back to English: technical names (Python, Linux) often only have an English label. */
    static final String ZH_EN = ZH + ",en";
    static final String EVENT_DATES = "P585|P580";

    /** Items with a date in one of the given properties, e.g. "P585|P580". */
    static ItemQuery dated(String category, String pattern, String dateProperties, int minLinks, String titleFormat) {
        return new ItemQuery(category, pattern, statement(dateProperties), valuePath(dateProperties), minLinks, titleFormat, null, ZH);
    }

    /** Instances of a class (exact class, no subclasses) dated by an event date. */
    static ItemQuery ofClass(String classId, String category, int minLinks) {
        return dated(category, "?item wdt:P31 wd:" + classId + " .", EVENT_DATES, minLinks, "%s");
    }

    /** Founding of instances of a class, e.g. countries. */
    static ItemQuery founding(String classId, String category, int minLinks) {
        return dated(category, "?item wdt:P31 wd:" + classId + " .", "P571", minLinks, "%s建立");
    }

    /** First accession of the holders of a position (or a subclass of it), dated by the start time qualifier. */
    static ItemQuery ruler(String positionId, int minLinks, String titleFormat) {
        return new ItemQuery(HistoryTopics.RULER_CATEGORY, "",
                "?item p:P39 ?st . ?st ps:P39/wdt:P279* wd:" + positionId + " .", "pqv:P580",
                minLinks, titleFormat, "RULE", ZH);
    }

    /** Founding (P571) or dissolution (P576) of the given states; dissolution gets its own event key. */
    static ItemQuery states(Collection<String> stateIds, boolean end, String category, int minLinks) {
        String values = "VALUES ?item { " + stateIds.stream().sorted().map(id -> "wd:" + id).collect(Collectors.joining(" ")) + " }";
        return end
                ? new ItemQuery(category, values, statement("P576"), valuePath("P576"), minLinks, "%s灭亡", "END", ZH)
                : dated(category, values, "P571", minLinks, "%s建立");
    }

    ItemQuery withLanguages(String languages) {
        return new ItemQuery(category, pattern, dateStatement, dateValue, minLinks, titleFormat, keySuffix, languages);
    }


    /** Event key of an item found by this query. */
    String key(String itemId) {
        return keySuffix == null ? itemId : itemId + "-" + keySuffix;
    }

    String title(String label) {
        return titleFormat.formatted(label);
    }

    String sparql() {
        return """
                SELECT ?item ?label ?desc ?time ?prec ?links WHERE {
                  %s
                  ?item wikibase:sitelinks ?links . FILTER(?links >= %d)
                  %s ?st %s ?tv . ?tv wikibase:timeValue ?time ; wikibase:timePrecision ?prec .
                  SERVICE wikibase:label { bd:serviceParam wikibase:language "%s". ?item rdfs:label ?label . ?item schema:description ?desc . }
                }""".formatted(pattern, minLinks, dateStatement, dateValue, languages);
    }

    private static String statement(String dateProperties) {
        return "?item " + Arrays.stream(dateProperties.split("\\|")).map(p -> "p:" + p).collect(Collectors.joining("|")) + " ?st .";
    }

    private static String valuePath(String dateProperties) {
        return Arrays.stream(dateProperties.split("\\|")).map(p -> "psv:" + p).collect(Collectors.joining("|"));
    }
}
