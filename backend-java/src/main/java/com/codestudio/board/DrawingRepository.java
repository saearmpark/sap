package com.codestudio.board;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface DrawingRepository extends JpaRepository<Drawing, Long> {
    List<Drawing> findAllByOwnerIdOrderByIdAsc(Long ownerId);

    List<Drawing> findAllByOwnerIdOrderByIdDesc(Long ownerId);

    Optional<Drawing> findByIdAndOwnerId(Long id, Long ownerId);

    void deleteAllByOwnerId(Long ownerId);

    @Query("select coalesce(sum(d.fileSize), 0) from Drawing d where d.ownerId = :ownerId")
    long sumFileSizeByOwnerId(@Param("ownerId") Long ownerId);
}
