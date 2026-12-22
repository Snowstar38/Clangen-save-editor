"use strict";

// Edits are applied to the parsed save one key at a time. A value is written
// only when its control changes, so unknown keys and values pass through.

const $ = (id) => document.getElementById(id);
const FACETS = ["Lawfulness", "Sociability", "Aggression", "Stability"];
const FACET_MAX = 16;
const SKILL_MAX = 29;
const KITTEN_MAX_MOONS = 5;
const PLAYER_CLAN = "1";
const AFTERLIVES = { 2: "StarClan", 3: "Unknown Residence", 4: "Dark Forest" };
const TORTIE_KEYS = ["tortie_base", "tortie_pattern", "tortie_color", "tortie_marking"];
const APPRENTICE_RANKS = ["apprentice", "medicine cat apprentice", "mediator apprentice"];
// Leader, deputy and medicine cat are also recorded in clan.json.
const EDITABLE_RANKS = [
  "newborn", "kitten", ...APPRENTICE_RANKS, "warrior", "mediator", "elder",
];
const HIDDEN_SKILLS = { ROGUE: "rogue's knowledge", LONER: "loner's knowledge", KITTYPET: "kittypet's knowledge" };
const EXTRA_SLOTS = [...EXTRAS.visibleSlots, ...EXTRAS.hiddenSlots];

let cats = [];
let originals = [];
let byId = new Map();
let current = null;
let data = GAME_VERSIONS[0];
let hasExtras = false;
let downloaded = "";
let nextControl = 0;

/* ---------- reading cats ---------- */

const lastGroup = (cat) => cat.status?.group_history?.at?.(-1);
const rankOf = (cat) => (typeof cat.status === "string" ? cat.status : lastGroup(cat)?.rank) || "unknown";
const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const isTortie = (cat) => cat.pelt_name === "Tortie" || cat.pelt_name === "Calico";
const isChanged = (index) => JSON.stringify(cats[index]) !== originals[index];
const readable = (key) => String(key).replace(/_/g, " ").toLowerCase();
const extraLabels = Object.assign({}, ...Object.values(EXTRAS.groups));

function nameOf(cat) {
  let suffix = cat.name_suffix ?? "";
  if (!cat.specsuffix_hidden) {
    const rank = rankOf(cat);
    if (rank === "newborn" || rank === "kitten") suffix = "kit";
    else if (APPRENTICE_RANKS.includes(rank)) suffix = "paw";
    else if (rank === "leader") suffix = "star";
  }
  return `${cat.name_prefix ?? ""}${suffix}` || `Cat ${cat.ID}`;
}

function placeOf(cat) {
  if (typeof cat.status === "string") {
    if (cat.dead) return cat.df ? "Dark Forest" : "StarClan";
    return cat.outside || cat.exiled ? "Outside the Clan" : "Your Clan";
  }
  const group = lastGroup(cat)?.group;
  if (group === PLAYER_CLAN || group === "player_clan") return "Your Clan";
  if (AFTERLIVES[group]) return AFTERLIVES[group];
  const old = { starclan: "StarClan", dark_forest: "Dark Forest", unknown_residence: "Unknown Residence" };
  if (old[group]) return old[group];
  return group ? "Other Clans" : "Outside the Clan";
}

const traitsFor = (cat) => (cat.moons <= KITTEN_MAX_MOONS ? data.kitTraits : data.traits);

function facetsOf(cat) {
  if (typeof cat.facets !== "string") return null;
  const values = cat.facets.split(",").map(Number);
  return values.length === 4 && values.every(Number.isFinite) ? values : null;
}

const facetsFit = (values, ranges) => values.every((v, i) => v >= ranges[i][0] && v <= ranges[i][1]);

function descendants(id) {
  const found = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const cat of cats) {
      if (!found.has(cat.ID) && (found.has(cat.parent1) || found.has(cat.parent2))) {
        found.add(cat.ID);
        grew = true;
      }
    }
  }
  return found;
}

