import { matchesQuery, normalizeClue, readNotebook, writeNotebook } from "./core.js";

const $ = selector => document.querySelector(selector);
const esc = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
let clues = readNotebook();
let view = "clues";
let newestFirst = true;
let currentImages = [];
let toastTimer;

function save() { writeNotebook(clues); render(); }
function toast(message) { const node = $("#toast"); node.textContent = message; node.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => node.classList.remove("show"), 2300); }
function allTopics() { return [...new Set(clues.flatMap(clue => clue.topics))].sort((a, b) => a.localeCompare(b)); }
function fieldQuery(field, value) { return `${field}:${/\s/.test(value) ? JSON.stringify(value) : value}`; }
function allLocations() { return [...new Set(clues.map(clue => clue.location).filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
function filtered() { return clues.filter(clue => matchesQuery(clue, $("#search").value)).sort((a, b) => newestFirst ? b.createdAt - a.createdAt : a.title.localeCompare(b.title)); }
function render() {
  const found = filtered();
  $("#clue-count").textContent = clues.length;
  $("#result-count").textContent = `${found.length} ${found.length === 1 ? "entry" : "entries"}`;
  $("#clue-list").innerHTML = found.map(clue => `<article class="clue-card ${clue.used ? "is-used" : ""}" data-id="${esc(clue.id)}"><button class="used-check" data-action="used" aria-label="Mark ${esc(clue.title)} ${clue.used ? "unused" : "used"}" aria-pressed="${clue.used}"><span>${clue.used ? "✓" : ""}</span></button><div class="clue-main"><button class="clue-title" data-action="edit">${esc(clue.title)}</button>${clue.text ? `<p class="clue-text">${esc(clue.text)}</p>` : ""}<div class="clue-meta">${clue.location ? `<span class="location-tag"><span aria-hidden="true">⌖</span> ${esc(clue.location)}</span>` : ""}${clue.topics.map(topic => `<button class="topic-tag" data-topic="${esc(topic)}">${esc(topic)}</button>`).join("")}${clue.links.length ? `<span class="linked-count">⌁ ${clue.links.length} ${clue.links.length === 1 ? "link" : "links"}</span>` : ""}</div>${clue.images.length ? `<div class="card-images">${clue.images.map(src => `<img src="${esc(src)}" alt="Image attached to ${esc(clue.title)}" loading="lazy">`).join("")}</div>` : ""}</div><button class="more-button" data-action="edit" aria-label="Edit ${esc(clue.title)}">•••</button></article>`).join("");
  $("#empty-state").hidden = found.length > 0;
  $("#topic-list").innerHTML = allTopics().map(topic => `<button class="topic-nav" data-topic="${esc(topic)}"><span>#</span>${esc(topic)}<small>${clues.filter(clue => clue.topics.includes(topic)).length}</small></button>`).join("") || `<p class="no-topics">Topics you add will show here.</p>`;
  const selected = $("#search").value.match(/(?:^|\s)topic:([^\s]+)/i)?.[1];
  $("#clear-topic").hidden = !selected;
  $("#topic-suggestions").innerHTML = allTopics().map(item => `<option value="${esc(item)}">`).join("");
  $("#location-suggestions").innerHTML = allLocations().map(item => `<option value="${esc(item)}">`).join("");
  if (view === "graph") renderGraph();
}

function openForm(clue) {
  const form = $("#clue-form"); form.reset();
  const editing = Boolean(clue);
  $("#dialog-title").textContent = editing ? "Edit clue" : "New clue";
  $("#clue-id").value = clue?.id || "";
  $("#clue-title").value = clue?.title || "";
  $("#clue-text").value = clue?.text || "";
  $("#clue-topics").value = clue?.topics.join(", ") || "";
  $("#clue-location").value = clue?.location || "";
  $("#clue-used").checked = clue?.used || false;
  currentImages = [...(clue?.images || [])]; renderImages();
  $("#clue-links").innerHTML = clues.filter(item => item.id !== clue?.id).map(item => `<option value="${esc(item.id)}" ${clue?.links.includes(item.id) ? "selected" : ""}>${esc(item.title)}</option>`).join("");
  $("#delete-clue").hidden = !editing;
  $("#clue-dialog").showModal();
  $("#clue-title").focus();
}
function renderImages() { $("#image-preview").innerHTML = currentImages.map((src, index) => `<div><img src="${esc(src)}" alt="Attached image ${index + 1}"><button type="button" data-image-index="${index}" aria-label="Remove image ${index + 1}">×</button></div>`).join(""); }
function renderGraph() {
  const nodes = clues;
  $("#graph-count").textContent = `${nodes.length} clues · ${nodes.reduce((n, clue) => n + clue.links.filter(id => nodes.some(other => other.id === id)).length, 0)} links`;
  const svg = $("#graph");
  $("#graph-empty").hidden = nodes.length > 0;
  svg.hidden = nodes.length === 0;
  if (!nodes.length) return;
  const width = Math.max(640, svg.clientWidth || 760), height = Math.max(400, Math.ceil(nodes.length / 4) * 120 + 100);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const positions = new Map(nodes.map((node, i) => [node.id, { x: 90 + (i % 4) * ((width - 180) / 3), y: 65 + Math.floor(i / 4) * 120 }]));
  const seenEdges = new Set();
  const edges = nodes.flatMap(node => node.links.filter(id => positions.has(id)).flatMap(id => { const key = [node.id, id].sort().join("|"); if (seenEdges.has(key)) return []; seenEdges.add(key); const a = positions.get(node.id), b = positions.get(id); return [`<line class="graph-edge" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`]; })).join("");
  const circles = nodes.map(node => { const { x, y } = positions.get(node.id), title = node.title.length > 21 ? `${node.title.slice(0, 20)}…` : node.title; return `<g class="graph-node ${node.used ? "graph-used" : ""}" data-id="${esc(node.id)}" tabindex="0" role="button" aria-label="Open clue: ${esc(node.title)}"><circle cx="${x}" cy="${y}" r="29"/><text x="${x}" y="${y + 5}" text-anchor="middle">${node.used ? "✓" : "✳"}</text><text class="graph-label" x="${x}" y="${y + 49}" text-anchor="middle">${esc(title)}</text></g>`; }).join("");
  svg.innerHTML = `<g>${edges}</g><g>${circles}</g>`;
}

$("#add-clue").addEventListener("click", () => openForm());
$("#empty-add").addEventListener("click", () => openForm());
$("#search").addEventListener("input", render);
$("#search-help").addEventListener("click", () => { $("#search-hint").hidden = !$("#search-hint").hidden; });
$("#sort-button").addEventListener("click", () => { newestFirst = !newestFirst; $("#sort-button").innerHTML = `${newestFirst ? "Newest first" : "Title A–Z"} <span>⌄</span>`; render(); });
$("#clear-topic").addEventListener("click", () => { $("#search").value = $("#search").value.replace(/(?:^|\s)topic:(?:"[^"]*"|\S+)/i, "").trim(); render(); });
$("#topic-list").addEventListener("click", event => { const topic = event.target.closest("[data-topic]")?.dataset.topic; if (topic) { $("#search").value = fieldQuery("topic", topic); render(); } });
$("#clue-list").addEventListener("click", event => { const card = event.target.closest("[data-id]"); if (!card) return; const clue = clues.find(item => item.id === card.dataset.id); if (event.target.closest("[data-topic]")) { const topic = event.target.closest("[data-topic]").dataset.topic; $("#search").value = fieldQuery("topic", topic); render(); } else if (event.target.closest('[data-action="used"]')) { clue.used = !clue.used; save(); } else if (event.target.closest('[data-action="edit"]')) openForm(clue); });
document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => { view = button.dataset.view; document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("selected", item === button)); $("#clue-view").hidden = view !== "clues"; $("#graph-view").hidden = view !== "graph";  $("#search").parentElement.hidden = view === "graph"; $("#view-eyebrow").textContent = view === "graph" ? "CONNECTIONS" : "FIELD NOTES"; $("#view-title").textContent = view === "graph" ? "Clue map" : "All clues"; if (view === "graph") renderGraph(); }));
$("#graph").addEventListener("click", event => { const id = event.target.closest("[data-id]")?.dataset.id; if (id) openForm(clues.find(clue => clue.id === id)); });
$("#graph").addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") event.target.closest("[data-id]")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
$("#clue-images").addEventListener("change", async event => { for (const file of event.target.files) { if (!file.type.startsWith("image/")) continue; currentImages.push(await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); })); } renderImages(); event.target.value = ""; });
$("#image-preview").addEventListener("click", event => { const index = event.target.dataset.imageIndex; if (index !== undefined) { currentImages.splice(Number(index), 1); renderImages(); } });
$("#clue-form").addEventListener("submit", event => { if (event.submitter?.value !== "save") return; event.preventDefault(); const id = $("#clue-id").value || crypto.randomUUID(); const previous = clues.find(clue => clue.id === id); const clue = normalizeClue({ id, title: $("#clue-title").value, text: $("#clue-text").value, topics: $("#clue-topics").value.split(","), location: $("#clue-location").value, used: $("#clue-used").checked, links: [...$("#clue-links").selectedOptions].map(option => option.value), images: currentImages, createdAt: previous?.createdAt || Date.now() }); if (!clue.title) return; if (previous) clues = clues.map(item => item.id === id ? clue : { ...item, links: item.links.filter(link => link !== id) }); else clues.unshift(clue); writeNotebook(clues); $("#clue-dialog").close(); render(); toast(previous ? "Clue updated" : "Clue saved"); });
$("#delete-clue").addEventListener("click", () => { const id = $("#clue-id").value; clues = clues.filter(clue => clue.id !== id).map(clue => ({ ...clue, links: clue.links.filter(link => link !== id) })); writeNotebook(clues); $("#clue-dialog").close(); render(); toast("Clue deleted"); });
$("#export-button").addEventListener("click", () => { const file = new Blob([JSON.stringify({ format: "cluelog", version: 1, notebook: $("#game-name").value, clues }, null, 2)], { type: "application/json" }); const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: "cluelog-backup.json" }); link.click(); URL.revokeObjectURL(link.href); toast("Notebook exported"); });
$("#import-file").addEventListener("change", async event => { try { const data = JSON.parse(await event.target.files[0].text()); if (!Array.isArray(data.clues)) throw new Error("Missing clues"); const imported = data.clues.map(normalizeClue).filter(clue => clue.title); if (!confirm(`Replace this notebook with ${imported.length} imported clues?`)) return; clues = imported; if (data.notebook) $("#game-name").value = data.notebook; writeNotebook(clues); render(); toast("Notebook imported"); } catch { toast("Could not read that Clue Log backup"); } finally { event.target.value = ""; } });
$("#game-name").addEventListener("change", () => localStorage.setItem("cluelog-name", $("#game-name").value));
$("#game-name").value = localStorage.getItem("cluelog-name") || "The Blue Prince";
document.addEventListener("keydown", event => { if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) { event.preventDefault(); $("#search").focus(); } if (event.key === "Escape" && $("#clue-dialog").open) $("#clue-dialog").close(); });
render();
