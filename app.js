/* Persian poetry reader: collections → searchable list → piece with synced recitation and verse-by-verse sharh. */
(function () {
  "use strict";

  const LIBRARY = window.LIBRARY || [];
  const view = document.getElementById("view");
  const audio = document.getElementById("audio");
  const player = document.getElementById("player");
  const seek = document.getElementById("seek");
  const timeEl = document.getElementById("time");
  const reciterSel = document.getElementById("reciter");
  const btnPlay = document.getElementById("btn-play");

  const FA = "۰۱۲۳۴۵۶۷۸۹";
  const fa = (n) => String(n).replace(/\d/g, (d) => FA[d]);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // Remove Arabic diacritics (harakat) but keep letters and ZWNJ
  const plain = (s) => s.replace(/[ً-ٰٟۡ]/g, "");
  // For search: no diacritics, unify Arabic/Persian letter forms and digits, no ZWNJ
  const norm = (s) => plain(String(s))
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه")
    .replace(/[‌‏]/g, " ").replace(/[۰-۹]/g, (d) => FA.indexOf(d))
    .replace(/\s+/g, " ").trim();
  const chevron = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`;

  /* ---------- settings ---------- */
  const settings = Object.assign(
    { size: 1.1, harakat: true, follow: true, reciter: {} },
    JSON.parse(localStorage.getItem("hafez.settings") || "{}")
  );
  const saveSettings = () => localStorage.setItem("hafez.settings", JSON.stringify(settings));
  const applySize = () => document.documentElement.style.setProperty("--verse-size", settings.size + "rem");
  applySize();

  /* ---------- state ---------- */
  let coll = null;       // current collection
  let g = null;          // current piece
  let rec = null;        // current recitation
  let activeMesra = -1;
  let seeking = false;
  let mine = null;       // the user's own recording of the current piece, kept on this device (not shared yet)
  let shared = [];       // voices friends (and you) shared for the current piece
  const recs = () => (g ? [...(mine ? [mine] : []), ...shared, ...g.recitations] : []);

  /* ---------- shared voices (small Cloudflare worker, see worker/) ---------- */
  const VOICE_API = window.VOICE_API || "";
  const randomToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const myToken = localStorage.getItem("hafez.voiceToken") || randomToken();
  localStorage.setItem("hafez.voiceToken", myToken);
  let myOwner = "";
  if (crypto.subtle) {
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(myToken)).then((d) => {
      myOwner = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
    });
  }
  const myShared = () => shared.find((x) => x.owner === myOwner);
  const pieceCache = new Map();

  /* ---------- own-voice storage (IndexedDB, stays on this device) ---------- */
  const voiceDB = (() => {
    let dbp;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open("ganjineh-voice", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("recs");
      r.onsuccess = () => res(r.result);
      r.onerror = () => { dbp = null; rej(r.error); };
    }));
    const run = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction("recs", mode);
      const req = fn(t.objectStore("recs"));
      t.oncomplete = () => res(req.result);
      t.onerror = t.onabort = () => rej(t.error);
    }));
    return {
      get: (k) => run("readonly", (s) => s.get(k)),
      put: (k, v) => run("readwrite", (s) => s.put(v, k)),
      del: (k) => run("readwrite", (s) => s.delete(k)),
    };
  })();
  const pieceKey = () => coll.id + "/" + g.id;

  async function loadMine() {
    if (mine) { URL.revokeObjectURL(mine.src); mine = null; }
    let d = null;
    try { d = await voiceDB.get(pieceKey()); } catch (_) { /* storage unavailable */ }
    if (!d) return;
    const blob = new Blob([d.buf], { type: d.mime });
    mine = { artist: "صدای من", src: URL.createObjectURL(blob), sync: d.sync, durMs: d.durMs, date: d.date, mime: d.mime, mine: true };
  }
  const listQuery = {};  // remembered search per collection

  /* ---------- routing ---------- */
  async function route() {
    const h = location.hash;
    const old = h.match(/^#\/g\/(\d+)/); // links from the first version
    if (old) { location.replace(`#/c/hafez/${old[1]}`); return; }

    const m = h.match(/^#\/c\/([\w-]+)(?:\/([\w-]+))?/);
    const c = m && LIBRARY.find((x) => x.id === m[1]);
    if (!c) return showHome();
    if (!m[2]) return showList(c);
    const item = c.items.find((x) => x.id === m[2]);
    if (!item) return showList(c);
    await showPiece(c, item);
  }
  window.addEventListener("hashchange", route);

  /* ---------- home ---------- */
  function showHome() {
    leavePiece();
    coll = null;
    document.title = "گنجینهٔ سخن";
    view.innerHTML = `
      <section class="hero">
        ${ornament()}
        <h1>گنجینهٔ سخن</h1>
        <p>شعر فارسی با خوانش و شرح</p>
      </section>
      <ul class="list colls">
        ${LIBRARY.map((c) => `
          <li><a href="#/c/${c.id}">
            <span class="first">${esc(c.title)}</span>
            <span class="meta">${esc(c.subtitle)} · ${fa(c.items.length)} ${esc(c.itemLabel)}</span>
          </a></li>`).join("")}
      </ul>
      <p class="foot">متن و خوانش‌ها از <a href="https://ganjoor.net" target="_blank" rel="noopener">گنجور</a> · شرح‌ها پیش‌نویس‌اند</p>`;
    window.scrollTo(0, 0);
  }

  function ornament() {
    // eight-pointed star (shamseh-like) ornament
    return `<svg class="ornament" viewBox="0 0 100 100" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="3">
        <rect x="22" y="22" width="56" height="56" />
        <rect x="22" y="22" width="56" height="56" transform="rotate(45 50 50)" />
        <circle cx="50" cy="50" r="12" />
      </g></svg>`;
  }

  /* ---------- collection list ---------- */
  function itemRow(c, x) {
    return `<li><a href="#/c/${c.id}/${x.id}">
      <span class="num">${esc(c.itemLabel)} ${x.numFa}${x.sharh ? "" : ` <span class="soon">· بدون شرح</span>`}</span>
      <span class="first">${esc(c.listBy === "name" ? x.name : x.first)}</span>
      ${c.listBy === "name" ? `<span class="meta line">${esc(x.first)}</span>` : ""}
      <span class="meta">${fa(x.beyts)} بیت${x.recs ? ` · ${fa(x.recs)} خوانش` : ""}</span>
    </a></li>`;
  }

  function showList(c) {
    leavePiece();
    const sameColl = coll === c;
    coll = c;
    document.title = c.title;
    const featured = c.featured.map((id) => c.items.find((x) => x.id === id)).filter(Boolean);
    view.innerHTML = `
      <div class="topbar"><a class="back" href="#/">${chevron} خانه</a></div>
      <header class="g-head">
        <h2>${esc(c.title)}</h2>
        <p class="sub">${esc(c.subtitle)}</p>
      </header>
      <input id="q" class="search" type="search" inputmode="search" autocomplete="off"
        placeholder="جست‌وجو: شماره یا واژه‌ای از ${esc(c.itemLabel)}" value="${esc(listQuery[c.id] || "")}">
      ${featured.length ? `<h3 class="sec" data-featured>برگزیده</h3><ul class="list" data-featured>${featured.map((x) => itemRow(c, x)).join("")}</ul>` : ""}
      <h3 class="sec" id="all-title">همهٔ ${esc(c.itemLabel)}‌ها</h3>
      <ul class="list" id="all"></ul>`;
    const q = view.querySelector("#q");
    const render = () => {
      listQuery[c.id] = q.value;
      const term = norm(q.value);
      const list = term
        ? c.items.filter((x) => x.id === term || norm(x.first + " " + x.name).includes(term))
        : c.items;
      view.querySelectorAll("[data-featured]").forEach((el) => (el.hidden = !!term));
      view.querySelector("#all-title").textContent = term ? `${fa(list.length)} نتیجه` : `همهٔ ${c.itemLabel}‌ها`;
      view.querySelector("#all").innerHTML = list.map((x) => itemRow(c, x)).join("");
    };
    q.addEventListener("input", render);
    render();
    if (!sameColl) window.scrollTo(0, 0);
  }

  /* ---------- piece ---------- */
  async function loadPiece(c, id) {
    const key = c.id + "/" + id;
    if (!pieceCache.has(key)) {
      const res = await fetch(`data/${c.id}/${id}.json`);
      if (!res.ok) throw new Error(res.status);
      pieceCache.set(key, await res.json());
    }
    return pieceCache.get(key);
  }

  async function showPiece(c, item) {
    let piece;
    try { piece = await loadPiece(c, item.id); }
    catch (_) { toast("بارگیری ممکن نشد؛ اتصال اینترنت را بررسی کنید"); return; }
    if (g !== piece) { cancelRecording(); stopAudio(); }
    coll = c;
    g = piece;
    await loadMine();
    renderPiece();
    setupPlayer();
    window.scrollTo(0, 0);
    loadShared(piece);
  }

  async function loadShared(piece) {
    if (!VOICE_API) return;
    let list;
    try {
      const res = await fetch(`${VOICE_API}/list?piece=${encodeURIComponent(coll.id + "/" + piece.id)}`, { cache: "no-store" });
      if (!res.ok) return;
      list = await res.json();
    } catch (_) { return; }
    if (g !== piece) return;
    const key = coll.id + "/" + piece.id;
    shared = list.sort((a, b) => a.date - b.date).map((x) => {
      // keep the same object for an unchanged voice so playback is not interrupted
      const old = shared.find((o) => o.owner === x.owner && o.date === x.date);
      return old || {
        artist: "صدای " + x.name + (x.owner === myOwner ? " (شما)" : ""), name: x.name, owner: x.owner,
        src: `${VOICE_API}/audio?piece=${encodeURIComponent(key)}&owner=${x.owner}&v=${x.date}`,
        sync: x.sync, durMs: x.durMs, date: x.date, remote: true,
      };
    });
    refreshVoiceUI();
  }

  function refreshVoiceUI() {
    const el = view.querySelector(".myvoice");
    if (el) el.outerHTML = voiceBlock();
    setupPlayer();
  }

  function renderPiece() {
    const c = coll;
    const label = c.itemLabel;
    document.title = `${label} ${g.numFa} · ${c.title}`;
    const t = (s) => esc(settings.harakat ? s : plain(s));
    const idx = c.items.findIndex((x) => x.id === g.id);
    const prev = c.items[idx - 1], next = c.items[idx + 1];

    view.innerHTML = `
      <div class="topbar">
        <a class="back" href="#/c/${c.id}">${chevron} ${esc(label)}‌ها</a>
        <div class="tools">
          <button class="chip" data-act="smaller" aria-label="کوچک‌تر">آ−</button>
          <button class="chip" data-act="bigger" aria-label="بزرگ‌تر">آ+</button>
          <button class="chip" data-act="harakat" aria-pressed="${settings.harakat}">اِعراب</button>
          <button class="chip" data-act="follow" aria-pressed="${settings.follow}">دنبال کردن</button>
        </div>
      </div>
      <header class="g-head">
        <div class="num">${esc(label)} شمارهٔ ${g.numFa}</div>
        <h2>${esc(g.name)}</h2>
        ${g.intro ? `<p class="intro">${esc(g.intro)}</p>` : ""}
        ${g.hasSharh ? `<p class="hint">برای دیدن شرح، روی هر بیت بزنید.</p>` : `<p class="hint">شرح این ${esc(label)} هنوز آماده نشده است.</p>`}
        ${voiceBlock()}
      </header>
      <section class="beyts">
        ${g.beyts.map((b, i) => `
          <article class="beyt" data-i="${i}">
            <button class="beyt-main" aria-expanded="false">
              <span class="bnum">${fa(i + 1)}</span>
              <span class="verse">
                <span class="mesra m1" data-m="${2 * i}">${t(b.m1)}</span>
                <span class="mesra m2" data-m="${2 * i + 1}">${t(b.m2)}</span>
              </span>
            </button>
            <div class="sharh">
              ${b.meaning ? `
                ${b.words && b.words.length ? `<h4>واژه‌ها</h4>
                <ul class="words">${b.words.map(([w, m]) => `<li><b>${esc(w)}</b>${esc(m)}</li>`).join("")}</ul>` : ""}
                <h4>معنی بیت</h4>
                <p>${esc(b.meaning)}</p>
                ${b.note ? `<h4>نکته</h4><p>${esc(b.note)}</p>` : ""}` : `<p class="muted">شرح این بیت به‌زودی.</p>`}
              ${recs().length ? `<button class="play-here" data-play="${i}">
                <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg> خوانش از این بیت
              </button>` : ""}
            </div>
          </article>`).join("")}
      </section>
      <nav class="pager">
        ${prev ? `<a href="#/c/${c.id}/${prev.id}">${chevron}<span>${esc(label)} ${prev.numFa}</span></a>` : "<span></span>"}
        ${next ? `<a class="next" href="#/c/${c.id}/${next.id}"><span>${esc(label)} ${next.numFa}</span>${chevron}</a>` : "<span></span>"}
      </nav>
      <p class="source">متن و خوانش از <a href="${g.source}" target="_blank" rel="noopener">گنجور</a>.
        شرح‌ها پیش‌نویس هوش مصنوعی‌اند و هنوز بازبینی نشده‌اند.</p>`;
  }

  view.addEventListener("click", (e) => {
    const playBtn = e.target.closest("[data-play]");
    if (playBtn) { playFromBeyt(Number(playBtn.dataset.play)); return; }

    const main = e.target.closest(".beyt-main");
    if (main && recorder) {
      // while recording, tapping a half-line says "I'm reading this one now"
      const ms = e.target.closest(".mesra");
      markMesra(ms ? Number(ms.dataset.m) : 2 * Number(main.parentElement.dataset.i));
      return;
    }
    if (main) {
      const art = main.parentElement;
      const open = art.classList.toggle("open");
      main.setAttribute("aria-expanded", open);
      return;
    }

    const act = e.target.closest("[data-act]");
    if (!act) return;
    switch (act.dataset.act) {
      case "rec": startRecording(); return;
      case "voice-del": deleteMine(); return;
      case "voice-share": shareMine(); return;
      case "smaller": settings.size = Math.max(0.9, +(settings.size - 0.1).toFixed(2)); applySize(); break;
      case "bigger": settings.size = Math.min(2.2, +(settings.size + 0.1).toFixed(2)); applySize(); break;
      case "harakat": settings.harakat = !settings.harakat; rerenderKeepingState(); break;
      case "follow": settings.follow = !settings.follow; act.setAttribute("aria-pressed", settings.follow); break;
    }
    saveSettings();
  });

  function rerenderKeepingState() {
    const open = [...view.querySelectorAll(".beyt.open")].map((el) => el.dataset.i);
    const y = window.scrollY;
    renderPiece(); // audio keeps playing
    open.forEach((i) => {
      const el = view.querySelector(`.beyt[data-i="${i}"]`);
      if (el) { el.classList.add("open"); el.querySelector(".beyt-main").setAttribute("aria-expanded", "true"); }
    });
    window.scrollTo(0, y);
    activeMesra = -1;
    highlight(currentMesra());
  }

  /* ---------- player ---------- */
  function leavePiece() {
    cancelRecording();
    stopAudio();
    g = null;
    if (mine) { URL.revokeObjectURL(mine.src); mine = null; }
    shared = [];
    player.hidden = true;
  }

  // option values: "me" = own unshared recording, "r:<owner>" = shared voice, otherwise the index in g.recitations
  const valOf = (r) => (r === mine ? "me" : r.remote ? "r:" + r.owner : String(g.recitations.indexOf(r)));
  const recByVal = (v) => recs().find((r) => valOf(r) === v);

  function setupPlayer() {
    if (recorder) return;
    if (!recs().length) { player.hidden = true; return; }
    player.hidden = false;
    const vals = recs().map(valOf);
    reciterSel.innerHTML = recs().map((r) =>
      `<option value="${esc(valOf(r))}">خوانش: ${esc(r === mine ? "صدای من (فقط این دستگاه)" : r.artist)}</option>`).join("");
    let saved = String(settings.reciter[pieceKey()] ?? settings.reciter[g.num] ?? "0");
    if (!vals.includes(saved)) saved = vals.includes("0") ? "0" : vals[0];
    if (!rec || !recs().includes(rec)) selectRecitation(saved, false);
    reciterSel.value = valOf(rec);
    updatePlayState();
  }

  function selectRecitation(v, autoplay) {
    const wasAt = currentMesra();
    rec = recByVal(v);
    settings.reciter[pieceKey()] = v; saveSettings();
    audio.src = rec.src;
    seek.value = 0;
    activeMesra = -1;
    clearHighlight();
    if (autoplay) {
      // continue from the same verse in the new voice
      const startMs = wasAt >= 0 ? mesraStart(wasAt - (wasAt % 2)) : 0;
      audio.addEventListener("loadedmetadata", () => { audio.currentTime = startMs / 1000; }, { once: true });
      play();
    }
    setMediaSession();
  }

  reciterSel.addEventListener("change", () => selectRecitation(reciterSel.value, !audio.paused));

  function play() {
    player.classList.add("loading");
    const p = audio.play();
    if (p) p.catch(() => {
      player.classList.remove("loading");
      toast("پخش ممکن نشد؛ اتصال اینترنت را بررسی کنید");
    });
  }
  function stopAudio() {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    rec = null;
    activeMesra = -1;
    updatePlayState();
  }

  btnPlay.addEventListener("click", () => {
    if (!rec) return;
    if (audio.paused) {
      if (rec.stopMs && audio.currentTime * 1000 >= rec.stopMs) audio.currentTime = 0;
      play();
    } else audio.pause();
  });
  document.getElementById("btn-next").addEventListener("click", () => jumpBeyt(+1));
  document.getElementById("btn-prev").addEventListener("click", () => jumpBeyt(-1));

  function mesraStart(m) {
    const s = rec && rec.sync.find((x) => x[0] === m);
    return s ? s[1] : 0;
  }
  function currentMesra() {
    if (!rec || !audio.src) return -1;
    const ms = audio.currentTime * 1000;
    let cur = -1;
    for (const [m, t] of rec.sync) { if (t <= ms + 80) cur = m; else break; }
    return cur;
  }
  function jumpBeyt(dir) {
    if (!rec) return;
    const cur = Math.max(0, currentMesra());
    const beyt = Math.floor(cur / 2);
    const target = Math.min(g.beyts.length - 1, Math.max(0, beyt + dir));
    playFromBeyt(target);
  }
  function playFromBeyt(i) {
    if (!rec) return;
    const go = () => { audio.currentTime = mesraStart(2 * i) / 1000; };
    if (audio.readyState >= 1) go();
    else audio.addEventListener("loadedmetadata", go, { once: true });
    if (audio.paused) play();
  }

  function clearHighlight() {
    view.querySelectorAll(".mesra.on").forEach((el) => el.classList.remove("on"));
    view.querySelectorAll(".beyt.active").forEach((el) => el.classList.remove("active"));
  }
  function highlight(m, force) {
    if (m === activeMesra && !force) return;
    const prevBeyt = Math.floor(activeMesra / 2);
    activeMesra = m;
    clearHighlight();
    if (m < 0) return;
    const el = view.querySelector(`.mesra[data-m="${m}"]`);
    if (!el) return;
    el.classList.add("on");
    const art = el.closest(".beyt");
    art.classList.add("active");
    if (force || (settings.follow && Math.floor(m / 2) !== prevBeyt && !audio.paused)) {
      art.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  // recorded webm files often report an infinite duration, so fall back to the length saved at recording time
  const endSec = () => (rec && rec.stopMs ? rec.stopMs / 1000
    : isFinite(audio.duration) ? audio.duration : rec && rec.durMs ? rec.durMs / 1000 : 0);
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return fa(Math.floor(s / 60)) + ":" + fa(String(s % 60).padStart(2, "0")); };

  audio.addEventListener("timeupdate", () => {
    if (!rec) return;
    if (rec.stopMs && audio.currentTime * 1000 >= rec.stopMs && !audio.paused) {
      audio.pause(); highlight(-1); // the tale ends here
    }
    highlight(currentMesra());
    const dur = endSec();
    if (!seeking && dur) seek.value = Math.min(1000, Math.round((audio.currentTime / dur) * 1000));
    timeEl.textContent = fmt(Math.min(audio.currentTime, dur || Infinity)) + " / " + fmt(dur);
  });
  audio.addEventListener("playing", () => { player.classList.remove("loading"); updatePlayState(); });
  audio.addEventListener("pause", updatePlayState);
  audio.addEventListener("waiting", () => player.classList.add("loading"));
  audio.addEventListener("ended", () => { highlight(-1); updatePlayState(); });
  audio.addEventListener("error", () => { if (audio.getAttribute("src")) { player.classList.remove("loading"); toast("بارگیری خوانش ممکن نشد"); } });

  seek.addEventListener("input", () => { seeking = true; });
  seek.addEventListener("change", () => {
    seeking = false;
    if (endSec()) audio.currentTime = (seek.value / 1000) * endSec();
  });

  function updatePlayState() {
    const playing = !audio.paused && !audio.ended;
    player.classList.toggle("playing", playing);
    btnPlay.setAttribute("aria-label", playing ? "توقف" : "پخش");
    if (!rec) { seek.value = 0; timeEl.textContent = "۰:۰۰"; }
  }

  /* lock-screen / control-centre controls on iPhone */
  function setMediaSession() {
    if (!("mediaSession" in navigator) || !g || !rec) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${coll.itemLabel} ${g.numFa}: ${g.name}`,
      artist: rec.artist,
      album: coll.title,
      artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }],
    });
    try {
      navigator.mediaSession.setActionHandler("nexttrack", () => jumpBeyt(+1));
      navigator.mediaSession.setActionHandler("previoustrack", () => jumpBeyt(-1));
    } catch (_) { /* not supported */ }
  }

  /* ---------- recording your own voice ---------- */
  const recbar = document.getElementById("recbar");
  const recTime = document.getElementById("rec-time");
  const recPos = document.getElementById("rec-pos");
  const recNext = document.getElementById("rec-next");
  const micSvg = `<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
  const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  let recorder = null;   // { mr, stream, chunks, t0, marks, cur, timer, wake, cancelled }

  function voiceBlock() {
    const others = shared.filter((x) => x.owner !== myOwner);
    const friends = others.length
      ? `<span class="friends">صدای دوستان: ${others.map((x) => esc(x.name)).join("، ")}؛ از فهرست خوانش‌ها بشنوید.</span>` : "";
    const redo = canRecord() ? `<button class="chip" data-act="rec">${micSvg} ضبط دوباره</button>` : "";
    let own;
    if (mine) {
      const ext = mine.mime.includes("mp4") ? "m4a" : mine.mime.includes("ogg") ? "ogg" : "webm";
      own = `<span>صدای شما فقط روی همین دستگاه است.</span>
        ${VOICE_API ? `<button class="chip strong" data-act="voice-share">اشتراک با همه</button>` : ""}
        ${redo}
        <a class="chip" href="${mine.src}" download="${esc(coll.id + "-" + g.id)}.${ext}">ذخیرهٔ فایل</a>
        <button class="chip danger" data-act="voice-del">حذف</button>`;
    } else if (myShared()) {
      own = `<span>صدای شما («${esc(myShared().name)}») برای همه پخش می‌شود.</span>
        ${redo}
        <button class="chip danger" data-act="voice-del">حذف</button>`;
    } else {
      own = canRecord() ? `<button class="chip" data-act="rec">${micSvg} خواندن با صدای خودم</button>` : "";
    }
    return `<div class="myvoice">${own}${friends}</div>`;
  }

  const totalMesras = () => g.beyts.length * 2;
  const recMs = () => (recorder ? performance.now() - recorder.t0 : 0);

  async function startRecording() {
    if (recorder || !g) return;
    if ((mine || myShared()) && !confirm("صدای قبلی شما برای این شعر پاک می‌شود و ضبط تازه جای آن را می‌گیرد. ادامه می‌دهید؟")) return;
    audio.pause();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (_) {
      toast("اجازهٔ دسترسی به میکروفون داده نشد");
      return;
    }
    const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]
      .find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder = { mr, stream, chunks: [], t0: performance.now(), marks: [], cur: -1, cancelled: false };
    mr.ondataavailable = (e) => { if (e.data && e.data.size) recorder && recorder.chunks.push(e.data); };
    mr.onstart = () => { if (recorder) recorder.t0 = performance.now(); };
    mr.onstop = onRecorderStop;
    mr.start(1000);

    stopAudio();
    player.hidden = true;
    recbar.hidden = false;
    document.body.classList.add("recording");
    recorder.timer = setInterval(() => { recTime.textContent = fmt(recMs() / 1000); }, 250);
    try { recorder.wake = await navigator.wakeLock.request("screen"); } catch (_) { /* optional */ }
    markMesra(0);
  }

  function markMesra(m) {
    if (!recorder) return;
    m = Math.max(0, Math.min(totalMesras() - 1, m));
    recorder.cur = m;
    recorder.marks.push([m, Math.round(recMs())]);
    highlight(m, true);
    recPos.textContent = `بیت ${fa(Math.floor(m / 2) + 1)} از ${fa(g.beyts.length)} · مصراع ${m % 2 ? "دوم" : "اول"}`;
    recNext.textContent = m >= totalMesras() - 1 ? "پایان و ذخیره" : "مصراع بعد";
  }

  recNext.addEventListener("click", () => {
    if (!recorder) return;
    if (recorder.cur >= totalMesras() - 1) finishRecording();
    else markMesra(recorder.cur + 1);
  });
  document.getElementById("rec-done").addEventListener("click", () => finishRecording());
  document.getElementById("rec-cancel").addEventListener("click", () => {
    if (recorder && recMs() > 5000 && !confirm("این ضبط دور ریخته شود؟")) return;
    cancelRecording();
    if (g) setupPlayer();
  });

  function endRecorderUI() {
    clearInterval(recorder.timer);
    if (recorder.wake) recorder.wake.release().catch(() => {});
    recbar.hidden = true;
    document.body.classList.remove("recording");
    highlight(-1);
  }

  function cancelRecording() {
    if (!recorder) return;
    recorder.cancelled = true;
    endRecorderUI();
    try { recorder.mr.stop(); } catch (_) { /* already stopped */ }
    recorder.stream.getTracks().forEach((t) => t.stop());
    recorder = null;
  }

  function finishRecording() {
    if (!recorder) return;
    recorder.durMs = Math.round(recMs());
    endRecorderUI();
    recorder.mr.stop(); // continues in onRecorderStop
  }

  async function onRecorderStop() {
    const r = recorder;
    if (!r || r.cancelled) return;
    recorder = null;
    r.stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(r.chunks, { type: r.mr.mimeType || (r.chunks[0] && r.chunks[0].type) || "audio/webm" });
    if (!blob.size || r.durMs < 1000) { toast("ضبطی انجام نشد"); setupPlayer(); return; }
    // keep the latest mark for each half-line, in time order
    const last = new Map();
    r.marks.forEach(([m, t]) => last.set(m, t));
    const sync = [...last].sort((a, b) => a[1] - b[1]);
    const data = { buf: await blob.arrayBuffer(), mime: blob.type, sync, durMs: r.durMs, date: Date.now() };
    try {
      await voiceDB.put(pieceKey(), data);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (_) {
      toast("ذخیرهٔ صدا ممکن نشد");
      setupPlayer();
      return;
    }
    stopAudio();
    await loadMine();
    settings.reciter[pieceKey()] = "me"; saveSettings();
    refreshVoiceUI();
    if (VOICE_API) await shareMine();   // share right away; if it fails it stays on this device
    else toast("صدای شما ذخیره شد؛ از دکمهٔ پخش بشنوید");
  }

  async function shareMine() {
    if (!mine || !VOICE_API) return;
    let name = localStorage.getItem("hafez.voiceName") || "";
    if (!name) {
      name = (prompt("نام شما، برای نمایش کنار صدایتان (همهٔ کاربران این صدا را می‌شنوند):") || "").trim();
      if (!name) { toast("صدا فقط روی همین دستگاه ماند"); return; }
      localStorage.setItem("hafez.voiceName", name);
    }
    const piece = g;
    toast("در حال اشتراک…");
    try {
      const d = await voiceDB.get(pieceKey());
      const meta = new TextEncoder().encode(JSON.stringify({ name, sync: d.sync, durMs: d.durMs }));
      const res = await fetch(`${VOICE_API}/voice?piece=${encodeURIComponent(pieceKey())}`, {
        method: "PUT",
        headers: { "Content-Type": d.mime || "audio/mp4", "X-Token": myToken, "X-Meta-Length": String(meta.byteLength) },
        body: new Blob([meta, d.buf]),
      });
      if (!res.ok) throw new Error(res.status);
      await voiceDB.del(pieceKey());
    } catch (_) {
      toast("اشتراک ممکن نشد؛ صدا روی همین دستگاه ماند");
      return;
    }
    if (g !== piece) return;
    if (rec === mine) stopAudio();
    await loadMine(); // now empty
    settings.reciter[pieceKey()] = "r:" + myOwner; saveSettings();
    await loadShared(piece);
    toast("صدای شما برای همه به اشتراک گذاشته شد");
  }

  async function deleteMine() {
    const remote = !mine && myShared();
    if ((!mine && !remote) || !confirm(remote
      ? "صدای شما برای این شعر از دسترس همه برداشته شود؟"
      : "صدای ضبط‌شدهٔ شما روی این دستگاه پاک شود؟")) return;
    try {
      if (remote) {
        const res = await fetch(`${VOICE_API}/voice?piece=${encodeURIComponent(pieceKey())}`, { method: "DELETE", headers: { "X-Token": myToken } });
        if (!res.ok && res.status !== 404) throw new Error(res.status);
      } else await voiceDB.del(pieceKey());
    } catch (_) { toast("حذف ممکن نشد"); return; }
    if (rec === mine || rec === remote) stopAudio();
    if (remote) shared = shared.filter((x) => x !== remote);
    else { URL.revokeObjectURL(mine.src); mine = null; }
    delete settings.reciter[pieceKey()]; saveSettings();
    refreshVoiceUI();
    toast("صدای شما حذف شد");
  }

  let toastTimer;
  function toast(msg) {
    let el = document.querySelector(".toast");
    if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 3500);
  }

  /* ---------- offline support ---------- */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  route();
})();
