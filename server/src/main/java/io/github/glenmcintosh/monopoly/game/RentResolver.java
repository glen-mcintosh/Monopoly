package io.github.glenmcintosh.monopoly.game;

import java.util.Map;
import java.util.UUID;

/** Pure rent calculation/accounting from the accepted movement and authoritative ownership. */
public final class RentResolver {
    private RentResolver() {}
    public record Quote(int amount, String rule, int ownedCount, int multiplier, int diceTotal) {}
    public record Payment(String gameId, long turnNumber, String payerUserId, String creditorUserId,
                          String spaceId, int spaceIndex, Quote quote, int paid, int creditorBalanceAfter) {}
    public record Outcome(int payerBalance, int creditorBalance, Payment payment, LandingResolver.Obligation obligation) {}

    public static Quote quote(BoardCatalog catalog, BoardCatalog.Space space, Map<String, String> ownership, String owner, int diceTotal) {
        return switch (space.type()) {
            case STREET -> {
                var group = catalog.spaces().stream().filter(s -> s.colorGroup() == space.colorGroup()).toList();
                int count = (int) group.stream().filter(s -> owner.equals(ownership.get(s.id()))).count();
                boolean complete = count == group.size();
                int multiplier = complete ? catalog.rules().completeGroupRentMultiplier() : 1;
                yield new Quote(Math.multiplyExact(space.baseRent(), multiplier), complete ? "STREET_SET" : "STREET_BASE", count, multiplier, 0);
            }
            case RAILROAD, UTILITY -> {
                int count = (int) catalog.spaces().stream().filter(s -> s.type() == space.type() && owner.equals(ownership.get(s.id()))).count();
                if (space.type() == BoardCatalog.Type.RAILROAD)
                    yield new Quote(catalog.rules().railroadRents().get(count - 1), "RAILROAD", count, 1, 0);
                int multiplier = catalog.rules().utilityMultipliers().get(count - 1);
                yield new Quote(Math.multiplyExact(diceTotal, multiplier), "UTILITY", count, multiplier, diceTotal);
            }
            default -> throw new IllegalArgumentException("Rent requires an owned asset");
        };
    }

    public static Outcome resolve(BoardCatalog catalog, GameSession.RollResult roll, Map<String, String> ownership,
                                   GameSession.Player creditor, int payerBalance) {
        BoardCatalog.Space space = catalog.at(roll.destination());
        Quote quote = quote(catalog, space, ownership, creditor.userId(), roll.total());
        boolean affordable = payerBalance >= quote.amount();
        int paid = affordable ? quote.amount() : 0;
        int remaining = Math.subtractExact(payerBalance, paid);
        int credited = Math.addExact(creditor.balance(), paid);
        var obligation = affordable ? null : new LandingResolver.Obligation(UUID.randomUUID().toString(), roll.userId(), "PLAYER", creditor.userId(), "RENT", space.id(), quote.amount());
        return new Outcome(remaining, credited, new Payment(roll.gameId(), roll.turnNumber(), roll.userId(), creditor.userId(), space.id(), space.index(), quote, paid, credited), obligation);
    }
}
