package com.memory.controller;

import com.memory.dto.SettingsDtos.ProxyMode;
import com.memory.dto.SettingsDtos.ProxySettings;
import com.memory.repository.AppSettingRepository;
import com.memory.service.ProxySettingsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class SettingsControllerTest {

    private static final URI WIKIDATA = URI.create("https://query.wikidata.org/sparql");

    @Autowired
    private MockMvc mvc;
    @Autowired
    private AppSettingRepository settings;
    @Autowired
    private ProxySettingsService proxySettings;

    @BeforeEach
    void clear() {
        settings.deleteAll();
    }

    @Test
    void defaultsToSystemProxy() throws Exception {
        mvc.perform(get("/api/settings/proxy"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("SYSTEM"))
                .andExpect(jsonPath("$.data.envProxy").doesNotExist());
    }

    @Test
    void savedManualProxyIsNormalizedAndUsedImmediately() throws Exception {
        ProxySelector selector = proxySettings.selector();

        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"MANUAL\",\"address\":\" 127.0.0.1:7890 \"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.address").value("http://127.0.0.1:7890"));

        assertThat(selector.select(WIKIDATA))
                .containsExactly(new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", 7890)));

        // Switching to no proxy keeps the address for later
        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mode\":\"NONE\",\"address\":\"http://127.0.0.1:7890\"}"))
                .andExpect(status().isOk());
        assertThat(selector.select(WIKIDATA)).containsExactly(Proxy.NO_PROXY);
        mvc.perform(get("/api/settings/proxy"))
                .andExpect(jsonPath("$.data.mode").value("NONE"))
                .andExpect(jsonPath("$.data.address").value("http://127.0.0.1:7890"));
    }

    @Test
    void rejectsInvalidProxySettings() throws Exception {
        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"MANUAL\",\"address\":\"\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"MANUAL\",\"address\":\"socks5://127.0.0.1:7890\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.msg", containsString("HTTP")));
        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"MANUAL\",\"address\":\"127.0.0.1\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(put("/api/settings/proxy").contentType(MediaType.APPLICATION_JSON).content("{\"mode\":\"TOR\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/settings/proxy/test").contentType(MediaType.APPLICATION_JSON).content("{\"address\":\"127.0.0.1:7890\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void environmentProxyAppliesUntilASettingIsSaved() {
        ProxySettingsService withEnv = new ProxySettingsService(settings, "127.0.0.1:8888");
        assertThat(withEnv.current()).isEqualTo(new ProxySettings(ProxyMode.MANUAL, "http://127.0.0.1:8888"));
        assertThat(withEnv.view().envProxy()).isEqualTo("http://127.0.0.1:8888");

        withEnv.update(new ProxySettings(ProxyMode.SYSTEM, null));
        assertThat(withEnv.current().mode()).isEqualTo(ProxyMode.SYSTEM);
    }
}