function issuesFor(cat) {
  const issues = [];
  const traits = traitsFor(cat);
  const facets = facetsOf(cat);
  if (!cat.name_prefix) issues.push("The name needs a prefix.");
  if (!traits[cat.trait]) {
    issues.push(`"${cat.trait}" isn't a trait for this cat's age in ${data.label}, so the game will pick a new one.`);
  } else if (facets && !facetsFit(facets, traits[cat.trait])) {
    issues.push(`These facet numbers don't fit "${cat.trait}", so the game will pick a new trait.`);
  }
  if (isTortie(cat) && TORTIE_KEYS.some((key) => !cat[key])) {
    issues.push("Tortie and calico cats need all four tortie settings.");
  }
  for (const mate of list(cat.mate)) {
    const other = byId.get(mate);
    if (other && !list(other.mate).includes(cat.ID)) issues.push(`${nameOf(other)} doesn't list this cat as a mate.`);
  }
  if (hasExtras) {
    for (const [group, traitsInGroup] of Object.entries(EXTRAS.groups)) {
      const used = EXTRA_SLOTS.map((slot) => cat[slot]).filter((trait) => trait in traitsInGroup);
      if (used.length > 1) issues.push(`More than one inheritable trait from the same group: ${group}.`);
    }
  }
  return issues;
}

/* ---------- linked edits ---------- */

const addTo = (cat, key, id) => { if (!list(cat[key]).includes(id)) cat[key] = [...list(cat[key]), id]; };
const removeFrom = (cat, key, id) => {
  if (list(cat[key]).includes(id)) cat[key] = list(cat[key]).filter((other) => other !== id);
};

function setMates(cat, ids) {
  const before = list(cat.mate);
  cat.mate = ids;
  for (const id of before) if (!ids.includes(id) && byId.has(id)) removeFrom(byId.get(id), "mate", cat.ID);
  for (const id of ids) if (byId.has(id)) addTo(byId.get(id), "mate", cat.ID);
}

function setMentor(cat, id) {
  if (cat.mentor && byId.has(cat.mentor)) removeFrom(byId.get(cat.mentor), "current_apprentice", cat.ID);
  cat.mentor = id;
  if (id && byId.has(id)) addTo(byId.get(id), "current_apprentice", cat.ID);
}

function setApprentices(cat, ids) {
  const before = list(cat.current_apprentice);
  for (const id of before) {
    if (!ids.includes(id) && byId.get(id)?.mentor === cat.ID) setMentor(byId.get(id), null);
  }
  for (const id of ids) if (!before.includes(id) && byId.has(id)) setMentor(byId.get(id), cat.ID);
  cat.current_apprentice = ids;
}

function setParent(cat, key, id) {
  cat[key] = id;
  // The game expects parent1 to be filled before parent2.
  if (!cat.parent1 && cat.parent2) {
    cat.parent1 = cat.parent2;
    cat.parent2 = null;
  }
}

function setTrait(cat, trait) {
  cat.trait = trait;
  const facets = facetsOf(cat);
  const ranges = traitsFor(cat)[trait];
  if (facets && ranges) {
    cat.facets = facets.map((v, i) => Math.min(Math.max(v, ranges[i][0]), ranges[i][1])).join(",");
  }
}

function setPelt(cat, pelt) {
  const wasTortie = isTortie(cat);
  const previous = cat.pelt_name;
  cat.pelt_name = pelt;
  if (isTortie(cat)) {
    const single = data.tortiePatterns.includes("single");
    let base = wasTortie ? null : previous;
    if (single && base) base = /^(Single|Two)Colour$/.test(base) ? "single" : base.toLowerCase();
    if (!data.tortiePatterns.includes(base)) base = data.tortiePatterns[0];
    cat.tortie_base ||= base;
    cat.tortie_pattern ||= cat.tortie_base;
    cat.tortie_color ||= cat.pelt_color === "GINGER" ? "BLACK" : "GINGER";
    cat.tortie_marking ||= "ONE";
  } else if (wasTortie) {
    for (const key of TORTIE_KEYS) cat[key] = null;
  }
}

