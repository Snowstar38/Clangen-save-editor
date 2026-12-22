"use strict";

// Adds a search box to long <select> menus. The select stays in the page and
// keeps its value, label and change event; only its popup is replaced.

const SEARCH_MIN_OPTIONS = 10;
let openMenu = null;

function makeSearchable(select) {
  if (select.options.length <= SEARCH_MIN_OPTIONS) return;
  select.addEventListener("mousedown", (event) => {
    // Touch screens keep their own full-size picker.
    if (event.button !== 0 || matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    if (openMenu?.select === select) closeMenu();
    else showMenu(select);
  });
  select.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey && event.key !== "ArrowDown") return;
    const typed = event.key.length === 1 && event.key !== " " ? event.key : "";
    if (!typed && !["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    showMenu(select, typed);
  });
}

function showMenu(select, query = "") {
  closeMenu();
  const box = document.createElement("div");
  const input = document.createElement("input");
  const list = document.createElement("div");
  box.className = "menu";
  list.id = "menu-list";
  list.setAttribute("role", "listbox");
  input.type = "text";
  input.value = query;
  input.placeholder = "Search";
  input.autocomplete = "off";
  for (const [name, value] of Object.entries({
    role: "combobox", "aria-expanded": "true", "aria-controls": list.id,
    "aria-label": `Search ${select.labels?.[0]?.textContent ?? ""}`.trim(),
  })) input.setAttribute(name, value);
  box.append(input, list);
  document.body.append(box);
  openMenu = { select, box, top: select.getBoundingClientRect().top };

  const options = [...select.options].filter((option) => !(option.disabled && !option.value)).map((option) => ({
    option,
    text: option.textContent.toLowerCase(),
    group: option.parentElement.tagName === "OPTGROUP" ? option.parentElement.label : "",
  }));
  let shown = [];
  let active = -1;

  function setActive(index) {
    shown[active]?.classList.remove("active");
    active = index;
    const row = shown[active];
    if (row) {
      row.classList.add("active");
      row.scrollIntoView({ block: "nearest" });
      input.setAttribute("aria-activedescendant", row.id);
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function draw() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (text) => words.every((word) => text.includes(word));
    // A group name counts only when nothing inside matches by itself.
    let found = options.filter((item) => has(item.text));
    if (!found.length) found = options.filter((item) => has(`${item.group.toLowerCase()} ${item.text}`));
    list.replaceChildren();
    list.scrollTop = 0;
    shown = [];
    let group = "";
    for (const item of found) {
      if (item.group !== group) {
        group = item.group;
        if (group) list.append(Object.assign(document.createElement("div"), { className: "menu-group", textContent: group }));
      }
      const row = Object.assign(document.createElement("div"), { className: "menu-option", textContent: item.option.textContent });
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", item.option.selected);
      if (item.option.disabled) {
        row.setAttribute("aria-disabled", "true");
      } else {
        row.id = `menu-option-${shown.length}`;
        row.dataset.value = item.option.value;
        const index = shown.push(row) - 1;
        row.addEventListener("mousemove", () => { if (active !== index) setActive(index); });
        row.addEventListener("click", () => pick(row));
      }
      list.append(row);
    }
    if (!found.length) list.append(Object.assign(document.createElement("div"), { className: "menu-group", textContent: "No matches" }));
    const selected = shown.findIndex((row) => row.getAttribute("aria-selected") === "true");
    setActive(words.length || selected < 0 ? 0 : selected);
  }

  function pick(row) {
    closeMenu(true);
    if (!row || row.dataset.value === select.value) return;
    select.value = row.dataset.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Keep typing possible after a click on a heading or an unavailable option.
  list.addEventListener("mousedown", (event) => event.preventDefault());
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (event) => {
    const last = shown.length - 1;
    const moves = { ArrowDown: Math.min(active + 1, last), ArrowUp: Math.max(active - 1, 0), PageDown: Math.min(active + 8, last), PageUp: Math.max(active - 8, 0) };
    if (event.key in moves) setActive(moves[event.key]);
    else if (event.key === "Enter") { if (shown[active]) pick(shown[active]); }
    else if (event.key === "Escape") closeMenu(true);
    else if (event.key === "Tab") return closeMenu(true);
    else return;
    event.preventDefault();
  });

  const place = select.getBoundingClientRect();
  const below = innerHeight - place.bottom - 8;
  const above = place.top - 8;
  const up = below < 260 && above > below;
  const width = Math.min(Math.max(place.width, 240), innerWidth - 16);
  box.style.width = `${width}px`;
  box.style.left = `${Math.max(8, Math.min(place.left, innerWidth - width - 8))}px`;
  box.style.maxHeight = `${Math.min(up ? above : below, 380)}px`;
  if (up) box.style.bottom = `${innerHeight - place.top + 4}px`;
  else box.style.top = `${place.bottom + 4}px`;
  draw();
  input.focus({ preventScroll: true });
}

function closeMenu(refocus = false) {
  if (!openMenu) return;
  const { select, box } = openMenu;
  openMenu = null;
  box.remove();
  if (refocus) select.focus({ preventScroll: true });
}

addEventListener("mousedown", (event) => {
  if (openMenu && !openMenu.box.contains(event.target) && event.target !== openMenu.select) closeMenu();
});
// A late scroll event can arrive after the menu opens, so check for movement.
addEventListener("scroll", () => {
  if (openMenu && Math.abs(openMenu.select.getBoundingClientRect().top - openMenu.top) > 2) closeMenu();
}, true);
addEventListener("resize", () => closeMenu());
