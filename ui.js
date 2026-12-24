import { fold } from "./clues.js";

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name in node) node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...children.flat().filter(child => child != null && child !== false));
  return node;
}

const WALLS = ["#6fa8ff", "#63c58a", "#b99af5", "#f0cf5a", "#f2858a", "#4fc4cf", "#f0a3cb"];

let order = [];

// Colours go out oldest topic first, so new topics don't recolour old ones and the first seven all differ.
export function colorTopics(clues) {
  order = [...new Set(clues.flatMap(clue => clue.topics.map(fold)))];
}

export function wallColor(topic) {
  return topic ? WALLS[order.indexOf(fold(topic)) % WALLS.length] : "#9db4de";
}

const urls = new WeakMap();
export function imageUrl(blob) {
  if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob));
  return urls.get(blob);
}

export function search(values, text) {
  const wanted = fold(text), start = value => fold(value).startsWith(wanted) ? 0 : 1;
  return values.filter(value => fold(value).includes(wanted)).sort((a, b) => start(a) - start(b));
}

let lists = 0;

// Suggestion list under an input. `suggest()` returns [{ label, hint?, more? }]; `pick(option)` applies one.
export function autofill(input, { suggest, pick, first = false }) {
  const list = h("ul", { id: `suggestions-${lists++}`, className: "suggestions", role: "listbox", hidden: true });
  const combobox = input.tagName === "INPUT";
  let options = [], active = -1;
  input.after(list);
  input.autocomplete = "off";
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  if (combobox) input.setAttribute("role", "combobox");

  const mark = index => {
    active = index;
    [...list.children].forEach((item, i) => item.setAttribute("aria-selected", i === active));
    if (active < 0) return input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-activedescendant", list.children[active].id);
    list.children[active].scrollIntoView({ block: "nearest" });
  };
  const show = next => {
    options = next;
    list.replaceChildren(...options.map((option, i) => h("li", {
      id: `${list.id}-${i}`,
      role: "option",
      onmousedown: event => event.preventDefault(),
      onclick: () => choose(i)
    }, option.label, option.hint && h("small", {}, option.hint))));
    list.hidden = !options.length;
    if (combobox) input.setAttribute("aria-expanded", !list.hidden);
    if (options.length) list.scrollIntoView({ block: "nearest" });
    mark(first && options.length ? 0 : -1);
  };
  const choose = index => {
    const option = options[index];
    pick(option);
    show(option.more ? suggest() : []);
  };

  show([]);
  input.addEventListener("input", () => show(suggest()));
  input.addEventListener("focus", () => show(suggest()));
  input.addEventListener("blur", () => show([]));
  input.addEventListener("keydown", event => {
    if (list.hidden || event.isComposing) return;
    if (event.key === "ArrowDown") mark((active + 1) % options.length);
    else if (event.key === "ArrowUp") mark(active <= 0 ? options.length - 1 : active - 1);
    else if (event.key === "Enter" && active >= 0) choose(active);
    else if (event.key === "Escape") show([]);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  });
}

// Input that collects separate tags. `add(tags, text)` returns the new tags for typed or picked text.
export function tagField({ id, label, hint, tags, name = tag => tag, choices, add, first, onchange }) {
  const chips = h("ul", { className: "chips" });
  const input = h("input", { id, type: "text" });
  const set = next => {
    if (next !== tags) onchange();
    tags = next;
    chips.replaceChildren(...tags.map(tag => h("li", {}, name(tag), h("button", {
      type: "button",
      "aria-label": `Remove ${name(tag)}`,
      onclick: () => { set(tags.filter(item => item !== tag)); input.focus(); }
    }, "×"))));
  };
  const flush = () => { set(input.value.split(",").reduce(add, tags)); input.value = ""; };
  const combo = h("div", { className: "combo" }, input);

  autofill(input, {
    first,
    suggest: () => search(choices(tags), input.value).map(label => ({ label })),
    pick: option => { set(add(tags, option.label)); input.value = ""; }
  });
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Enter") { event.preventDefault(); flush(); input.dispatchEvent(new Event("input", { bubbles: true })); }
    if (event.key === "Backspace" && !input.value) set(tags.slice(0, -1));
  });
  set(tags);
  return {
    node: h("div", { className: "field" }, h("label", { htmlFor: id }, label), h("div", { className: "tags" }, chips, combo), hint && h("p", { className: "hint" }, hint)),
    input,
    flush,
    get tags() { return tags; }
  };
}
