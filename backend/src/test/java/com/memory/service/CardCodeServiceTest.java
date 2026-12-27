package com.memory.service;

import com.memory.common.ModuleType;
import com.memory.dto.CardCodeDtos.ImportItem;
import com.memory.dto.CardCodeDtos.ReviewItem;
import com.memory.dto.CardCodeDtos.UpdateRequest;
import com.memory.dto.CardCodeDtos.WeightUpdate;
import com.memory.entity.CardCode;
import com.memory.repository.CardCodeRepository;
import com.memory.repository.WrongItemRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class CardCodeServiceTest {

    @Autowired
    private CardCodeService service;
    @Autowired
    private CardCodeSeeder seeder;
    @Autowired
    private CardCodeRepository repository;
    @Autowired
    private WrongItemRepository wrongItemRepository;
    @Autowired
    private SrsService srsService;

    @Test
    void seedsAll52CardsInSuitThenRankOrder() {
        List<CardCode> all = service.getAll();

        assertThat(all).hasSize(52);
        assertThat(all.get(0).getCardKey()).isEqualTo("SA");
        assertThat(all.get(12).getCardKey()).isEqualTo("SK");
        assertThat(all.get(13).getCardKey()).isEqualTo("HA");
        assertThat(all.get(51).getCardKey()).isEqualTo("DK");
    }

    @Test
    void numberCardsDefaultToTheObjectCodeOfTheirNumber() {
        Map<String, String> objects = Map.of("11", "筷子", "40", "司令");

        assertThat(CardCodeSeeder.defaultCode("SA", objects).getImageName()).isEqualTo("筷子");
        assertThat(CardCodeSeeder.defaultCode("D10", objects).getImageName()).isEqualTo("司令");
        assertThat(CardCodeSeeder.defaultCode("D10", objects).getHint()).isEqualTo("♦10 → 40");
        // No object code for the number: fall back to the number itself
        assertThat(CardCodeSeeder.defaultCode("H5", objects).getImageName()).isEqualTo("25");
        assertThat(CardCodeSeeder.defaultCode("CQ", objects).getImageName()).isEqualTo("梅花王后");
    }

    @Test
    void seedingAgainKeepsUserChanges() throws Exception {
        service.update("SA", new UpdateRequest("  火箭 ", null));
        repository.delete(repository.findByCardKey("HK").orElseThrow());

        seeder.run(null);

        assertThat(repository.count()).isEqualTo(52);
        assertThat(repository.findByCardKey("SA").orElseThrow().getImageName()).isEqualTo("火箭");
        assertThat(repository.findByCardKey("HK").orElseThrow().getImageName()).isEqualTo("红桃国王");
    }

    @Test
    void weightsAreClampedAndUnknownKeysIgnored() {
        service.batchUpdateWeights(List.of(new WeightUpdate("SA", 100), new WeightUpdate("H2", -100),
                new WeightUpdate("X9", 3)));

        assertThat(repository.findByCardKey("SA").orElseThrow().getWeight()).isEqualTo(10);
        assertThat(repository.findByCardKey("H2").orElseThrow().getWeight()).isEqualTo(1);
    }

    @Test
    void importUpdatesOnlyExistingCards() {
        int updated = service.batchImport(List.of(new ImportItem("S2", " 鹅 ", "像 2"), new ImportItem("Z1", "x", null),
                new ImportItem("S3", " ", null)));

        assertThat(updated).isEqualTo(2);
        CardCode s2 = repository.findByCardKey("S2").orElseThrow();
        assertThat(s2.getImageName()).isEqualTo("鹅");
        assertThat(s2.getHint()).isEqualTo("像 2");
        assertThat(repository.findByCardKey("S3").orElseThrow().getImageName()).isNotBlank();
    }

    @Test
    void missedCardsBecomeDueForReviewAndAreListedAsWeak() {
        service.processReview(List.of(new ReviewItem("D7", 3, 0), new ReviewItem("SA", 1, 800)));

        assertThat(wrongItemRepository.findByModuleTypeAndItemContent("CARD_CODE", "D7")).isPresent();
        assertThat(wrongItemRepository.findByModuleTypeAndItemContent("CARD_CODE", "SA")).isEmpty();
        assertThat(srsService.dueItems(ModuleType.CARD_CODE, LocalDate.now().plusDays(1), 10)).containsExactlyInAnyOrder("D7", "SA");
        assertThat(srsService.dueItems(ModuleType.CARD_CODE, LocalDate.now(), 10)).isEmpty();
    }
}