function setRank(cat, rank) {
  const history = cat.status.group_history;
  const saved = JSON.parse(originals[cats.indexOf(cat)]).status.group_history;
  const wasApprentice = APPRENTICE_RANKS.includes(rankOf(cat));
  if (history.length > saved.length) history.pop();
  if (lastGroup(cat).rank !== rank) history.push({ group: lastGroup(cat).group, rank, moons_as: 0 });
  if (wasApprentice && !APPRENTICE_RANKS.includes(rank) && cat.mentor) {
    const mentor = cat.mentor;
    setMentor(cat, null);
    addTo(cat, "former_mentor", mentor);
    if (byId.has(mentor)) addTo(byId.get(mentor), "former_apprentices", cat.ID);
  }
}

function setSkill(cat, slot, value) {
  const skills = cat.skill_dict && Object.keys(cat.skill_dict).length
    ? cat.skill_dict
    : (cat.skill_dict = { primary: null, secondary: null, hidden: null });
  skills[slot] = value;
  if (!skills.primary && skills.secondary) {
    skills.primary = skills.secondary;
    skills.secondary = null;
  }
}

/* ---------- building controls ---------- */

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
}

/** Apply an edit, then redraw while keeping scroll position and focus. */
function edit(change) {
  const focused = document.activeElement?.dataset?.control;
  change();
  renderEditor();
  renderList();
  if (focused) document.querySelector(`[data-control="${focused}"]`)?.focus({ preventScroll: true });
}

function field(label, control, { hint, wide } = {}) {
  control.id ||= `control${nextControl++}`;
  control.dataset.control ||= label;
  return el("div", { className: wide ? "field wide" : "field" },
    el("label", { textContent: label, htmlFor: control.id }), control,
    hint && el("p", { className: "hint", textContent: hint }));
}

/** Options are an array of values, or an object of group name to array. */
function select(value, options, onChange, { labels = {}, none, disabled = [] } = {}) {
  const node = el("select");
  const groups = Array.isArray(options) ? { "": options } : options;
  const known = Object.values(groups).flat();
  if (none || value == null) {
    node.append(el("option", { value: "", textContent: none || "Not set", disabled: !none }));
  }
  if (value != null && !known.includes(value)) {
    node.append(el("option", { value, textContent: `${labels[value] ?? readable(value)} (not in this list)` }));
  }
  for (const [name, values] of Object.entries(groups)) {
    const parent = name ? el("optgroup", { label: name }) : node;
    for (const option of values) {
      parent.append(el("option", {
        value: option, textContent: labels[option] ?? readable(option), disabled: disabled.includes(option),
      }));
    }
    if (name) node.append(parent);
  }
  node.value = value ?? "";
  node.addEventListener("change", () => edit(() => onChange(node.value === "" ? null : node.value)));
  return node;
}

function choice(cat, label, key, options, extra = {}) {
  return field(label, select(cat[key], options, extra.set ?? ((v) => { cat[key] = v; }), extra), extra);
}

function text(cat, label, key, extra = {}) {
  const input = el("input", { type: "text", value: cat[key] ?? "" });
  input.addEventListener("change", () => edit(() => { cat[key] = input.value.trim(); }));
  const box = field(label, input, extra);
  if (extra.suggest) {
    const id = `suggest-${key}`;
    input.setAttribute("list", id);
    box.append(el("datalist", { id }, ...extra.suggest.map((value) => el("option", { value }))));
  }
  return box;
}

