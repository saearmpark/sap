package com.codestudio.board;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "site_setting")
public class SiteSetting {
    @Id
    private Long id;

    @Column(length = 1000)
    private String hiddenNavKeys;

    protected SiteSetting() {}

    public SiteSetting(Long id, String hiddenNavKeys) {
        this.id = id;
        this.hiddenNavKeys = hiddenNavKeys;
    }

    public Long getId() {
        return id;
    }

    public String getHiddenNavKeys() {
        return hiddenNavKeys;
    }

    public void setHiddenNavKeys(String hiddenNavKeys) {
        this.hiddenNavKeys = hiddenNavKeys;
    }

}
