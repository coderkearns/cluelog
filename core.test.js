import { describe, expect, test } from "bun:test";
import { matchesQuery, normalizeClue, parseQuery } from "./core.js";

const clue = normalizeClue({ id: "one", title: "The blue door", text: "A portrait points east", topics: ["doors", "Blue Prince"], location: "West Gallery", used: true });

describe("clue search", () => {
  test("combines free text and field filters with AND", () => {
    expect(matchesQuery(clue, "door topic:blue location:gallery used:true")).toBe(true);
    expect(matchesQuery(clue, "door topic:blue location:library")).toBe(false);
  });
  test("matches topics and locations without case sensitivity", () => {
    expect(matchesQuery(clue, "topic:PRINCE")).toBe(true);
    expect(matchesQuery(clue, "location:west")).toBe(true);
  });
  test("supports quoted filter values containing spaces", () => {
    expect(parseQuery('topic:"Blue Prince" location:"West Gallery"')).toEqual([
      { field: "topic", value: "blue prince" },
      { field: "location", value: "west gallery" }
    ]);
    expect(matchesQuery(clue, 'topic:"Blue Prince" location:"West Gallery"')).toBe(true);
  });
  test("accepts empty topics and drops duplicate or blank topics", () => {
    const empty = normalizeClue({ id: "two", title: "Plain note", topics: ["", " "] });
    expect(empty.topics).toEqual([]);
    expect(normalizeClue({ ...clue, topics: ["door", "door", " room "] }).topics).toEqual(["door", "room"]);
  });
  test("used filter requires an exact boolean value", () => {
    expect(matchesQuery(clue, "used:true")).toBe(true);
    expect(matchesQuery(clue, "used:false")).toBe(false);
  });
});
