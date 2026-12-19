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

    @Column(length = 1000)
    private String hiddenAppKeys;

    protected SiteSetting() {}

    public SiteSetting(Long id, String hiddenNavKeys) {
        this(id, hiddenNavKeys, "");
    }

    public SiteSetting(Long id, String hiddenNavKeys, String hiddenAppKeys) {
        this.id = id;
        this.hiddenNavKeys = hiddenNavKeys;
        this.hiddenAppKeys = hiddenAppKeys;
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

    public String getHiddenAppKeys() {
        return hiddenAppKeys;
    }

    public void setHiddenAppKeys(String hiddenAppKeys) {
        this.hiddenAppKeys = hiddenAppKeys;
    }
}
