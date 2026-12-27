package com.memory.controller;

import com.memory.common.Result;
import com.memory.dto.CardCodeDtos.ImportItem;
import com.memory.dto.CardCodeDtos.ReviewItem;
import com.memory.dto.CardCodeDtos.UpdateRequest;
import com.memory.dto.CardCodeDtos.WeightUpdate;
import com.memory.entity.CardCode;
import com.memory.service.CardCodeService;
import com.memory.service.CardCodes;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Pattern;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/card-codes")
@Validated
public class CardCodeController {

    private final CardCodeService service;

    public CardCodeController(CardCodeService service) {
        this.service = service;
    }

    @GetMapping("/all")
    public Result<List<CardCode>> getAll() {
        return Result.success(service.getAll());
    }

    @PutMapping("/{cardKey}")
    public Result<CardCode> update(@PathVariable @Pattern(regexp = CardCodes.KEY_PATTERN) String cardKey,
                                   @Valid @RequestBody UpdateRequest req) {
        return Result.success(service.update(cardKey, req));
    }

    @PostMapping("/weights")
    public Result<String> batchUpdateWeights(@RequestBody List<@Valid WeightUpdate> updates) {
        service.batchUpdateWeights(updates);
        return Result.success("Weights updated");
    }

    @PostMapping("/weights/reset")
    public Result<String> resetWeights() {
        service.resetWeights();
        return Result.success("Weights reset");
    }

    @PostMapping("/review")
    public Result<String> submitReview(@RequestBody List<@Valid ReviewItem> items) {
        service.processReview(items);
        return Result.success("Review saved");
    }

    @PostMapping("/import")
    public Result<String> batchImport(@RequestBody List<@Valid ImportItem> items) {
        int count = service.batchImport(items);
        return Result.success("Imported " + count + " items");
    }
}
