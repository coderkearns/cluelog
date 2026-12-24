export function parseQuery(query) {
  const tokens = query.match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  return tokens.map(token => {
    const match = token.match(/^(topic|location|used|title):(.+)$/i);
    return match ? { field: match[1].toLowerCase(), value: match[2].replace(/^"|"$/g, "").toLowerCase() } : { field: "any", value: token.replace(/^"|"$/g, "").toLowerCase() };
  }).filter(token => token.value);
}

export function matchesQuery(clue, query) {
  return parseQuery(query).every(({ field, value }) => {
    if (field === "topic") return clue.topics.some(topic => topic.toLowerCase().includes(value));
    if (field === "location") return (clue.location ?? "").toLowerCase().includes(value);
    if (field === "used") return String(clue.used) === value;
    if (field === "title") return clue.title.toLowerCase().includes(value);
    return [clue.title, clue.text, clue.location, ...clue.topics].join(" ").toLowerCase().includes(value);
  });
}

export function normalizeClue(clue) {
  return { id: String(clue.id || crypto.randomUUID()), title: String(clue.title || "").trim(), text: String(clue.text || ""), topics: [...new Set((clue.topics || []).map(String).map(s => s.trim()).filter(Boolean))], location: String(clue.location || "").trim(), used: Boolean(clue.used), links: [...new Set((clue.links || []).map(String).filter(id => id !== String(clue.id)))], images: Array.isArray(clue.images) ? clue.images.filter(image => typeof image === "string" && image.startsWith("data:image/")) : [], createdAt: Number(clue.createdAt) || Date.now() };
}

export function readNotebook(storage = localStorage) {
  try {
    const value = JSON.parse(storage.getItem("cluelog-notebook") || "[]");
    return Array.isArray(value) ? value.map(normalizeClue).filter(clue => clue.title) : [];
  } catch { return []; }
}

export function writeNotebook(clues, storage = localStorage) {
  storage.setItem("cluelog-notebook", JSON.stringify(clues));
}
