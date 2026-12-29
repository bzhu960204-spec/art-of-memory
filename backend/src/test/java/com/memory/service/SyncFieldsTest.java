package com.memory.service;

import com.memory.dto.KnowledgeDtos.CardRequest;
import com.memory.dto.KnowledgeDtos.DeckRequest;
import com.memory.dto.MemoryPalaceDtos.LocusItem;
import com.memory.dto.MemoryPalaceDtos.PalaceRequest;
import com.memory.entity.KnowledgeCard;
import com.memory.entity.Locus;
import com.memory.entity.MemoryPalace;
import com.memory.entity.ObjectCode;
import com.memory.entity.SyncTombstone;
import com.memory.repository.KnowledgeCardRepository;
import com.memory.repository.KnowledgeDeckRepository;
import com.memory.repository.MemoryPalaceRepository;
import com.memory.repository.ObjectCodeRepository;
import com.memory.repository.SyncTombstoneRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The fields used to sync with the phone: edit times, card uuids and records of deletions. */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class SyncFieldsTest {

    private static final LocalDateTime LONG_AGO = LocalDateTime.of(2020, 1, 1, 0, 0);

    @Autowired
    private KnowledgeService knowledge;
    @Autowired
    private MemoryPalaceService palaceService;
    @Autowired
    private BackupImportService importService;
    @Autowired
    private KnowledgeDeckRepository decks;
    @Autowired
    private KnowledgeCardRepository cards;
    @Autowired
    private MemoryPalaceRepository palaces;
    @Autowired
    private ObjectCodeRepository objectCodes;
    @Autowired
    private SyncTombstoneRepository tombstones;

    @Test
    void editingTheTextOfACodeStampsItButChangingItsWeightDoesNot() {
        ObjectCode code = objectCodes.findByNumberString("01").orElseThrow();
        code.setUpdatedTime(LONG_AGO);

        code.setWeight(code.getWeight() + 1);
        code.setObjectName(code.getObjectName());
        assertThat(code.getUpdatedTime()).isEqualTo(LONG_AGO);

        code.setObjectName(code.getObjectName() + "!");
        assertThat(code.getUpdatedTime()).isAfter(LONG_AGO);
    }

    @Test
    void newCardsGetAUuidAndAnEditTime() {
        KnowledgeCard card = addCard("Q", "A");

        assertThat(card.getUuid()).hasSize(36);
        assertThat(card.getUpdatedTime()).isNotNull();
    }

    @Test
    void deletingADeckRecordsTheDeckAndItsCards() {
        long deckId = knowledge.createDeck(new DeckRequest("Deck", null, null)).id();
        KnowledgeCard card = cards.findById(knowledge.addCard(deckId, new CardRequest("Q", "A", null, null)).id()).orElseThrow();
        String deckUuid = deckUuid(deckId);

        knowledge.deleteDeck(deckId);

        assertThat(tombstones.findByEntityTypeAndSyncKey(SyncTombstone.DECK, deckUuid)).isPresent();
        assertThat(tombstones.findByEntityTypeAndSyncKey(SyncTombstone.CARD, card.getUuid())).isPresent();
    }

    @Test
    void changingTheRouteStampsThePalaceButTrainingOnItDoesNot() {
        long id = palaceService.create(new PalaceRequest("Home", null)).id();
        List<Locus> loci = palaceService.replaceLoci(id, List.of(new LocusItem(null, "Door", null, null))).loci();
        MemoryPalace palace = palaces.findById(id).orElseThrow();
        palace.setUpdatedTime(LONG_AGO);

        palaceService.recordUsage(id, List.of(loci.get(0).getId()), List.of());
        assertThat(palace.getUpdatedTime()).isEqualTo(LONG_AGO);

        palaceService.replaceLoci(id, List.of(new LocusItem(loci.get(0).getId(), "Front door", null, null)));
        assertThat(palace.getUpdatedTime()).isAfter(LONG_AGO);
    }

    @Test
    void anImportedCardMatchesByUuidEvenAfterItsQuestionChanged() {
        KnowledgeCard card = addCard("Old question", "A");
        String deckUuid = deckUuid(card.getDeckId());

        importService.importFile("""
                {"formatVersion":2,"kind":"full-backup","data":{
                  "knowledgeDecks":[{"id":1,"uuid":"%s","name":"Deck"}],
                  "knowledgeCards":[{"id":5,"uuid":"%s","deckId":1,"question":"New question","answer":"B"}]}}"""
                .formatted(deckUuid, card.getUuid()));

        assertThat(cards.findByDeckIdOrderByIdAsc(card.getDeckId()))
                .singleElement()
                .satisfies(c -> {
                    assertThat(c.getUuid()).isEqualTo(card.getUuid());
                    assertThat(c.getQuestion()).isEqualTo("New question");
                    assertThat(c.getAnswer()).isEqualTo("B");
                });
    }

    private KnowledgeCard addCard(String question, String answer) {
        long deckId = knowledge.createDeck(new DeckRequest("Deck", null, null)).id();
        return cards.findById(knowledge.addCard(deckId, new CardRequest(question, answer, null, null)).id()).orElseThrow();
    }

    private String deckUuid(long deckId) {
        return decks.findById(deckId).orElseThrow().getUuid();
    }
}
