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
  const pieceCache = new Map();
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
    if (g !== piece) stopAudio();
    coll = c;
    g = piece;
    renderPiece();
    setupPlayer();
    window.scrollTo(0, 0);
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
              ${g.recitations.length ? `<button class="play-here" data-play="${i}">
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
    if (main) {
      const art = main.parentElement;
      const open = art.classList.toggle("open");
      main.setAttribute("aria-expanded", open);
      return;
    }

    const act = e.target.closest("[data-act]");
    if (!act) return;
    switch (act.dataset.act) {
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
    stopAudio();
    g = null;
    player.hidden = true;
  }

  function setupPlayer() {
    if (!g.recitations.length) { player.hidden = true; return; }
    player.hidden = false;
    reciterSel.innerHTML = g.recitations
      .map((r, i) => `<option value="${i}">خوانش: ${esc(r.artist)}</option>`).join("");
    const key = coll.id + "/" + g.id;
    const saved = settings.reciter[key] ?? settings.reciter[g.num] ?? 0;
    reciterSel.value = String(Math.min(saved, g.recitations.length - 1));
    if (!rec || !g.recitations.includes(rec)) selectRecitation(Number(reciterSel.value), false);
    updatePlayState();
  }

  function selectRecitation(i, autoplay) {
    const wasAt = currentMesra();
    rec = g.recitations[i];
    settings.reciter[coll.id + "/" + g.id] = i; saveSettings();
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

  reciterSel.addEventListener("change", () => selectRecitation(Number(reciterSel.value), !audio.paused));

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
  function highlight(m) {
    if (m === activeMesra) return;
    const prevBeyt = Math.floor(activeMesra / 2);
    activeMesra = m;
    clearHighlight();
    if (m < 0) return;
    const el = view.querySelector(`.mesra[data-m="${m}"]`);
    if (!el) return;
    el.classList.add("on");
    const art = el.closest(".beyt");
    art.classList.add("active");
    if (settings.follow && Math.floor(m / 2) !== prevBeyt && !audio.paused) {
      art.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  const endSec = () => (rec && rec.stopMs ? rec.stopMs / 1000 : audio.duration);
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
