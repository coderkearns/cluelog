import { beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const base = { text: "", topics: [], location: "", links: [], images: [], used: false };
let folder, file;

async function run(...args) {
  const child = Bun.spawn(["bun", join(import.meta.dir, "clue.js"), ...args], { cwd: folder, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
  return { out: out.trimEnd(), err: err.trimEnd(), code };
}
const saved = () => JSON.parse(readFileSync(file, "utf8"));
const clue = id => saved().clues.find(item => item.id === id);

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "clue-test-"));
  file = join(folder, "clue-log-2026-01-01.json");
  writeFileSync(file, JSON.stringify({ format: "cluelog", version: 2, clues: [
    { ...base, id: "aaaa1111", title: "Safe, locked", text: "See [[Calendar]].", topics: ["safes", "dates"], location: "Mail Room", images: [PNG], createdAt: 1 },
    { ...base, id: "aaaa2222", title: "Calendar", links: ["bbbb3333"], topics: ["dates"], location: "Study", used: true, createdAt: 2 },
    { ...base, id: "bbbb3333", title: "Key", text: "Brass.\nHeavy.", createdAt: 3 }
  ] }));
});

test("ls prints one short line per clue and never image data", async () => {
  expect((await run("ls")).out).toBe([
    "aaaa1 Safe, locked [safes, dates] @Mail Room >aaaa2 text:17 img:1",
    "aaaa2 Calendar [dates] @Study >aaaa1,bbbb3 used",
    "bbbb3 Key >aaaa2 text:13"
  ].join("\n"));
});

test("filters combine, and survive the shell removing quotes", async () => {
  expect((await run("ls", "topic:dates", "location:Mail Room")).out).toStartWith("aaaa1 ");
  expect((await run("ls", "topic:dates used:yes")).out).toStartWith("aaaa2 ");
  expect((await run("ls", "-l", "link:calendar", "brass")).out).toBe("bbbb3 Key >aaaa2\n  Brass.\n  Heavy.");
  expect((await run("ls", "topic:none")).out).toBe("no clues");
});

test("add reuses known names and links by title or id", async () => {
  const { out } = await run("add", "New find", "topic=SAFES,maps", "location=mail room", "link=Safe, locked", "link+=bbbb", "text=a=b");
  expect(out).toMatch(/^\S+ New find \[safes, maps\] @Mail Room >aaaa1,bbbb3 text:3$/);
  expect(saved().clues).toHaveLength(4);
});

test("set edits several clues and leaves images alone", async () => {
  await run("set", "aaaa1", "Key", "topic+=metal", "topic-=safes", "used=yes", "text+=More");
  expect(clue("aaaa1111")).toMatchObject({ topics: ["dates", "metal"], used: true, text: "See [[Calendar]].\nMore", images: [PNG] });
  expect(clue("bbbb3333")).toMatchObject({ topics: ["metal"], used: true });
});

test("renaming updates mentions, and unlinking works from either side", async () => {
  await run("set", "Calendar", "title=Wall calendar");
  expect(clue("aaaa1111").text).toBe("See [[Wall calendar]].");
  await run("set", "Key", "link-=Wall calendar");
  expect(clue("aaaa2222").links).toEqual([]);
});

test("rm records deletions and removes links to them", async () => {
  expect((await run("rm", "Key")).out).toBe("deleted 1, 2 left");
  await run("rm", "aaaa1");
  expect(saved().deleted).toEqual(["bbbb3333", "aaaa1111"]);
  expect(clue("aaaa2222").links).toEqual([]);
});

test("a failed command changes nothing", async () => {
  const before = readFileSync(file, "utf8");
  for (const args of [["set", "aaaa", "used=yes"], ["rm", ""], ["rm", "Key", "nope"], ["set", "Key", "used=yes", "link=nope"], ["set", "Key", "topics=x"], ["set", "Key", "used=maybe"], ["set", "Key", "title= "], ["add", "Two", "words"], ["constructor"], []]) {
    const { code, err, out } = await run(...args);
    expect({ args, code, out }).toEqual({ args, code: 1, out: "" });
    expect(err.split("\n")).toHaveLength(1);
  }
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("parallel edits are all kept, and the original is backed up", async () => {
  const before = readFileSync(file, "utf8");
  await Promise.all(Array.from({ length: 12 }, (_, i) => run("add", `Clue ${i}`)));
  expect(saved().clues).toHaveLength(15);
  expect(readFileSync(`${file}.bak`, "utf8")).toBe(before);
});

test("img writes real image files", async () => {
  const { out } = await run("img", "aaaa1");
  expect(out).toEndWith("1.png");
  expect(readFileSync(out).toString("base64")).toBe("iVBORw0KGgo=");
});

test("new starts an empty file that the other commands pick up", async () => {
  rmSync(file);
  expect((await run("new")).out).toBe("created clue-log-new.json");
  file = join(folder, "clue-log-new.json");
  expect((await run("ls")).out).toBe("no clues");
  await run("add", "First", "topic=maps");
  expect((await run("add", "Second", "link=First")).out).toMatch(/^\S+ Second >\S+$/);
  expect(saved()).toMatchObject({ format: "cluelog", version: 2, deleted: [], clues: [{ title: "First", topics: ["maps"] }, { title: "Second" }] });
  expect(existsSync(`${file}.bak`)).toBe(false);
});

test("new never overwrites a file", async () => {
  const before = readFileSync(file, "utf8");
  expect(await run("-f", file, "new")).toEqual({ out: "", err: `${file} already exists`, code: 1 });
  expect((await run("new", "other.json")).code).toBe(1);
  expect(readFileSync(file, "utf8")).toBe(before);
  expect((await run("-f", "other.json", "new")).out).toBe("created other.json");
});

test("asks which file when there are several", async () => {
  writeFileSync(join(folder, "clue-log-2.json"), '{"clues":[]}');
  expect((await run("ls")).err).toContain("-f");
  expect((await run("ls", "-f", "clue-log-2.json")).out).toBe("no clues");
});
