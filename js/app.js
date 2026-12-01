"use strict";
/* Page wiring for the randomizer. */
(function () {
  const $ = (id) => document.getElementById(id);
  const R = BB2.Randomizer;
  let data = null, lastLog = null, busy = false;
  const CHECKS = ["similar", "followEvolutions", "naturalOnly", "banWonderGuard", "banTrapping", "banNegative", "noLegendaries", "noParadox"];
  const RADIOS = ["starterMode", "wildMode", "abilityMode"];

  const radio = (name) => document.querySelector(`input[name=${name}]:checked`).value;
  const setState = (el, text, cls = "") => { el.textContent = text; el.className = "state " + cls; };
  const setBar = (id, f) => { const b = $(id); b.hidden = f === null; if (f !== null) b.firstElementChild.style.width = Math.round(f * 100) + "%"; };
  const newSeed = () => { $("seed").value = Math.random().toString(36).slice(2, 10).toUpperCase(); };

  function saveOptions() {
    CHECKS.forEach((k) => BB2.store.set("rnd." + k, $(k).checked ? 1 : 0));
    RADIOS.forEach((k) => BB2.store.set("rnd." + k, radio(k)));
  }
  function loadOptions() {
    CHECKS.forEach((k) => { const v = BB2.store.get("rnd." + k, null); if (v !== null) $(k).checked = v === "1"; });
    RADIOS.forEach((k) => { const v = BB2.store.get("rnd." + k, null), el = v && document.querySelector(`input[name=${k}][value=${v}]`); if (el) el.checked = true; });
  }

  function speciesByName(text) {
    const t = text.trim().toLowerCase();
    return data.species.find((s) => s.name.toLowerCase() === t);
  }

  function options() {
    const o = { seed: $("seed").value.trim() || "BB2", starterMode: radio("starterMode"), wildMode: radio("wildMode"), abilityMode: radio("abilityMode") };
    CHECKS.forEach((k) => (o[k] = $(k).checked));
    if (o.starterMode === "custom") {
      o.customStarters = [0, 1, 2].map((i) => {
        const s = speciesByName($("cs" + i).value);
        if (!s) throw new Error("Pick a Pokémon from the list for starter " + (i + 1) + ".");
        return s.id;
      });
    }
    return o;
  }

  function refresh() {
    const ready = !!data && !busy;
    $("optCard").classList.toggle("disabled", !data);
    $("goCard").classList.toggle("disabled", !data);
    $("customStarters").hidden = radio("starterMode") !== "custom";
    const any = radio("starterMode") !== "off" || radio("wildMode") !== "off" || radio("abilityMode") !== "off";
    $("go").disabled = !ready || !any;
    document.querySelectorAll("input[name=starterMode]:not([value=off])").forEach((el) => (el.disabled = !!data && !data.startersOk));
  }

  async function openRom(file) {
    data = null; lastLog = null; $("logBtn").hidden = true; setState($("goState"), "");
    $("romCard").classList.remove("done");
    setState($("romState"), "Reading " + file.name + "…");
    refresh();
    try {
      data = await R.load(file, (f, t) => { setBar("romProgress", f); setState($("romState"), t); });
      $("speciesList").innerHTML = data.species.map((s) => `<option value="${BB2.esc(s.name)}">`).join("");
      let msg = "Loaded " + file.name + " (" + data.species.length + " Pokémon).";
      if (!data.startersOk) {
        msg += " Starters can't be changed on this ROM version.";
        document.querySelector("input[name=starterMode][value=off]").checked = true;
      }
      setState($("romState"), msg, "good");
      $("romCard").classList.add("done");
    } catch (e) {
      console.error(e);
      data = null;
      setState($("romState"), e.message, "bad");
    }
    setBar("romProgress", null);
    refresh();
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function go() {
    let o;
    try { o = options(); } catch (e) { setState($("goState"), e.message, "bad"); return; }
    busy = true; refresh(); saveOptions();
    setState($("goState"), "Randomizing…");
    try {
      const { blob, log } = await R.randomize(data, o, (f, t) => { setBar("goProgress", f); setState($("goState"), t); });
      lastLog = log;
      downloadBlob(blob, "Boundless Black 2 Randomized " + o.seed + ".nds");
      setState($("goState"), "Done. Your browser is saving \"Boundless Black 2 Randomized " + o.seed + ".nds\".", "good");
      $("logBtn").hidden = false;
      $("logBtn").onclick = () => downloadBlob(new Blob([lastLog], { type: "text/plain" }), "BB2 Randomizer log " + o.seed + ".txt");
    } catch (e) {
      console.error(e);
      setState($("goState"), "Couldn't randomize: " + e.message, "bad");
    }
    setBar("goProgress", null);
    busy = false; refresh();
  }

  function init() {
    loadOptions(); newSeed();
    $("romInput").onchange = (e) => { if (e.target.files[0]) openRom(e.target.files[0]); e.target.value = ""; };
    $("newSeed").onclick = newSeed;
    $("go").onclick = go;
    document.querySelectorAll("input").forEach((el) => el.addEventListener("change", refresh));
    document.addEventListener("dragover", (e) => e.preventDefault());
    document.addEventListener("drop", (e) => {
      e.preventDefault();
      const f = e.dataTransfer.files[0];
      if (f && /\.nds$/i.test(f.name)) openRom(f);
    });
    refresh();
  }

  BB2.app = { openRom, go, get data() { return data; } };
  init();
})();
