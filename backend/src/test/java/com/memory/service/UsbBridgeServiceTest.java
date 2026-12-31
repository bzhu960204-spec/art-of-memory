package com.memory.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;

class UsbBridgeServiceTest {

    private static final boolean WINDOWS = System.getProperty("os.name", "").toLowerCase().contains("win");

    @TempDir
    Path dir;

    @Test
    void mapsThePortOfReadyPhonesAndReportsTheOthers() throws IOException {
        UsbBridgeService bridge = new UsbBridgeService(true, 8080, fakeAdb().toString());

        UsbBridgeService.UsbStatus status = bridge.refresh();

        assertThat(status.devices()).containsExactly(
                new UsbBridgeService.UsbDevice("ABC123", "Pixel 8", "device", true),
                new UsbBridgeService.UsbDevice("XYZ789", null, "unauthorized", false));
        // Only the ready phone was mapped
        assertThat(Files.readString(dir.resolve("reversed.txt")).trim()).isEqualTo("ABC123 tcp:8080 tcp:8080");
    }

    @Test
    void reportsWhenAdbIsMissing() {
        UsbBridgeService bridge = new UsbBridgeService(true, 8080, dir.resolve("no-adb").toString()) {
            @Override
            String findAdb() {
                return null;
            }
        };

        assertThat(bridge.refresh().adbPath()).isNull();
    }

    /** An adb that knows one ready and one unauthorized phone, and records the reverse mappings it is asked for. */
    private Path fakeAdb() throws IOException {
        Path log = dir.resolve("reversed.txt");
        if (WINDOWS) {
            Path script = dir.resolve("adb.cmd");
            Files.writeString(script, String.join("\r\n",
                    "@echo off",
                    "if \"%1\"==\"devices\" (",
                    "  echo List of devices attached",
                    "  echo ABC123                 device usb:1-1 product:shiba model:Pixel_8 device:shiba transport_id:1",
                    "  echo XYZ789                 unauthorized usb:1-2 transport_id:2",
                    "  exit /b 0",
                    ")",
                    "if \"%4\"==\"--list\" exit /b 0",
                    "if \"%3\"==\"reverse\" echo %2 %4 %5>>\"" + log + "\"",
                    "exit /b 0", ""));
            return script;
        }
        Path script = dir.resolve("adb");
        Files.writeString(script, String.join("\n",
                "#!/bin/sh",
                "if [ \"$1\" = devices ]; then",
                "  echo 'List of devices attached'",
                "  echo 'ABC123                 device usb:1-1 product:shiba model:Pixel_8 device:shiba transport_id:1'",
                "  echo 'XYZ789                 unauthorized usb:1-2 transport_id:2'",
                "  exit 0",
                "fi",
                "if [ \"$4\" = --list ]; then exit 0; fi",
                "if [ \"$3\" = reverse ]; then echo \"$2 $4 $5\" >> '" + log + "'; fi",
                "exit 0", ""));
        script.toFile().setExecutable(true);
        return script;
    }
}
