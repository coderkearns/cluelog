import { CARD, layout, sharedLabels, TEXT_LINK } from "./clues.js";
import { h, imageUrl, wallColor } from "./ui.js";

const clamp = zoom => Math.min(2, Math.max(0.15, zoom));

export function createBoard(root, onOpen, onFilter) {
  const lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const cards = h("div");
  const world = h("div", { className: "world" }, lines, cards);
  const pointers = new Map();
  const kind = label => {
    const input = h("input", { type: "checkbox", checked: true, onchange: () => draw(...last) });
    return { input, node: h("label", { className: "used-box" }, input, label) };
  };
  const links = kind("Links"), topics = kind("Topics"), locations = kind("Locations");
  const tools = h("div", { className: "board-tools" },
    h("button", { type: "button", "aria-label": "Zoom in", onclick: () => zoomBy(1.3, 0, 0, true) }, "+"),
    h("button", { type: "button", "aria-label": "Zoom out", onclick: () => zoomBy(1 / 1.3, 0, 0, true) }, "−"),
    h("button", { type: "button", onclick: () => fit(true) }, "Show all"),
    h("div", { className: "kinds", role: "group", "aria-label": "Connect clues by" }, "Connect by", links.node, topics.node, locations.node));
  let spots = new Map(), drawn = "", last = [], x = 0, y = 0, zoom = 1, dragged = false;

  // x and y are the offset of the board's origin from the middle of the view.
  const move = (nextX, nextY, nextZoom = zoom, glide = false) => {
    [x, y, zoom] = [nextX, nextY, nextZoom];
    world.classList.toggle("gliding", glide);
    world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  };
  const zoomBy = (factor, atX = 0, atY = 0, glide = false) => {
    const next = clamp(zoom * factor), ratio = next / zoom;
    move(atX - (atX - x) * ratio, atY - (atY - y) * ratio, next, glide);
  };
  const fromMiddle = event => {
    const box = root.getBoundingClientRect();
    return [event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2];
  };
  const fit = glide => {
    if (!spots.size) return;
    const xs = [...spots.values()].map(spot => spot.x), ys = [...spots.values()].map(spot => spot.y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    const next = clamp(Math.min(1.2, (root.clientWidth - 60) / (right - left + CARD.width), (root.clientHeight - tools.offsetHeight - 80) / (bottom - top + CARD.height)));
    move(-(left + right) / 2 * next, -(top + bottom) / 2 * next - tools.offsetHeight / 2, next, glide);
  };
  const reveal = id => {
    const spot = spots.get(id);
    if (!spot) return;
    const left = Math.abs(spot.x * zoom + x) + CARD.width * zoom / 2, top = Math.abs(spot.y * zoom + y) + CARD.height * zoom / 2;
    if (left > root.clientWidth / 2 || top > root.clientHeight / 2) move(-spot.x * zoom, -spot.y * zoom, zoom, true);
  };

  function draw(clues, linked, openId) {
    last = [clues, linked, openId];
    const shown = new Set(clues.map(clue => clue.id));
    const labels = [
      ...(topics.input.checked ? sharedLabels(clues, "topics") : []),
      ...(locations.input.checked ? sharedLabels(clues, "location") : [])
    ];
    const byId = new Map(labels.map(label => [label.id, label]));
    const edges = [
      ...(links.input.checked ? clues.flatMap(({ id }) => [...linked.get(id)].filter(other => id < other && shown.has(other)).map(other => [id, other])) : []),
      ...labels.flatMap(label => label.clues.map(id => [label.id, id]))
    ];
    const ids = [...clues, ...labels].map(item => item.id);
    const tall = root.clientHeight > root.clientWidth;
    const key = JSON.stringify([ids, edges, tall]);
    const changed = key !== drawn;
    if (changed) { spots = layout(ids, edges, tall); drawn = key; }
    const wall = label => wallColor(label.field === "topics" ? label.name : "");
    lines.innerHTML = edges.map(([a, b]) => {
      const from = spots.get(a), to = spots.get(b), label = byId.get(a);
      const state = a === openId || b === openId ? "open" : "";
      return `<line class="${label?.field ?? "link"} ${state}" ${label ? `style="--wall:${wall(label)}"` : ""} x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}"/>`;
    }).join("");
    cards.replaceChildren(...labels.map(label => {
      const { x, y } = spots.get(label.id), field = label.field === "topics" ? "topic" : "location";
      return h("button", {
        id: `label-${label.id}`,
        type: "button",
        className: `label ${label.field}`,
        "data-spot": label.id,
        "aria-label": `Filter by ${field}: ${label.name}, ${label.clues.length} clues`,
        style: `--wall:${wall(label)};left:${x}px;top:${y}px;max-width:${CARD.width}px`,
        onclick: () => onFilter(field, label.name)
      }, label.name);
    }), ...clues.map(clue => {
      const { x, y } = spots.get(clue.id);
      return h("button", {
        id: `card-${clue.id}`,
        type: "button",
        className: `card${clue.used ? " used" : ""}`,
        "data-spot": clue.id,
        "aria-current": clue.id === openId,
        style: `--wall:${wallColor(clue.topics[0])};left:${x}px;top:${y}px;width:${CARD.width}px;height:${CARD.height}px`,
        onclick: () => onOpen(clue.id)
      },
        h("strong", {}, clue.title),
        clue.images.length ? h("img", { src: imageUrl(clue.images[0]), alt: "", draggable: false }) : h("span", {}, clue.text.replace(TEXT_LINK, "$1")),
        clue.used && h("em", {}, "Used"));
    }));
    if (changed) fit(false);
  }

  root.append(world, tools);

  root.addEventListener("wheel", event => {
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 30 : event.deltaY;
    zoomBy(0.9985 ** pixels, ...fromMiddle(event));
  }, { passive: false });
  root.addEventListener("pointerdown", event => {
    if (!pointers.size) dragged = false;
    if (event.button === 0) pointers.set(event.pointerId, fromMiddle(event));
  });
  root.addEventListener("pointermove", event => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    const now = fromMiddle(event);
    if (!dragged && Math.hypot(now[0] - last[0], now[1] - last[1]) < 5) return;
    if (!dragged) { dragged = true; root.setPointerCapture(event.pointerId); }
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const spread = point => Math.hypot(point[0] - other[0], point[1] - other[1]) || 1;
      zoomBy(spread(now) / spread(last), ...other);
    } else move(x + now[0] - last[0], y + now[1] - last[1]);
    pointers.set(event.pointerId, now);
  });
  for (const end of ["pointerup", "pointercancel"]) window.addEventListener(end, event => pointers.delete(event.pointerId));
  // Letting go of a drag over a card must not open it.
  root.addEventListener("click", event => { if (dragged && event.detail) event.stopPropagation(); }, true);
  root.addEventListener("focusin", event => {
    // Browsers scroll focused cards into view, which would shift the whole board.
    root.scrollTo(0, 0);
    if (event.target.matches("[data-spot]:focus-visible")) reveal(event.target.dataset.spot);
  });

  return { draw, reveal };
}
