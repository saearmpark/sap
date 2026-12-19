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
        return displaySettings();
    }

    @GetMapping("/api/admin/nav")
    public Map<String, Object> adminNav() {
        return displaySettings();
    }

    @PutMapping("/api/admin/nav")
    public Map<String, Object> updateNav(@RequestBody NavSettingsRequest request) {
        if (request.hidden() != null) {
            settings.updateHiddenNavKeys(request.hidden());
        }
        if (request.hiddenApps() != null) {
            settings.updateHiddenAppKeys(request.hiddenApps());
        }
        return displaySettings();
    }

    private Map<String, Object> displaySettings() {
        return Map.of(
                "hidden", settings.hiddenNavKeys(),
                "hiddenApps", settings.hiddenAppKeys());
    }

    public record NavSettingsRequest(List<String> hidden, List<String> hiddenApps) {}
}
