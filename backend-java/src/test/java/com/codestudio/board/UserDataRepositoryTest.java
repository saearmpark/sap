package com.codestudio.board;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:user-data-test;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
class UserDataRepositoryTest {

    @Autowired
    private UserDataRepository data;

    @Test
    void storesAndUpdatesDataPerOwnerAndKey() {
        UserData saved = data.save(new UserData(1L, "vehicle-log", "{\"records\":[]}", 100L));

        UserData found = data.findByOwnerIdAndDataKey(1L, "vehicle-log").orElseThrow();
        assertEquals(saved.getId(), found.getId());
        assertEquals("{\"records\":[]}", found.getPayload());
        assertEquals(100L, found.getUpdatedAt());
        assertTrue(data.findByOwnerIdAndDataKey(2L, "vehicle-log").isEmpty());

        found.update("{\"records\":[{\"date\":\"2026-12-20\"}]}", 200L);
        data.save(found);
        assertEquals(200L, data.findByOwnerIdAndDataKey(1L, "vehicle-log").orElseThrow().getUpdatedAt());
    }

    @Test
    void deletesEverythingForTheOwner() {
        data.save(new UserData(1L, "vehicle-log", "{}", 100L));
        data.save(new UserData(1L, "translator-memory", "[]", 100L));
        data.save(new UserData(2L, "vehicle-log", "{}", 100L));

        data.deleteAllByOwnerId(1L);

        assertTrue(data.findByOwnerIdAndDataKey(1L, "vehicle-log").isEmpty());
        assertTrue(data.findByOwnerIdAndDataKey(1L, "translator-memory").isEmpty());
        assertTrue(data.findByOwnerIdAndDataKey(2L, "vehicle-log").isPresent());
    }

    @Test
    void deletesOneDataKeyWithoutAffectingOtherRecords() {
        data.save(new UserData(1L, "ai-memory", "{\"summary\":\"x\"}", 100L));
        data.save(new UserData(1L, "vehicle-log", "{}", 100L));
        data.save(new UserData(2L, "ai-memory", "{}", 100L));

        data.deleteByOwnerIdAndDataKey(1L, "ai-memory");

        assertTrue(data.findByOwnerIdAndDataKey(1L, "ai-memory").isEmpty());
        assertTrue(data.findByOwnerIdAndDataKey(1L, "vehicle-log").isPresent());
        assertTrue(data.findByOwnerIdAndDataKey(2L, "ai-memory").isPresent());
    }
}
