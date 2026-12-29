package com.memory.service;

import com.memory.repository.KnowledgeCardRepository;
import com.memory.repository.KnowledgeDeckRepository;
import com.memory.repository.MemoryPalaceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * Fills the fields used to merge backups and sync with the phone on rows created before they existed: the stable
 * uuid of decks, cards and palaces, and their last edit time (taken as their creation time).
 */
@Component
public class UuidBackfill implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(UuidBackfill.class);

    private final KnowledgeDeckRepository decks;
    private final KnowledgeCardRepository cards;
    private final MemoryPalaceRepository palaces;

    public UuidBackfill(KnowledgeDeckRepository decks, KnowledgeCardRepository cards, MemoryPalaceRepository palaces) {
        this.decks = decks;
        this.cards = cards;
        this.palaces = palaces;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        int filled = 0;
        for (var deck : decks.findAll()) {
            filled += fill(deck::getUuid, deck::setUuid, deck::getUpdatedTime, deck::setUpdatedTime, deck.getCreatedTime());
        }
        for (var card : cards.findAll()) {
            filled += fill(card::getUuid, card::setUuid, card::getUpdatedTime, card::setUpdatedTime, card.getCreatedTime());
        }
        for (var palace : palaces.findAll()) {
            filled += fill(palace::getUuid, palace::setUuid, palace::getUpdatedTime, palace::setUpdatedTime, palace.getCreatedTime());
        }
        if (filled > 0) log.info("Filled sync fields of {} decks / cards / palaces", filled);
    }

    private static int fill(Supplier<String> uuid, Consumer<String> setUuid, Supplier<LocalDateTime> updated,
                            Consumer<LocalDateTime> setUpdated, LocalDateTime created) {
        boolean changed = false;
        if (uuid.get() == null) {
            setUuid.accept(UUID.randomUUID().toString());
            changed = true;
        }
        if (updated.get() == null && created != null) {
            setUpdated.accept(created.truncatedTo(ChronoUnit.SECONDS));
            changed = true;
        }
        return changed ? 1 : 0;
    }
}
