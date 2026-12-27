package com.memory.service;

import com.memory.entity.CardCode;
import com.memory.entity.ObjectCode;
import com.memory.repository.CardCodeRepository;
import com.memory.repository.ObjectCodeRepository;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Creates the card codes that are missing (all 52 on first start). Number cards default to the user's current
 * object code of their number (see {@link CardCodes}); existing card codes are never changed.
 */
@Component
public class CardCodeSeeder implements ApplicationRunner {

    private final CardCodeRepository cardCodes;
    private final ObjectCodeRepository objectCodes;

    public CardCodeSeeder(CardCodeRepository cardCodes, ObjectCodeRepository objectCodes) {
        this.cardCodes = cardCodes;
        this.objectCodes = objectCodes;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        Set<String> existing = cardCodes.findAll().stream().map(CardCode::getCardKey).collect(Collectors.toSet());
        Map<String, String> objects = objectCodes.findAll().stream()
                .collect(Collectors.toMap(ObjectCode::getNumberString, ObjectCode::getObjectName));

        List<CardCode> missing = CardCodes.keys().stream()
                .filter(key -> !existing.contains(key))
                .map(key -> defaultCode(key, objects))
                .toList();
        cardCodes.saveAll(missing);
    }

    static CardCode defaultCode(String key, Map<String, String> objects) {
        CardCode code = new CardCode();
        code.setCardKey(key);
        String number = CardCodes.defaultNumber(key);
        if (number == null) {
            code.setImageName(CardCodes.defaultCourtImage(key));
            code.setHint("人物牌：建议换成你熟悉的人物");
        } else {
            code.setImageName(objects.getOrDefault(number, number));
            code.setHint(CardCodes.label(key) + " → " + number);
        }
        return code;
    }
}
