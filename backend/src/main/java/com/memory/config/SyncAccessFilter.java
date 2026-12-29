package com.memory.config;

import com.memory.common.Result;
import com.memory.entity.PairedDevice;
import com.memory.service.SyncPairingService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/**
 * Who may call what, now that the phone reaches this computer over the network (docs/mobile-app-design.md §4.7):
 * <ul>
 *   <li>{@code /api/sync/hello} and {@code /api/sync/pair}: anyone (pairing needs the code shown on this computer);</li>
 *   <li>{@code /api/sync/status|exchange|history-bank}: a paired phone, with its token in {@value #TOKEN_HEADER};</li>
 *   <li>every other API and the H2 console: this computer only, unless {@code app.lan-api-access} is set.</li>
 * </ul>
 */
@Component
public class SyncAccessFilter extends OncePerRequestFilter {

    public static final String TOKEN_HEADER = "X-Sync-Token";
    public static final String DEVICE_ATTRIBUTE = "syncDevice";
    private static final Set<String> OPEN = Set.of("/api/sync/hello", "/api/sync/pair");
    private static final Set<String> PAIRED = Set.of("/api/sync/status", "/api/sync/exchange", "/api/sync/history-bank");

    private final SyncPairingService pairing;
    private final JsonMapper json;
    private final boolean lanApiAccess;

    public SyncAccessFilter(SyncPairingService pairing, JsonMapper json,
                            @Value("${app.lan-api-access:false}") boolean lanApiAccess) {
        this.pairing = pairing;
        this.json = json;
        this.lanApiAccess = lanApiAccess;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        // CORS preflights carry no token; the CORS configuration answers them
        if ("OPTIONS".equals(request.getMethod()) || OPEN.contains(path)) {
            chain.doFilter(request, response);
            return;
        }
        if (PAIRED.contains(path)) {
            PairedDevice device = pairing.authenticate(request.getHeader(TOKEN_HEADER));
            if (device == null) {
                reject(response, HttpServletResponse.SC_UNAUTHORIZED, "这台手机未配对或已被移除，请重新扫码配对");
                return;
            }
            request.setAttribute(DEVICE_ATTRIBUTE, device);
            chain.doFilter(request, response);
            return;
        }
        boolean guarded = path.startsWith("/api/") || path.startsWith("/h2-console");
        if (guarded && !lanApiAccess && !isLocal(request.getRemoteAddr())) {
            reject(response, HttpServletResponse.SC_FORBIDDEN, "只允许在本机访问");
            return;
        }
        chain.doFilter(request, response);
    }

    static boolean isLocal(String address) {
        try {
            return address != null && InetAddress.getByName(address).isLoopbackAddress();
        } catch (UnknownHostException e) {
            return false;
        }
    }

    private void reject(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write(json.writeValueAsString(Result.error(status, message)));
    }
}
