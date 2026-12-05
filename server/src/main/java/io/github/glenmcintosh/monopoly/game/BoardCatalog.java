package io.github.glenmcintosh.monopoly.game;

import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Immutable rule facts. Layout/artwork and runtime ownership do not belong here. */
public final class BoardCatalog {
    public static final int SIZE = 40;
    public static final String RESOURCE = "/board/first-playable-v1.json";
    public enum Type { GO, STREET, COMMUNITY_CHEST, TAX, RAILROAD, CHANCE, JAIL, UTILITY, FREE_PARKING, GO_TO_JAIL }
    public enum ColorGroup { BROWN, LIGHT_BLUE, PINK, ORANGE, RED, YELLOW, GREEN, DARK_BLUE }
    public record Rules(String id, int startingBalance, int goSalary, int jailReleaseFee, int completeGroupRentMultiplier,
                        List<Integer> railroadRents, List<Integer> utilityMultipliers) {
        public Rules { railroadRents = List.copyOf(railroadRents); utilityMultipliers = List.copyOf(utilityMultipliers); }
    }
    public record Space(String id, int index, String name, Type type, Integer purchasePrice,
                        Integer baseRent, ColorGroup colorGroup, Integer taxAmount) {
        public boolean ownable() { return type == Type.STREET || type == Type.RAILROAD || type == Type.UTILITY; }
    }
    private static final class Standard {
        private static final BoardCatalog INSTANCE = readStandard();
    }
    private final Rules rules;
    private final List<Space> spaces;
    private final Map<String, Space> byId;
    private BoardCatalog(Rules rules, List<Space> spaces) {
        this.rules = rules; this.spaces = List.copyOf(spaces);
        Map<String, Space> index = new HashMap<>();
        for (Space space : spaces) index.put(space.id(), space);
        byId = Map.copyOf(index);
    }
    public static BoardCatalog standard() { return Standard.INSTANCE; }
    private static BoardCatalog readStandard() {
        try (InputStream stream = BoardCatalog.class.getResourceAsStream(RESOURCE)) {
            if (stream == null) throw new IllegalStateException("Board catalog resource missing: " + RESOURCE);
            return read(new InputStreamReader(stream, StandardCharsets.UTF_8));
        } catch (IOException | IllegalArgumentException invalid) {
            throw new IllegalStateException("Cannot load board rules", invalid);
        }
    }
    public Rules rules() { return rules; }
    public List<Space> spaces() { return spaces; }
    public Space at(int index) {
        if (index < 0 || index >= SIZE) throw invalid("space index out of range");
        return spaces.get(index);
    }
    public Space byId(String id) {
        if (id == null) throw invalid("unknown space ID");
        Space space = byId.get(id);
        if (space == null) throw invalid("unknown space ID");
        return space;
    }
    static BoardCatalog read(Reader reader) {
        try {
            JsonObject root = JsonParser.parseReader(reader).getAsJsonObject();
            exactKeys(root, Set.of("schemaVersion", "rules", "spaces"));
            if (integer(root, "schemaVersion") != 1) throw invalid("unsupported schemaVersion");
            JsonObject rawRules = root.getAsJsonObject("rules");
            exactKeys(rawRules, Set.of("id", "startingBalance", "goSalary", "jailReleaseFee", "completeGroupRentMultiplier", "railroadRents", "utilityMultipliers"));
            if (!text(rawRules, "id").equals("FIRST_PLAYABLE_V1")) throw invalid("unsupported ruleset");
            Rules rules = new Rules(text(rawRules, "id"), positive(rawRules, "startingBalance"), positive(rawRules, "goSalary"),
                positive(rawRules, "jailReleaseFee"), positive(rawRules, "completeGroupRentMultiplier"), increasing(rawRules, "railroadRents", 4), increasing(rawRules, "utilityMultipliers", 2));
            JsonArray rawSpaces = root.getAsJsonArray("spaces");
            if (rawSpaces.size() != SIZE) throw invalid("exactly 40 spaces required");
            List<Space> spaces = new ArrayList<>(); Set<String> ids = new HashSet<>();
            Map<ColorGroup, Integer> groups = new EnumMap<>(ColorGroup.class);
            Map<Type, Integer> counts = new EnumMap<>(Type.class);
            for (JsonElement raw : rawSpaces) {
                JsonObject entry = raw.getAsJsonObject();
                if (!Set.of("id", "index", "name", "type", "purchasePrice", "baseRent", "colorGroup", "taxAmount").containsAll(entry.keySet()))
                    throw invalid("unknown space field");
                String id = text(entry, "id");
                if (!id.matches("[a-z][a-z0-9]*(?:-[a-z0-9]+)*") || !ids.add(id)) throw invalid("invalid/duplicate space ID");
                int index = integer(entry, "index");
                if (index != spaces.size()) throw invalid("indices must be unique and ordered 0..39");
                Type type = Type.valueOf(text(entry, "type"));
                Space space = new Space(id, index, text(entry, "name"), type, optionalPositive(entry, "purchasePrice"),
                    optionalPositive(entry, "baseRent"), entry.has("colorGroup") ? ColorGroup.valueOf(text(entry, "colorGroup")) : null,
                    optionalPositive(entry, "taxAmount"));
                if (space.ownable() != (space.purchasePrice() != null)) throw invalid("ownable spaces require a purchase price only");
                if ((type == Type.STREET) != (space.baseRent() != null) || (type == Type.STREET) != (space.colorGroup() != null))
                    throw invalid("only streets require base rent and color group");
                if ((type == Type.TAX) != (space.taxAmount() != null)) throw invalid("only taxes require a tax amount");
                if (space.colorGroup() != null) groups.merge(space.colorGroup(), 1, Integer::sum);
                counts.merge(type, 1, Integer::sum); spaces.add(space);
            }
            for (ColorGroup group : ColorGroup.values()) {
                int expected = group == ColorGroup.BROWN || group == ColorGroup.DARK_BLUE ? 2 : 3;
                if (groups.getOrDefault(group, 0) != expected) throw invalid("invalid color group membership: " + group);
            }
            Map<Type, Integer> expected = Map.of(Type.STREET, 22, Type.RAILROAD, 4, Type.UTILITY, 2, Type.TAX, 2,
                Type.CHANCE, 3, Type.COMMUNITY_CHEST, 3, Type.GO, 1, Type.JAIL, 1, Type.FREE_PARKING, 1, Type.GO_TO_JAIL, 1);
            if (!counts.equals(expected)) throw invalid("invalid space category counts");
            if (spaces.get(0).type() != Type.GO || spaces.get(10).type() != Type.JAIL
                || spaces.get(20).type() != Type.FREE_PARKING || spaces.get(30).type() != Type.GO_TO_JAIL) throw invalid("invalid corner indices");
            return new BoardCatalog(rules, spaces);
        } catch (RuntimeException malformed) {
            throw new IllegalArgumentException("Invalid board catalog: " + malformed.getMessage(), malformed);
        }
    }
    private static void exactKeys(JsonObject object, Set<String> fields) {
        if (object == null || !object.keySet().equals(fields)) throw invalid("missing or unknown fields");
    }
    private static String text(JsonObject object, String field) {
        JsonElement value = object.get(field);
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString()
            || value.getAsString().isBlank() || !value.getAsString().equals(value.getAsString().strip())) throw invalid("invalid text: " + field);
        return value.getAsString();
    }
    private static int integer(JsonObject object, String field) {
        JsonElement value = object.get(field);
        if (value == null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()) throw invalid("invalid integer: " + field);
        return value.getAsBigDecimal().intValueExact();
    }
    private static int positive(JsonObject object, String field) {
        int value = integer(object, field); if (value <= 0) throw invalid("expected positive value: " + field); return value;
    }
    private static Integer optionalPositive(JsonObject object, String field) { return object.has(field) ? positive(object, field) : null; }
    private static List<Integer> increasing(JsonObject object, String field, int length) {
        JsonArray array = object.getAsJsonArray(field);
        if (array.size() != length) throw invalid("wrong tier count: " + field);
        List<Integer> values = new ArrayList<>(); int previous = 0;
        for (JsonElement element : array) {
            JsonObject wrapper = new JsonObject(); wrapper.add("value", element); int value = positive(wrapper, "value");
            if (value <= previous) throw invalid("tiers must increase: " + field); values.add(value); previous = value;
        }
        return values;
    }
    private static IllegalArgumentException invalid(String message) { return new IllegalArgumentException(message); }
}
