package io.github.glenmcintosh.monopoly.game;

import com.google.gson.*;
import org.junit.Test;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Consumer;
import static org.junit.Assert.*;

public class BoardCatalogTest {
    private JsonObject source() throws Exception {
        try (InputStream stream = BoardCatalog.class.getResourceAsStream(BoardCatalog.RESOURCE)) {
            assertNotNull(stream);
            return JsonParser.parseReader(new InputStreamReader(stream, StandardCharsets.UTF_8)).getAsJsonObject();
        }
    }
    private JsonObject space(JsonObject root, int index) { return root.getAsJsonArray("spaces").get(index).getAsJsonObject(); }
    private void reject(Consumer<JsonObject> mutation) throws Exception {
        JsonObject root = source(); mutation.accept(root);
        assertThrows(IllegalArgumentException.class, () -> BoardCatalog.read(new StringReader(root.toString())));
    }
    @Test public void standardCatalogDefinesTheCurrentBoardAndFirstPlayablePrices() {
        BoardCatalog catalog = BoardCatalog.standard();
        assertEquals(40, catalog.spaces().size());
        assertEquals(28, catalog.spaces().stream().filter(BoardCatalog.Space::ownable).count());
        for (int i = 0; i < 40; i++) {
            assertEquals(i, catalog.at(i).index()); assertSame(catalog.at(i), catalog.byId(catalog.at(i).id()));
        }
        assertEquals(BoardCatalog.Type.GO, catalog.at(0).type()); assertEquals(BoardCatalog.Type.JAIL, catalog.at(10).type());
        assertEquals(BoardCatalog.Type.FREE_PARKING, catalog.at(20).type()); assertEquals(BoardCatalog.Type.GO_TO_JAIL, catalog.at(30).type());
        assertEquals(Integer.valueOf(60), catalog.byId("mediterranean-avenue").purchasePrice());
        assertEquals(Integer.valueOf(50), catalog.byId("boardwalk").baseRent());
        assertEquals(Integer.valueOf(200), catalog.at(5).purchasePrice()); assertEquals(Integer.valueOf(150), catalog.at(12).purchasePrice());
        assertEquals(Integer.valueOf(200), catalog.at(4).taxAmount()); assertEquals(Integer.valueOf(100), catalog.at(38).taxAmount());
        assertEquals("FIRST_PLAYABLE_V1", catalog.rules().id()); assertEquals(1500, catalog.rules().startingBalance());
        assertEquals(200, catalog.rules().goSalary()); assertEquals(50, catalog.rules().jailReleaseFee()); assertEquals(2, catalog.rules().completeGroupRentMultiplier());
        assertEquals(List.of(25, 50, 100, 200), catalog.rules().railroadRents()); assertEquals(List.of(4, 10), catalog.rules().utilityMultipliers());
        assertEquals(catalog.rules().startingBalance(), GameSession.STARTING_BALANCE);
    }
    @Test public void publicCollectionsAndInputListsAreImmutableAndDefensive() {
        BoardCatalog catalog = BoardCatalog.standard();
        assertThrows(UnsupportedOperationException.class, () -> catalog.spaces().clear());
        assertThrows(UnsupportedOperationException.class, () -> catalog.rules().railroadRents().set(0, 999));
        assertThrows(UnsupportedOperationException.class, () -> catalog.rules().utilityMultipliers().clear());
        List<Integer> rents = new ArrayList<>(List.of(25, 50, 100, 200));
        BoardCatalog.Rules rules = new BoardCatalog.Rules("test", 1500, 200, 50, 2, rents, List.of(4, 10));
        rents.set(0, 999); assertEquals(Integer.valueOf(25), rules.railroadRents().get(0));
        assertThrows(IllegalArgumentException.class, () -> catalog.at(-1)); assertThrows(IllegalArgumentException.class, () -> catalog.at(40));
        assertThrows(IllegalArgumentException.class, () -> catalog.byId("missing"));
        assertThrows(IllegalArgumentException.class, () -> catalog.byId(null));
    }
    @Test public void missingExtraOrOutOfOrderSpacesAreRejected() throws Exception {
        reject(root -> root.getAsJsonArray("spaces").remove(39));
        reject(root -> root.getAsJsonArray("spaces").add(space(root, 39).deepCopy()));
        reject(root -> space(root, 1).addProperty("index", 0));
        reject(root -> space(root, 1).remove("index"));
        reject(root -> space(root, 1).addProperty("id", "go"));
        reject(root -> space(root, 1).addProperty("id", "INVALID ID"));
    }
    @Test public void unsupportedSchemasAndSpaceTypesFailFast() throws Exception {
        reject(root -> root.addProperty("schemaVersion", 2)); reject(root -> root.addProperty("schemaVersion", "1"));
        reject(root -> root.getAsJsonObject("rules").addProperty("id", "UNKNOWN"));
        reject(root -> space(root, 1).addProperty("type", "OTHER"));
        reject(root -> space(root, 1).addProperty("style", "property-tile"));
        reject(root -> space(root, 1).addProperty("ownerUserId", "player-a"));
        reject(root -> root.remove("rules"));
    }
    @Test public void monetaryFactsMustBeExactPositiveIntegers() throws Exception {
        for (JsonElement invalid : List.of(JsonNull.INSTANCE, new JsonPrimitive(-1), new JsonPrimitive(0), new JsonPrimitive(1.5),
                new JsonPrimitive("60"), new JsonPrimitive(true), new JsonPrimitive(Long.MAX_VALUE))) {
            reject(root -> space(root, 1).add("purchasePrice", invalid));
            reject(root -> space(root, 1).add("baseRent", invalid));
            reject(root -> space(root, 4).add("taxAmount", invalid));
            reject(root -> root.getAsJsonObject("rules").add("goSalary", invalid));
        }
    }
    @Test public void categoriesRequireOnlyTheirRelevantRuleFacts() throws Exception {
        reject(root -> space(root, 1).remove("purchasePrice")); reject(root -> space(root, 1).remove("baseRent"));
        reject(root -> space(root, 1).remove("colorGroup")); reject(root -> space(root, 4).remove("taxAmount"));
        reject(root -> space(root, 0).addProperty("purchasePrice", 100));
        reject(root -> space(root, 12).addProperty("baseRent", 10));
        reject(root -> space(root, 1).addProperty("taxAmount", 100));
    }
    @Test public void groupMembershipAndCornerLocationsMustMatchTheBoardContract() throws Exception {
        reject(root -> space(root, 1).addProperty("colorGroup", "OTHER"));
        reject(root -> space(root, 1).addProperty("colorGroup", "LIGHT_BLUE"));
        reject(root -> { space(root, 0).addProperty("type", "JAIL"); space(root, 10).addProperty("type", "GO"); });
        reject(root -> space(root, 7).addProperty("type", "COMMUNITY_CHEST"));
    }
    @Test public void railroadAndUtilitySchedulesRejectMissingOrInvalidTiers() throws Exception {
        reject(root -> root.getAsJsonObject("rules").getAsJsonArray("railroadRents").remove(3));
        reject(root -> root.getAsJsonObject("rules").getAsJsonArray("railroadRents").set(1, new JsonPrimitive(25)));
        reject(root -> root.getAsJsonObject("rules").getAsJsonArray("utilityMultipliers").set(1, new JsonPrimitive(1.5)));
    }
    @Test public void catalogLoadingDoesNotOverrideAnExplicitlyInjectedPendingResolver() {
        GameSession game = FoundationSessions.create(() -> new DiceSource.Roll(1, 2));
        game.start("a", List.of(new GameSession.Profile("a", "Alex", "red", 1), new GameSession.Profile("b", "Blair", "blue", 2)));
        String gameId = game.snapshot(null).gameId(); game.rollDice(gameId, 1, "a");
        assertEquals(GameSession.Phase.RESOLVING_SPACE, game.snapshot(null).phase());
        assertEquals(1500, game.snapshot(null).players().get(0).balance());
    }
}
