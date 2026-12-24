#!/usr/bin/env bun
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addTopic, cleanClue, connections, findByTitle, fold, matches, parseQuery, renameTextLinks } from "../clues.js";

const SKILL = `Clue Log CLI: read and edit a backup of puzzle-game clues.
Run as tools/clue.js CMD. Uses the only clue-log*.json in the current folder, else add -f FILE.
No backup to work from? Run new, then add clues.
Do not open the JSON itself: it holds base64 images and will flood your context.

new                   start an empty file: clue-log-new.json, or the -f FILE
ls [-l] [FILTER...]   list clues, oldest first; -l adds full text
cat REF...            full clues
tags                  topics and locations in use, with counts
img REF               write the clue's images to temp files, print the paths to view
add TITLE [FIELD...]  new clue
set REF... FIELD...   edit one or more clues
rm REF...             delete clues

Line: REF title [topics] @location >linked REFs used text:LENGTH img:COUNT
REF: the short id from ls, or an exact title.
FILTER: words, topic:x location:x link:title used:no title:x text:x. All must match.
FIELD: title= text= topic=a,b location= link=REF,REF used=yes|no
  = replaces, and an empty value clears. topic and link also take += and -=. text+= adds a line.
Links go both ways. [[Exact title]] in text links too; title= updates those mentions.

  tools/clue.js ls used:no location:"Mail Room"
  tools/clue.js add "Safe wants a date" topic=safes,dates location=Office link=4f2a
  tools/clue.js set 4f2a 9c1d topic+=dates used=yes

Start with tags and ls. Reuse existing topic and location names. add and set print the result, so do not re-read.
Edits change the file in place. The first edit of an app backup keeps the original as FILE.bak.
When done, tell the user to choose Load backup in Clue Log and pick the file. It replaces clues they changed there since saving the backup. Clues from a new file are added to the ones they have.`;

const fail = message => { throw new Error(message); };

function findFile() {
  const found = readdirSync(".").filter(name => /^clue-log.*\.json$/.test(name));
  if (found.length === 1) return found[0];
  fail(found.length ? `several backups here, choose with -f: ${found.join(", ")}` : "no clue-log*.json in this folder, use -f FILE");
}

