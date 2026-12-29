package com.memory.service.history;

import com.memory.repository.HistoryEventRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class HistoryTopicMigrationTest {

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private HistoryEventRepository repository;
    @Autowired
    private HistoryTopicMigration migration;

    @Test
    void movesTheOldChinaFlagToTopicsAndDropsTheColumn() {
        repository.deleteAll();
        jdbc.execute("ALTER TABLE history_events ADD COLUMN china BOOLEAN DEFAULT FALSE NOT NULL");
        jdbc.update("INSERT INTO history_events (wikidata_id, title, event_year, importance, category, source, status, china) "
                + "VALUES ('Q1', '辛亥革命', 1911, 50, '革命与起义', 'WIKIDATA', 'ACTIVE', TRUE), "
                + "('Q2', '法国大革命', 1789, 50, '革命与起义', 'WIKIDATA', 'ACTIVE', FALSE)");

        migration.run(null);
        migration.run(null);

        assertThat(repository.findByWikidataId("Q1").orElseThrow().getTopicSet()).containsExactly("CHINA");
        assertThat(repository.findByWikidataId("Q2").orElseThrow().getTopicSet()).containsExactly("WORLD");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS "
                + "WHERE TABLE_NAME = 'HISTORY_EVENTS' AND COLUMN_NAME = 'CHINA'", Integer.class)).isZero();
        repository.deleteAll();
    }
}