function numberInput(value, min, max, onChange) {
  const input = el("input", { type: "number", value: value ?? "", min, step: 1 });
  if (max != null) input.max = max;
  input.addEventListener("change", () => {
    const parsed = Math.round(Number(input.value));
    if (input.value === "" || !Number.isFinite(parsed)) {
      input.value = value ?? "";
      return;
    }
    edit(() => onChange(Math.min(Math.max(parsed, min), max ?? Infinity)));
  });
  return input;
}

function number(cat, label, key, min, max, extra = {}) {
  return field(label, numberInput(cat[key], min, max, (v) => { cat[key] = v; }), extra);
}

function check(cat, label, key, hint) {
  const input = el("input", { type: "checkbox", checked: !!cat[key], id: `check-${key}` });
  input.dataset.control = key;
  input.addEventListener("change", () => edit(() => { cat[key] = input.checked; }));
  return el("div", { className: "field check" }, input,
    el("label", { textContent: label, htmlFor: input.id }),
    hint && el("p", { className: "hint", textContent: hint }));
}

/** A list of removable values with a menu for adding more. */
function multi(label, values, options, onChange, { labels = {}, hint } = {}) {
  const chips = values.map((value, index) => el("span", { className: "chip" }, labels[value] ?? readable(value),
    el("button", {
      type: "button", textContent: "×", ariaLabel: `Remove ${labels[value] ?? readable(value)}`,
      onclick: () => edit(() => onChange(values.filter((_, i) => i !== index))),
    })));
  const add = select(null, options, (value) => { if (value) onChange([...values, value]); }, {
    labels, none: "Add…", disabled: values,
  });
  const box = field(label, add, { hint });
  if (chips.length) box.insertBefore(el("div", { className: "chips" }, ...chips), add);
  return box;
}

function catLabels(ids = []) {
  const labels = {};
  for (const id of ids) labels[id] = `Cat ${id} (faded or missing)`;
  for (const cat of cats) labels[cat.ID] = `${nameOf(cat)} (${cat.ID})`;
  return labels;
}

function catOptions(exclude) {
  const groups = {};
  for (const cat of [...cats].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
    if (!exclude.has(cat.ID)) (groups[placeOf(cat)] ??= []).push(cat.ID);
  }
  return groups;
}

function catPicker(cat, label, key, set, exclude = new Set([cat.ID]), hint) {
  const value = cat[key] || null;
  const options = catOptions(exclude);
  // Keep the saved cat selectable even when it would not be offered.
  if (value && byId.has(value) && exclude.has(value)) options["Currently set"] = [value];
  return field(label, select(value, options, set, { labels: catLabels(value ? [value] : []), none: "None" }), { hint });
}

function catMulti(cat, label, key, set, hint) {
  const values = list(cat[key]);
  return multi(label, values, catOptions(new Set([cat.ID])), set ?? ((v) => { cat[key] = v; }), {
    labels: catLabels(values), hint,
  });
}

function skillField(cat, label, slot) {
  const raw = cat.skill_dict?.[slot];
  const [path = null, points = "0", interest = "False"] = raw ? raw.split(",") : [];
  const learning = interest.toLowerCase() === "true";
  const write = (p, n, i) => setSkill(cat, slot, p ? `${p},${n},${i ? "True" : "False"}` : null);
  const young = cat.moons <= 11;
  const menu = select(path, Object.keys(data.skills), (p) => write(p, points, raw ? learning : young), {
    labels: Object.fromEntries(Object.entries(data.skills).map(([key, tiers]) => [key, tiers[1] ?? readable(key)])),
    none: "None",
  });
  const tier = learning ? 0 : Math.min(Math.floor(Number(points) / 10) + 1, 3);
  const box = field(label, menu, { hint: path ? `Shows as "${data.skills[path]?.[tier] ?? readable(path)}"` : null });
  if (path) {
    const amount = numberInput(points, 0, SKILL_MAX, (n) => write(path, n, learning));
    amount.dataset.control = `${slot}-points`;
    const toggle = el("input", { type: "checkbox", checked: learning });
    toggle.dataset.control = `${slot}-interest`;
    toggle.addEventListener("change", () => edit(() => write(path, points, toggle.checked)));
    const row = el("div", { className: "row" },
      el("label", {}, "Points", amount), el("label", {}, toggle, "Still learning"));
    row.style.marginTop = ".4rem";
    menu.after(row);
  }
  return box;
}

