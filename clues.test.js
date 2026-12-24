import { describe, expect, test } from "bun:test";
import { addTopic, CARD, cleanClue, clueFromFilters, connections, filterTerm, layout, matches, parseQuery, renameTextLinks, sharedLabels } from "./clues.js";

const clue = cleanClue({ id: "one", title: "The blue door", text: "A portrait points east", topics: ["doors", "Mail Room"], location: "West Gallery", used: true });
const finds = (query, linked) => matches(clue, parseQuery(query), linked);

describe("search", () => {
  test("requires every filter to match", () => {
    expect(finds("portrait topic:doors location:gallery used:yes")).toBe(true);
    expect(finds("portrait topic:doors location:library")).toBe(false);
    expect(finds("topic:doors topic:mail")).toBe(true);
    expect(finds("topic:doors topic:keys")).toBe(false);
  });
  test("matches part of a value until the quotes close", () => {
    expect(finds("topic:DOOR")).toBe(true);
    expect(finds('topic:"door"')).toBe(false);
    expect(finds('topic:"mail ro')).toBe(true);
    expect(finds('topic:"mail room" location:"west gallery"')).toBe(true);
  });
  test("ignores a filter that has no value yet", () => {
    expect(finds("topic:")).toBe(true);
    expect(finds('blue location:"')).toBe(true);
    expect(finds("  ")).toBe(true);
  });
  test("treats unknown prefixes as plain text", () => {
    expect(finds("room:12")).toBe(false);
    expect(finds("https://example.com")).toBe(false);
  });
  test("filters by used, title, text and linked clue", () => {
    expect(finds("used:no")).toBe(false);
    expect(finds("used:true")).toBe(true);
    expect(finds("title:portrait")).toBe(false);
    expect(finds("text:portrait")).toBe(true);
    expect(finds('link:"Safe code"', ["Safe code"])).toBe(true);
    expect(finds("link:safe")).toBe(false);
  });
  test("a generated filter finds values containing quotes", () => {
    const quoted = cleanClue({ title: "Note", topics: ['the "red" letter'] });
    expect(matches(quoted, parseQuery(filterTerm("topic", 'the "red" letter')))).toBe(true);
  });
});

describe("new clue from filters", () => {
  const clues = [
    cleanClue({ id: "a", title: "Safe code", topics: ["Safes", "paintings"], location: "Mail Room" }),
    cleanClue({ id: "b", title: "Key", topics: ["papers"], location: "Study" })
  ];
  const start = query => clueFromFilters(parseQuery(query), clues);
  test("applies every filter, so the new clue matches the search", () => {
    const query = 'topic:"safes" topic:papers location:"mail room" link:"safe code" used:yes title:Vault text:dial';
    expect(start(query)).toEqual({ title: "Vault", text: "dial", topics: ["Safes", "papers"], location: "Mail Room", links: ["a"], images: [], used: true });
    expect(matches(cleanClue(start(query)), parseQuery(query), ["Safe code"])).toBe(true);
  });
  test("completes a half-typed value only when one name fits", () => {
    expect(start("topic:paint location:mail link:saf")).toMatchObject({ topics: ["paintings"], location: "Mail Room", links: ["a"] });
    expect(start("topic:pa").topics).toEqual([]);
  });
  test("keeps the typed spelling of new names, but cannot link to an unknown clue", () => {
    expect(start('topic:"Red Doors" location:Attic link:nothing')).toMatchObject({ topics: ["Red Doors"], location: "Attic", links: [] });
  });
  test("starts empty for plain words, used:no and unfinished filters", () => {
    expect(start("safe used:no topic:")).toEqual({ title: "", text: "", topics: [], location: "", links: [], images: [], used: false });
  });
});

describe("topics", () => {
  test("skips blanks and repeats, and reuses the known spelling", () => {
    expect(addTopic([], "  ")).toEqual([]);
    expect(addTopic(["Doors"], "doors")).toEqual(["Doors"]);
    expect(addTopic([], "doors", ["Doors"])).toEqual(["Doors"]);
  });
});

describe("links", () => {
  const make = (id, title, text = "", links = []) => cleanClue({ id, title, text, links });
  test("joins picked and [[written]] links in both directions", () => {
    const linked = connections([make("a", "Safe", "", ["b"]), make("b", "Key"), make("c", "Note", "See [[safe]] and [[Nowhere]]")]);
    expect([...linked.get("a")].sort()).toEqual(["b", "c"]);
    expect([...linked.get("b")]).toEqual(["a"]);
    expect([...linked.get("c")]).toEqual(["a"]);
  });
  test("ignores links to itself and to deleted clues", () => {
    expect(connections([make("a", "Safe", "[[Safe]]", ["a", "gone"])]).get("a").size).toBe(0);
  });
  test("a repeated title resolves to the first clue", () => {
    const linked = connections([make("a", "Safe"), make("b", "Safe"), make("c", "Note", "[[Safe]]")]);
    expect([...linked.get("c")]).toEqual(["a"]);
  });
  test("renaming keeps other text and literal $ signs", () => {
    expect(renameTextLinks("[[safe]] near [[Key]]", "Safe", "$& vault")).toBe("[[$& vault]] near [[Key]]");
  });
});

describe("shared labels", () => {
  const clues = [
    cleanClue({ id: "a", title: "A", topics: ["Safes", "dates"], location: "Study" }),
    cleanClue({ id: "b", title: "B", topics: ["safes"], location: "study" }),
    cleanClue({ id: "c", title: "C", topics: ["keys"] }),
    cleanClue({ id: "d", title: "D" })
  ];
  test("groups clues by topic or location, ignoring case, blanks and unshared values", () => {
    expect(sharedLabels(clues, "topics")).toEqual([{ id: "topics:safes", field: "topics", name: "Safes", clues: ["a", "b"] }]);
    expect(sharedLabels(clues, "location")).toEqual([{ id: "location:study", field: "location", name: "Study", clues: ["a", "b"] }]);
  });
});

describe("untrusted clue data", () => {
  test("survives missing and wrong fields", () => {
    const cleaned = cleanClue({ title: " ", topics: "doors", links: [1, "a"], images: ["https://evil.test/x.png", "data:image/png;base64,AA=="], used: "no" });
    expect(cleaned).toMatchObject({ title: "Untitled clue", topics: [], links: ["a"], images: ["data:image/png;base64,AA=="], used: false });
    expect(cleanClue(null).id).toBeTruthy();
  });
});

describe("board layout", () => {
  const overlaps = placed => {
    const spots = [...placed.values()];
    return spots.some((a, i) => spots.slice(i + 1).some(b => Math.abs(a.x - b.x) < CARD.width && Math.abs(a.y - b.y) < CARD.height));
  };
  const ids = count => Array.from({ length: count }, (_, i) => `c${i}`);
  test("places every card without overlap", () => {
    const names = ids(60);
    const hub = names.slice(1, 30).map(id => ["c0", id]);
    const chain = names.slice(30, 50).map((id, i) => [names[29 + i], id]);
    const placed = layout(names, [...hub, ...chain]);
    expect(placed.size).toBe(60);
    expect([...placed.values()].every(spot => Number.isFinite(spot.x) && Number.isFinite(spot.y))).toBe(true);
    expect(overlaps(placed)).toBe(false);
  });
  test("handles no clues, one clue and only unlinked clues", () => {
    expect(layout([], []).size).toBe(0);
    expect(layout(["a"], []).get("a")).toEqual({ x: 0, y: 0 });
    expect(overlaps(layout(ids(9), []))).toBe(false);
  });
});
