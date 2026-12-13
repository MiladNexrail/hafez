/* Hafez reader: list of ghazals, verse-synced recitation, verse-by-verse sharh. */
(function () {
  "use strict";

  const GHAZALS = window.GHAZALS || [];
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

  /* ---------- settings ---------- */
  const settings = Object.assign(
    { size: 1.1, harakat: true, follow: true, reciter: {} },
    JSON.parse(localStorage.getItem("hafez.settings") || "{}")
  );
  const saveSettings = () => localStorage.setItem("hafez.settings", JSON.stringify(settings));
  const applySize = () => document.documentElement.style.setProperty("--verse-size", settings.size + "rem");
  applySize();

  /* ---------- state ---------- */
  let g = null;          // current ghazal
  let rec = null;        // current recitation
  let activeMesra = -1;
  let seeking = false;

  /* ---------- routing ---------- */
  function route() {
    const m = location.hash.match(/^#\/g\/(\d+)/);
    const target = m && GHAZALS.find((x) => x.num === Number(m[1]));
    if (target) showGhazal(target);
    else showHome();
  }
  window.addEventListener("hashchange", route);

  /* ---------- home ---------- */
  function showHome() {
    stopAudio();
    g = null;
    player.hidden = true;
    document.title = "دیوان حافظ";
    view.innerHTML = `
      <section class="hero">
        ${ornament()}
        <h1>دیوان حافظ</h1>
        <p>غزل‌ها با خوانش و شرح بیت به بیت</p>
      </section>
      <ul class="list">
        ${GHAZALS.map((x) => `
          <li><a href="#/g/${x.num}">
            <span class="num">غزل ${x.numFa}</span>
            <span class="first">${esc(plain(x.beyts[0].m1))}</span>
            <span class="meta">${fa(x.beyts.length)} بیت · ${fa(x.recitations.length)} خوانش</span>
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

  /* ---------- ghazal ---------- */
  function showGhazal(target) {
    if (g !== target) stopAudio();
    g = target;
    document.title = `غزل ${g.numFa} · حافظ`;
    const t = (s) => esc(settings.harakat ? s : plain(s));

    view.innerHTML = `
      <div class="topbar">
        <a class="back" href="#/">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
          غزل‌ها
        </a>
        <div class="tools">
          <button class="chip" data-act="smaller" aria-label="کوچک‌تر">آ−</button>
          <button class="chip" data-act="bigger" aria-label="بزرگ‌تر">آ+</button>
          <button class="chip" data-act="harakat" aria-pressed="${settings.harakat}">اِعراب</button>
          <button class="chip" data-act="follow" aria-pressed="${settings.follow}">دنبال کردن</button>
        </div>
      </div>
      <header class="g-head">
        <div class="num">غزل شمارهٔ ${g.numFa}</div>
        <h2>${esc(g.name)}</h2>
        <p class="intro">${esc(g.intro)}</p>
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
              <h4>واژه‌ها</h4>
              <ul class="words">${b.words.map(([w, m]) => `<li><b>${esc(w)}</b>${esc(m)}</li>`).join("")}</ul>
              <h4>معنی بیت</h4>
              <p>${esc(b.meaning)}</p>
              ${b.note ? `<h4>نکته</h4><p>${esc(b.note)}</p>` : ""}
              <button class="play-here" data-play="${i}">
                <svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg> خوانش از این بیت
              </button>
            </div>
          </article>`).join("")}
      </section>
      <p class="source">متن و خوانش از <a href="${g.ganjoorUrl}" target="_blank" rel="noopener">گنجور</a>.
        شرح‌ها پیش‌نویس هوش مصنوعی‌اند و هنوز بازبینی نشده‌اند.</p>`;

    setupPlayer();
    window.scrollTo(0, 0);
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
    showGhazal(g); // same ghazal: audio keeps playing
    open.forEach((i) => {
      const el = view.querySelector(`.beyt[data-i="${i}"]`);
      if (el) { el.classList.add("open"); el.querySelector(".beyt-main").setAttribute("aria-expanded", "true"); }
    });
    window.scrollTo(0, y);
    activeMesra = -1;
    highlight(currentMesra());
  }

  /* ---------- player ---------- */
  function setupPlayer() {
    player.hidden = false;
    reciterSel.innerHTML = g.recitations
      .map((r, i) => `<option value="${i}">خوانش: ${esc(r.artist)}</option>`).join("");
    const saved = settings.reciter[g.num] || 0;
    reciterSel.value = String(Math.min(saved, g.recitations.length - 1));
    if (!rec || !g.recitations.includes(rec)) selectRecitation(Number(reciterSel.value), false);
    updatePlayState();
  }

  function selectRecitation(i, autoplay) {
    const wasAt = currentMesra();
    rec = g.recitations[i];
    settings.reciter[g.num] = i; saveSettings();
    audio.src = rec.src;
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
    if (audio.paused) play(); else audio.pause();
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

  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return fa(Math.floor(s / 60)) + ":" + fa(String(s % 60).padStart(2, "0")); };

  audio.addEventListener("timeupdate", () => {
    if (!rec) return;
    highlight(currentMesra());
    if (!seeking && audio.duration) seek.value = Math.round((audio.currentTime / audio.duration) * 1000);
    timeEl.textContent = fmt(audio.currentTime) + " / " + fmt(audio.duration);
  });
  audio.addEventListener("playing", () => { player.classList.remove("loading"); updatePlayState(); });
  audio.addEventListener("pause", updatePlayState);
  audio.addEventListener("waiting", () => player.classList.add("loading"));
  audio.addEventListener("ended", () => { highlight(-1); updatePlayState(); });
  audio.addEventListener("error", () => { if (audio.getAttribute("src")) { player.classList.remove("loading"); toast("بارگیری خوانش ممکن نشد"); } });

  seek.addEventListener("input", () => { seeking = true; });
  seek.addEventListener("change", () => {
    seeking = false;
    if (audio.duration) audio.currentTime = (seek.value / 1000) * audio.duration;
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
      title: `غزل ${g.numFa}: ${g.name}`,
      artist: rec.artist,
      album: "دیوان حافظ",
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
