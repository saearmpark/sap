package com.codestudio.board;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SiteSettingsController {
    private final SiteSettingsService settings;

    public SiteSettingsController(SiteSettingsService settings) {
        this.settings = settings;
    }

    @GetMapping("/api/site/nav")
    public Map<String, Object> publicNav() {
        return Map.of("hidden", settings.hiddenNavKeys());
    }

    @GetMapping("/api/admin/nav")
    public Map<String, Object> adminNav() {
        return Map.of("hidden", settings.hiddenNavKeys());
    }

    @PutMapping("/api/admin/nav")
    public Map<String, Object> updateNav(@RequestBody NavSettingsRequest request) {
        return Map.of("hidden", settings.updateHiddenNavKeys(request.hidden()));
    }

    public record NavSettingsRequest(List<String> hidden) {}
}