function facetFields(cat) {
  const values = facetsOf(cat);
  if (!values) {
    return el("p", { className: "hint", textContent: "This cat has no facet numbers. The game will create them to match the trait." });
  }
  const ranges = traitsFor(cat)[cat.trait];
  const grid = el("div", { className: "facets" });
  FACETS.forEach((name, i) => {
    const input = el("input", { type: "range", min: 0, max: FACET_MAX, value: values[i] });
    input.dataset.control = name;
    const shown = el("span", { textContent: `${name}: ${values[i]}` });
    input.addEventListener("input", () => { shown.textContent = `${name}: ${input.value}`; });
    input.addEventListener("change", () => edit(() => {
      values[i] = Number(input.value);
      cat.facets = values.join(",");
    }));
    grid.append(el("label", {}, shown, input,
      ranges && el("span", { className: "hint", textContent: `${cat.trait} is ${ranges[i][0]} to ${ranges[i][1]}` })));
  });
  const fits = Object.entries(traitsFor(cat)).filter(([, r]) => facetsFit(values, r)).map(([name]) => name);
  return el("div", { className: "field wide" }, el("span", { className: "label", textContent: "Facets" }), grid,
    el("p", { className: "hint", textContent: fits.length ? `Traits that fit these numbers: ${fits.join(", ")}.` : "No trait fits these numbers." }));
}

function rankField(cat) {
  const rank = rankOf(cat);
  const editable = typeof cat.status === "object" && placeOf(cat) === "Your Clan" && EDITABLE_RANKS.includes(rank);
  if (editable) return field("Rank", select(rank, EDITABLE_RANKS, (value) => setRank(cat, value)));
  const input = el("input", { type: "text", value: rank, disabled: true });
  const hint = ["leader", "deputy", "medicine cat"].includes(rank) && placeOf(cat) === "Your Clan"
    ? "Change this rank in the game." : null;
  return field("Rank", input, { hint });
}

function extraField(cat, label, slot) {
  const taken = EXTRA_SLOTS.filter((other) => other !== slot).map((other) => cat[other]).filter(Boolean);
  const options = {};
  const disabled = [];
  for (const [group, traits] of Object.entries(EXTRAS.groups)) {
    options[group] = Object.keys(traits);
    if (taken.some((trait) => trait in traits)) disabled.push(...options[group].filter((trait) => trait !== cat[slot]));
  }
  return choice(cat, label, slot, options, { labels: extraLabels, none: "None", disabled });
}

/* ---------- pages ---------- */

const section = (title, ...fields) =>
  el("section", {}, el("h3", { textContent: title }), el("div", { className: "fields" }, ...fields));

