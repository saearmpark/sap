package com.codestudio.board;

import java.util.Collection;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ReadingBookContentRepository extends JpaRepository<ReadingBookContent, Long> {
    void deleteAllByBookIdIn(Collection<Long> bookIds);
}
