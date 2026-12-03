package io.github.glenmcintosh.monopoly.game;

/** Replaceable server-owned dice source; tests inject exact outcomes. */
@FunctionalInterface
public interface DiceSource {
    record Roll(int die1, int die2) {
        public Roll {
            if (die1 < 1 || die1 > 6 || die2 < 1 || die2 > 6)
                throw new IllegalArgumentException("Each die must be between one and six.");
        }
        public int total() { return die1 + die2; }
    }
    Roll roll();
}