function renderEditor() {
  const cat = cats[current];
  const editor = $("editor");
  if (!cat) {
    editor.replaceChildren(el("p", { textContent: "Choose a cat from the list." }));
    return;
  }
  const white = {
    "A little white": data.whitePatches.little, "Some white": data.whitePatches.mid,
    "Lots of white": data.whitePatches.high, "Mostly white": data.whitePatches.mostly,
    "All white": data.whitePatches.full,
  };
  if (hasExtras) white["Modded"] = EXTRAS.whitePatches;
  const traits = traitsFor(cat);
  const ownFamily = descendants(cat.ID);
  const issues = issuesFor(cat);
  const colours = data.peltColours;
  const same = (keys) => Object.fromEntries(keys.map((key) => [key, key]));

  const content = [
    el("div", { className: "cat-head" },
      el("div", {}, el("h2", { textContent: nameOf(cat) }),
        el("p", { textContent: `ID ${cat.ID}, ${rankOf(cat)}, ${placeOf(cat)}` })),
      el("button", {
        type: "button", textContent: "Undo changes to this cat", disabled: !isChanged(current),
        onclick: () => edit(() => undo(current)),
      })),
    issues.length ? el("ul", { className: "issues" }, ...issues.map((issue) => el("li", { textContent: issue }))) : null,
    section("Basics",
      text(cat, "Name prefix", "name_prefix"),
      text(cat, "Name suffix", "name_suffix"),
      number(cat, "Age in moons", "moons", 0, null),
      choice(cat, "Sex", "gender", ["female", "male"]),
      text(cat, "Gender", "gender_align", {
        suggest: ["female", "male", "trans female", "trans male", "nonbinary"],
        hint: "Pronouns are saved separately. You can change them in the game.",
      }),
      rankField(cat),
      number(cat, "Experience", "experience", 0, 321),
      check(cat, "Use the suffix instead of -kit, -paw or -star", "specsuffix_hidden"),
      choice(cat, "Backstory", "backstory", Object.keys(data.backstories), {
        hint: data.backstories[cat.backstory], wide: true,
      })),
    section("Personality and skills",
      choice(cat, "Trait", "trait", Object.keys(traits), { set: (trait) => setTrait(cat, trait) }),
      skillField(cat, "Primary skill", "primary"),
      skillField(cat, "Secondary skill", "secondary"),
      field("Hidden skill", select(cat.skill_dict?.hidden, Object.keys(HIDDEN_SKILLS), (v) => setSkill(cat, "hidden", v), {
        labels: HIDDEN_SKILLS, none: "None",
      })),
      facetFields(cat)),
    section("Coat",
      choice(cat, "Pattern", "pelt_name", data.peltNames, { labels: same(data.peltNames), set: (v) => setPelt(cat, v) }),
      choice(cat, "Color", "pelt_color", colours),
      choice(cat, "Fur length", "pelt_length", data.peltLengths),
      choice(cat, "Tint", "tint", data.tints, { none: "None" }),
      ...(isTortie(cat) ? [
        choice(cat, "Tortie base pattern", "tortie_base", data.tortiePatterns),
        choice(cat, "Tortie patch pattern", "tortie_pattern", data.tortiePatterns),
        choice(cat, "Tortie patch color", "tortie_color", colours),
        choice(cat, "Tortie patch shape", "tortie_marking", data.tortieMarkings),
      ] : []),
      choice(cat, "White patches", "white_patches", white, { none: "None" }),
      choice(cat, "White patch tint", "white_patches_tint", data.whiteTints, { none: "None" }),
      choice(cat, "Points", "points", data.points, { none: "None" }),
      choice(cat, "Vitiligo", "vitiligo", data.vitiligo, { none: "None" })),
    hasExtras ? section("Inheritable traits",
      ...EXTRAS.visibleSlots.map((slot, i) => extraField(cat, `Visible ${i + 1}`, slot)),
      ...EXTRAS.hiddenSlots.map((slot, i) => extraField(cat, `Hidden ${i + 1}`, slot))) : null,
    section("Eyes, skin and extras",
      choice(cat, "Eye color", "eye_colour", data.eyes),
      choice(cat, "Second eye color", "eye_colour2", data.eyes, { none: "Same as first" }),
      choice(cat, "Skin", "skin", data.skins),
      multi("Accessories", list(cat.accessory), data.accessories, (v) => { cat.accessory = v; }, { labels: data.accessoryLabels }),
      multi("Scars", list(cat.scars), data.scars, (v) => { cat.scars = v; }, {
        hint: "Scars change the sprite only. They don't add a condition.",
      })),
    section("Poses",
      ...Object.entries({ newborn: "Newborn", kitten: "Kitten", adolescent: "Adolescent", adult: "Adult", senior: "Senior", para_adult: "Paralyzed" })
        .map(([key, label]) => choice(cat, label, `sprite_${key}`, data.poses[key])),
      check(cat, "Face the other way", "reverse"),
      check(cat, "Paralyzed", "paralyzed", "Unticking this won't remove the condition from a cat that already has it.")),
    section("Family",
      catPicker(cat, "Parent 1", "parent1", (id) => setParent(cat, "parent1", id), new Set([...ownFamily, cat.parent2])),
      catPicker(cat, "Parent 2", "parent2", (id) => setParent(cat, "parent2", id), new Set([...ownFamily, cat.parent1])),
      catMulti(cat, "Adoptive parents", "adoptive_parents"),
      catMulti(cat, "Mates", "mate", (ids) => setMates(cat, ids), "Updates both cats."),
      catMulti(cat, "Previous mates", "previous_mates")),
    section("Training",
      catPicker(cat, "Mentor", "mentor", (id) => setMentor(cat, id), undefined, "Updates both cats."),
      catMulti(cat, "Former mentors", "former_mentor"),
      catMulti(cat, "Current apprentices", "current_apprentice", (ids) => setApprentices(cat, ids), "Updates both cats."),
      catMulti(cat, "Former apprentices", "former_apprentices"),
      number(cat, "Patrols with mentor", "patrol_with_mentor", 0, null)),
    section("Other settings",
      check(cat, "Favorite", "favourite"),
      check(cat, "Never fade", "prevent_fading"),
      check(cat, "Can't have kits", "no_kits"),
      check(cat, "Can't have mates", "no_mates"),
      check(cat, "Won't retire", "no_retire"),
      number(cat, "Moons until next litter", "birth_cooldown", 0, null),
      number(cat, "StarClan affinity", "starclan_affinity", -999, 999),
      number(cat, "Dark Forest affinity", "dark_forest_affinity", -999, 999),
      number(cat, "Opacity", "opacity", 0, 100)),
  ];
  editor.replaceChildren(...content.filter(Boolean));
}

