package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.common.SyncTime;
import com.memory.dto.SyncDtos;
import com.memory.dto.SyncDtos.*;
import com.memory.entity.AppSetting;
import com.memory.entity.PairedDevice;
import com.memory.repository.AppSettingRepository;
import com.memory.repository.PairedDeviceRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Pairing phones with this computer (docs/mobile-app-design.md §4.7). The computer shows a short-lived 6-digit code
 * (also inside a QR code); a phone that sends it back gets a long-lived random token, of which only the hash is kept.
 * Paired phones can be removed, which makes their token useless.
 */
@Service
public class SyncPairingService {

    static final int CODE_MINUTES = 5;
    static final int MAX_ATTEMPTS = 5;
    private static final String DESKTOP_ID_KEY = "sync.desktopId";
    // Adapters of virtual machines, containers and VPNs, whose addresses a phone on the Wi-Fi cannot reach
    private static final Pattern VIRTUAL = Pattern.compile(
            "(?i)virtual|vmware|vbox|hyper-v|vethernet|docker|wsl|loopback|bluetooth|tap-|tun|vpn|zerotier|tailscale|npcap");
    private static final Pattern WIRELESS = Pattern.compile("(?i)wi-?fi|wlan|wireless|802\\.11");

    private final PairedDeviceRepository devices;
    private final AppSettingRepository settings;
    private final UsbBridgeService usb;
    private final int port;
    private final boolean lanApiAccess;
    private final SecureRandom random = new SecureRandom();

    private record Offer(String code, LocalDateTime expiresAt, int failures) {}

    private Offer offer;

    public SyncPairingService(PairedDeviceRepository devices, AppSettingRepository settings, UsbBridgeService usb,
                              @Value("${server.port:8080}") int port,
                              @Value("${app.lan-api-access:false}") boolean lanApiAccess) {
        this.devices = devices;
        this.settings = settings;
        this.usb = usb;
        this.port = port;
        this.lanApiAccess = lanApiAccess;
    }

    // ---- this computer ----

    @Transactional
    public String desktopId() {
        return settings.findById(DESKTOP_ID_KEY).map(AppSetting::getValue).orElseGet(() -> {
            String id = UUID.randomUUID().toString();
            settings.save(new AppSetting(DESKTOP_ID_KEY, id));
            return id;
        });
    }

    public String desktopName() {
        String name = System.getenv("COMPUTERNAME");
        if (name == null || name.isBlank()) {
            try {
                name = InetAddress.getLocalHost().getHostName();
            } catch (UnknownHostException e) {
                name = "电脑";
            }
        }
        return name;
    }

    public Hello hello() {
        return new Hello("art-of-memory", desktopId(), desktopName(), SyncDtos.SYNC_FORMAT, SyncTime.now());
    }

    /** LAN IPv4 addresses of real network adapters, Wi-Fi first. */
    public List<String> lanAddresses() {
        List<String[]> found = new ArrayList<>();
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String label = nic.getName() + " " + nic.getDisplayName();
                if (!nic.isUp() || nic.isLoopback() || nic.isVirtual() || VIRTUAL.matcher(label).find()) continue;
                for (InetAddress address : Collections.list(nic.getInetAddresses())) {
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        found.add(new String[]{WIRELESS.matcher(label).find() ? "0" : "1", address.getHostAddress()});
                    }
                }
            }
        } catch (SocketException e) {
            return List.of();
        }
        return found.stream().sorted(Comparator.comparing((String[] a) -> a[0])).map(a -> a[1]).distinct().toList();
    }

    @Transactional(readOnly = true)
    public SyncOverview overview() {
        return new SyncOverview(desktopId(), desktopName(), lanAddresses(), port, lanApiAccess,
                devices.findAllByOrderByPairedTimeDesc().stream()
                        .map(d -> new DeviceView(d.getId(), d.getName(), d.getPairedTime(), d.getLastSyncTime(), d.getLastAddress()))
                        .toList(),
                usb.status());
    }

    // ---- pairing ----

    /** A new pairing code, replacing the previous one. */
    public synchronized PairingInfo startPairing() {
        String code = String.format("%06d", random.nextInt(1_000_000));
        offer = new Offer(code, LocalDateTime.now().plusMinutes(CODE_MINUTES), 0);
        List<String> addresses = lanAddresses();
        // 127.0.0.1 reaches this computer from a phone connected with USB (UsbBridgeService)
        List<String> hosts = new ArrayList<>(addresses);
        hosts.add("127.0.0.1");
        String url = "aom-sync://pair?v=" + SyncDtos.SYNC_FORMAT
                + "&id=" + encode(desktopId())
                + "&name=" + encode(desktopName())
                + "&hosts=" + encode(String.join(",", hosts))
                + "&port=" + port
                + "&code=" + code;
        return new PairingInfo(code, offer.expiresAt(), desktopId(), desktopName(), addresses, port, url);
    }

    public synchronized void cancelPairing() {
        offer = null;
    }

    /** Pairs the phone when the code is the one shown; the code works once, and only for a few wrong tries. */
    @Transactional
    public PairResponse pair(PairRequest request) {
        synchronized (this) {
            if (offer == null || LocalDateTime.now().isAfter(offer.expiresAt())) {
                offer = null;
                throw BusinessException.badRequest("配对码已失效，请在电脑上重新生成");
            }
            if (!MessageDigest.isEqual(offer.code().getBytes(StandardCharsets.UTF_8),
                    request.code().trim().getBytes(StandardCharsets.UTF_8))) {
                offer = offer.failures() + 1 >= MAX_ATTEMPTS ? null
                        : new Offer(offer.code(), offer.expiresAt(), offer.failures() + 1);
                throw BusinessException.badRequest(offer == null ? "配对码错误次数过多，请在电脑上重新生成" : "配对码不正确");
            }
            offer = null;
        }
        byte[] secret = new byte[32];
        random.nextBytes(secret);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        PairedDevice device = devices.findByDeviceId(request.deviceId()).orElseGet(PairedDevice::new);
        device.setDeviceId(request.deviceId());
        device.setName(request.deviceName().trim());
        device.setTokenHash(hash(token));
        device.setPairedTime(SyncTime.now());
        devices.save(device);
        return new PairResponse(token, desktopId(), desktopName(), SyncTime.now());
    }

    /** The paired phone the token belongs to, or null. */
    @Transactional(readOnly = true)
    public PairedDevice authenticate(String token) {
        if (token == null || token.isBlank()) return null;
        return devices.findByTokenHash(hash(token.trim())).orElse(null);
    }

    @Transactional
    public void recordSync(Long deviceId, String address) {
        devices.findById(deviceId).ifPresent(d -> {
            d.setLastSyncTime(SyncTime.now());
            d.setLastAddress(address);
        });
    }

    @Transactional
    public void remove(Long id) {
        if (!devices.existsById(id)) throw new BusinessException(HttpStatus.NOT_FOUND, "设备不存在");
        devices.deleteById(id);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
