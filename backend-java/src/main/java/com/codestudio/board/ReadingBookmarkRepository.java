package com.codestudio.board;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ReadingBookmarkRepository extends JpaRepository<ReadingBookmark, Long> {
    List<ReadingBookmark> findAllByBookIdAndOwnerIdOrderByAnchorAscIdAsc(Long bookId, Long ownerId);

    long countByBookIdAndOwnerId(Long bookId, Long ownerId);

    Optional<ReadingBookmark> findByIdAndBookIdAndOwnerId(Long id, Long bookId, Long ownerId);

    void deleteAllByBookId(Long bookId);

    void deleteAllByOwnerId(Long ownerId);

    @Query("select b.bookId as bookId, count(b) as total from ReadingBookmark b where b.ownerId = :ownerId group by b.bookId")
    List<BookmarkCount> countByOwner(@Param("ownerId") Long ownerId);

    interface BookmarkCount {
        Long getBookId();

        long getTotal();
    }
}
