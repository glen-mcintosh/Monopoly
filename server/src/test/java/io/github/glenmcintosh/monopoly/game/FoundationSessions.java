package io.github.glenmcintosh.monopoly.game;

/** Explicit legacy/asynchronous resolver fixture. Production constructors always use ordinary landing rules. */
public final class FoundationSessions {
    private FoundationSessions() {}
    public static GameSession create() { return create(new SecureDiceSource()); }
    public static GameSession create(DiceSource dice) {
        return new GameSession(dice, BoardCatalog.standard(), (catalog, roll, player) -> new LandingResolver.Outcome(null, null, false));
    }
}
