package com.codestudio.board;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface UserDataRepository extends JpaRepository<UserData, Long> {
    Optional<UserData> findByOwnerIdAndDataKey(Long ownerId, String dataKey);

    void deleteAllByOwnerId(Long ownerId);
}
