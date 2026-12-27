package com.memory.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public final class SettingsDtos {

    private SettingsDtos() {}

    public enum ProxyMode { SYSTEM, NONE, MANUAL }

    /** {@code address} is kept even when not in MANUAL mode so switching back restores it. */
    public record ProxySettings(@NotNull ProxyMode mode, @Size(max = 200) String address) {}

    /**
     * @param envProxy    proxy from the APP_HTTP_PROXY environment variable, used when nothing has been saved
     * @param systemProxy HTTP proxy the operating system currently reports for Wikimedia, null when direct
     */
    public record ProxyView(ProxyMode mode, String address, String envProxy, String systemProxy) {}

    public record ProxyTestResult(boolean ok, long latencyMs, String message) {}
}
