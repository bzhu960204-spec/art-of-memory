package com.memory.service.history;

import tools.jackson.databind.JsonNode;

/** Remote sources of the history question bank. Abstracted so the sync can be tested without network access. */
public interface WikimediaSource {

    /** Runs a query against the Wikidata Query Service and returns the JSON result. */
    JsonNode sparql(String query);

    /** Editor-selected "On this day" events of the Chinese Wikipedia (Simplified Chinese). */
    JsonNode onThisDay(int month, int day);

    /** Renders wikitext with the Chinese Wikipedia parser in the zh-cn variant (converts Traditional to Simplified Chinese). */
    JsonNode parseSimplified(String wikitext);
}
