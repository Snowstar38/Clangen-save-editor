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
        return names(data)
    return [
        f"{style}_{colour}"
        for group in data["style_data"]
        for style, colours in group.items()
        for colour in colours
    ]


def tints(data):
    keys = [k for name, group in data.items() if name.endswith("tint_colours") for k in group]
    return [k for k in unique(keys) if k != "none"]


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


def build(label, root):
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

    combos_file = sprites / "white_patches_combos.json"
    combos = read(combos_file) if combos_file.exists() else {}
    white = {
        size: unique(
            n
            for n in [*combos.get(size, {}), *names(sheet(f"white_patches_{size}_sprite_data"))]
            if n != "FULLWHITE"
        )
        for size in ("little", "mid", "high", "mostly")
    }
    white["full"] = ["FULLWHITE"]

    tortie_file = sprites / "tortie_patches_combos.json"
    tortie = [*(read(tortie_file) if tortie_file.exists() else {})]
    tortie += names(sheet("tortie_patches_sprite_data"))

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
    accessories = {
        "Plants": names(sheet("plant_sprite_data")),
        "Wild": names(sheet("wild_sprite_data")),
        "Collars": collars(sheet("collar_sprite_data")),
    }

    def accessory_label(key):
        entry = acc_text.get(key)
        return entry.get("zero") if isinstance(entry, dict) else entry

    return {
        "label": label,
        "peltNames": patterns,
        "peltColours": colours,
        "peltLengths": ["short", "medium", "long"],
        "tortiePatterns": tortie_patterns,
        "tortieMarkings": unique(tortie),
        "whitePatches": white,
        "vitiligo": names(sheet("white_patches_vitiligo_sprite_data")),
        "points": names(sheet("white_patches_points_sprite_data")),
        "whiteTints": tints(sheet("white_patches_tint")),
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
    versions = [build(label, Path(path)) for label, path in (a.split("=", 1) for a in sys.argv[1:])]
    body = json.dumps(versions, indent=1, ensure_ascii=False)
    OUT.write_text(
        f"// Generated by tools/build_data.py. Re-run it instead of editing this file.\nconst GAME_VERSIONS = {body};\n",
        encoding="utf-8",
        newline="\n",
    )
    for v in versions:
        print(v["label"], {k: len(x) for k, x in v.items() if k != "label"})
