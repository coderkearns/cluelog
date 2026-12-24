// Double quotes delimit search values, so they compare equal to single quotes.
export const fold = text => text.trim().toLowerCase().replaceAll('"', "'");

const TERM = /(?:(title|text|topic|location|link|used):)?(?:"([^"]*)("?)|(\S+))/gi;
const BARE_FIELD = /^(title|text|topic|location|link|used):$/i;
export const TEXT_LINK = /\[\[(.+?)\]\]/g;

export function parseQuery(query) {
  return [...query.matchAll(TERM)]
    .map(([, field = "any", quoted, close, bare]) => ({
      field: field.toLowerCase(),
      value: fold(quoted ?? bare),
      text: (quoted ?? bare).trim(),
      exact: Boolean(close)
    }))
    .filter(term => term.value && !BARE_FIELD.test(term.value));
}

export function filterTerm(field, value) {
  return `${field}:"${value.replaceAll('"', "'")}"`;
}

// Every term must match. A closed quote makes topic, location and link match the whole value.
export function matches(clue, terms, linkedTitles = []) {
  return terms.every(({ field, value, exact }) => {
    const whole = text => exact ? fold(text) === value : fold(text).includes(value);
    switch (field) {
      case "title": return fold(clue.title).includes(value);
      case "text": return fold(clue.text).includes(value);
      case "topic": return clue.topics.some(whole);
      case "location": return whole(clue.location);
      case "link": return linkedTitles.some(whole);
      case "used": return (clue.used ? ["yes", "true"] : ["no", "false"]).some(word => word.startsWith(value));
      default: return fold([clue.title, clue.text, clue.location, ...clue.topics].join("\n")).includes(value);
    }
  });
}

export function addTopic(topics, text, known = []) {
  const topic = text.trim();
  if (!topic || topics.some(item => fold(item) === fold(topic))) return topics;
  return [...topics, known.find(item => fold(item) === fold(topic)) ?? topic];
}

// Starting fields for a clue added while the search has filters. Plain words are a search, not a filter.
export function clueFromFilters(terms, clues) {
  const of = field => terms.filter(term => term.field === field);
  // A half-typed value stands for the one known name it matches, and is skipped when it matches several.
  const known = ({ value, exact }, names) => {
    const same = names.find(name => fold(name) === value);
    const near = exact || same ? [] : [...new Set(names.filter(name => fold(name).includes(value)))];
    return { name: same ?? (near.length === 1 ? near[0] : undefined), unclear: near.length > 1 };
  };
  const named = (field, names) => of(field).flatMap(term => {
    const { name, unclear } = known(term, names);
    return unclear ? [] : [name ?? term.text];
  });
  const titles = clues.map(clue => clue.title);
  return {
    title: of("title").map(term => term.text).join(" "),
    text: of("text").map(term => term.text).join(" "),
    topics: named("topic", clues.flatMap(clue => clue.topics)).reduce((topics, topic) => addTopic(topics, topic), []),
    location: named("location", clues.map(clue => clue.location).filter(Boolean))[0] ?? "",
    links: [...new Set(of("link").map(term => known(term, titles).name).filter(Boolean).map(title => findByTitle(clues, title).id))],
    images: [],
    used: of("used").some(({ value }) => "yes".startsWith(value) || "true".startsWith(value))
  };
}

export const findByTitle = (clues, title) => clues.find(clue => fold(clue.title) === fold(title));

// Undirected connections from both the link picker and [[Title]] mentions: id -> Set of ids.
export function connections(clues) {
  const linked = new Map(clues.map(clue => [clue.id, new Set()]));
  const byTitle = new Map(clues.toReversed().map(clue => [fold(clue.title), clue.id]));
  for (const clue of clues) {
    const mentioned = [...clue.text.matchAll(TEXT_LINK)].map(([, title]) => byTitle.get(fold(title)));
    for (const id of [...clue.links, ...mentioned]) {
      if (id === clue.id || !linked.has(id)) continue;
      linked.get(clue.id).add(id);
      linked.get(id).add(clue.id);
    }
  }
  return linked;
}

// Topics or locations that at least two clues share, each pinned to the board as one label.
export function sharedLabels(clues, field) {
  const labels = new Map();
  for (const clue of clues) {
    for (const name of [clue[field]].flat().filter(Boolean)) {
      const id = `${field}:${fold(name)}`;
      if (!labels.has(id)) labels.set(id, { id, field, name, clues: [] });
      labels.get(id).clues.push(clue.id);
    }
  }
  return [...labels.values()].filter(label => label.clues.length > 1);
}

export function renameTextLinks(text, from, to) {
  return text.replace(TEXT_LINK, (whole, title) => fold(title) === fold(from) ? `[[${to}]]` : whole);
}

// Backups and version 1 data are untrusted input: coerce every field. Images stay as data URLs here.
export function cleanClue(raw) {
  const list = value => Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
  return {
    id: String(raw?.id || crypto.randomUUID()),
    title: String(raw?.title ?? "").trim() || "Untitled clue",
    text: String(raw?.text ?? ""),
    topics: list(raw?.topics).reduce((topics, topic) => addTopic(topics, topic), []),
    location: String(raw?.location ?? "").trim(),
    links: [...new Set(list(raw?.links))],
    images: list(raw?.images).filter(image => image.startsWith("data:image/")),
    used: raw?.used === true,
    createdAt: Number(raw?.createdAt) || Date.now()
  };
}

export const CARD = { width: 172, height: 136 };

// Force-directed placement for linked clues, with unlinked clues in rows underneath. Deterministic.
export function layout(ids, edges, tall = false) {
  const spread = 205, stepX = CARD.width + 36, stepY = CARD.height + 36;
  const linked = new Set(edges.flat());
  const nodes = ids.filter(id => linked.has(id)).map((id, i) => {
    const radius = spread * 0.7 * Math.sqrt(i + 0.5);
    return { id, x: Math.cos(i * 2.4) * radius, y: Math.sin(i * 2.4) * radius, dx: 0, dy: 0 };
  });
  const at = new Map(nodes.map(node => [node.id, node]));
  const eachPair = visit => nodes.forEach((a, i) => { for (let j = i + 1; j < nodes.length; j++) visit(a, nodes[j]); });

  for (let heat = spread; heat > 2; heat *= 0.975) {
    // A stronger vertical pull spreads the clues sideways, to fill a wide screen.
    for (const node of nodes) { node.dx = -node.x * (tall ? 0.4 : 0.3); node.dy = -node.y * (tall ? 0.4 : 1.2); }
    const push = (a, b, force) => {
      const x = a.x - b.x, y = a.y - b.y, distance = Math.hypot(x, y) || 1, pull = force(distance) / distance;
      a.dx += x * pull; a.dy += y * pull; b.dx -= x * pull; b.dy -= y * pull;
    };
    eachPair((a, b) => push(a, b, distance => spread * spread / distance));
    for (const [a, b] of edges) push(at.get(a), at.get(b), distance => -distance * distance / spread);
    for (const node of nodes) {
      const length = Math.hypot(node.dx, node.dy) || 1, step = Math.min(length, heat) / length;
      node.x += node.dx * step; node.y += node.dy * step;
    }
  }

  for (let pass = 0, moved = true; moved && pass < 500; pass++) {
    moved = false;
    eachPair((a, b) => {
      const x = b.x - a.x, y = b.y - a.y, overX = stepX - Math.abs(x), overY = stepY - Math.abs(y);
      if (overX <= 0.5 || overY <= 0.5) return;
      moved = true;
      if (overX < overY) { const shift = (x < 0 ? -overX : overX) / 2; a.x -= shift; b.x += shift; }
      else { const shift = (y < 0 ? -overY : overY) / 2; a.y -= shift; b.y += shift; }
    });
  }

  const loose = ids.filter(id => !linked.has(id));
  const columns = Math.min(loose.length, Math.ceil(Math.sqrt(loose.length * 1.5)));
  const top = nodes.length ? Math.max(...nodes.map(node => node.y)) + stepY * 1.4 : 0;
  loose.forEach((id, i) => at.set(id, {
    x: (i % columns - (columns - 1) / 2) * stepX,
    y: top + Math.floor(i / columns) * stepY
  }));
  return at;
}
