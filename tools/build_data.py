"""Generate game-data.js from one or more ClanGen source folders.

    python tools/build_data.py "0.13.4=path/to/release" "Development=path/to/dev"

List the versions oldest to newest. Each folder needs sprites/dicts,
resources/dicts, resources/lang/en/cat and scripts/cat.
"""

import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "game-data.js"


# Where markings and accessories sit on the cat, which the game's files don't
# record for markings. Names missing here fall into the last group.
WHITE_HEAD = """
MUSTACHE LUNA BLAZE_MIN BLAZE_SMALL BLAZE_MID BLAZE BLAZE_FULL EYEBROW_SMALL EYEBROW_MID FOREHEAD_MIN FOREHEAD_MID
FOREHEAD_STRIPE ESTRELLA EYELINER_MIN_R EYELINER_MIN_L EYELINER_MAX_R EYELINER_MAX_L UNDEREYE_MIN_R
UNDEREYE_MIN_L UNDEREYE_MAX_R UNDEREYE_MAX_L TEARS_R TEARS_L EYESPOT_R EYESPOT_L EYESPOT_REVERSE_R
EYESPOT_REVERSE_L MUZZLE CHIN BEARD_SMALL BEARD_MID BEARD_HIGH BEARD_FULL NECKBEARD MASK_MIN MASK_SMALL
MASK_MID MASK_HIGH MASK_FULL MASK_FACE MASK_PARTIAL MASK_REVERSE_PARTIAL MASK_REVERSE_BROWS HELMET LEFTEAR
RIGHTEAR LEFTEAR_MID RIGHTEAR_MID LEFTEAR_TIP RIGHTEAR_TIP LEFTEAR_RING RIGHTEAR_RING LEFTEAR_MOSTLY
RIGHTEAR_MOSTLY DAMIEN_REDUCED
""".split()
WHITE_BODY = """
HONEY REVERSEHEART BELLY_MIN BELLY_SMALL BELLY_MID BELLY_HIGH BELLY_FULL BACKSPOT SADDLE_SMALL SADDLE_MID
SADDLE_HIGH SADDLE_FULL SADDLE_MIN_REVERSE SADDLE_MID_REVERSE STRIPE_SMALL STRIPE_MID SPARKLE LOCKET CHEST_MIN
CHEST_SMALL CHEST_MID CHEST_HIGH CHEST_FULL CHEST_BROKEN CHEST_STREAK BIB_SMALL BIB BIB_HIGH BIB_FULL UNDER_MIN
UNDER_SMALL UNDER_MID UNDER_FULL UNDER_HEART VEE VEE_MID VEE_FULL TEARDROP TWO_SPOT TWO_SPOT_SMALL TWO_SPOT_MID
TWO_SPOT_REVERSE FLANK_MID FLANK_FULL WINGS_REDUCED VEST SHIRT REV_SHOOTINGSTAR
""".split()
ACCESSORY_PLACES = {
    "Body": [
        "CICADA WINGS", "BLACK CICADA", "HERBS", "PETALS", "DRY HERBS", "VERBENA PELT", "ROAD RUNNER FEATHER",
        "DAMSELFLY ORANGE", "DAMSELFLY BLUE", "DAMSELFLY RED",
    ],
    "Paws": ["CREEPING ZINNIA BRACELET", "VINE BRACELET"],
    "Tail": [
        "RED FEATHERS", "BLUE FEATHERS", "JAY FEATHERS", "GULL FEATHERS", "SPARROW FEATHERS", "CLOVER", "DAISY",
        "WISTERIA", "GOLDEN CREEPING JENNY", "GOLDFINCH",
    ],
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def names(data):
    """Flatten a sprite_list: a grid, a dict of grids, or rows that are dicts."""
    rows = data["sprite_list"]
    grids = rows.values() if isinstance(rows, dict) else [rows]
    return unique(name for grid in grids for row in grid for name in row if name)


def unique(items):
    return list(dict.fromkeys(items))


def collars(data):
    if not data.get("palette_map"):
        return {"Collars": names(data)}
    return {
        f"Collars: {style.replace('_', ' ').lower()}": [f"{style}_{colour}" for colour in colours]
        for group in data["style_data"]
        for style, colours in group.items()
    }


def tints(data):
    titles = {"tint_colours": "Regular", "dilute_tint_colours": "Dilute", "remove_tone_tint_colours": "Dense"}
    groups = {titles.get(key, key): [t for t in group if t != "none"] for key, group in data.items() if key.endswith("tint_colours")}
    return groups


def white_groups(patches, combos):
    """Group single patches by body part and combined ones by amount of white."""
    combo_size = {name: size for size, group in combos.items() for name in group} | {"FULLWHITE": "mostly"}
    order = {name: i for i, name in enumerate(WHITE_HEAD + WHITE_BODY)}
    titles = ["Head", "Body", "Legs", "Tail", "Misc", *(f"Combos: {size} white" for size in ("little", "mid", "high", "mostly"))]
    groups = {title: [] for title in titles}
    for name in sorted(unique(patches), key=lambda name: order.get(name, len(order))):
        if name in combo_size:
            title = f"Combos: {combo_size[name]} white"
        elif name in WHITE_HEAD:
            title = "Head"
        elif name in WHITE_BODY:
            title = "Body"
        elif name.startswith("LEG_") or name in ("SCOURGE", "UNDERS"):
            title = "Legs"
        elif name.startswith("TAIL_") or name == "TAILTIP":
            title = "Tail"
        else:
            title = "Misc"
        groups[title].append(name)
    return {title: group for title, group in groups.items() if group}


def plain_text(text):
    """Turn a templated backstory into a readable sentence."""
    text = re.sub(r"\{PRONOUN/m_c/subject(/CAP)?\}", lambda m: "They" if m[1] else "they", text)
    text = re.sub(r"\{PRONOUN/m_c/object\}", "them", text)
    text = re.sub(r"\{PRONOUN/m_c/poss(/CAP)?\}", lambda m: "Their" if m[1] else "their", text)
    text = re.sub(r"\{PRONOUN/m_c/inposs\}", "theirs", text)
    text = re.sub(r"\{PRONOUN/m_c/self\}", "themself", text)
    text = re.sub(r"\{VERB/m_c/([^/}]*)/[^}]*\}", r"\1", text)
    return text.replace("m_c", "This cat").replace("c_n", "the Clan")


def skills(root, lang):
    source = (root / "scripts/cat/skills.py").read_text(encoding="utf-8")
    body = re.search(r"class SkillPath\(Enum\):(.*?)(?:@staticmethod|\nclass )", source, re.S)[1]
    result = {}
    for name, values in re.findall(r"^    ([A-Z]+) = \((.*?)\)$", body, re.S | re.M):
        tiers = re.findall(r'"([^"]+)"', values)
        result[name] = [lang.get(tier, tier) for tier in tiers]
    return result


def white_combos(root):
    path = root / "sprites/dicts/white_patches_combos.json"
    return read(path) if path.exists() else {}


def build(label, root, known_combos):
    sprites = root / "sprites/dicts"
    lang = root / "resources/lang/en/cat"

    def sheet(name):
        return read(sprites / f"{name}.json")

    generation = sprites / "generation_group_data.json"
    if generation.exists():
        pelts = read(generation)["pelts"]
        colours, patterns = list(pelts["colors"]), list(pelts["pattern_types"])
        tortie_patterns = [p for p in patterns if p not in ("Tortie", "Calico")]
    else:
        pelts = sheet("pelt_sprite_data")
        colours = names(pelts)
        patterns = unique(p for group in pelts["pattern_categories"].values() for p in group)
        tortie_patterns = unique(
            "single" if p in ("SingleColour", "TwoColour") else p.lower()
            for p in patterns
            if p not in ("Tortie", "Calico")
        )

    combos = white_combos(root)
    patches = ["FULLWHITE"]
    for size in ("little", "mid", "high", "mostly"):
        patches += [*combos.get(size, {}), *names(sheet(f"white_patches_{size}_sprite_data"))]

    tortie_file = sprites / "tortie_patches_combos.json"
    tortie_combos = [*(read(tortie_file) if tortie_file.exists() else {})]
    tortie = {"Patches": [n for n in names(sheet("tortie_patches_sprite_data")) if n not in tortie_combos]}
    if tortie_combos:
        tortie["Combos"] = tortie_combos

    scars = names(sheet("scar_sprite_data"))
    missing = sprites / "scar_missing_sprite_data.json"
    if missing.exists():
        scars += names(read(missing))

    poses = [p for p in sheet("pose_sprite_data")["poses"] if p and "sick" not in p]
    backstories = read(root / "resources/dicts/backstories.json")["backstory_categories"]
    story_text = read(lang / "backstories.en.json")["en"]
    traits = read(root / "resources/dicts/traits/trait_ranges.json")
    facets = ("lawfulness", "sociability", "aggression", "stability")
    acc_text = read(lang / "accessories.en.json")["en"]
    natural = names(sheet("plant_sprite_data")) + names(sheet("wild_sprite_data"))
    placed = {name for group in ACCESSORY_PLACES.values() for name in group}
    accessories = {"Head": [n for n in natural if n not in placed]}
    for place, group in ACCESSORY_PLACES.items():
        accessories[place] = [n for n in natural if n in group]
    accessories = {k: v for k, v in accessories.items() if v} | collars(sheet("collar_sprite_data"))

    def accessory_label(key):
        entry = acc_text.get(key)
        return entry.get("zero") if isinstance(entry, dict) else entry

    return {
        "label": label,
        "peltNames": patterns,
        "peltColours": colours,
        "peltLengths": ["short", "medium", "long"],
        "tortiePatterns": tortie_patterns,
        "tortieMarkings": tortie,
        "whitePatches": white_groups(patches, known_combos),
        "vitiligo": names(sheet("white_patches_vitiligo_sprite_data")),
        "points": names(sheet("white_patches_points_sprite_data")),
        "whiteTints": tints(sheet("white_patches_tint"))["Regular"],
        "tints": tints(sheet("tint")),
        "eyes": names(sheet("eye_sprite_data")),
        "skins": names(sheet("skin_sprite_data")),
        "scars": unique(scars),
        "accessories": accessories,
        "accessoryLabels": {
            key: text
            for group in accessories.values()
            for key in group
            if (text := accessory_label(key))
        },
        "poses": {
            "newborn": [p for p in poses if p.startswith("newborn")],
            "kitten": [p for p in poses if p.startswith("kitten")],
            "adolescent": [p for p in poses if p.startswith("adolescent")],
            "adult": [p for p in poses if p.startswith("adult")],
            "senior": [p for p in poses if p.startswith("senior")],
            "para_adult": [p for p in poses if p.startswith("para_adult")],
        },
        "backstories": {
            key: plain_text(story_text.get(key, key))
            for group in backstories.values()
            for key in group
        },
        "kitTraits": {n: [r[f] for f in facets] for n, r in traits["kit_traits"].items()},
        "traits": {n: [r[f] for f in facets] for n, r in traits["normal_traits"].items()},
        "skills": skills(root, read(lang / "skills.en.json")["en"]),
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sources = [(label, Path(path)) for label, path in (a.split("=", 1) for a in sys.argv[1:])]
    # Older versions drew some of today's combos as single patches.
    newest_combos = white_combos(sources[-1][1])
    versions = [build(label, path, newest_combos) for label, path in sources]
    body = json.dumps(versions, indent=1, ensure_ascii=False)
    OUT.write_text(
        f"// Generated by tools/build_data.py. Re-run it instead of editing this file.\nconst GAME_VERSIONS = {body};\n",
        encoding="utf-8",
        newline="\n",
    )
    for v in versions:
        print(v["label"], {k: len(x) for k, x in v.items() if k != "label"})
