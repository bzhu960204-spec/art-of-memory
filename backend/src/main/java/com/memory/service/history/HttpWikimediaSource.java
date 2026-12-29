package com.memory.service.history;

import com.memory.service.ProxySettingsService;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

@Component
public class HttpWikimediaSource implements WikimediaSource {

    // Wikimedia requires an identifying User-Agent for API clients
    public static final String USER_AGENT = "ArtOfMemory/1.0 (local memory trainer; https://github.com/bzhu960204-spec/art-of-memory)";
    private static final String SPARQL_ENDPOINT = "https://query.wikidata.org/sparql";
    private static final String ON_THIS_DAY = "https://api.wikimedia.org/feed/v1/wikipedia/zh/onthisday/selected/%02d/%02d";
    private static final String ZH_API = "https://zh.wikipedia.org/w/api.php";
    private static final int ATTEMPTS = 3;

    private final HttpClient http;
    private final JsonMapper json = JsonMapper.builder().build();

    public HttpWikimediaSource(ProxySettingsService proxySettings) {
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(20))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .proxy(proxySettings.selector())
                .build();
    }

    @Override
    public JsonNode sparql(String query) {
        // POST because the VALUES lists of batch queries exceed URL length limits
        HttpRequest request = HttpRequest.newBuilder(URI.create(SPARQL_ENDPOINT))
                .timeout(Duration.ofSeconds(90))
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/sparql-results+json")
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString("query=" + URLEncoder.encode(query, StandardCharsets.UTF_8)))
                .build();
        return send(request);
    }

    @Override
    public JsonNode onThisDay(int month, int day) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(ON_THIS_DAY.formatted(month, day)))
                .timeout(Duration.ofSeconds(30))
                .header("User-Agent", USER_AGENT)
                // Server-side conversion of the mixed Traditional/Simplified text to Simplified Chinese
                .header("Accept-Language", "zh-cn")
                .GET()
                .build();
        return send(request);
    }

    @Override
    public JsonNode parseSimplified(String wikitext) {
        String form = "action=parse&format=json&formatversion=2&contentmodel=wikitext&variant=zh-cn&prop=text&disablelimitreport=1&text="
                + URLEncoder.encode(wikitext, StandardCharsets.UTF_8);
        HttpRequest request = HttpRequest.newBuilder(URI.create(ZH_API))
                .timeout(Duration.ofSeconds(60))
                .header("User-Agent", USER_AGENT)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();
        return send(request);
    }

    private JsonNode send(HttpRequest request) {
        RuntimeException last = null;
        for (int attempt = 1; attempt <= ATTEMPTS; attempt++) {
            try {
                HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (response.statusCode() == 200) {
                    return json.readTree(response.body());
                }
                last = new IllegalStateException("HTTP " + response.statusCode() + " from " + request.uri().getHost());
                // 4xx other than rate limiting will not succeed on retry
                if (response.statusCode() >= 400 && response.statusCode() < 500 && response.statusCode() != 429) break;
            } catch (IOException e) {
                last = new IllegalStateException("无法连接 " + request.uri().getHost() + ": " + e.getMessage(), e);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("同步被中断", e);
            }
            sleep(2000L * attempt);
        }
        throw last;
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
