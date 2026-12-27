package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.dto.SettingsDtos.ProxyMode;
import com.memory.dto.SettingsDtos.ProxySettings;
import com.memory.dto.SettingsDtos.ProxyTestResult;
import com.memory.dto.SettingsDtos.ProxyView;
import com.memory.entity.AppSetting;
import com.memory.repository.AppSettingRepository;
import com.memory.service.history.HttpWikimediaSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Network proxy used for outbound requests (syncing the history bank from Wikimedia).
 * Priority: setting saved in the UI, then the APP_HTTP_PROXY environment variable, then the system proxy.
 */
@Service
public class ProxySettingsService {

    static final String MODE_KEY = "proxy.mode";
    static final String ADDRESS_KEY = "proxy.address";
    private static final URI TEST_URI = URI.create("https://query.wikidata.org/sparql?query=ASK%7B%7D");

    private final AppSettingRepository settings;
    private final String envProxy;

    public ProxySettingsService(AppSettingRepository settings, @Value("${app.http-proxy:}") String envProxy) {
        this.settings = settings;
        this.envProxy = envProxy == null || envProxy.isBlank() ? null : normalize(envProxy);
    }

    public ProxyView view() {
        ProxySettings current = current();
        return new ProxyView(current.mode(), current.address(), envProxy, describe(ProxySelector.getDefault()));
    }

    @Transactional
    public ProxyView update(ProxySettings request) {
        ProxySettings valid = validate(request);
        settings.save(new AppSetting(MODE_KEY, valid.mode().name()));
        settings.save(new AppSetting(ADDRESS_KEY, valid.address()));
        return view();
    }

    /** Settings currently in effect; read on every request so changes apply without a restart. */
    public ProxySettings current() {
        Map<String, String> saved = settings.findAllById(List.of(MODE_KEY, ADDRESS_KEY)).stream()
                .filter(s -> s.getValue() != null)
                .collect(Collectors.toMap(AppSetting::getKey, AppSetting::getValue));
        ProxyMode mode = parseMode(saved.get(MODE_KEY));
        String address = saved.get(ADDRESS_KEY);
        if (mode == null || (mode == ProxyMode.MANUAL && address == null)) {
            return envProxy != null ? new ProxySettings(ProxyMode.MANUAL, envProxy) : new ProxySettings(ProxyMode.SYSTEM, address);
        }
        return new ProxySettings(mode, address);
    }

    /** A selector that follows the current settings, for long-lived HTTP clients. */
    public ProxySelector selector() {
        return new ProxySelector() {
            @Override
            public List<Proxy> select(URI uri) {
                return selectorFor(current()).select(uri);
            }

            @Override
            public void connectFailed(URI uri, SocketAddress address, IOException e) {
                selectorFor(current()).connectFailed(uri, address, e);
            }
        };
    }

    /** Tries to reach Wikidata through the given (possibly unsaved) settings. */
    public ProxyTestResult test(ProxySettings request) {
        ProxySettings valid = validate(request);
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .proxy(selectorFor(valid))
                .build();
        HttpRequest httpRequest = HttpRequest.newBuilder(TEST_URI)
                .timeout(Duration.ofSeconds(20))
                .header("User-Agent", HttpWikimediaSource.USER_AGENT)
                .header("Accept", "application/sparql-results+json")
                .GET()
                .build();
        long start = System.nanoTime();
        try {
            HttpResponse<Void> response = client.send(httpRequest, HttpResponse.BodyHandlers.discarding());
            long latency = (System.nanoTime() - start) / 1_000_000;
            if (response.statusCode() == 200) return new ProxyTestResult(true, latency, "连接成功");
            return new ProxyTestResult(false, latency, "Wikidata 返回 HTTP " + response.statusCode());
        } catch (IOException e) {
            return new ProxyTestResult(false, (System.nanoTime() - start) / 1_000_000, "无法连接 Wikidata：" + describeFailure(e, valid.mode()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return new ProxyTestResult(false, 0, "测试被中断");
        }
    }

    static ProxySelector selectorFor(ProxySettings settings) {
        return switch (settings.mode()) {
            case SYSTEM -> ProxySelector.getDefault();
            case NONE -> HttpClient.Builder.NO_PROXY;
            case MANUAL -> {
                URI uri = URI.create(settings.address());
                String host = uri.getHost().replaceAll("^\\[|]$", "");
                yield ProxySelector.of(new InetSocketAddress(host, uri.getPort()));
            }
        };
    }

    private static ProxySettings validate(ProxySettings request) {
        String address = request.address() == null || request.address().isBlank() ? null : normalize(request.address());
        if (request.mode() == ProxyMode.MANUAL && address == null) {
            throw BusinessException.badRequest("手动代理需要填写代理地址，例如 http://127.0.0.1:7890");
        }
        return new ProxySettings(request.mode(), address);
    }

    /** Accepts {@code host:port} or {@code http://host:port} and returns the latter. */
    static String normalize(String raw) {
        String trimmed = raw.trim();
        String withScheme = trimmed.contains("://") ? trimmed : "http://" + trimmed;
        URI uri;
        try {
            uri = URI.create(withScheme);
        } catch (IllegalArgumentException e) {
            throw invalidAddress(raw);
        }
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http")) {
            throw BusinessException.badRequest("只支持 HTTP 代理，不支持 " + scheme
                    + "。Clash、v2rayN 等工具的 HTTP/混合端口（如 http://127.0.0.1:7890）即可使用");
        }
        boolean hasPath = uri.getRawPath() != null && !uri.getRawPath().isEmpty() && !uri.getRawPath().equals("/");
        if (uri.getHost() == null || uri.getPort() < 1 || uri.getPort() > 65535 || uri.getUserInfo() != null
                || hasPath || uri.getRawQuery() != null) {
            throw invalidAddress(raw);
        }
        return "http://" + uri.getHost() + ":" + uri.getPort();
    }

    private static BusinessException invalidAddress(String raw) {
        return BusinessException.badRequest("代理地址格式应为 http://主机:端口（如 http://127.0.0.1:7890），实际为：" + raw);
    }

    private static String describeFailure(IOException e, ProxyMode mode) {
        if (e instanceof HttpTimeoutException) {
            return mode == ProxyMode.MANUAL ? "连接超时，请检查代理是否可用" : "连接超时，可能需要设置代理";
        }
        if (e instanceof ConnectException) {
            return mode == ProxyMode.MANUAL ? "连接被拒绝，请检查代理是否已启动、端口是否正确" : "连接被拒绝";
        }
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private static ProxyMode parseMode(String value) {
        if (value == null) return null;
        try {
            return ProxyMode.valueOf(value);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String describe(ProxySelector selector) {
        if (selector == null) return null;
        return selector.select(TEST_URI).stream()
                .filter(p -> p.type() == Proxy.Type.HTTP && p.address() instanceof InetSocketAddress)
                .map(p -> (InetSocketAddress) p.address())
                .map(a -> "http://" + a.getHostString() + ":" + a.getPort())
                .findFirst()
                .orElse(null);
    }
}
