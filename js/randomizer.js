"use strict";
/* Boundless Black 2 randomizer: wild Pokémon, starters and abilities. */
(function () {
  const { u16, w16, parseNarc, parseGen5Text } = BB2;

  const P = {
    text: "a/0/0/2", story: "a/0/0/3", sprites: "a/0/0/4", personal: "a/0/1/6", evos: "a/0/1/9",
    scripts: "a/0/5/6", wild: "a/1/2/7", starterGfx: "a/2/0/2",
  };
  const TXT_SPECIES = 90, TXT_ABILITIES = 374;
  const TYPES = ["Normal", "Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire",
    "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark", "Fairy"];

  // Starters: Snivy, Tepig, Oshawott. In the hack's script 854 each species appears three times
  // (the choice and two cries), 12 bytes later than in the original Black 2.
  const STARTER_SCRIPT = 854;
  const ORIGINAL_STARTERS = [495, 498, 501];
  const STARTER_OFFSETS = [[0x597, 0x59c, 0x5a1], [0x5cc, 0x5d1, 0x5d6], [0x5ee, 0x5f3, 0x5f8]];
  const STARTER_TEXT_FILE = 169, STARTER_TEXT_LINES = [37, 36, 35];  // "The Grass-type Pokémon", Fire, Water
  const STARTER_CRY_OVERLAY = 316, STARTER_CRY_PREFIX = [0x08, 0x0a, 0x07, 0x00, 0x00, 0x08, 0x00, 0x00];
  // From the Universal Pokémon Randomizer: after the starter is chosen, run the step that later returns
  // the Purrloin, which otherwise checks for the original starters.
  const PURRLOIN_MAGIC = [0x28, 0x00, 0xa1, 0x40, 0x04, 0x00];
  const PURRLOIN_SCRIPT = [0x28, 0x00, 0xa1, 0x40, 0x04, 0x00, 0xde, 0x00, 0x00, 0x00, 0xfd, 0x01, 0x05, 0x00];

  const LEGENDARY = `Articuno Zapdos Moltres Mewtwo Mew Raikou Entei Suicune Lugia Ho-Oh Celebi Regirock Regice Registeel
    Latias Latios Kyogre Groudon Rayquaza Jirachi Deoxys Uxie Mesprit Azelf Dialga Palkia Heatran Regigigas Giratina
    Cresselia Phione Manaphy Darkrai Shaymin Arceus Victini Cobalion Terrakion Virizion Tornadus Thundurus Reshiram
    Zekrom Landorus Kyurem Keldeo Meloetta Genesect Xerneas Yveltal Zygarde Diancie Hoopa Volcanion TypeNull Silvally
    TapuKoko TapuLele TapuBulu TapuFini Cosmog Cosmoem Solgaleo Lunala Necrozma Magearna Marshadow Zeraora Meltan
    Melmetal Zacian Zamazenta Eternatus Kubfu Urshifu Zarude Regieleki Regidrago Glastrier Spectrier Calyrex Enamorus
    Wo-Chien Chien-Pao Ting-Lu Chi-Yu Koraidon Miraidon Okidogi Munkidori Fezandipiti Ogerpon Terapagos Pecharunt
    Nihilego Buzzwole Pheromosa Xurkitree Celesteela Kartana Guzzlord Poipole Naganadel Stakataka Blacephalon
    Fezandipti Blacphalon`;  // the hack's 10-letter spellings
  const PARADOX = `GreatTusk ScreamTail BruteBonnet FlutterMane SlitherWing SandyShocks IronTreads IronBundle IronHands
    IronJugulis IronMoth IronThorns RoaringMoon IronValiant WalkingWake IronLeaves GougingFire RagingBolt IronBoulder IronCrown
    BruteBonnt FluttrMane SlithrWing SandShocks IronJuglis RoarngMoon IronValint WalkngWake GougngFire IronBouldr`;
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const LEGENDARY_SET = new Set(LEGENDARY.split(/\s+/).filter(Boolean).map(norm));
  const PARADOX_SET = new Set(PARADOX.split(/\s+/).filter(Boolean).map(norm));

  // Abilities tied to a species' form changes: never handed out, and species that have one keep theirs.
  const FORM_ABILITIES = ["Multitype", "Zen Mode", "Stance Change", "Schooling", "Disguise", "Battle Bond", "Power Construct",
    "Shields Down", "RKS System", "Gulp Missile", "Ice Face", "Hunger Switch", "Zero to Hero", "Commander", "Forecast",
    "Flower Gift", "Tera Shift", "Embody Aspect"];
  const TRAPPING = ["Shadow Tag", "Arena Trap", "Magnet Pull"];
  const NEGATIVE = ["Truant", "Slow Start", "Defeatist", "Klutz", "Stall"];

  /* ---------- seeded random ---------- */
  function makeRng(seedText) {
    let h = 1779033703 ^ seedText.length;
    for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, int: (n) => Math.floor(next() * n), pick: (arr) => arr[Math.floor(next() * arr.length)] };
  }

  /* ---------- reading the ROM ---------- */
  async function load(blob, progress = () => {}) {
    const rom = await new BB2.NDSRom(blob).init();
    for (const p of Object.values(P)) if (!(p in rom.paths)) throw new Error("This ROM doesn't have the Pokémon Black 2 file layout.");
    progress(0.1, "Reading names…");
    const text = parseNarc(await rom.file(P.text));
    const speciesNames = parseGen5Text(text[TXT_SPECIES]), abilityNames = parseGen5Text(text[TXT_ABILITIES]);
    if (speciesNames.length < 900) throw new Error("This looks like a normal Black 2 ROM, not Boundless Black 2 (it has only " + speciesNames.length + " species).");
    progress(0.3, "Reading Pokémon data…");
    const personalRaw = await rom.file(P.personal), personal = parseNarc(personalRaw).map((r) => r.slice());
    const evos = parseNarc(await rom.file(P.evos));
    progress(0.5, "Reading wild Pokémon…");
    const wildRaw = await rom.file(P.wild), wild = parseNarc(wildRaw).map((r) => r.slice());
    progress(0.7, "Reading scripts…");
    const scriptsRaw = await rom.file(P.scripts), scripts = parseNarc(scriptsRaw);
    const s854 = scripts[STARTER_SCRIPT];
    const startersOk = !!s854 && STARTER_OFFSETS.every((offs, i) => offs.every((o) => u16(s854, o) === ORIGINAL_STARTERS[i]));
    progress(1, "Done");
    const d = { rom, speciesNames, abilityNames, personalRaw, personal, evos, wildRaw, wild, scriptsRaw, startersOk };
    d.species = speciesList(d);
    return d;
  }

  const baseStats = (raw) => raw[0] + raw[1] + raw[2] + raw[3] + raw[4] + raw[5];
  const types = (raw) => [raw[6], raw[7]];
  // Abilities numbered 256+ (mostly Gen 9): the hack writes "B2" 01 at 0x39-0x3B and one flag byte per
  // slot at 0x35-0x37 meaning "add 256 to this slot". Those bytes are zero in every other entry.
  const hasSig = (raw) => raw[0x39] === 0x42 && raw[0x3a] === 0x32;
  const getAbilities = (raw) => [0, 1, 2].map((k) => raw[0x18 + k] | (hasSig(raw) && raw[0x35 + k] & 1 ? 256 : 0));
  const canTakeHigh = (raw) => hasSig(raw) || [0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b].every((o) => !raw[o]);
  function setAbilities(raw, abil) {
    const high = abil.some((a) => a > 255);
    if (high && !hasSig(raw)) { raw[0x39] = 0x42; raw[0x3a] = 0x32; raw[0x3b] = 1; }
    abil.forEach((a, k) => { raw[0x18 + k] = a & 255; if (hasSig(raw)) raw[0x35 + k] = a > 255 ? 1 : 0; });
  }

  /** Real species: named, with stats, not Egg / Bad Egg / the original game's form slots. */
  function speciesList(d) {
    const out = [];
    const n = Math.min(d.personal.length, 1222, d.speciesNames.length);
    for (let sp = 1; sp < n; sp++) {
      if (sp >= 650 && sp < 710) continue;  // Egg, Bad Egg, blank slots, original form entries
      const name = d.speciesNames[sp] || "";
      if (!name || name.startsWith("#") || /^-+$/.test(name) || !baseStats(d.personal[sp])) continue;
      const key = norm(name);
      out.push({ id: sp, name, bst: baseStats(d.personal[sp]), types: types(d.personal[sp]),
        legendary: LEGENDARY_SET.has(key), paradox: PARADOX_SET.has(key) });
    }
    return out;
  }

  function evoTargets(d, sp) {
    const e = d.evos[sp], out = [];
    if (!e) return out;
    for (let k = 0; k + 6 <= e.length; k += 6) { const m = u16(e, k), t = u16(e, k + 4); if (m && t) out.push(t); }
    return out;
  }

  function preEvoMap(d) {
    const pre = new Map(), valid = new Set(d.species.map((s) => s.id));
    for (const s of d.species) for (const t of evoTargets(d, s.id)) if (valid.has(t) && !pre.has(t)) pre.set(t, s.id);
    return pre;
  }

  /* ---------- choosing species ---------- */
  function speciesPool(d, o) {
    return d.species.filter((s) => !(o.noLegendaries && s.legendary) && !(o.noParadox && s.paradox));
  }

  function pickSimilar(rng, pool, bst, avoid) {
    for (let pct = 0.1; pct < 2; pct += 0.05) {
      const lo = bst * (1 - pct), hi = bst * (1 + pct);
      const c = pool.filter((s) => s.bst >= lo && s.bst <= hi && !avoid.has(s.id));
      if (c.length >= 4) return rng.pick(c);
    }
    return rng.pick(pool);
  }

  function pickFor(rng, pool, orig, o, avoid) {
    if (o.similar && orig) return pickSimilar(rng, pool, orig.bst, avoid);
    const c = pool.filter((s) => !avoid.has(s.id));
    return rng.pick(c.length ? c : pool);
  }

  /* ---------- wild Pokémon ---------- */
  function randomizeWild(d, rng, o, log) {
    const pool = speciesPool(d, o), byId = new Map(d.species.map((s) => [s.id, s]));
    const global = new Map(), usedGlobal = new Set();
    log.push("== Wild Pokémon ==", "");
    d.wild.forEach((file, idx) => {
      if (file.length % 232) return;
      const local = new Map(), usedLocal = new Set(), changes = new Map();
      for (let b = 0; b < file.length; b += 232) {
        for (let k = 0; k < 56; k++) {
          const at = b + 8 + k * 4, v = u16(file, at), sp = v & 0x7ff;
          if (!sp) continue;
          let rep;
          if (o.wildMode === "global") {
            if (!global.has(sp)) { const r = pickFor(rng, pool, byId.get(sp), o, usedGlobal); global.set(sp, r); usedGlobal.add(r.id); }
            rep = global.get(sp);
          } else if (o.wildMode === "area") {
            if (!local.has(sp)) { const r = pickFor(rng, pool, byId.get(sp), o, usedLocal); local.set(sp, r); usedLocal.add(r.id); }
            rep = local.get(sp);
          } else rep = pickFor(rng, pool, byId.get(sp), o, new Set());
          w16(file, at, rep.id);  // form 0
          const from = d.speciesNames[sp] || "#" + sp;
          if (!changes.has(from)) changes.set(from, new Set());
          changes.get(from).add(rep.name);
        }
      }
      if (changes.size) {
        log.push("Encounter table " + idx + ":");
        for (const [from, to] of changes) log.push("  " + from + " -> " + [...to].join(", "));
      }
    });
    log.push("");
  }

  /* ---------- starters ---------- */
  function chooseStarters(d, rng, o) {
    const pool = speciesPool(d, o), byId = new Map(d.species.map((s) => [s.id, s]));
    if (o.starterMode === "custom") return o.customStarters.map((id) => byId.get(id));
    let c = pool;
    if (o.starterMode === "basic3") {
      const pre = preEvoMap(d), ids = new Set(pool.map((s) => s.id));
      c = pool.filter((s) => !pre.has(s.id) && evoTargets(d, s.id).some((t) => ids.has(t) && evoTargets(d, t).length));
    }
    const out = [];
    while (out.length < 3) { const s = rng.pick(c); if (!out.includes(s)) out.push(s); }
    return out;
  }

  async function writeStarters(d, patcher, starters, log) {
    const rom = d.rom;
    // Script: species in three places per starter, plus the Purrloin step.
    const scripts = parseNarc(d.scriptsRaw).map((f) => f);
    let s = scripts[STARTER_SCRIPT].slice();
    starters.forEach((sp, i) => STARTER_OFFSETS[i].forEach((o) => w16(s, o, sp.id)));
    const magic = BB2.indexOf(s, PURRLOIN_MAGIC);
    if (magic > 0) {
      const grown = new Uint8Array(s.length + PURRLOIN_SCRIPT.length);
      grown.set(s); grown.set(PURRLOIN_SCRIPT, s.length);
      grown[magic] = 0x1e; grown[magic + 1] = 0x00;  // jump to the new code at the end of the file
      BB2.w32(grown, magic + 2, s.length - (magic + 6));
      s = grown;
    }
    scripts[STARTER_SCRIPT] = s;
    patcher.setFile(P.scripts, BB2.buildNarc(d.scriptsRaw, scripts));

    // Pictures on the choice screen: uncompressed front sprite, and two palettes per starter
    // (normal, and a darkened copy at about 12% brightness). The hack's palette files hold 256 colours;
    // only the first 16 belong to the Pokémon, so those are replaced and the rest kept.
    const gfxRaw = await rom.file(P.starterGfx), gfx = parseNarc(gfxRaw).map((f) => f);
    for (let i = 0; i < 3; i++) {
      const id = starters[i].id, block = id < 650 ? id : id + 41, base = 20 * block + (block >= 751 ? 45 : 0);
      const spritePal = await BB2.narcMember(rom, P.sprites, base + 18);
      const normal = gfx[i * 2].slice(), dark = gfx[i * 2 + 1].slice();
      for (let c = 1; c < 16; c++) {
        const v = u16(spritePal, 0x28 + c * 2), dim = (x) => Math.round(x * 0.12);
        w16(normal, 0x28 + c * 2, v);
        w16(dark, 0x28 + c * 2, dim(v & 31) | (dim((v >> 5) & 31) << 5) | (dim((v >> 10) & 31) << 10));
      }
      gfx[i * 2] = normal; gfx[i * 2 + 1] = dark;
      const sprite = BB2.assemble96(await BB2.narcMember(rom, P.sprites, base)).px;
      gfx[12 + i] = writeSprite96(gfx[12 + i], enlargeCentered(sprite));
    }
    patcher.setFile(P.starterGfx, BB2.buildNarc(gfxRaw, gfx));

    // Cries on the choice screen.
    try {
      const ovl = (await rom.overlay(STARTER_CRY_OVERLAY)).slice(), at = BB2.indexOf(ovl, STARTER_CRY_PREFIX);
      if (at >= 0) { starters.forEach((sp, i) => w16(ovl, at + 8 + i * 2, sp.id)); patcher.setOverlay(STARTER_CRY_OVERLAY, ovl); }
    } catch (e) { log.push("(Starter cries left unchanged: " + e.message + ")"); }

    // "The Grass-type Pokémon" lines on the choice screen.
    const storyRaw = await rom.file(P.story), story = parseNarc(storyRaw).map((f) => f);
    const lines = BB2.readTextRaw(story[STARTER_TEXT_FILE]);
    starters.forEach((sp, i) => {
      const line = lines[STARTER_TEXT_LINES[i]], br = line.indexOf(0xfffe);
      if (line[0] !== 0xf000 || br < 0) return;
      const label = "The " + TYPES[sp.types[0]] + "-type Pokémon";
      lines[STARTER_TEXT_LINES[i]] = [...line.slice(0, 3), ...BB2.encodeChars(label), ...line.slice(br)];
    });
    story[STARTER_TEXT_FILE] = BB2.buildText(story[STARTER_TEXT_FILE], lines);
    patcher.setFile(P.story, BB2.buildNarc(storyRaw, story));

    log.push("== Starters ==", "");
    ["Snivy", "Tepig", "Oshawott"].forEach((old, i) => log.push(old + " -> " + starters[i].name));
    log.push("");
  }

  /** The hack's starter pictures are the battle sprite at 2x, centred in the 96x96 frame. */
  function enlargeCentered(px) {
    let x0 = 96, y0 = 96, x1 = -1, y1 = -1;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) if (px[y * 96 + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 < 0) return px;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, k = 2 * w <= 96 && 2 * h <= 96 ? 2 : 1;
    const ox = Math.floor((96 - k * w) / 2), oy = Math.floor((96 - k * h) / 2), out = new Uint8Array(96 * 96);
    for (let y = 0; y < k * h; y++) for (let x = 0; x < k * w; x++) out[(oy + y) * 96 + ox + x] = px[(y0 + Math.floor(y / k)) * 96 + x0 + Math.floor(x / k)];
    return out;
  }

  /** Put 96x96 pixels back into an uncompressed 4bpp sprite file (same tile order assemble96 reads). */
  function writeSprite96(file, px) {
    const out = file.slice();
    let c = u16(out, 0x0c);
    while (BB2.ascii(out, c, 4) !== "RAHC") c += BB2.u32(out, c + 4);
    const data = c + 0x20;
    let t = 0;
    for (const [bx, by, bw, bh] of [[0, 0, 8, 8], [64, 0, 4, 8], [0, 64, 8, 4], [64, 64, 4, 4]])
      for (let ty = 0; ty < bh; ty++)
        for (let tx = 0; tx < bw; tx++, t++)
          for (let y = 0; y < 8; y++)
            for (let x = 0; x < 8; x += 2) {
              const p = (by + ty * 8 + y) * 96 + bx + tx * 8 + x;
              out[data + t * 32 + y * 4 + x / 2] = (px[p] & 15) | ((px[p + 1] & 15) << 4);
            }
    return out;
  }

  /* ---------- abilities ---------- */
  function randomizeAbilities(d, rng, o, log) {
    const names = d.abilityNames, idOf = (n) => names.indexOf(n);
    const formIds = new Set(FORM_ABILITIES.map(idOf).filter((i) => i > 0));
    const banned = new Set(formIds);
    if (o.banWonderGuard) banned.add(idOf("Wonder Guard"));
    if (o.banTrapping) TRAPPING.forEach((n) => banned.add(idOf(n)));
    if (o.banNegative) NEGATIVE.forEach((n) => banned.add(idOf(n)));
    // Species, plus alternate-form entries (the original game's at 685-709, the hack's from 1222).
    const speciesIds = new Set(d.species.map((s) => s.id)), entries = [];
    for (let i = 1; i < d.personal.length; i++) {
      const raw = d.personal[i];
      if (raw.length < 0x3c || !baseStats(raw)) continue;
      if (speciesIds.has(i) || (i >= 685 && i < 710) || i >= 1222) entries.push(i);
    }
    let pool;
    if (o.naturalOnly) {
      const seen = new Set();
      for (const i of entries) for (const a of getAbilities(d.personal[i])) if (a) seen.add(a);
      pool = [...seen];
    } else pool = names.map((n, i) => i).filter((i) => i > 0 && names[i] && !/^-+$/.test(names[i].trim()) && !names[i].startsWith("#"));
    pool = pool.filter((a) => a < 512 && !banned.has(a));
    const lowPool = pool.filter((a) => a < 256);

    const pre = preEvoMap(d), rootOf = (sp) => { let r = sp, n = 0; while (pre.has(r) && n++ < 10) r = pre.get(r); return r; };
    const chosen = new Map();  // root -> [a1, a2, a3]
    const fresh = (high) => {
      const p = high ? pool : lowPool, a = [];
      while (a.length < 3) { const x = rng.pick(p); if (!a.includes(x)) a.push(x); }
      return a;
    };
    log.push("== Abilities ==", "");
    for (const i of entries) {
      const raw = d.personal[i], old = getAbilities(raw), high = canTakeHigh(raw);
      if (old.some((a) => formIds.has(a))) continue;  // keep form-changing abilities with their species
      let pick;
      if (o.followEvolutions && i < 1222) {
        const r = rootOf(i);
        if (!chosen.has(r)) chosen.set(r, fresh(true));
        pick = chosen.get(r);
        if (!high && pick.some((a) => a > 255)) pick = fresh(false);
      } else pick = fresh(high);
      const next = [old[0] ? pick[0] : 0, old[1] ? (old[1] === old[0] ? pick[0] : pick[1]) : 0, old[2] ? pick[2] : 0];
      setAbilities(raw, next);
      const label = speciesIds.has(i) ? d.speciesNames[i] : "Form entry " + i;
      log.push(label + ": " + [...new Set(next.filter(Boolean))].map((a) => names[a]).join(" / "));
    }
    log.push("");
  }

  /** Apply the chosen options. Returns { blob, log }. */
  async function randomize(d, o, progress = () => {}) {
    const rng = makeRng(o.seed), log = [];
    log.push("Boundless Black 2 Randomizer log", "Seed: " + o.seed, "Options: " + JSON.stringify(o), "");
    const patcher = new BB2.RomPatcher(d.rom);
    // Work on copies so the page can randomize again with other options.
    const work = { ...d, personal: d.personal.map((r) => r.slice()), wild: d.wild.map((r) => r.slice()) };
    if (o.starterMode !== "off") {
      if (!d.startersOk) throw new Error("This ROM's starter script isn't where the randomizer expects it, so starters can't be changed.");
      progress(0.1, "Starters…");
      await writeStarters(work, patcher, chooseStarters(work, rng, o), log);
    }
    if (o.wildMode !== "off") {
      progress(0.4, "Wild Pokémon…");
      randomizeWild(work, rng, o, log);
      patcher.setFile(P.wild, BB2.buildNarc(d.wildRaw, work.wild));
    }
    if (o.abilityMode !== "off") {
      progress(0.6, "Abilities…");
      randomizeAbilities(work, rng, o, log);
      patcher.setFile(P.personal, BB2.buildNarc(d.personalRaw, work.personal));
    }
    progress(0.8, "Building the ROM…");
    const blob = await patcher.build();
    progress(1, "Done");
    return { blob, log: log.join("\n") };
  }

  BB2.Randomizer = { load, randomize, speciesPool, TYPES };
})();
