import { addTopic, clueFromFilters, connections, filterTerm, findByTitle, fold, matches, parseQuery, renameTextLinks, TEXT_LINK } from "./clues.js";
import { backupFile, loadClues, reviveClue, writeClues } from "./db.js";
import { createBoard } from "./board.js";
import { autofill, colorTopics, h, imageUrl, search, tagField, wallColor } from "./ui.js";

const $ = id => document.getElementById(id);
const query = $("search"), pane = $("pane"), photo = $("photo");
const otherTabs = new BroadcastChannel("cluelog");
const board = createBoard($("board"), id => openClue(id), toggleFilter);

let clues = [], linked = new Map(), view = "plan", openId = null, editing = false, dirty = false, noticeTimer;

const byId = id => clues.find(clue => clue.id === id);
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const distinct = values => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const topics = () => distinct(clues.flatMap(clue => clue.topics));
const locations = () => distinct(clues.map(clue => clue.location));
const canLeave = () => !dirty || confirm("Discard your changes to this clue?");

function notify(message) {
  $("notice").textContent = message;
  $("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $("notice").hidden = true; }, 8000);
}

function setClues(next) {
  clues = next.sort((a, b) => a.createdAt - b.createdAt);
  linked = connections(clues);
  colorTopics(clues);
  render();
}

async function store(changed, removedIds = []) {
  try {
    await writeClues(changed, removedIds);
  } catch (error) {
    console.error(error);
    notify(error?.name === "QuotaExceededError"
      ? "Not saved: this browser is out of storage space. Free some disk space or remove an image, then save again."
      : `Not saved: ${error?.message || "the browser refused to store the clue"}.`);
    return false;
  }
  const next = new Map([...clues, ...changed].map(clue => [clue.id, clue]));
  for (const id of removedIds) next.delete(id);
  setClues([...next.values()]);
  otherTabs.postMessage("changed");
  return true;
}

/* Clues and bulletin board */

function render() {
  const focused = document.activeElement?.id;
  const terms = parseQuery(query.value);
  const found = clues.filter(clue => matches(clue, terms, [...linked.get(clue.id)].map(id => byId(id).title)));

  document.body.classList.toggle("reading", editing || openId !== null);
  $("clear-search").hidden = !query.value;
  $("plan").hidden = view !== "plan";
  $("board").hidden = view !== "board";
  $("show-plan").setAttribute("aria-pressed", view === "plan");
  $("show-board").setAttribute("aria-pressed", view === "board");

  if (view === "board" && found.length) board.draw(found, linked, openId);
  if (!found.length) { $("plan").hidden = false; $("board").hidden = true; }
  $("plan").replaceChildren(...(found.length ? found.toReversed().map(room) : [emptyPlan()]));
  if (!editing) showPane();
  if (focused) $(focused)?.focus({ preventScroll: true });
}

function emptyPlan() {
  return h("div", { className: "empty" }, ...(clues.length
    ? [h("h2", {}, "No clue matches every filter"), h("button", { type: "button", onclick: clearSearch }, "Clear search")]
    : [h("h2", {}, "No clues yet"), h("p", {}, "Add the first odd thing you noticed: a note, a number, a painting that looks wrong."), h("button", { type: "button", className: "primary", onclick: () => editClue() }, "Add clue")]));
}

function usedBox(clue, id) {
  return h("label", { className: "used-box" }, h("input", {
    id,
    type: "checkbox",
    checked: clue.used,
    "aria-label": `Used: ${clue.title}`,
    onchange: async event => { if (!await store([{ ...clue, used: event.target.checked }])) render(); }
  }), "Used");
}

function room(clue) {
  const links = linked.get(clue.id).size, doors = Math.min(links, 4);
  return h("article", {
    className: `room${clue.used ? " used" : ""}${clue.id === openId ? " open" : ""}`,
    style: `--wall:${wallColor(clue.topics[0])}`
  },
    clue.images.length > 0 && h("img", { src: imageUrl(clue.images[0]), alt: "", loading: "lazy" }),
    h("h2", {}, h("button", { id: `open-${clue.id}`, type: "button", onclick: () => openClue(clue.id) }, clue.title)),
    clue.text && h("p", { className: "excerpt" }, clue.text.replace(TEXT_LINK, "$1")),
    h("p", { className: "facts" }, clue.location && h("span", {}, clue.location), clue.topics.map(swatch)),
    h("div", { className: "threshold" },
      usedBox(clue, `used-${clue.id}`),
      links > 0 && h("span", { className: "doors", role: "img", "aria-label": plural(links, "linked clue"), title: plural(links, "linked clue") },
        links > doors && `+${links - doors}`, Array.from({ length: doors }, () => h("i")))));
}

const swatch = topic => h("span", { className: "swatch", style: `--wall:${wallColor(topic)}` }, topic);

/* Pane */

function openClue(id) {
  if (!canLeave()) return;
  editing = dirty = false;
  openId = id;
  render();
  pane.scrollTop = 0;
  if (view === "board" && id) board.reveal(id);
  pane.querySelector("h2").focus({ preventScroll: true });
}

function closePane() {
  const id = openId;
  if (!canLeave()) return;
  editing = dirty = false;
  openId = null;
  render();
  $(`${view === "board" ? "card" : "open"}-${id}`)?.focus({ preventScroll: true });
}

function showPane() {
  const clue = byId(openId);
  if (!clue) { openId = null; document.body.classList.remove("reading"); }
  pane.replaceChildren(...(clue ? readClue(clue) : notebook()));
}

function readClue(clue) {
  const parts = clue.text.split(TEXT_LINK).map((part, i) => {
    if (i % 2 === 0) return part;
    const target = findByTitle(clues, part);
    return target
      ? h("a", { href: "#", className: "text-link", onclick: event => { event.preventDefault(); openClue(target.id); } }, target.title)
      : h("span", { className: "missing", title: "No clue has this title yet" }, part);
  });
  const others = [...linked.get(clue.id)].map(byId);
  return [
    h("div", { className: "pane-bar" },
      h("button", { type: "button", onclick: () => editClue(clue) }, "Edit"),
      h("button", { type: "button", onclick: closePane }, "Close")),
    h("h2", { tabIndex: -1 }, clue.title),
    clue.location && h("p", {}, "Learned at ", filterButton("location", clue.location)),
    clue.topics.length > 0 && h("div", { className: "filters" }, clue.topics.map(topic => filterButton("topic", topic))),
    usedBox(clue, "pane-used"),
    clue.text && h("p", { className: "text" }, parts),
    clue.images.map((image, i) => h("button", { type: "button", className: "photo", "aria-label": `Enlarge image ${i + 1}`, onclick: () => showPhoto(image) },
      h("img", { src: imageUrl(image), alt: `Image ${i + 1} for ${clue.title}` }))),
    others.length > 0 && h("h3", {}, "Linked clues"),
    others.length > 0 && h("ul", { className: "links" }, others.map(other => h("li", {},
      h("button", { type: "button", style: `--wall:${wallColor(other.topics[0])}`, onclick: () => openClue(other.id) }, other.title))))
  ].flat().filter(Boolean);
}

function showPhoto(image) {
  photo.querySelector("img").src = imageUrl(image);
  photo.showModal();
}

function toggleFilter(field, value) {
  const term = filterTerm(field, value);
  query.value = (query.value.includes(term) ? query.value.replace(term, "") : `${query.value} ${term}`).replace(/\s+/g, " ").trim();
  render();
}

function filterButton(field, value, count, label = value) {
  return h("button", {
    type: "button",
    className: field === "topic" ? "filter swatch" : "filter",
    style: `--wall:${wallColor(field === "topic" ? value : "")}`,
    "aria-pressed": query.value.includes(filterTerm(field, value)),
    onclick: () => toggleFilter(field, value)
  }, label, count !== undefined && h("small", {}, count));
}

function notebook() {
  const used = clues.filter(clue => clue.used).length;
  const group = (title, buttons) => buttons.length ? [h("h3", {}, title), h("div", { className: "filters" }, buttons)] : [];
  const loader = h("input", { type: "file", accept: ".json,application/json", onchange: event => loadBackup(event.target) });
  return [
    h("h2", { tabIndex: -1 }, clues.length ? plural(clues.length, "clue") : "Your notebook"),
    h("p", {}, clues.length
      ? "Choose filters below. A clue must match all of them."
      : "Topics and locations you add will collect here."),
    clues.length > 0 && h("div", { className: "filters" }, filterButton("used", "no", clues.length - used, "Not used"), filterButton("used", "yes", used, "Used")),
    ...group("Topics", topics().map(topic => filterButton("topic", topic, clues.filter(clue => clue.topics.includes(topic)).length))),
    ...group("Learned at", locations().map(place => filterButton("location", place, clues.filter(clue => clue.location === place).length))),
    h("h3", {}, "Backup"),
    h("p", {}, "Clues are stored only in this browser. Clearing its data deletes them."),
    h("div", { className: "row" },
      clues.length > 0 && h("button", { type: "button", onclick: saveBackup }, "Save backup"),
      h("label", { className: "button" }, loader, "Load backup"))
  ].filter(Boolean);
}

async function saveBackup() {
  const url = URL.createObjectURL(await backupFile(clues));
  h("a", { href: url, download: `clue-log-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function loadBackup(input) {
  let loaded, removed;
  try {
    const data = JSON.parse(await input.files[0].text());
    loaded = await Promise.all(data.clues.map(reviveClue));
    // Written by tools/clue.js. Backups saved by the app have no deletions.
    removed = (data.deleted ?? []).filter(id => byId(id) && !loaded.some(clue => clue.id === id));
  } catch (error) {
    console.error(error);
    return notify("Not loaded: that file is not a Clue Log backup.");
  } finally {
    input.value = "";
  }
  const replaced = loaded.filter(clue => byId(clue.id)).length;
  if (replaced && !confirm(`Replace ${plural(replaced, "clue")} you already have with the backup's version?`)) return;
  if (removed.length && !confirm(`This backup also deletes ${plural(removed.length, "clue")}: ${removed.map(id => byId(id).title).join(", ")}. Delete and load?`)) return;
  if (await store(loaded, removed)) notify(`Loaded ${plural(loaded.length, "clue")}${removed.length ? ` and deleted ${removed.length}` : ""}.`);
}

/* Editing */

function editClue(clue) {
  if (!canLeave()) return;
  const id = clue?.id ?? crypto.randomUUID();
  const others = clues.filter(other => other.id !== id);
  const start = clue ?? clueFromFilters(parseQuery(query.value), clues);
  const touch = () => { dirty = true; };
  let images = [...start.images], reading = Promise.resolve();

  const title = h("input", { id: "title", type: "text", value: start.title, required: true, maxLength: 120, pattern: ".*\\S.*", title: "Give the clue a title", autocomplete: "off" });
  const text = h("textarea", { id: "text", rows: 6, value: start.text });
  const place = h("input", { id: "location", type: "text", value: start.location });
  const used = h("input", { type: "checkbox", checked: start.used });
  const thumbs = h("div", { className: "thumbs" });
  const save = h("button", { className: "primary" }, "Save clue");
  const textBox = h("div", { className: "combo" }, text), placeBox = h("div", { className: "combo" }, place);

  const topicField = tagField({
    id: "topics", label: "Topics", hint: "Press Enter or comma after each topic.",
    tags: start.topics, onchange: touch,
    choices: chosen => topics().filter(topic => !chosen.includes(topic)),
    add: (tags, value) => addTopic(tags, value, topics())
  });
  topicField.input.addEventListener("input", () => {
    if (!topicField.input.value.includes(",")) return;
    const rest = topicField.input.value.split(",").pop().trimStart();
    topicField.input.value = topicField.input.value.slice(0, topicField.input.value.lastIndexOf(","));
    topicField.flush();
    topicField.input.value = rest;
  });
  const linkField = tagField({
    id: "links", label: "Linked clues", first: true,
    tags: others.filter(other => start.links.includes(other.id) || other.links.includes(id)).map(other => other.id), onchange: touch,
    name: other => byId(other)?.title ?? "Deleted clue",
    choices: chosen => others.filter(other => !chosen.includes(other.id)).map(other => other.title),
    add: (tags, value) => {
      const match = findByTitle(others.filter(other => !tags.includes(other.id)), value);
      return match ? [...tags, match.id] : tags;
    }
  });

  autofill(place, { suggest: () => search(locations(), place.value).filter(label => label !== place.value).map(label => ({ label })), pick: option => { place.value = option.label; touch(); } });
  const opened = () => text.value.slice(0, text.selectionStart).match(/\[\[([^[\]\n]*)$/);
  autofill(text, {
    first: true,
    suggest: () => opened() ? search(distinct(others.map(other => other.title)), opened()[1]).map(label => ({ label })) : [],
    pick: option => {
      const end = text.selectionStart + (text.value.startsWith("]]", text.selectionStart) ? 2 : 0);
      text.setRangeText(`[[${option.label}]]`, opened().index, end, "end");
      touch();
    }
  });

  const drawImages = () => thumbs.replaceChildren(...images.map((image, i) => h("span", {},
    h("img", { src: imageUrl(image), alt: `Image ${i + 1}` }),
    h("button", { type: "button", "aria-label": `Remove image ${i + 1}`, onclick: () => { images.splice(i, 1); touch(); drawImages(); } }, "×"))));
  const addImages = files => {
    touch();
    reading = reading.then(async () => {
      for (const file of files) {
        if (!file.type.startsWith("image/")) { notify(`${file.name} is not an image.`); continue; }
        // Copied, because a File breaks later if the original is moved or deleted.
        try { images.push(new Blob([await file.arrayBuffer()], { type: file.type })); }
        catch { notify(`Could not read ${file.name}.`); }
      }
      drawImages();
    });
  };
  drawImages();

  const submit = async event => {
    event.preventDefault();
    save.disabled = true;
    topicField.flush();
    linkField.flush();
    await reading;
    const saved = {
      id,
      title: title.value.trim(),
      text: text.value,
      topics: topicField.tags,
      location: locations().find(known => fold(known) === fold(place.value)) ?? place.value.trim(),
      links: linkField.tags,
      images,
      used: used.checked,
      createdAt: clue?.createdAt ?? Date.now()
    };
    const renamed = clue && clue.title !== saved.title && findByTitle(clues, clue.title).id === id;
    const affected = clues.filter(other => other.id !== id).flatMap(other => {
      const links = saved.links.includes(other.id) ? other.links : other.links.filter(link => link !== id);
      const text = renamed ? renameTextLinks(other.text, clue.title, saved.title) : other.text;
      return links.length === other.links.length && text === other.text ? [] : [{ ...other, links, text }];
    });
    const firstClue = !clues.length;
    if (!await store([saved, ...affected])) { save.disabled = false; return; }
    dirty = false;
    openClue(id);
    // Asks the browser not to evict clues when disk space runs low.
    if (firstClue) navigator.storage?.persist?.();
  };

  const remove = async () => {
    if (!confirm(`Delete "${clue.title}"? This cannot be undone.`)) return;
    const unlinked = clues.filter(other => other.links.includes(id)).map(other => ({ ...other, links: other.links.filter(link => link !== id) }));
    if (!await store(unlinked, [id])) return;
    dirty = false;
    closePane();
  };

  const field = (label, control, hint) => h("div", { className: "field" }, h("label", { htmlFor: control.querySelector?.("input, textarea")?.id ?? control.id }, label), control, hint && h("p", { className: "hint" }, hint));
  editing = true;
  dirty = false;
  openId = clue?.id ?? null;
  render();
  pane.replaceChildren(h("form", { id: "editor", autocomplete: "off", onsubmit: submit, oninput: touch, onpaste: event => {
    const files = [...event.clipboardData.files].filter(file => file.type.startsWith("image/"));
    if (files.length) { event.preventDefault(); addImages(files); }
  } },
    h("h2", {}, clue ? "Edit clue" : "New clue"),
    field("Title", title),
    field("Details", textBox, "Type [[ to link another clue inside the text."),
    h("div", { className: "field" },
      h("label", { className: "button" }, h("input", { id: "images", type: "file", accept: "image/*", multiple: true, onchange: event => { addImages([...event.target.files]); event.target.value = ""; } }), "Add images"),
      h("p", { className: "hint" }, "You can also paste a screenshot."), thumbs),
    topicField.node,
    field("Learned at", placeBox),
    linkField.node,
    h("label", { className: "used-box" }, used, "Used"),
    h("div", { className: "form-bar" }, save, h("button", { type: "button", onclick: cancelEdit }, "Cancel"),
      clue && h("button", { type: "button", className: "delete", onclick: remove }, "Delete clue"))));
  pane.scrollTop = 0;
  title.focus();
}

function cancelEdit() {
  if (openId) openClue(openId);
  else closePane();
}

/* Search */

const FIELDS = { topic: "what it is about", location: "where you learned it", used: "yes or no", link: "linked to a clue", title: "words in the title", text: "words in the details" };
const typed = () => query.value.slice(0, query.selectionStart).match(/(?:^|\s)((?:(\w+):)?("[^"]*|[^\s"]*))$/);

function suggestSearch() {
  const [, , field, value] = typed() ?? [];
  if (value === undefined) return [];
  const terms = (name, values) => search(values, value.replace(/^"/, "")).map(item => ({ label: filterTerm(name, item) }));
  switch (field?.toLowerCase()) {
    case "topic": return terms("topic", topics());
    case "location": return terms("location", locations());
    case "link": return terms("link", distinct(clues.map(clue => clue.title)));
    case "used": return terms("used", ["no", "yes"]);
    case undefined: return [
      ...Object.entries(FIELDS).filter(([name]) => name.startsWith(value.toLowerCase())).map(([name, hint]) => ({ label: `${name}:`, hint, more: true })),
      ...(value ? [...terms("topic", topics()), ...terms("location", locations())] : [])
    ];
    default: return [];
  }
}

function clearSearch() {
  query.value = "";
  render();
  query.focus();
}

autofill(query, {
  suggest: suggestSearch,
  pick: option => {
    const end = query.selectionStart, start = end - typed()[1].length;
    query.setRangeText(option.more ? option.label : `${option.label} `, start, end, "end");
    render();
  }
});
query.addEventListener("input", render);
$("search-form").addEventListener("submit", event => event.preventDefault());
$("clear-search").addEventListener("click", clearSearch);
$("add").addEventListener("click", () => editClue());
$("show-plan").addEventListener("click", () => { view = "plan"; render(); });
$("show-board").addEventListener("click", () => { view = "board"; render(); });
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !photo.open && !event.defaultPrevented && (editing || openId)) return closePane();
  if (editing && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    $("editor").requestSubmit();
    return;
  }
  if (photo.open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const typing = event.target.closest("input, textarea, select, [contenteditable=true]");
  if (!typing && event.key === "/") {
    event.preventDefault();
    query.focus();
  } else if (!typing && event.key.toLowerCase() === "n") {
    event.preventDefault();
    editClue();
  } else if (!typing && event.key.toLowerCase() === "e" && openId && !editing) {
    event.preventDefault();
    editClue(byId(openId));
  } else if (!typing && event.key === "1") {
    event.preventDefault();
    view = "plan";
    render();
  } else if (!typing && event.key === "2") {
    event.preventDefault();
    view = "board";
    render();
  }
});
window.addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });

const refresh = async () => setClues(await loadClues());
otherTabs.onmessage = refresh;
refresh().catch(error => {
  console.error(error);
  $("plan").replaceChildren(h("div", { className: "empty" }, h("h2", {}, "Could not open your clues"), h("p", {}, `The browser reported: ${error?.message ?? error}. Your saved clues have not been changed. Reload the page to try again.`)));
});
