package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.SettingsDtos.ProxySettings;
import com.memory.dto.SettingsDtos.ProxyTestResult;
import com.memory.dto.SettingsDtos.ProxyView;
import com.memory.service.ProxySettingsService;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

/** Machine-specific application settings. */
@RestController
@RequestMapping("/api/settings")
public class SettingsController {

    private final ProxySettingsService proxySettings;

    public SettingsController(ProxySettingsService proxySettings) {
        this.proxySettings = proxySettings;
    }

    @GetMapping("/proxy")
    public Result<ProxyView> proxy() {
        return Result.success(proxySettings.view());
    }

    @PutMapping("/proxy")
    public Result<ProxyView> updateProxy(@RequestBody @Valid ProxySettings body) {
        return Result.success(proxySettings.update(body));
    }

    @PostMapping("/proxy/test")
    public Result<ProxyTestResult> testProxy(@RequestBody @Valid ProxySettings body) {
        return Result.success(proxySettings.test(body));
    }
}