function renderList() {
  const query = $("search").value.trim().toLowerCase();
  const groups = new Map(["Your Clan", "Outside the Clan", "Other Clans", ...Object.values(AFTERLIVES)].map((name) => [name, []]));
  cats.forEach((cat, index) => {
    if (nameOf(cat).toLowerCase().includes(query) || String(cat.ID) === query) groups.get(placeOf(cat)).push(index);
  });
  const nodes = [];
  for (const [place, indexes] of groups) {
    if (!indexes.length) continue;
    nodes.push(el("h3", { textContent: `${place} (${indexes.length})` }));
    for (const index of indexes) {
      const button = el("button", { type: "button", className: isChanged(index) ? "changed" : "", onclick: () => open(index) },
        el("span", { textContent: nameOf(cats[index]) }), el("small", { textContent: rankOf(cats[index]) }));
      button.dataset.control = `cat-${cats[index].ID}`;
      button.setAttribute("aria-current", index === current);
      nodes.push(button);
    }
  }
  $("cats").replaceChildren(...(nodes.length ? nodes : [el("p", { textContent: "No cats match." })]));
  const count = cats.filter((_, index) => isChanged(index)).length;
  $("save").disabled = !count && !hasUnsaved();
  $("save").textContent = count ? `Download save (${count} changed)` : "Download save";
}

function open(index) {
  current = index;
  edit(() => {});
  scrollTo(0, 0);
}

/** Restore a cat, including the mate and mentor links other cats hold to it. */
function undo(index) {
  const cat = cats[index];
  const saved = JSON.parse(originals[index]);
  const differs = (key) => JSON.stringify(cat[key]) !== JSON.stringify(saved[key]);
  if (differs("mate")) setMates(cat, list(saved.mate));
  if (differs("mentor")) setMentor(cat, saved.mentor || null);
  if (differs("current_apprentice")) setApprentices(cat, list(saved.current_apprentice));
  cats[index] = saved;
  byId.set(saved.ID, saved);
}