function load(file) {
  let data;
  try { data = JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { fail(`cannot read ${file}: ${error.message}`); }
  if (!Array.isArray(data?.clues)) fail(`${file} is not a Clue Log backup`);
  const clues = [...new Map(data.clues.map(cleanClue).map(clue => [clue.id, clue])).values()].sort((a, b) => a.createdAt - b.createdAt);
  // Only this tool writes the deleted list, so a file without one is fresh from the app.
  return { clues, deleted: Array.isArray(data.deleted) ? data.deleted : [], fresh: !data.deleted };
}

function save(file, { clues, deleted, fresh }) {
  if (fresh) copyFileSync(file, `${file}.bak`);
  const body = clues.map(clue => JSON.stringify(clue)).join(",\n");
  writeFileSync(`${file}.tmp`, `{"format":"cluelog","version":2,"deleted":${JSON.stringify(deleted)},"clues":[${body}]}`);
  renameSync(`${file}.tmp`, file);
}

// Agents run commands in parallel, which would otherwise drop each other's edits.
async function edit(file, change) {
  const lock = `${file}.lock`;
  for (let tries = 0; ; tries++) {
    try { mkdirSync(lock); break; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (tries === 1000) fail(`${file} is locked. If no other edit is running, remove the folder ${lock}`);
      await Bun.sleep(10);
    }
  }
  try {
    const state = load(file);
    const print = change(state);
    save(file, state);
    return print();
  } finally { rmdirSync(lock); }
}

function pick(clues, ref) {
  const exact = clues.find(clue => clue.id === ref);
  if (exact) return exact;
  const found = clues.filter(clue => ref && clue.id.startsWith(ref) || fold(clue.title) === fold(ref));
  if (found.length === 1) return found[0];
  fail(found.length ? `"${ref}" matches ${found.length} clues: ${found.map(clue => clue.id).join(", ")}` : `no clue "${ref}"`);
}

function pickList(clues, value) {
  if (!value.trim()) return [];
  // A title may itself contain commas.
  const whole = findByTitle(clues, value);
  return whole ? [pick(clues, value)] : value.split(",").map(ref => pick(clues, ref.trim()));
}

function printer(clues, long) {
  const linked = connections(clues);
  let size = 4;
  while (new Set(clues.map(clue => clue.id.slice(0, size))).size < clues.length) size++;
  const short = id => id.slice(0, size);
  return clue => [
    short(clue.id),
    clue.title,
    clue.topics.length && `[${clue.topics.join(", ")}]`,
    clue.location && `@${clue.location}`,
    linked.get(clue.id).size && `>${[...linked.get(clue.id)].map(short).join(",")}`,
    clue.used && "used",
    clue.text && !long && `text:${clue.text.length}`,
    clue.images.length && `img:${clue.images.length}`
  ].filter(Boolean).join(" ") + (long && clue.text ? `\n  ${clue.text.trimEnd().replaceAll("\n", "\n  ")}` : "");
}

function parseArgs(args) {
  const changes = [], rest = [];
  for (const arg of args) {
    const [, field, op, value] = arg.match(/^(title|text|topic|location|link|used)([+-]?)=(.*)$/s) ?? [];
    if (!field) { rest.push(arg); continue; }
    if (op && !["topic", "link"].includes(field) && `${field}${op}` !== "text+") fail(`${field} does not take ${op}=`);
    changes.push({ field, op, value });
  }
  return { changes, rest };
}

function apply(clues, clue, { field, op, value }) {
  const others = clues.filter(other => other !== clue);
  switch (field) {
    case "title": {
      const title = value.replace(/\s+/g, " ").trim() || fail("title is empty");
      if (findByTitle(clues, clue.title) === clue) for (const other of others) other.text = renameTextLinks(other.text, clue.title, title);
      clue.title = title;
      break;
    }
    case "text":
      clue.text = op && clue.text ? `${clue.text}\n${value}` : value;
      break;
    case "topic": {
      const names = value.split(","), known = clues.flatMap(other => other.topics);
      clue.topics = op === "-"
        ? clue.topics.filter(topic => !names.some(name => fold(name) === fold(topic)))
        : names.reduce((topics, name) => addTopic(topics, name, known), op ? clue.topics : []);
      break;
    }
    case "location":
      clue.location = clues.map(other => other.location).find(known => fold(known) === fold(value)) ?? value.trim();
      break;
    case "link": {
      const ids = pickList(clues, value).map(target => target.id).filter(id => id !== clue.id);
      if (op !== "+") {
        const drop = id => !op || ids.includes(id);
        clue.links = clue.links.filter(id => !drop(id));
        // The link may be stored on either clue.
        for (const other of others) if (drop(other.id)) other.links = other.links.filter(id => id !== clue.id);
      }
      if (op !== "-") clue.links = [...new Set([...clue.links, ...ids])];
      break;
    }
    case "used":
      clue.used = { yes: true, true: true, no: false, false: false }[value.toLowerCase()] ?? fail("used must be yes or no");
  }
}

// The shell strips quotes, so location:"Mail Room" arrives as one argument. An open quote keeps it one term.
const terms = args => args.flatMap(arg => parseQuery(arg.replace(/^(\w+:)([^":]*\s[^":]*)$/, '$1"$2')));

const commands = {
  skill: () => SKILL,
  new(file = "clue-log-new.json", args) {
    if (args.length) fail("usage: new, or -f FILE new");
    try { writeFileSync(file, '{"format":"cluelog","version":2,"deleted":[],"clues":[]}', { flag: "wx" }); }
    catch (error) { fail(error.code === "EEXIST" ? `${file} already exists` : error.message); }
    return `created ${file}`;
  },
  ls(file, args) {
    const long = args.includes("-l"), wanted = terms(args.filter(arg => arg !== "-l"));
    const { clues } = load(file), linked = connections(clues), titles = new Map(clues.map(clue => [clue.id, clue.title]));
    const found = clues.filter(clue => matches(clue, wanted, [...linked.get(clue.id)].map(id => titles.get(id))));
    return found.map(printer(clues, long)).join("\n") || "no clues";
  },
  cat(file, refs) {
    if (!refs.length) fail("usage: cat REF...");
    const { clues } = load(file);
    return refs.map(ref => pick(clues, ref)).map(printer(clues, true)).join("\n");
  },
  tags(file) {
    const { clues } = load(file);
    return ["topics", "location"].map(field => {
      const counts = new Map();
      for (const name of clues.flatMap(clue => clue[field]).filter(Boolean)) counts.set(name, (counts.get(name) ?? 0) + 1);
      return `${field}: ${[...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name} ${count}`).join(", ") || "none"}`;
    }).join("\n");
  },
  async img(file, refs) {
    if (refs.length !== 1) fail("usage: img REF");
    const { images } = pick(load(file).clues, refs[0]);
    if (!images.length) return "no images";
    const folder = mkdtempSync(join(tmpdir(), "clue-"));
    return (await Promise.all(images.map(async (image, i) => {
      const path = join(folder, `${i + 1}.${image.match(/^data:image\/(\w+)/)?.[1] ?? "img"}`);
      await Bun.write(path, await fetch(image));
      return path;
    }))).join("\n");
  },
  add(file, args) {
    const { changes, rest } = parseArgs(args);
    if (rest.length !== 1 || !rest[0].trim()) fail("usage: add TITLE [FIELD...], with the title in quotes");
    return edit(file, ({ clues }) => {
      const clue = cleanClue({ title: rest[0].replace(/\s+/g, " ") });
      clues.push(clue);
      for (const change of changes) apply(clues, clue, change);
      return () => printer(clues)(clue);
    });
  },
  set(file, args) {
    const { changes, rest } = parseArgs(args);
    if (!rest.length || !changes.length) fail("usage: set REF... FIELD...");
    if (rest.length > 1 && changes.some(change => change.field === "title")) fail("title= takes one clue");
    return edit(file, ({ clues }) => {
      const chosen = rest.map(ref => pick(clues, ref));
      for (const clue of chosen) for (const change of changes) apply(clues, clue, change);
      return () => chosen.map(clue => printer(clues)(clue)).join("\n");
    });
  },
  rm(file, refs) {
    if (!refs.length) fail("usage: rm REF...");
    return edit(file, state => {
      const gone = new Set(refs.map(ref => pick(state.clues, ref).id));
      state.clues = state.clues.filter(clue => !gone.has(clue.id));
      for (const clue of state.clues) clue.links = clue.links.filter(id => !gone.has(id));
      state.deleted = [...new Set([...state.deleted, ...gone])];
      return () => `deleted ${gone.size}, ${state.clues.length} left`;
    });
  }
};

try {
  const args = process.argv.slice(2), at = args.indexOf("-f");
  const chosen = at < 0 ? undefined : args.splice(at, 2)[1] ?? fail("-f needs a file");
  const name = args.shift();
  if (!Object.hasOwn(commands, name ?? "")) fail(`usage: tools/clue.js ${Object.keys(commands).join("|")}. Start with skill.`);
  console.log(await commands[name](chosen ?? (["skill", "new"].includes(name) ? undefined : findFile()), args));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
