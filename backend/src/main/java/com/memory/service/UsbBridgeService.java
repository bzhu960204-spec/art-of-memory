package com.memory.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Syncing over a USB cable, for computers whose firewall blocks phones on the Wi-Fi (e.g. company laptops on a
 * "public" network, where only group policy rules apply). Every few seconds it asks adb for phones connected with USB
 * debugging and maps their {@code 127.0.0.1:<port>} to this computer's port ({@code adb reverse}), so the phone app
 * reaches the backend through the cable: no network, no firewall rule, no admin rights. docs/mobile-app-design.md §4.8.
 */
@Service
public class UsbBridgeService {

    private static final Logger log = LoggerFactory.getLogger(UsbBridgeService.class);
    private static final long PERIOD_SECONDS = 5;
    private static final long COMMAND_TIMEOUT_SECONDS = 8;
    private static final Pattern DEVICE_LINE = Pattern.compile("^(\\S+)\\s+(device|unauthorized|offline|recovery|sideload|bootloader)\\b(.*)$");
    private static final Pattern MODEL = Pattern.compile("\\bmodel:(\\S+)");

    /**
     * @param state     adb's state: "device" (ready), "unauthorized" (allow USB debugging on the phone), "offline", ...
     * @param forwarded whether the phone's 127.0.0.1:port reaches this computer
     */
    public record UsbDevice(String serial, String model, String state, boolean forwarded) {}

    /** @param adbPath null when adb was not found */
    public record UsbStatus(boolean enabled, String adbPath, List<UsbDevice> devices, String error) {}

    private final boolean enabled;
    private final int port;
    private final String configuredAdb;
    private ScheduledExecutorService scheduler;
    private volatile UsbStatus status;

    public UsbBridgeService(@Value("${app.usb-bridge:true}") boolean enabled, @Value("${server.port:8080}") int port,
                            @Value("${app.adb-path:}") String configuredAdb) {
        this.enabled = enabled;
        this.port = port;
        this.configuredAdb = configuredAdb;
        this.status = new UsbStatus(enabled, null, List.of(), null);
    }

    @PostConstruct
    void start() {
        if (!enabled) return;
        scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "usb-bridge");
            t.setDaemon(true);
            return t;
        });
        scheduler.scheduleWithFixedDelay(this::refreshQuietly, 1, PERIOD_SECONDS, TimeUnit.SECONDS);
    }

    @PreDestroy
    void stop() {
        if (scheduler != null) scheduler.shutdownNow();
    }

    public UsbStatus status() {
        return status;
    }

    private void refreshQuietly() {
        try {
            status = refresh();
        } catch (RuntimeException e) {
            log.debug("USB bridge check failed", e);
            status = new UsbStatus(true, status.adbPath(), List.of(), e.getMessage());
        }
    }

    /** One round: list the phones and make sure each ready one has its reverse mapping. */
    UsbStatus refresh() {
        String adb = findAdb();
        if (adb == null) return new UsbStatus(true, null, List.of(), null);
        Output devices = run(adb, "devices", "-l");
        if (devices == null) return new UsbStatus(true, adb, List.of(), "adb 没有响应");
        String mapping = "tcp:" + port;
        List<UsbDevice> found = new ArrayList<>();
        for (String line : devices.text().split("\\R")) {
            Matcher m = DEVICE_LINE.matcher(line.trim());
            if (!m.matches()) continue;
            String serial = m.group(1);
            String state = m.group(2);
            Matcher model = MODEL.matcher(m.group(3));
            boolean forwarded = false;
            if ("device".equals(state)) {
                Output list = run(adb, "-s", serial, "reverse", "--list");
                forwarded = list != null && list.text().contains(mapping + " " + mapping);
                if (!forwarded) {
                    Output added = run(adb, "-s", serial, "reverse", mapping, mapping);
                    forwarded = added != null && added.exitCode() == 0;
                    if (forwarded) log.info("USB sync: phone {} reaches this computer through 127.0.0.1:{}", serial, port);
                }
            }
            found.add(new UsbDevice(serial, model.find() ? model.group(1).replace('_', ' ') : null, state, forwarded));
        }
        return new UsbStatus(true, adb, found, null);
    }

    /** adb from app.adb-path, the Android SDK (ANDROID_HOME, the usual install folders) or the PATH. */
    String findAdb() {
        String exe = System.getProperty("os.name", "").toLowerCase().contains("win") ? "adb.exe" : "adb";
        List<Path> candidates = new ArrayList<>();
        if (!configuredAdb.isBlank()) candidates.add(Path.of(configuredAdb));
        for (String env : List.of("ANDROID_HOME", "ANDROID_SDK_ROOT")) {
            String sdk = System.getenv(env);
            if (sdk != null && !sdk.isBlank()) candidates.add(Path.of(sdk, "platform-tools", exe));
        }
        String home = System.getProperty("user.home");
        String localAppData = System.getenv("LOCALAPPDATA");
        if (localAppData != null) candidates.add(Path.of(localAppData, "Android", "Sdk", "platform-tools", exe));
        candidates.add(Path.of(home, "Android", "Sdk", "platform-tools", exe));
        candidates.add(Path.of(home, "AppData", "Local", "Android", "Sdk", "platform-tools", exe));
        candidates.add(Path.of(home, "Library", "Android", "sdk", "platform-tools", exe));
        String path = System.getenv("PATH");
        if (path != null) {
            for (String dir : path.split(java.io.File.pathSeparator)) {
                if (!dir.isBlank()) candidates.add(Path.of(dir.trim(), exe));
            }
        }
        return candidates.stream().filter(Files::isRegularFile).findFirst().map(Path::toString).orElse(null);
    }

    private record Output(int exitCode, String text) {}

    private static Output run(String... command) {
        Process process = null;
        try {
            process = new ProcessBuilder(command).redirectErrorStream(true).start();
            InputStream out = process.getInputStream();
            if (!process.waitFor(COMMAND_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                return null;
            }
            return new Output(process.exitValue(), new String(out.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException e) {
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            if (process != null) process.destroyForcibly();
            return null;
        }
    }
}