/* ---------- files ---------- */

function say(message, isError = false) {
  $("message").textContent = message;
  $("message").className = isError ? "error" : "";
  $("message").hidden = !message;
}

/** Count saved values that a version's lists do not contain. */
function mismatches(version) {
  const sets = {
    pelt_name: version.peltNames, pelt_color: version.peltColours, tint: version.tints,
    white_patches: Object.values(version.whitePatches).flat(), eye_colour: version.eyes, eye_colour2: version.eyes,
    tortie_base: version.tortiePatterns, tortie_pattern: version.tortiePatterns, tortie_color: version.peltColours,
    tortie_marking: version.tortieMarkings, backstory: Object.keys(version.backstories),
  };
  const accessories = Object.values(version.accessories).flat();
  let count = 0;
  for (const cat of cats) {
    for (const [key, values] of Object.entries(sets)) if (cat[key] && !values.includes(cat[key])) count++;
    count += list(cat.accessory).filter((item) => !accessories.includes(item)).length;
  }
  return count;
}

function load(textContent) {
  let parsed;
  try {
    parsed = JSON.parse(textContent);
  } catch {
    return say("That file isn't valid JSON, so it can't be opened. Check that it's the right file.", true);
  }
  if (!Array.isArray(parsed) || !parsed.length || !parsed.every((cat) => cat && typeof cat === "object" && "ID" in cat && "status" in cat)) {
    return say("That doesn't look like a clan_cats.json file. It's in your Clan's folder, inside saves.", true);
  }
  cats = parsed;
  originals = cats.map((cat) => JSON.stringify(cat));
  downloaded = JSON.stringify(cats);
  byId = new Map(cats.map((cat) => [cat.ID, cat]));
  hasExtras = cats.some((cat) => EXTRA_SLOTS.some((slot) => slot in cat));
  const scores = GAME_VERSIONS.map(mismatches);
  const best = Math.min(...scores);
  const index = hasExtras ? scores.lastIndexOf(best) : scores.indexOf(best);
  data = GAME_VERSIONS[index];
  $("version").value = String(index);
  $("versionBox").hidden = false;
  $("welcome").hidden = true;
  $("workspace").hidden = false;
  $("search").value = "";
  current = Math.max(cats.findIndex((cat) => placeOf(cat) === "Your Clan"), 0);
  say(`Opened ${cats.length} cats.`);
  renderEditor();
  renderList();
}

async function openFile(file) {
  if (!file) return;
  if (hasUnsaved() && !confirm("Open another file and lose the changes you haven't downloaded?")) return;
  load(await file.text());
}

const hasUnsaved = () => cats.length > 0 && JSON.stringify(cats) !== downloaded;

function download() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(cats, null, 4)], { type: "application/json" }));
  el("a", { href: url, download: "clan_cats.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  downloaded = JSON.stringify(cats);
  say("Downloaded. Use it to replace clan_cats.json in your Clan's folder while ClanGen is closed. If your browser added a number to the name, remove it.");
}

GAME_VERSIONS.forEach((version, index) => $("version").append(el("option", { value: index, textContent: version.label })));
$("version").addEventListener("change", () => edit(() => { data = GAME_VERSIONS[$("version").value]; }));
$("file").addEventListener("change", (event) => {
  openFile(event.target.files[0]);
  event.target.value = "";
});
$("search").addEventListener("input", renderList);
$("save").addEventListener("click", download);
addEventListener("dragover", (event) => { event.preventDefault(); document.body.classList.add("dragging"); });
addEventListener("dragleave", (event) => { if (!event.relatedTarget) document.body.classList.remove("dragging"); });
addEventListener("drop", (event) => {
  event.preventDefault();
  document.body.classList.remove("dragging");
  openFile(event.dataTransfer.files[0]);
});
addEventListener("beforeunload", (event) => { if (hasUnsaved()) event.preventDefault(); });
