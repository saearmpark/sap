package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.server.ResponseStatusException;

class SiteSettingsServiceTest {
    private final SiteSettingRepository repository = mock(SiteSettingRepository.class);
    private final SiteSettingsService service = new SiteSettingsService(repository);

    @Test
    void returnsNoHiddenMenusWhenNothingIsSaved() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());

        assertEquals(List.of(), service.hiddenNavKeys());
    }

    @Test
    void ignoresUnknownStoredKeys() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID))
                .thenReturn(Optional.of(new SiteSetting(SiteSettingsService.SETTINGS_ID, "stocks, news, removed-menu")));

        assertEquals(List.of("news", "stocks"), service.hiddenNavKeys());
    }

    @Test
    void savesHiddenMenusInStableOrderWithoutDuplicates() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(List.of("news", "stocks"),
                service.updateHiddenNavKeys(List.of("stocks", "news", "stocks")));

        ArgumentCaptor<SiteSetting> saved = ArgumentCaptor.forClass(SiteSetting.class);
        verify(repository).save(saved.capture());
        assertEquals("news,stocks", saved.getValue().getHiddenNavKeys());
    }

    @Test
    void acceptsHotelMenuKey() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(List.of("hotel"), service.updateHiddenNavKeys(List.of("hotel")));
    }

    @Test
    void acceptsTranslatorMenuKeys() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(List.of("translator", "translator-en"),
                service.updateHiddenNavKeys(List.of("translator-en", "translator")));
    }

    @Test
    void rejectsUnknownMenuKeys() {
        assertThrows(ResponseStatusException.class,
                () -> service.updateHiddenNavKeys(List.of("news", "not-a-menu")));

        verify(repository, never()).save(any(SiteSetting.class));
    }

    @Test
    void returnsNoHiddenAppsWhenNothingIsSaved() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());

        assertEquals(List.of(), service.hiddenAppKeys());
    }

    @Test
    void ignoresUnknownStoredAppKeys() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID))
                .thenReturn(Optional.of(new SiteSetting(SiteSettingsService.SETTINGS_ID, "", "todo,notes,removed-app")));

        assertEquals(List.of("notes", "todo"), service.hiddenAppKeys());
    }

    @Test
    void savesHiddenAppsInStableOrderWithoutDuplicates() {
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.empty());
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        assertEquals(List.of("notes", "todo"),
                service.updateHiddenAppKeys(List.of("todo", "notes", "todo")));

        ArgumentCaptor<SiteSetting> saved = ArgumentCaptor.forClass(SiteSetting.class);
        verify(repository).save(saved.capture());
        assertEquals("notes,todo", saved.getValue().getHiddenAppKeys());
    }

    @Test
    void rejectsUnknownAppKeys() {
        assertThrows(ResponseStatusException.class,
                () -> service.updateHiddenAppKeys(List.of("todo", "not-an-app")));

        verify(repository, never()).save(any(SiteSetting.class));
    }

    @Test
    void updatingHiddenMenusKeepsHiddenApps() {
        SiteSetting existing = new SiteSetting(SiteSettingsService.SETTINGS_ID, "", "todo,notes");
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.of(existing));
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.updateHiddenNavKeys(List.of("news"));

        assertEquals("news", existing.getHiddenNavKeys());
        assertEquals("todo,notes", existing.getHiddenAppKeys());
    }

    @Test
    void updatingHiddenAppsKeepsHiddenMenus() {
        SiteSetting existing = new SiteSetting(SiteSettingsService.SETTINGS_ID, "news,stocks", "");
        when(repository.findById(SiteSettingsService.SETTINGS_ID)).thenReturn(Optional.of(existing));
        when(repository.save(any(SiteSetting.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.updateHiddenAppKeys(List.of("todo"));

        assertEquals("news,stocks", existing.getHiddenNavKeys());
        assertEquals("todo", existing.getHiddenAppKeys());
    }
}
