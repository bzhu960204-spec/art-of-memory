package com.memory.service;

import com.memory.common.BusinessException;
import com.memory.common.ModuleType;
import com.memory.dto.CardCodeDtos.ImportItem;
import com.memory.dto.CardCodeDtos.ReviewItem;
import com.memory.dto.CardCodeDtos.UpdateRequest;
import com.memory.dto.CardCodeDtos.WeightUpdate;
import com.memory.entity.CardCode;
import com.memory.repository.CardCodeRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Card codes (扑克编码): editing, weighted training and spaced repetition, mirroring {@link ObjectService}. */
@Service
public class CardCodeService {

    static final int MIN_WEIGHT = 1;
    static final int MAX_WEIGHT = 10;

    private final CardCodeRepository repository;
    private final WrongItemService wrongItemService;
    private final SrsService srsService;

    public CardCodeService(CardCodeRepository repository, WrongItemService wrongItemService, SrsService srsService) {
        this.repository = repository;
        this.wrongItemService = wrongItemService;
        this.srsService = srsService;
    }

    /** All codes by suit (♠ ♥ ♣ ♦) then rank. */
    @Transactional(readOnly = true)
    public List<CardCode> getAll() {
        return repository.findAll().stream()
                .sorted(Comparator.comparingInt(c -> CardCodes.order(c.getCardKey())))
                .toList();
    }

    @Transactional
    public CardCode update(String cardKey, UpdateRequest req) {
        CardCode code = repository.findByCardKey(cardKey)
                .orElseThrow(() -> BusinessException.notFound("扑克编码不存在: " + cardKey));
        if (req.imageName() != null) code.setImageName(req.imageName().trim());
        if (req.hint() != null) code.setHint(req.hint().trim());
        return repository.save(code);
    }

    @Transactional
    public void batchUpdateWeights(List<WeightUpdate> updates) {
        Map<String, CardCode> codes = byKey(updates.stream().map(WeightUpdate::cardKey).toList());
        for (WeightUpdate u : updates) {
            CardCode code = codes.get(u.cardKey());
            if (code == null) continue;
            code.setWeight(Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, code.getWeight() + u.delta())));
        }
        repository.saveAll(codes.values());
    }

    @Transactional
    public void resetWeights() {
        List<CardCode> all = repository.findAll();
        all.forEach(c -> c.setWeight(MIN_WEIGHT));
        repository.saveAll(all);
    }

    /** Updates existing codes only; returns the number of updated codes. */
    @Transactional
    public int batchImport(List<ImportItem> items) {
        Map<String, CardCode> codes = byKey(items.stream().map(ImportItem::cardKey).toList());
        int updated = 0;
        for (ImportItem item : items) {
            CardCode code = codes.get(item.cardKey());
            if (code == null) continue;
            if (item.imageName() != null && !item.imageName().isBlank()) code.setImageName(item.imageName().trim());
            if (item.hint() != null) code.setHint(item.hint().trim());
            updated++;
        }
        repository.saveAll(codes.values());
        return updated;
    }

    /** Records a review session (or cards missed in card memorization) for the error list and spaced repetition. */
    @Transactional
    public void processReview(List<ReviewItem> items) {
        List<com.memory.dto.ReviewItem> reviews = items.stream()
                .map(i -> new com.memory.dto.ReviewItem(i.cardKey(), i.rating(), i.responseMs()))
                .toList();
        wrongItemService.recordReview(ModuleType.CARD_CODE, reviews);
        srsService.recordReview(ModuleType.CARD_CODE, reviews, LocalDate.now());
    }

    private Map<String, CardCode> byKey(List<String> keys) {
        return repository.findAllByCardKeyIn(keys).stream()
                .collect(Collectors.toMap(CardCode::getCardKey, Function.identity()));
    }
}
