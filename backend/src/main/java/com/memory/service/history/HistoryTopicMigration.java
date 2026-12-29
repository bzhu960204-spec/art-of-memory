package com.memory.service.history;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Moves banks created before learning topics existed to the topic column: the old "china" flag becomes the CHINA
 * topic, everything else WORLD. The old column is dropped, as it is NOT NULL and no longer written.
 */
@Component
public class HistoryTopicMigration implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(HistoryTopicMigration.class);

    private final JdbcTemplate jdbc;

    public HistoryTopicMigration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        Integer legacy = jdbc.queryForObject("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS "
                + "WHERE TABLE_NAME = 'HISTORY_EVENTS' AND COLUMN_NAME = 'CHINA'", Integer.class);
        if (legacy == null || legacy == 0) return;
        int moved = jdbc.update("UPDATE history_events SET topics = CASE WHEN china THEN 'CHINA' ELSE 'WORLD' END WHERE topics IS NULL");
        jdbc.execute("ALTER TABLE history_events DROP COLUMN china");
        log.info("Moved {} history events to learning topics", moved);
    }
}
