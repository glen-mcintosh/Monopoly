package io.github.glenmcintosh.monopoly.game;

import java.util.UUID;

/** Server-owned landing policy, independent of client animation and socket commands. */
@FunctionalInterface
public interface LandingResolver {
    enum Kind { SENT_TO_JAIL, RENT_PAID, RENT_PENDING, PURCHASE_PENDING, PROPERTY_OWNED, PURCHASED, PASSED, NEUTRAL, TAX_PAID, PAYMENT_PENDING, CARDS_DEFERRED, PURCHASES_DEFERRED, JAIL_DEFERRED }
    record Landing(String gameId, long turnNumber, String userId, String spaceId, int spaceIndex,
                   Kind kind, int salaryAwarded, int taxPaid, int balanceBefore, int balanceAfter) {}
    record Obligation(String id, String debtorUserId, String creditorType, String creditorUserId,
                      String reason, String spaceId, int amount) {}
    record Outcome(Landing landing, Obligation obligation, boolean complete) {}
    Outcome resolve(BoardCatalog catalog, GameSession.RollResult roll, GameSession.Player player);

    static LandingResolver ordinary() {
        return (catalog, roll, player) -> {
            BoardCatalog.Space space = catalog.at(roll.destination());
            int salary = roll.passedGo() ? catalog.rules().goSalary() : 0;
            int balance = Math.addExact(player.balance(), salary);
            int tax = 0;
            Obligation obligation = null;
            Kind kind;
            switch (space.type()) {
                case TAX -> {
                    if (balance >= space.taxAmount()) { tax = space.taxAmount(); balance = Math.subtractExact(balance, tax); kind = Kind.TAX_PAID; }
                    else {
                        kind = Kind.PAYMENT_PENDING;
                        obligation = new Obligation(UUID.randomUUID().toString(), player.userId(), "BANK", null, "TAX", space.id(), space.taxAmount());
                    }
                }
                case CHANCE, COMMUNITY_CHEST -> kind = Kind.CARDS_DEFERRED;
                case STREET, RAILROAD, UTILITY -> kind = Kind.PURCHASES_DEFERRED;
                case GO_TO_JAIL -> kind = Kind.SENT_TO_JAIL;
                default -> kind = Kind.NEUTRAL;
            }
            return new Outcome(new Landing(roll.gameId(), roll.turnNumber(), player.userId(), space.id(), space.index(),
                kind, salary, tax, player.balance(), balance), obligation, obligation == null);
        };
    }
}
