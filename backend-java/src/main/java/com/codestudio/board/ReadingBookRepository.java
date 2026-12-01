package com.codestudio.board;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ReadingBookRepository extends JpaRepository<ReadingBook, Long> {
    List<ReadingBook> findAllByOwnerIdOrderByLastReadAtDescUpdatedAtDescIdDesc(Long ownerId);

    List<ReadingBook> findAllByOwnerId(Long ownerId);

    Optional<ReadingBook> findByIdAndOwnerId(Long id, Long ownerId);

    void deleteAllByOwnerId(Long ownerId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update ReadingBook b set b.anchor = :anchor, b.percent = :percent, b.lastReadAt = :now, b.updatedAt = :now "
            + "where b.id = :id and b.ownerId = :ownerId")
    int updateProgress(@Param("id") Long id, @Param("ownerId") Long ownerId, @Param("anchor") int anchor,
            @Param("percent") int percent, @Param("now") long now);
}
