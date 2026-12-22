// Optional per-cat keys that some saves carry. The matching section and
// options appear only when a loaded save contains one of these slots.
const EXTRAS = {
  visibleSlots: ["physical_trait_1", "physical_trait_2", "physical_trait_3", "physical_trait_4"],
  hiddenSlots: [
    "physical_trait_hidden",
    "physical_trait_hidden_2",
    "physical_trait_hidden_3",
    "physical_trait_hidden_4",
  ],
  whitePatches: ["FAWN"],
  // A cat holds at most one trait from each group.
  groups: {
    Teeth: { TEETHUPPER: "long upper fangs", TEETHSABRE: "sabre teeth", TEETHUNDERBITE: "underbite" },
    Ears: { EARSMALL: "small ears", EARBIG: "big ears", EARTALL: "tall ears", EARPANTHER: "rounded ears" },
    "Ear folds": { FOLDBOTH: "folded ears", FOLDONE: "one folded ear" },
    "Head fur": {
      HEADFORELOCK: "forelock", HEADCOWLICK: "cowlick", HEADMOHAWK: "mohawk",
      HEADTUFT: "tufted head fur", HEADEMO: "emo-style head fur",
    },
    Cheeks: {
      CHEEKLONG: "long cheek fur", CHEEKPOINTED: "pointed cheek fur",
      CHEEKFLUFF: "fluffy cheeks", CHEEKCURL: "curled cheek fur",
    },
    Mane: { MANESILKY: "silky mane", MANEFLUFFY: "fluffy mane", MANERUFF: "ruff", MANEHORSE: "horse-like mane" },
    Fur: { FURWAVY: "wavy fur", FURCURLY: "curly fur", FURPATCHY: "patchy fur", FURKINK: "kinked fur" },
    Muzzle: { MUZZLESHORT: "short muzzle", MUZZLEBROAD: "broad muzzle", MUZZLELONG: "long muzzle" },
    Body: {
      BODYBROAD: "broad shoulders", BODYWIRY: "wiry", BODYLITHE: "lithe",
      BODYSKINNY: "skinny", BODYBUFF: "muscular", BODYCOMPACT: "compact",
    },
    Size: {
      SIZETINY: "tiny", SIZESMALL: "small", SIZESHORT: "short",
      SIZETALL: "tall", SIZELARGE: "large", SIZEHUGE: "huge",
    },
    Tail: {
      TAILCROOKED: "crooked tail", TAILLONG: "long tail", TAILFEATHER: "feathered tail",
      TAILCURL: "curled tail", TAILTUFT: "tufted tail",
    },
    "Back and shoulders": {
      BACKFLUFF: "fluffy back", BACKRIDGE: "fur ridge on back", SHOULDERTUFT: "tufted shoulders",
    },
    Details: {
      EARTUFTS: "ear tufts", POLYDACTYL: "polydactyl", LASHESUPPER: "upper lashes",
      LASHESLOWER: "lower lashes", WHISKERSLONG: "long whiskers",
      CLAWSLONG: "unusually long claws", LEGTUFT: "tufted legs",
    },
  },
};
