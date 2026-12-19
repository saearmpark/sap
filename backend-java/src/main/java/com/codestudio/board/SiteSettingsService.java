package com.codestudio.board;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SiteSettingsService {
    static final long SETTINGS_ID = 1L;

    // assets/common.js의 NAV 항목과 같은 키를 사용합니다. 메뉴가 추가되면 이 목록도 함께 갱신하세요.
    private static final Set<String> ALLOWED_NAV_KEYS = Set.of(
            "index", "news", "stocks", "hotel", "manual", "english", "vietnamese",
            "learn", "game", "reading", "board", "chat", "files", "apps",
            "calendar", "notifications", "profile", "login");

    // assets/common.js의 APP_ITEMS와 assets/learn.html의 data-app 값과 같은 키를 사용합니다.
    private static final Set<String> ALLOWED_APP_KEYS = Set.of(
            "todo", "notes", "expenses", "calculator", "drawing", "timer",
            "unit", "password", "random", "contacts", "translator", "translator-en");

    private final SiteSettingRepository settings;

    public SiteSettingsService(SiteSettingRepository settings) {
        this.settings = settings;
    }

    public List<String> hiddenNavKeys() {
        return settings.findById(SETTINGS_ID)
                .map(SiteSetting::getHiddenNavKeys)
                .map(value -> parseStoredKeys(value, ALLOWED_NAV_KEYS))
                .orElseGet(List::of);
    }

    public List<String> hiddenAppKeys() {
        return settings.findById(SETTINGS_ID)
                .map(SiteSetting::getHiddenAppKeys)
                .map(value -> parseStoredKeys(value, ALLOWED_APP_KEYS))
                .orElseGet(List::of);
    }

    @Transactional
    public List<String> updateHiddenNavKeys(List<String> keys) {
        List<String> normalized = normalizeKeys(keys, ALLOWED_NAV_KEYS, "알 수 없는 메뉴 항목입니다: ");
        SiteSetting setting = settings.findById(SETTINGS_ID)
                .orElseGet(() -> new SiteSetting(SETTINGS_ID, ""));
        setting.setHiddenNavKeys(String.join(",", normalized));
        settings.save(setting);
        return normalized;
    }

    @Transactional
    public List<String> updateHiddenAppKeys(List<String> keys) {
        List<String> normalized = normalizeKeys(keys, ALLOWED_APP_KEYS, "알 수 없는 앱 항목입니다: ");
        SiteSetting setting = settings.findById(SETTINGS_ID)
                .orElseGet(() -> new SiteSetting(SETTINGS_ID, ""));
        setting.setHiddenAppKeys(String.join(",", normalized));
        settings.save(setting);
        return normalized;
    }

    static List<String> normalizeKeys(List<String> keys) {
        return normalizeKeys(keys, ALLOWED_NAV_KEYS, "알 수 없는 메뉴 항목입니다: ");
    }

    private static List<String> normalizeKeys(List<String> keys, Set<String> allowedKeys, String errorPrefix) {
        if (keys == null) return List.of();
        LinkedHashSet<String> normalized = new LinkedHashSet<>();
        for (String key : keys) {
            String value = key == null ? "" : key.trim().toLowerCase(Locale.ROOT);
            if (value.isEmpty()) continue;
            if (!allowedKeys.contains(value)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, errorPrefix + value);
            }
            normalized.add(value);
        }
        List<String> result = new ArrayList<>(normalized);
        result.sort(String::compareTo);
        return List.copyOf(result);
    }

    private static List<String> parseStoredKeys(String value, Set<String> allowedKeys) {
        if (value == null || value.isBlank()) return List.of();
        List<String> result = new ArrayList<>();
        for (String part : value.split(",")) {
            String key = part.trim().toLowerCase(Locale.ROOT);
            if (allowedKeys.contains(key) && !result.contains(key)) {
                result.add(key);
            }
        }
        result.sort(String::compareTo);
        return List.copyOf(result);
    }
}
