package io.github.glenmcintosh.monopoly.game;

import java.security.SecureRandom;

/** Production source, using independent bounded draws rather than client-selected values. */
public final class SecureDiceSource implements DiceSource {
    private final SecureRandom random = new SecureRandom();
    @Override public Roll roll() { return new Roll(random.nextInt(6) + 1, random.nextInt(6) + 1); }
}
