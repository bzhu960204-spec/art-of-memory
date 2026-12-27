package com.memory.service;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/**
 * The 52 card keys and their default images.
 * A key is a suit letter (S = ♠, H = ♥, C = ♣, D = ♦) followed by the rank (A, 2–10, J, Q, K), e.g. "SA", "H10".
 * <p>
 * Defaults follow the common Chinese convention of turning a number card into a two-digit number and reusing its
 * object code: the suit gives the tens digit (♠ 1, ♥ 2, ♣ 3, ♦ 4) and the rank the units digit (A = 1, 10 = 0),
 * so ♠A → 11 and ♦10 → 40. Court cards have no number and get a placeholder person to be replaced by the user.
 */
public final class CardCodes {

    public static final String KEY_PATTERN = "[SHCD](A|[2-9]|10|J|Q|K)";

    static final String SUITS = "SHCD";
    static final List<String> RANKS = List.of("A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K");
    private static final String[] SUIT_SYMBOLS = {"♠", "♥", "♣", "♦"};
    private static final String[] SUIT_NAMES = {"黑桃", "红桃", "梅花", "方块"};
    private static final Map<String, String> COURT_PEOPLE = Map.of("J", "王子", "Q", "王后", "K", "国王");

    private static final List<String> KEYS = SUITS.chars()
            .mapToObj(s -> RANKS.stream().map(r -> (char) s + r))
            .flatMap(s -> s)
            .toList();
    private static final Map<String, Integer> ORDER = IntStream.range(0, KEYS.size()).boxed()
            .collect(Collectors.toMap(KEYS::get, i -> i));

    private CardCodes() {
    }

    /** All 52 keys, by suit (♠ ♥ ♣ ♦) then rank (A … K). */
    public static List<String> keys() {
        return KEYS;
    }

    /** Position of the key in {@link #keys()}; unknown keys sort last. */
    public static int order(String key) {
        return ORDER.getOrDefault(key, Integer.MAX_VALUE);
    }

    /** Display label such as "♠A". */
    public static String label(String key) {
        return SUIT_SYMBOLS[SUITS.indexOf(key.charAt(0))] + key.substring(1);
    }

    /** Two-digit number of a number card (♠A → "11", ♦10 → "40"), or null for a court card. */
    public static String defaultNumber(String key) {
        String rank = key.substring(1);
        if (COURT_PEOPLE.containsKey(rank)) return null;
        int units = rank.equals("A") ? 1 : rank.equals("10") ? 0 : Integer.parseInt(rank);
        return String.valueOf(SUITS.indexOf(key.charAt(0)) + 1) + units;
    }

    /** Placeholder image of a court card, e.g. "黑桃国王". */
    static String defaultCourtImage(String key) {
        return SUIT_NAMES[SUITS.indexOf(key.charAt(0))] + COURT_PEOPLE.get(key.substring(1));
    }
}
