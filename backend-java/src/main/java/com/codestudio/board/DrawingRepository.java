package com.codestudio.board;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DrawingRepository extends JpaRepository<Drawing, Long> {
    List<Drawing> findAllByOwnerIdOrderByIdDesc(Long ownerId);

    Optional<Drawing> findByIdAndOwnerId(Long id, Long ownerId);

    void deleteAllByOwnerId(Long ownerId);
}
