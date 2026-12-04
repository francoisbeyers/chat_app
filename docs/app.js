/* French 12-week sprint — a small offline-first trainer.
   No build step, no dependencies. State lives in localStorage. */
(function () {
  'use strict';
  const D = window.FR_DATA;
  const KEY = 'fr12.v1';
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- dates
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayNum = (s = dateStr()) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
  const today = () => dayNum();

  // ---------- state
  const defaults = () => ({
    v: 1,
    settings: { startDate: dateStr(), level: 'scratch', newPerDay: 8, rate: 0.9, voice: '', enVoice: '', accent: false, englishAudio: true, audioFirst: false, tutorDays: [2, 4], busy: false },
    srs: {}, pron: {}, newLog: {}, days: {}, debriefs: [], custom: [], checks: {}, runs: {},
  });
  let S;
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); S.settings = Object.assign(defaults().settings, S.settings); }
  catch (e) { S = defaults(); }
  const save = () => localStorage.setItem(KEY, JSON.stringify(S));
  const todayRec = () => (S.days[dateStr()] ||= { done: {}, reviews: 0 });

  const week = () => Math.max(1, Math.floor((today() - dayNum(S.settings.startDate)) / 7) + 1);
  const unlockedWeek = () => Math.min(week(), 12);
  const block = () => D.BLOCKS.find((b) => unlockedWeek() >= b.from && unlockedWeek() <= b.to) || D.BLOCKS[3];

  // ---------- cards
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  function allCards() {
    const base = D.CARDS.map(([week, tag, fr, en, ex, exEn]) => ({ id: slug(fr), week, tag, fr, en, ex, exEn }));
    return base.concat(S.custom.map((c) => Object.assign({ week: 1, tag: 'mine' }, c)));
  }
  const cardById = (id) => allCards().find((c) => c.id === id);
  // What is actually spoken: strip "(m / f)" style notes and ellipses.
  const speakable = (s) => s.replace(/\(.*?\)/g, '').replace(/«\s*…\s*»/g, '').replace(/…/g, '').replace(/\s\/\s/g, ', ').trim();

  // ---------- spaced repetition (simplified SM-2)
  function grade(key, g) { // g: 0 again, 1 hard, 2 good, 3 easy
    const c = S.srs[key];
    if (g === 0) { c.lapses++; c.reps = 0; c.ivl = 0; c.ease = Math.max(1.3, c.ease - 0.2); c.due = today(); }
    else {
      if (g === 1) { c.ivl = Math.max(1, Math.round(c.ivl * 1.2)); c.ease = Math.max(1.3, c.ease - 0.15); }
      else if (c.reps === 0) c.ivl = g === 3 ? 3 : 1;
      else if (c.reps === 1) c.ivl = g === 3 ? 6 : 3;
      else c.ivl = Math.round(c.ivl * c.ease * (g === 3 ? 1.3 : 1));
      if (g === 3) c.ease += 0.15;
      c.reps++; c.due = today() + c.ivl;
    }
    todayRec().reviews++;
    save();
  }
  function introduce(card) {
    const t = today();
    S.srs[card.id + '|r'] = { due: t, ivl: 0, ease: 2.5, reps: 0, lapses: 0 };
    S.srs[card.id + '|p'] = { due: t + 1, ivl: 0, ease: 2.5, reps: 0, lapses: 0 };
    S.newLog[t] = (S.newLog[t] || 0) + 1;
    save();
  }
  function stats() {
    const t = today(); let due = 0, learned = 0;
    for (const k in S.srs) { if (S.srs[k].due <= t) due++; if (k.endsWith('|r') && S.srs[k].reps > 0) learned++; }
    const fresh = allCards().filter((c) => c.week <= unlockedWeek() && !S.srs[c.id + '|r']);
    const newLeft = Math.max(0, Math.min(fresh.length, S.settings.newPerDay - (S.newLog[t] || 0)));
    return { due, learned, newLeft, fresh };
  }
  function buildQueue() {
    const t = today();
    const due = Object.keys(S.srs).filter((k) => S.srs[k].due <= t && cardById(k.split('|')[0]))
      .sort((a, b) => S.srs[a].due - S.srs[b].due);
    const { fresh, newLeft } = stats();
    // Interleave new cards so the session is not all new at the end.
    const q = due.slice();
    fresh.slice(0, newLeft).forEach((c, i) => q.splice(Math.min(q.length, (i + 1) * 3), 0, 'new:' + c.id));
    return q;
  }

  // ---------- speech
  // Camille (the tutor) uses a female French voice; role-play partners use a
  // different voice. English lines use an English voice unless the user asks
  // Camille to speak English in her own (French-accented) voice.
  const synth = window.speechSynthesis;
  let voices = [], enVoices = [];
  const FEMALE = /am[ée]lie|audrey|aur[ée]lie|marie|c[ée]line|virginie|denise|julie|hortense|[ée]lo[iï]se|vivienne|chantal|juliette|l[ée]a\b|sylvie|caroline|brigitte|coralie|charline|google fran[çc]ais|samantha|ava\b|zo[eé]|allison|nicky|stephanie|martha|jo[eë]lle|no[eë]lle|karen|serena|moira|tessa|kate|fiona|victoria|zira|aria|jenny|susan|libby|sonia|hazel|female|femme/i;
  const MALE = /thomas|nicolas|henri|paul|daniel|jacques|r[ée]my|claude|antoine|alain|guillaume|mathieu|fred|alex\b|david|mark|george|male\b|homme/i;
  function loadVoices() {
    const all = synth ? synth.getVoices() : [];
    voices = all.filter((v) => /^fr/i.test(v.lang));
    enVoices = all.filter((v) => /^en/i.test(v.lang));
  }
  if (synth) { loadVoices(); synth.onvoiceschanged = () => { loadVoices(); if (route() === 'more') render(); }; }
  // Quality matters more than gender: a downloaded Premium/Enhanced voice beats a
  // basic one. iPhone also lists joke and old "Eloquence" voices — never pick those.
  const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|pipe organ|fred|junior|kathy|ralph|eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley|eloquence/i;
  const quality = (v) => { const id = v.name + ' ' + v.voiceURI; return /premium/i.test(id) ? 3 : /enhanced|neural|natural/i.test(id) ? 2 : /google/i.test(id) ? 1 : 0; };
  const QLABEL = ['', ' · Google', ' · Enhanced', ' · Premium'];
  const rank = (v) => (NOVELTY.test(v.name + ' ' + v.voiceURI) ? -50 : 0) + quality(v) * 6 + (FEMALE.test(v.name) ? 4 : 0) - (MALE.test(v.name) ? 4 : 0) + (/fr-FR|en-GB|en-US/i.test(v.lang) ? 1 : 0) - (/^fr/i.test(v.lang) && !/fr-FR/i.test(v.lang) ? 20 : 0); // Camille is from France
  const sortVoices = (list) => list.filter((v) => !NOVELTY.test(v.name + ' ' + v.voiceURI)).sort((a, b) => rank(b) - rank(a));
  const voiceOpt = (v, cur) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === cur ? 'selected' : ''}>${esc(v.name.replace(/\s*\((premium|enhanced)\)/i, ''))} (${v.lang})${QLABEL[quality(v)]}</option>`;
  const best = (list) => list.slice().sort((a, b) => rank(b) - rank(a))[0] || null;
  function camilleVoice() { return voices.find((v) => v.voiceURI === S.settings.voice) || best(voices); }
  function englishVoice() { return enVoices.find((v) => v.voiceURI === S.settings.enVoice) || best(enVoices); }
  function pickVoice(alt) {
    const c = camilleVoice(); if (!alt) return c;
    // Partners: prefer a different (ideally male) French voice for contrast.
    return voices.filter((v) => v !== c).sort((a, b) => (MALE.test(b.name) - MALE.test(a.name)) || rank(b) - rank(a))[0] || c;
  }
  function utter(text, { alt = false, rate, lang = 'fr' } = {}) {
    const u = new SpeechSynthesisUtterance(lang === 'fr' ? speakable(text) : text);
    if (lang === 'en' && !S.settings.accent) { u.lang = 'en-GB'; const v = englishVoice(); if (v) { u.voice = v; u.lang = v.lang; } }
    else { u.lang = 'fr-FR'; const v = pickVoice(alt); if (v) u.voice = v; if (alt && (!v || v === camilleVoice())) u.pitch = 0.8; }
    u.rate = (rate || S.settings.rate) * (lang === 'en' ? 1.05 : 1);
    return u;
  }
  function speak(text, opts = {}) {
    if (!synth) { toast('Speech is not available in this browser'); opts.onend && opts.onend(); return; }
    synth.cancel();
    const u = utter(text, opts);
    if (opts.onend) { u.onend = opts.onend; u.onerror = opts.onend; }
    synth.speak(u);
  }
  // parts: [['en'|'fr'|'slow'|'partner', text], ...] spoken one after another.
  let seqId = 0;
  function speakSeq(parts, onend) {
    if (!synth) { onend && onend(); return; }
    synth.cancel(); const id = ++seqId; let i = 0;
    const next = () => {
      if (id !== seqId) return;
      while (i < parts.length && parts[i][0] === 'en' && S.settings.englishAudio === false) i++;
      if (i >= parts.length) { onend && onend(); return; }
      const [kind, text] = parts[i++];
      const u = utter(text, { lang: kind === 'en' ? 'en' : 'fr', alt: kind === 'partner', rate: kind === 'slow' ? S.settings.rate * 0.65 : undefined });
      u.onend = () => setTimeout(next, kind === 'en' ? 250 : 400); u.onerror = next;
      synth.speak(u);
    };
    next();
  }
  const stopSpeech = () => { seqId++; synth && synth.cancel(); };

  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  function listen(cb) {
    if (!Rec) { toast('Speech recognition is not supported here — record yourself and compare instead.'); return null; }
    const r = new Rec(); r.lang = 'fr-FR'; r.interimResults = false; r.maxAlternatives = 3;
    r.onresult = (e) => cb(Array.from(e.results[0]).map((a) => a.transcript));
    r.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Mic: ' + e.error); cb(e.error === 'no-speech' ? [''] : null); };
    r.onend = () => cb(undefined);
    try { r.start(); } catch (e) { cb(null); }
    return r;
  }
  const strip = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
  // Tokens keep the original spelling so Camille can say the missed words.
  const toks = (s) => s.replace(/\[.*?\]|\(.*?\)/g, ' ').split(/[\s\-]+/).map((o) => ({ o: o.replace(/[^\p{L}\p{N}'’]/gu, ''), n: strip(o) })).filter((t) => t.n);
  const norm = (s) => toks(s).map((t) => t.n);
  function compare(model, saids) {
    const m = toks(speakable(model.split(' / ')[0])); if (!m.length) return null;
    let best = null;
    for (const said of saids) {
      const pool = norm(said); const missing = [];
      let hit = 0; m.forEach((w) => { const i = pool.indexOf(w.n); if (i >= 0) { hit++; pool.splice(i, 1); } else missing.push(w.o); });
      const score = Math.round((100 * hit) / m.length);
      if (!best || score > best.score) best = { score, missing, said };
    }
    return best;
  }

  // ---------- Camille, the tutor
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // Bubble: Camille's lines, French in serif, English below. Tap 🔊 to replay.
  function bubble(parts, extra = '') {
    const shown = parts.filter(([k]) => k !== 'partner');
    return `<div class="tutor"><div class="avatar" aria-hidden="true">C</div><div class="say">
      ${shown.map(([k, t]) => k === 'en' ? `<div class="en">${esc(t)}</div>` : `<div class="fr">${esc(t)}</div>`).join('')}
      <button class="ico" data-act="replayTutor" data-parts="${esc(JSON.stringify(parts))}" aria-label="replay">🔊</button>${extra}</div></div>`;
  }
  // Camille's spoken feedback after a pronunciation attempt.
  function feedback(r, target) {
    if (!r || r.said === '') return [['fr', 'Je n\'ai rien entendu.'], ['en', "I didn't catch anything. Tap the mic, wait a moment, then speak."]];
    if (r.score >= 90) return [['fr', pick(['Parfait !', 'Très bien !', 'Excellent !', 'Bravo !'])], ['en', pick(["That was clear — I understood every word.", "Lovely. That's exactly it.", "Perfect. Let's keep going."])]];
    const miss = r.missing.slice(0, 3);
    if (r.score >= 60) return [['fr', 'Presque !'], ['en', `Almost. Listen to ${miss.length > 1 ? 'these words' : 'this word'} once more:`], ['slow', miss.join(' … ')], ['en', 'Now the whole thing again:'], ['fr', target]];
    return [['fr', 'Pas de souci.'], ['en', "No worries — let's go slower. Listen carefully, then repeat."], ['slow', target]];
  }
  // Split into words, keeping French spaced punctuation (? ! : ;) attached.
  const wordList = (t) => speakable(t).split(/\s+/).reduce((a, w) => { if (/^[?!:;»]+$/.test(w) && a.length) a[a.length - 1] += ' ' + w; else a.push(w); return a; }, []);
  // Sentences become tappable word-by-word for slow listening.
  function words(fr) {
    return `<div class="words fr">${wordList(fr).map((w) => `<button class="w" data-act="sayWord" data-text="${esc(w)}">${esc(w)}</button>`).join(' ')}</div>`;
  }
  // Backward build-up: end of the sentence first, then add earlier parts.
  function buildUp(fr) {
    const t = speakable(fr); if (/,\s.*,|\s\/\s/.test(fr) && t.split(' ').length < 5) return [t];
    const w = wordList(t); if (w.length < 5) return [t];
    const a = w.slice(-Math.ceil(w.length / 3)).join(' '), b = w.slice(-Math.ceil((2 * w.length) / 3)).join(' ');
    return [...new Set([a, b, t])];
  }

  // Voice recording for self-comparison.
  let mediaRec = null, recChunks = [];
  async function toggleRecord(btn, outEl, onDone) {
    if (mediaRec && mediaRec.state === 'recording') { mediaRec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks = []; mediaRec = new MediaRecorder(stream);
      mediaRec.ondataavailable = (e) => recChunks.push(e.data);
      mediaRec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const url = URL.createObjectURL(new Blob(recChunks, { type: mediaRec.mimeType }));
        outEl.innerHTML = `<audio controls src="${url}"></audio>`;
        btn.textContent = '⏺ Record again'; btn.classList.remove('rec');
        onDone && onDone();
      };
      mediaRec.start(); btn.textContent = '⏹ Stop'; btn.classList.add('rec');
    } catch (e) { toast('Microphone not available: ' + e.message); }
  }

  // ---------- timer
  let timer = null;
  function startTimer(label, mins, doneKey) {
    clearInterval(timer && timer.id);
    timer = { label, end: Date.now() + mins * 60e3, doneKey };
    timer.id = setInterval(tick, 500); tick();
  }
  function tick() {
    const bar = $('#timer'); if (!timer) { bar.hidden = true; return; }
    const left = Math.max(0, timer.end - Date.now());
    bar.hidden = false;
    bar.innerHTML = `<span>⏱ ${esc(timer.label)} · ${Math.floor(left / 60e3)}:${pad(Math.floor(left / 1e3) % 60)}</span><button data-act="stopTimer">✕</button>`;
    if (left <= 0) {
      clearInterval(timer.id); beep(); navigator.vibrate && navigator.vibrate([200, 100, 200]);
      if (timer.doneKey) { todayRec().done[timer.doneKey] = true; save(); }
      toast(`Time's up: ${timer.label}`); timer = null; bar.hidden = true; render();
    }
  }
  function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + 0.3); } catch (e) {} }

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2800); }

  // ---------- routing
  const route = () => (location.hash.slice(1).split('/')[0] || 'today');
  const views = {};
  function render() {
    stopSpeech();
    const r = route();
    document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + r));
    const main = $('#main');
    main.innerHTML = (views[r] || views.today)();
    main.scrollTop = 0; window.scrollTo(0, 0);
    if (views[r] && views[r].after) views[r].after();
  }
  window.addEventListener('hashchange', render);

  // ---------- TODAY
  const ROUTINE = {
    full: [
      ['review', 10, 'Review', 'Recall phrases before revealing; say them aloud.', '#review'],
      ['course', 15, 'Structured learning', 'One beginner course — do its speaking & listening exercises.', 'https://www.open.edu/openlearn/languages/getting-started-french-1/content-section-0'],
      ['listen', 15, 'Focused listening', 'Work one dialogue through the 6-step loop.', '#listen'],
      ['produce', 10, 'Production', "Role-play the day's scenario aloud, or record a voice note.", '#missions'],
      ['debrief', 5, 'Debrief', 'One thing you could not express + one recurring mistake.', '#debrief'],
    ],
    busy: [
      ['review', 5, 'Review', 'Just the due cards you can get through.', '#review'],
      ['listen', 5, 'Listen', 'Replay a familiar dialogue.', '#listen'],
      ['produce', 5, 'Speak', 'Answer questions aloud in one scenario.', '#missions'],
    ],
  };
  function suggestedScenario() {
    const open = D.SCENARIOS.filter((s) => s.week <= unlockedWeek());
    return open[(today() + open.length) % open.length];
  }
  views.today = () => {
    const w = week(), b = block(), st = stats(), rec = todayRec();
    const busy = S.settings.busy; const items = ROUTINE[busy ? 'busy' : 'full'];
    const dow = new Date().getDay();
    const tutor = S.settings.tutorDays.includes(dow);
    const sc = suggestedScenario();
    const streak = (() => { let n = 0; for (let d = new Date(); ; d.setDate(d.getDate() - 1)) { const r = S.days[dateStr(d)]; if (r && (r.reviews || Object.keys(r.done).length)) n++; else if (n || dateStr(d) !== dateStr()) break; } return n; })();
    const wk = 'w' + unlockedWeek();
    const doneCount = items.filter((i) => rec.done[i[0]]).length;
    return `
      <header class="hero">
        <div class="wk">${w > 12 ? 'Block complete · week ' + w : 'Week ' + w + ' of 12'}</div>
        <h1>${esc(b.focus)}</h1>
        <div class="row stats">
          <div><b>${st.due}</b><span>due</span></div>
          <div><b>${st.newLeft}</b><span>new today</span></div>
          <div><b>${st.learned}</b><span>phrases learned</span></div>
          <div><b>${streak}</b><span>day streak</span></div>
        </div>
      </header>
      <section class="card">${bubble(greeting(st, tutor), `<div class="row"><a class="btn sm" href="#camille">Pronunciation with Camille →</a></div>`)}</section>
      ${tutor ? `<section class="card note"><h3>🗣 Tutor day</h3><p>Replace some of today's work with a 30-minute conversation. Suggested scenario: <b>${esc(sc.title)}</b> (${esc(sc.en)}).</p><button data-act="copy" data-text="${esc(D.TUTOR_BRIEF)}">Copy tutor brief</button></section>` : ''}
      <section class="card">
        <div class="row between"><h2>Today's routine <small>${doneCount}/${items.length}</small></h2>
          <label class="switch"><input type="checkbox" data-act="busy" ${busy ? 'checked' : ''}> Busy day</label></div>
        <ul class="routine">
          ${items.map(([k, m, t, d, href]) => `
            <li class="${rec.done[k] ? 'done' : ''}">
              <button class="chk" data-act="toggleDone" data-k="${k}" aria-label="mark done">${rec.done[k] ? '✓' : ''}</button>
              <div class="grow"><b>${t}</b> <small>${m} min</small><p>${d}</p>
                <div class="row">
                  <button class="sm" data-act="timer" data-k="${k}" data-m="${m}" data-t="${t}">⏱ Start ${m}:00</button>
                  ${href.startsWith('http') ? `<a class="btn sm" href="${href}" target="_blank" rel="noopener">Open course ↗</a>` : href === '#debrief' ? '' : `<a class="btn sm" href="${href}">Go →</a>`}
                </div></div>
            </li>`).join('')}
        </ul>
      </section>
      ${busy ? '' : `
      <section class="card" id="debrief">
        <h2>Debrief</h2>
        <label>One thing I couldn't express<input id="dbCant" placeholder="e.g. 'I missed my connection'"></label>
        <label>One recurring mistake<input id="dbMist" placeholder="e.g. forgot the article: 'gare' → 'la gare'"></label>
        <button data-act="saveDebrief">Save debrief</button>
      </section>`}
      <section class="card">
        <h2>This week</h2>
        <ul class="checks">
          ${check(wk + 'photo', 'Describe a photo or map aloud for one minute', '#missions/photo')}
          ${check(wk + 'test', 'Weekly test: run a scenario with a twist, no hints', '#missions')}
          ${check(wk + 'tutor1', 'Tutor conversation #1')}
          ${check(wk + 'tutor2', 'Tutor conversation #2')}
        </ul>
        <p class="muted">End-of-block goal (weeks ${b.from}–${b.to}): ${esc(b.test)}</p>
      </section>`;
  };
  function greeting(st, tutor) {
    const h = new Date().getHours();
    const hello = h < 12 ? ['Bonjour !', 'Good morning!'] : h < 18 ? ['Bon après-midi !', 'Good afternoon!'] : ['Bonsoir !', 'Good evening!'];
    const parts = [['fr', hello[0]], ['en', hello[1]]];
    const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const todo = [st.due && `${pl(st.due, 'phrase')} to review`, st.newLeft && `${pl(st.newLeft, st.due ? 'new one' : 'new phrase')} to learn`].filter(Boolean).join(' and ');
    if (todo) parts.push(['en', `You have ${todo} today. Shall we start?`], ['fr', 'On commence ?']);
    else parts.push(['en', "Your reviews are done. Let's work on your pronunciation together."], ['fr', 'On y va ?']);
    if (tutor) parts.push(['en', "It's a tutor day, so keep some energy for your conversation."]);
    return parts;
  }
  function check(k, label, href) {
    return `<li><label><input type="checkbox" data-act="check" data-k="${k}" ${S.checks[k] ? 'checked' : ''}> ${esc(label)}</label>${href ? ` <a href="${href}">→</a>` : ''}</li>`;
  }

  // ---------- REVIEW
  let RQ = null; // { queue, cur, revealed, heard }
  views.review = () => {
    if (!RQ) RQ = { queue: buildQueue(), done: 0 };
    if (!RQ.queue.length) {
      const st = stats();
      RQ = null;
      return `<section class="card center"><h2>All caught up ✓</h2>
        <p>${st.fresh.length ? `New phrases are capped at ${S.settings.newPerDay}/day (Settings). Come back tomorrow.` : 'Nothing new is unlocked yet — new phrases open with each training block.'}</p>
        <p class="muted">${st.learned} phrases learned so far.</p>
        <a class="btn" href="#listen">Go to listening →</a></section>`;
    }
    const item = RQ.queue[0];
    const isNew = item.startsWith('new:');
    const id = isNew ? item.slice(4) : item.split('|')[0];
    const dir = isNew ? 'r' : item.split('|')[1];
    const c = cardById(id);
    RQ.cur = { item, id, dir, isNew, c };
    const left = RQ.queue.length;
    const front = dir === 'r'
      ? `<div class="kind">Understand${isNew ? ' · <span class="new">new</span>' : ''}</div>
         ${S.settings.audioFirst && !RQ.revealed ? `<p class="muted">Listen first — tap 🔊 again to replay.</p>` : `<div class="fr big">${esc(c.fr)}</div>`}
         <button class="sm" data-act="say" data-text="${esc(c.fr)}">🔊 Play</button>`
      : `<div class="kind">Say it in French</div>
         <div class="en big">${esc(c.en)}</div>
         <p class="muted">Say it aloud before revealing.</p>
         ${Rec ? '<button class="sm" data-act="mic">🎤 Check my pronunciation</button>' : ''}
         <div id="heard"></div>`;
    const back = !RQ.revealed ? `<button class="wide" data-act="reveal">Show answer</button>` : `
      <hr>
      ${dir === 'r' ? `${S.settings.audioFirst ? `<div class="fr big">${esc(c.fr)}</div>` : ''}<div class="en">${esc(c.en)}</div>` : `<div class="big">${words(c.fr)}</div><button class="sm" data-act="say" data-text="${esc(c.fr)}">🔊 Play</button>
      <p class="muted small">Tap any word to hear it slowly.</p>`}
      <a class="btn sm ghost" href="#camille/card/${esc(id)}">🎓 Practise with Camille</a>
      ${c.ex ? `<div class="ex"><span class="fr">${esc(c.ex)}</span> <button class="ico" data-act="say" data-text="${esc(c.ex)}">🔊</button><br><small>${esc(c.exEn || '')}</small></div>` : ''}
      ${isNew ? `<button class="wide" data-act="grade" data-g="2">Got it — add to reviews</button>` : `
      <div class="grades">
        <button data-act="grade" data-g="0" class="g0">Again</button>
        <button data-act="grade" data-g="1" class="g1">Hard</button>
        <button data-act="grade" data-g="2" class="g2">Good</button>
        <button data-act="grade" data-g="3" class="g3">Easy</button>
      </div>`}`;
    return `<div class="row between"><h2>Review</h2><small>${left} left</small></div>
      <section class="card flash ${dir === 'p' ? 'prod' : ''}">${front}${back}
        <div class="tag">${esc(c.tag)}</div></section>`;
  };
  views.review.after = () => { const c = RQ && RQ.cur; if (c && c.dir === 'r' && !RQ.revealed) speak(c.c.fr); };

  // ---------- MISSIONS
  let RP = null; // active role-play
  function fill(str, vars) {
    return str.replace(/\{(\w+?)(_en)?\}/g, (m, k, en) => vars[k] === undefined ? m : en ? (D.GLOSS[vars[k]] || vars[k]) : vars[k]);
  }
  function startRoleplay(id, withTwist = true) {
    const s = D.SCENARIOS.find((x) => x.id === id);
    const vars = {}; for (const k in s.vars) vars[k] = s.vars[k][Math.floor(Math.random() * s.vars[k].length)];
    let steps = s.steps.map((x) => Object.assign({}, x));
    let twist = null;
    if (withTwist && s.twists.length) {
      twist = Object.assign({ twist: true }, s.twists[Math.floor(Math.random() * s.twists.length)]);
      if (twist.replace !== undefined) { steps.splice(twist.replace, 1, twist); if (twist.end) steps = steps.slice(0, twist.replace + 1); }
      else steps.splice(twist.at, 0, twist);
    }
    // A twist's "after" line is spoken by the partner before the next line.
    steps = steps.map((st, i) => { const prev = steps[i - 1]; return prev && prev.after ? Object.assign({}, st, { say: prev.after + ' ' + st.say }) : st; });
    const last = steps[steps.length - 1];
    RP = { s, vars, steps, i: 0, hint: 0, showText: false, finished: false, closing: last.after || '', spoken: -1,
      msg: [['en', `Let's practise ${s.en.charAt(0).toLowerCase() + s.en.slice(1)}. I'll play the other person — answer me in French, out loud. Ask me for a hint whenever you need one.`], ['fr', "C'est parti !"]] };
  }
  function goRoleplay(id) {
    startRoleplay(id);
    if (location.hash === '#missions/' + id) render(); else location.hash = 'missions/' + id;
  }
  views.missions = () => {
    const sub = location.hash.split('/')[1];
    if (sub && (!RP || RP.s.id !== sub)) startRoleplay(sub);
    if (sub) return roleplayView();
    RP = null;
    const uw = unlockedWeek();
    return `<h2>Missions</h2>
      <p class="muted">Each run changes details and usually throws in one unexpected twist, so you can't just recite a script. Answer aloud before checking the model.</p>
      ${D.MISSIONS.map((m) => {
        const scs = D.SCENARIOS.filter((s) => s.mission === m.n);
        return `<section class="card"><h3>${m.n}. ${esc(m.title)}</h3><p class="muted">${esc(m.goal)}</p>
          ${scs.map((s) => {
            const locked = s.week > uw; const n = S.runs[s.id] || 0;
            return `<div class="scen ${locked ? 'locked' : ''}"><div class="grow"><b>${esc(s.title)}</b><br><small>${esc(s.en)}${n ? ` · done ${n}×` : ''}</small></div>
              ${locked ? `<small>week ${s.week}</small><button class="sm ghost" data-act="play" data-id="${s.id}">Preview</button>` : `<button class="sm" data-act="play" data-id="${s.id}">Start</button>`}</div>`;
          }).join('')}</section>`;
      }).join('')}
      <section class="card"><h3>Extra rehearsal with an AI voice tool</h3>
        <p class="muted">Treat it as extra rehearsal, not the authority on pronunciation or natural usage.</p>
        <button class="sm" data-act="copy" data-text="${esc(D.AI_PROMPT.replace('{scenario}', 'café'))}">Copy café role-play prompt</button>
      </section>`;
  };
  function roleplayView() {
    const { s, steps, i, vars } = RP;
    if (RP.finished) {
      return `<a href="#missions" class="back">← Missions</a><h2>${esc(s.title)}</h2>
        <section class="card center">${RP.closing ? `<p class="fr">${esc(fill(RP.closing, vars))}</p>` : ''}<h3>Scenario complete ✓</h3>
          <p>Could you do it <b>without hints</b>? Run it again — the details will change.</p>
          <div class="row center"><button data-act="play" data-id="${s.id}">Run again</button><a class="btn ghost" href="#missions">Back</a></div>
          <p class="muted">Add any phrase you were missing in the Log → “Add a phrase”.</p></section>`;
    }
    const st = steps[i];
    const say = fill(st.say, vars), task = fill(st.task, vars), model = fill(st.model, vars);
    const words = model.split(' ');
    const hint = RP.hint === 0 ? '' : RP.hint === 1
      ? `<div class="hint">Hint: <span class="fr">${esc(words.slice(0, Math.max(2, Math.ceil(words.length / 3))).join(' '))} …</span></div>`
      : `<div class="hint"><span class="fr big">${esc(model)}</span> <button class="ico" data-act="say" data-text="${esc(model.replace(/\[.*?\]/g, ''))}">🔊</button></div>`;
    return `<a href="#missions" class="back">← Missions</a>
      <div class="row between"><h2>${esc(s.title)}</h2><small>${i + 1}/${steps.length}</small></div>
      ${s.photo ? `<section class="card"><label class="btn sm">📷 Choose a photo or map<input type="file" accept="image/*" data-act="photo" hidden></label><div id="photoBox">${RP.photo ? `<img src="${RP.photo}" alt="your photo">` : '<p class="muted">Pick any street photo or map from your phone, then answer aloud. Aim for one minute in total.</p>'}</div></section>` : ''}
      <section class="card ${st.twist ? 'twist' : ''}">
        ${RP.msg ? bubble(RP.msg) : ''}
        ${st.twist ? '<div class="kind">⚡ Unexpected change</div>' : ''}
        <div class="partner">
          <button class="ico big" data-act="sayRP">🔊</button>
          <div class="grow">${RP.showText ? `<div class="fr">${esc(say)}</div><small>${esc(fill(st.en, vars))}</small>` : '<span class="muted">Listen… </span><button class="sm ghost" data-act="showText">Show text</button>'}</div>
        </div>
        <div class="task"><b>Your turn:</b> ${esc(task)}</div>
        ${hint}
        ${RP.heard && RP.heard.alts[0] ? `<div class="heard">Camille heard: <i>${esc(RP.heard.alts[0])}</i>${RP.heard.r ? `<div class="meter"><span style="width:${RP.heard.r.score}%"></span></div>${RP.heard.r.missing.length ? `<small>Listen again to: ${esc(RP.heard.r.missing.join(', '))}</small>` : ''}` : ''}</div>` : ''}
        <div id="heard"></div>
        <div class="row">
          ${Rec ? '<button class="sm" data-act="mic">🎤 Speak</button>' : ''}
          ${RP.hint < 2 ? `<button class="sm ghost" data-act="hint">${RP.hint ? 'Full answer' : 'Small hint'}</button>` : ''}
          <button class="sm" data-act="nextRP">Next →</button>
        </div>
      </section>
      <section class="card"><details><summary>Recovery phrases</summary><ul class="plain">
        ${["Vous pouvez répéter, s'il vous plaît ?", "Plus lentement, s'il vous plaît.", "Qu'est-ce que ça veut dire ?", "Vous pouvez l'écrire ?", "Si j'ai bien compris…", 'Comment dit-on … en français ?']
          .map((p) => `<li><button class="ico" data-act="say" data-text="${esc(p)}">🔊</button> ${esc(p)}</li>`).join('')}</ul></details></section>`;
  }
  views.missions.after = () => {
    if (!RP || RP.finished || RP.spoken === RP.i) return;
    const rp = RP, st = rp.steps[rp.i]; rp.spoken = rp.i;
    const intro = rp.msg ? rp.msg.slice() : [];
    setTimeout(() => {
      if (RP !== rp || rp.steps[rp.i] !== st) return;
      if (st.fast) speakSeq(intro, () => RP === rp && speak(fill(st.say, rp.vars), { alt: true, rate: 1.25 }));
      else speakSeq(intro.concat([['partner', fill(st.say, rp.vars)]]));
    }, 250);
  };

  // ---------- CAMILLE (pronunciation coach)
  let CT = null; // { key, lesson, idx, chunk, chunks, msg, passed, heard }
  function lessonFor(key) {
    if (key.startsWith('card/')) {
      const c = cardById(key.slice(5)); if (!c) return null;
      const items = [{ fr: c.fr, en: c.en, tip: '' }]; if (c.ex) items.push({ fr: c.ex, en: c.exEn || '', tip: 'Now the same phrase in a full sentence.' });
      return { id: 'card-' + c.id, title: c.fr, en: c.en, intro: [['en', `Let's work on how to say “${c.en}”.`]], items, back: '#review' };
    }
    return D.LESSONS.find((l) => l.id === key);
  }
  function itemMsg(first) {
    const it = CT.lesson.items[CT.idx], chunks = CT.chunks;
    const parts = first ? CT.lesson.intro.slice() : [];
    if (it.en) parts.push(['en', `${first ? 'First' : 'Next'}: “${it.en}”.`]);
    if (it.tip) parts.push(['en', it.tip]);
    if (chunks.length > 1) parts.push(['en', "We'll build it up from the end. Repeat after me:"]);
    parts.push(['fr', chunks[0]], ['slow', chunks[0]], ['fr', 'À vous !']);
    return parts;
  }
  function startItem(first) {
    CT.chunks = buildUp(CT.lesson.items[CT.idx].fr); CT.chunk = 0; CT.passed = false; CT.heard = null;
    CT.msg = itemMsg(first); CT.speakNow = true;
  }
  function pAdvance() {
    CT.heard = null;
    if (CT.chunk < CT.chunks.length - 1) {
      CT.chunk++; CT.passed = false;
      const last = CT.chunk === CT.chunks.length - 1;
      CT.msg = [['en', last ? 'Now the whole sentence:' : 'Good. Now a little more:'], ['fr', CT.chunks[CT.chunk]], ['fr', 'À vous !']];
      CT.speakNow = true; return;
    }
    CT.idx++;
    if (CT.idx >= CT.lesson.items.length) {
      CT.done = true; S.pron[CT.lesson.id] = (S.pron[CT.lesson.id] || 0) + 1; todayRec().done.pron = true; save();
      CT.msg = [['fr', 'Bravo !'], ['en', "That's the end of this lesson. Little and often works best for pronunciation, so come back tomorrow and we'll go again."], ['fr', 'À demain !']];
      CT.speakNow = true; return;
    }
    startItem(false);
  }
  views.camille = () => {
    const key = location.hash.slice(1).split('/').slice(1).join('/');
    if (!key) {
      CT = null;
      const uw = unlockedWeek();
      return `<section class="card">${bubble([['fr', 'Bonjour, je suis Camille !'], ['en', "I'm your French tutor. I'll speak to you in French and explain in English. In these lessons we focus on pronunciation: listen to me, repeat, and I'll tell you how it went."]])}</section>
        <p class="muted small">Camille uses your phone's speech recognition. It shows whether your words were understood, not every detail of your accent, so record yourself too and compare.</p>
        <h2>Pronunciation lessons</h2>
        ${D.LESSONS.map((l) => `<a class="card scen ${l.week > uw ? 'soon' : ''}" href="#camille/${l.id}"><div class="grow"><b>${esc(l.title)}</b><br><small>${esc(l.en)} · ${l.items.length} items${S.pron[l.id] ? ` · done ${S.pron[l.id]}×` : ''}${l.week > uw ? ` · best from week ${l.week}` : ''}</small></div><span>→</span></a>`).join('')}
        <p class="muted small">You can also practise any phrase from Review: tap “🎓 Practise with Camille” after revealing it.</p>`;
    }
    if (!CT || CT.key !== key) {
      const lesson = lessonFor(key); if (!lesson) return '<p>Lesson not found. <a href="#camille">Back</a></p>';
      CT = { key, lesson, idx: 0 }; startItem(true);
    }
    const back = CT.lesson.back || '#camille';
    if (CT.done) {
      return `<a href="${back}" class="back">← Back</a><h2>${esc(CT.lesson.title)}</h2>
        <section class="card" id="ctBubble">${bubble(CT.msg)}</section>
        <div class="row center"><button data-act="pRestart">Go again</button><a class="btn ghost" href="${back}">Done</a></div>`;
    }
    const it = CT.lesson.items[CT.idx], target = CT.chunks[CT.chunk];
    const h = CT.heard;
    return `<a href="${back}" class="back">← ${CT.lesson.back ? 'Review' : 'Lessons'}</a>
      <div class="row between"><h2>${esc(CT.lesson.title)}</h2><small>${CT.idx + 1}/${CT.lesson.items.length}</small></div>
      <section class="card" id="ctBubble">${bubble(CT.msg)}</section>
      <section class="card center target ${CT.passed ? 'passed' : ''}">
        ${CT.chunks.length > 1 ? `<div class="kind">Build-up ${CT.chunk + 1} of ${CT.chunks.length}</div>` : ''}
        <div class="big">${words(target)}</div>
        ${CT.chunk === CT.chunks.length - 1 && it.en ? `<small>${esc(it.en)}</small>` : ''}
        <p class="muted small">Tap a word to hear it on its own, slowly.</p>
        <div class="row center">
          <button class="sm" data-act="pListen">🔊 Listen</button>
          <button class="sm" data-act="pSlow">🐢 Slowly</button>
        </div>
        <div class="row center">
          ${Rec ? '<button class="mic" data-act="mic">🎤 Your turn</button>' : ''}
          <button class="sm ghost" data-act="pRecord">⏺ Record &amp; compare</button>
        </div>
        <div id="recOut"></div>
        ${h && h.alts[0] ? `<div class="heard">Camille heard: <i>${esc(h.alts[0])}</i>${h.r ? `<div class="meter"><span style="width:${h.r.score}%"></span></div>` : ''}</div>` : ''}
        <div id="heard"></div>
      </section>
      <div class="row between"><span></span><button class="${CT.passed ? '' : 'ghost'}" data-act="pNext">${CT.chunk < CT.chunks.length - 1 ? 'Next part →' : CT.idx < CT.lesson.items.length - 1 ? 'Next →' : 'Finish'}</button></div>`;
  };
  views.camille.after = () => {
    if (CT && CT.speakNow) { CT.speakNow = false; const ct = CT; setTimeout(() => CT === ct && speakSeq(ct.msg), 250); }
  };

  // ---------- LISTEN
  let LS = null; // { d, step, playing }
  views.listen = () => {
    const sub = location.hash.split('/')[1];
    if (!sub) {
      LS = null;
      const uw = unlockedWeek();
      return `<h2>Focused listening</h2>
        <ol class="loop">${D.LOOP.map(([t, d]) => `<li><b>${t}</b> — ${d}</li>`).join('')}</ol>
        ${D.DIALOGUES.map((d) => `<a class="card scen ${d.week > uw ? 'locked' : ''}" href="#listen/${d.id}"><div class="grow"><b>${esc(d.title)}</b><br><small>${esc(d.en)}${d.week > uw ? ' · week ' + d.week : ''}${S.runs[d.id] ? ' · done ' + S.runs[d.id] + '×' : ''}</small></div><span>→</span></a>`).join('')}`;
    }
    const d = D.DIALOGUES.find((x) => x.id === sub);
    if (!LS || LS.d !== d) LS = { d, step: 0 };
    const st = LS.step;
    const showText = st >= 1 && st <= 4;
    const steps = D.LOOP.map(([t], i) => `<button class="stp ${i === st ? 'on' : ''} ${i < st ? 'past' : ''}" data-act="lstep" data-i="${i}">${i + 1}</button>`).join('');
    let body = '';
    if (st === 0) body = `<p>${D.LOOP[0][1]}</p><button class="wide" data-act="playAll">▶ Play dialogue</button><textarea id="noticed" placeholder="Words you recognised…"></textarea>`;
    if (st === 1) body = `<p>${D.LOOP[1][1]} Tap a line to hear it.</p>`;
    if (st === 2) body = `<p>${D.LOOP[2][1]}</p><button class="wide" data-act="playAll">▶ Play with highlighting</button>`;
    if (st === 3) body = `<p>${D.LOOP[3][1]} Each line plays, then pauses so you can repeat it aloud. Tap any line to replay it. Start with the slow speed.</p>
      <div class="row"><button class="sm" data-act="shadow" data-r="0.7">▶ Shadow (slow)</button><button class="sm" data-act="shadow" data-r="1">▶ Shadow (normal)</button></div>`;
    if (st === 4) body = `<p>${D.LOOP[4][1]} Pick one line, play the model, then record yourself saying it.</p>
      <button class="sm" data-act="record">⏺ Record</button><div id="recOut"></div>`;
    if (st === 5) body = `<p>${D.LOOP[5][1]}</p>
      <div class="partner"><button class="ico big" data-act="say" data-text="${esc(d.q[0])}" data-alt="1">🔊</button><div class="grow"><div class="fr">${esc(d.q[0])}</div><small>${esc(d.q[1])}</small></div></div>
      <p class="muted">Answer aloud in 2–4 sentences. Record it if you like, then mark done.</p>
      <div class="row"><button class="sm" data-act="record">⏺ Record answer</button><button class="sm" data-act="listenDone">Mark done ✓</button></div><div id="recOut"></div>`;
    return `<a href="#listen" class="back">← Dialogues</a><h2>${esc(d.title)}</h2>
      <div class="steps">${steps}</div>
      <section class="card"><h3>${D.LOOP[st][0]}</h3>${body}</section>
      ${showText ? `<section class="card transcript">${d.lines.map(([who, fr, en], i) => `
        <div class="line" data-act="sayLine" data-i="${i}" id="ln${i}"><b>${who}</b><div><div class="fr">${esc(fr)}</div>${st === 1 || st === 2 ? `<small>${esc(en)}</small>` : ''}</div></div>`).join('')}</section>` : ''}
      <div class="row between">${st > 0 ? '<button class="ghost" data-act="lstep" data-i="' + (st - 1) + '">← Back</button>' : '<span></span>'}${st < 5 ? '<button data-act="lstep" data-i="' + (st + 1) + '">Next step →</button>' : ''}</div>`;
  };
  function playLines(from, { pauseAfter = 0, rate } = {}) {
    const lines = LS.d.lines; let i = from;
    const run = () => {
      document.querySelectorAll('.line').forEach((l) => l.classList.remove('hl'));
      if (i >= lines.length || route() !== 'listen') return;
      const el = $('#ln' + i); if (el) { el.classList.add('hl'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      const [who, fr] = lines[i];
      speak(fr, { alt: who === 'B', rate, onend: () => { i++; const wait = pauseAfter ? 900 + fr.length * 70 * (1 / (rate || 1)) : 350; LS.timeout = setTimeout(run, wait); } });
    };
    clearTimeout(LS.timeout); run();
  }

  // ---------- PLAN
  views.plan = () => {
    const w = unlockedWeek();
    return `<h2>The 12-week plan</h2>
      <section class="card"><table class="plan"><tr><th>Weeks</th><th>Focus</th><th>End-of-block task</th></tr>
        ${D.BLOCKS.map((b) => `<tr class="${w >= b.from && w <= b.to ? 'cur' : ''}"><td>${b.from}–${b.to}</td><td>${esc(b.focus)}</td><td>${esc(b.test)}
          <label class="mini"><input type="checkbox" data-act="check" data-k="block${b.from}" ${S.checks['block' + b.from] ? 'checked' : ''}> passed</label></td></tr>`).join('')}
      </table><p class="muted">These are practice targets, not promises. Progress depends on your starting point, consistency and how much live conversation you get.</p></section>
      <section class="card"><h3>Grammar, in order of usefulness</h3>
        ${D.GRAMMAR.map((g) => `<h4>${g.stage}</h4>${g.items.map(([t, h]) => `<details><summary>${t}</summary><p>${h}</p></details>`).join('')}`).join('')}
        <p class="muted">Learn enough grammar to make the next useful sentence, then expand.</p></section>
      <section class="card"><h3>Tutor brief</h3><blockquote>${esc(D.TUTOR_BRIEF)}</blockquote>
        <button class="sm" data-act="copy" data-text="${esc(D.TUTOR_BRIEF)}">Copy</button></section>
      <section class="card"><h3>Card rules</h3><ul class="plain">
        <li>Nouns come with their article: <i>la gare</i>, not <i>gare</i>.</li>
        <li>Every card is practised both ways: understand it, then produce it.</li>
        <li>5–10 new items a day; lower it in Settings if reviews pile up.</li>
        <li>Add phrases you needed in a real conversation but couldn't produce.</li></ul></section>
      <section class="card"><h3>Sources</h3><ul class="plain small">
        <li><a href="https://www.cia.gov/stories/story/language-empowers-mission/" target="_blank" rel="noopener">CIA — Language Empowers Mission</a></li>
        <li><a href="https://onlinelibrary.wiley.com/doi/abs/10.1111/lang.12479" target="_blank" rel="noopener">Kim &amp; Webb (2022), spaced practice meta-analysis</a></li>
        <li><a href="https://www.state.gov/national-foreign-affairs-training-center/foreign-language-training" target="_blank" rel="noopener">US State Dept — Foreign Language Training</a></li>
        <li><a href="https://www.open.edu/openlearn/languages/getting-started-french-1/content-section-0" target="_blank" rel="noopener">OpenLearn — Getting started with French 1</a></li></ul></section>`;
  };

  // ---------- LOG + SETTINGS
  views.more = () => {
    const s = S.settings;
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const mistakes = {}; S.debriefs.forEach((d) => { if (d.mistake) { const k = d.mistake.trim().toLowerCase(); mistakes[k] = (mistakes[k] || 0) + 1; } });
    const repeat = Object.entries(mistakes).filter(([, n]) => n > 1);
    return `<a class="btn ghost sm" href="#plan">🗺 The 12-week plan, grammar &amp; tutor brief →</a>
      <h2>Log</h2>
      ${repeat.length ? `<section class="card note"><h3>Recurring mistakes — bring these to your tutor</h3><ul class="plain">${repeat.map(([m, n]) => `<li>${esc(m)} <small>×${n}</small></li>`).join('')}</ul></section>` : ''}
      <section class="card"><h3>Debriefs</h3>
        ${S.debriefs.length ? `<ul class="log">${S.debriefs.slice().reverse().slice(0, 40).map((d, j) => `<li><small>${d.date}</small>
          ${d.cant ? `<div>Couldn't say: <b>${esc(d.cant)}</b> <button class="sm ghost" data-act="cardFrom" data-en="${esc(d.cant)}">+ card</button></div>` : ''}
          ${d.mistake ? `<div>Mistake: ${esc(d.mistake)}</div>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Your daily debriefs will appear here.</p>'}
      </section>
      <section class="card" id="addcard"><h3>Add a phrase</h3>
        <p class="muted">Something you needed but couldn't produce. Look it up or ask your tutor, then add it.</p>
        <label>English<input id="ncEn"></label><label>French<input id="ncFr" lang="fr" placeholder="Include the article for nouns"></label>
        <label>Example (optional)<input id="ncEx" lang="fr"></label>
        <button data-act="addCard">Add to reviews</button>
        ${S.custom.length ? `<details><summary>My phrases (${S.custom.length})</summary><ul class="plain">${S.custom.map((c) => `<li>${esc(c.fr)} — ${esc(c.en)} <button class="ico" data-act="delCard" data-id="${c.id}">🗑</button></li>`).join('')}</ul></details>` : ''}
      </section>
      <h2>Settings</h2>
      <section class="card">
        <label>Start date (week 1)<input type="date" id="setStart" value="${s.startDate}"></label>
        <label>Starting point<select id="setLevel">
          <option value="scratch" ${s.level === 'scratch' ? 'selected' : ''}>From scratch</option>
          <option value="revive" ${s.level === 'revive' ? 'selected' : ''}>Reviving school French</option></select></label>
        <label>New phrases per day: <b id="npdV">${s.newPerDay}</b><input type="range" min="3" max="20" id="setNew" value="${s.newPerDay}"></label>
        <label>Speech speed: <b id="rateV">${s.rate}</b><input type="range" min="0.5" max="1.2" step="0.05" id="setRate" value="${s.rate}"></label>
        <label>Camille's voice (French)<select id="setVoice"><option value="">Automatic (female voice preferred)</option>
          ${sortVoices(voices).map((v) => voiceOpt(v, s.voice)).join('')}</select></label>
        ${voices.length ? '' : '<p class="warn">No French voice found. On iPhone: Settings → Accessibility → Spoken Content → Voices → French. On Android: install French in Google Text-to-speech.</p>'}
        <label>Camille's English voice<select id="setEnVoice"><option value="">Automatic</option>
          ${sortVoices(enVoices).map((v) => voiceOpt(v, s.enVoice)).join('')}</select></label>
        <p class="muted small">Best voices are listed first. For a more natural voice, download a “Premium” or “Enhanced” one in your phone's settings, then fully close and reopen this app.</p>
        <label class="switch"><input type="checkbox" id="setEnAudio" ${s.englishAudio ? 'checked' : ''}> Camille speaks her English explanations aloud</label>
        <label class="switch"><input type="checkbox" id="setAccent" ${s.accent ? 'checked' : ''}> …in her French voice (with an accent)</label>
        <button class="sm" data-act="testVoices">🔊 Test Camille's voices</button>
        <label class="switch"><input type="checkbox" id="setAudio" ${s.audioFirst ? 'checked' : ''}> Audio-only first on “understand” cards</label>
        <div><span>Tutor days</span><div class="row days">${days.map((n, i) => `<label class="chip"><input type="checkbox" data-act="tutorDay" data-d="${i}" ${s.tutorDays.includes(i) ? 'checked' : ''}>${n}</label>`).join('')}</div></div>
      </section>
      <section class="card"><h3>Backup</h3>
        <p class="muted">Progress is stored only on this device. Export a backup now and then.</p>
        <div class="row"><button class="sm" data-act="export">Export</button>
        <label class="btn sm ghost">Import<input type="file" accept="application/json" data-act="import" hidden></label>
        <button class="sm danger" data-act="reset">Reset all</button></div>
      </section>`;
  };
  views.more.after = () => {
    const s = S.settings;
    const bind = (id, fn) => { const el = $(id); if (el) el.addEventListener('change', (e) => { fn(e.target); save(); }); };
    bind('#setStart', (el) => { s.startDate = el.value || dateStr(); });
    bind('#setLevel', (el) => { s.level = el.value; s.newPerDay = el.value === 'revive' ? 12 : 8; render(); });
    bind('#setNew', (el) => { s.newPerDay = +el.value; });
    bind('#setRate', (el) => { s.rate = +el.value; });
    bind('#setVoice', (el) => { s.voice = el.value; speakSeq([['fr', 'Bonjour, je suis Camille. On y va ?']]); });
    bind('#setAudio', (el) => { s.audioFirst = el.checked; });
    bind('#setEnVoice', (el) => { s.enVoice = el.value; speakSeq([['en', "Hi, this is how I'll sound when I explain things in English."]]); });
    bind('#setEnAudio', (el) => { s.englishAudio = el.checked; });
    bind('#setAccent', (el) => { s.accent = el.checked; });
    $('#setNew').addEventListener('input', (e) => ($('#npdV').textContent = e.target.value));
    $('#setRate').addEventListener('input', (e) => ($('#rateV').textContent = e.target.value));
    if (location.hash.includes('addcard')) $('#addcard').scrollIntoView();
  };

  // ---------- actions
  let recog = null;
  const A = {
    say: (el) => speak(el.dataset.text, { alt: !!el.dataset.alt }),
    copy: async (el) => { try { await navigator.clipboard.writeText(el.dataset.text); toast('Copied'); } catch (e) { prompt('Copy this:', el.dataset.text); } },
    busy: (el) => { S.settings.busy = el.checked; save(); render(); },
    toggleDone: (el) => { const r = todayRec(); r.done[el.dataset.k] = !r.done[el.dataset.k]; save(); render(); },
    timer: (el) => startTimer(el.dataset.t, +el.dataset.m, el.dataset.k),
    stopTimer: () => { clearInterval(timer && timer.id); timer = null; tick(); },
    check: (el) => { S.checks[el.dataset.k] = el.checked; save(); },
    saveDebrief: () => {
      const cant = $('#dbCant').value.trim(), mistake = $('#dbMist').value.trim();
      if (!cant && !mistake) return toast('Write at least one line');
      S.debriefs.push({ date: dateStr(), cant, mistake }); todayRec().done.debrief = true; save(); toast('Debrief saved'); render();
    },
    reveal: () => { RQ.revealed = true; render(); if (RQ.cur.dir === 'p') speak(RQ.cur.c.fr); },
    grade: (el) => {
      const { item, id, isNew, dir } = RQ.cur; const g = +el.dataset.g;
      RQ.queue.shift(); RQ.revealed = false;
      if (isNew) introduce(cardById(id));
      else { grade(item, g); if (g === 0) RQ.queue.splice(Math.min(RQ.queue.length, 4), 0, item); }
      if (!RQ.queue.length) todayRec().done.review = true, save();
      render();
    },
    mic: (el) => {
      if (recog) { recog.abort(); recog = null; return; }
      const r0 = route();
      const model = r0 === 'review' ? RQ.cur.c.fr : r0 === 'camille' ? CT.chunks[CT.chunk] : fill(RP.steps[RP.i].model, RP.vars);
      const label = el.textContent;
      el.textContent = '🎙 Listening… (tap to stop)'; el.classList.add('rec');
      stopSpeech();
      recog = listen((alts) => {
        if (alts === undefined) { recog = null; el.textContent = label; el.classList.remove('rec'); return; }
        if (!alts) return;
        const r = compare(model, alts); const box = $('#heard'); if (!box) return;
        const free = /\[/.test(model);
        const fb = free ? [['fr', 'Bien !'], ['en', "I can't check names and personal details, but that sounded good. Compare with the model if you like."]] : feedback(r, speakable(model.split(' / ')[0]));
        if (r0 === 'camille') { CT.msg = fb; CT.heard = { alts, r }; if (r && r.score >= 90) CT.passed = true; render(); speakSeq(fb); return; }
        if (r0 === 'missions') { RP.msg = fb; RP.heard = { alts, r: free ? null : r }; render(); speakSeq(fb); return; }
        box.innerHTML = `${bubble(fb)}<div class="heard">I heard: <i>${esc(alts[0] || '…')}</i>${r && !free && alts[0] ? `<div class="meter"><span style="width:${r.score}%"></span></div><small>${r.score}% of the words recognised${r.missing.length ? ' · listen again to: ' + esc(r.missing.join(', ')) : ''}</small>` : ''}</div>`;
        speakSeq(fb);
      });
    },
    play: (el) => goRoleplay(el.dataset.id),
    replayTutor: (el) => speakSeq(JSON.parse(el.dataset.parts)),
    sayWord: (el) => speak(el.dataset.text, { rate: S.settings.rate * 0.6 }),
    pListen: () => speak(CT.chunks[CT.chunk]),
    pSlow: () => speak(CT.chunks[CT.chunk], { rate: S.settings.rate * 0.6 }),
    pRecord: (el) => toggleRecord(el, $('#recOut'), () => { CT.msg = [['en', 'Now listen to me and compare. Which sounds are different?'], ['fr', CT.chunks[CT.chunk]]]; $('#ctBubble').innerHTML = bubble(CT.msg); speakSeq(CT.msg); }),
    pNext: () => { pAdvance(); render(); },
    pRestart: () => { CT = null; render(); },
    testVoices: () => speakSeq([['fr', 'Bonjour, je suis Camille.'], ['en', "Hi, I'm Camille. I'll help you with your French, and especially your pronunciation."], ['fr', 'On y va ?']]),
    sayRP: () => speak(fill(RP.steps[RP.i].say, RP.vars), { alt: true }),
    showText: () => { RP.showText = true; render(); },
    hint: () => {
      RP.hint++;
      const model = fill(RP.steps[RP.i].model, RP.vars), w = model.split(' ');
      RP.msg = RP.hint === 1 ? [['en', 'Try starting like this:'], ['slow', w.slice(0, Math.max(2, Math.ceil(w.length / 3))).join(' ')]]
        : [['en', "Here's one way to say it. Listen, then repeat after me:"], ['fr', model.replace(/\[.*?\]/g, '')], ['slow', model.replace(/\[.*?\]/g, '')]];
      render(); speakSeq(RP.msg);
    },
    nextRP: () => {
      RP.i++; RP.hint = 0; RP.showText = false; RP.heard = null;
      RP.msg = RP.steps[RP.i] && RP.steps[RP.i].twist ? [['en', pick(["Careful — something's changed! Listen.", 'Oh là là… a surprise. Listen carefully.'])]] : null;
      if (RP.i >= RP.steps.length) { RP.finished = true; S.runs[RP.s.id] = (S.runs[RP.s.id] || 0) + 1; todayRec().done.produce = true; save(); render(); if (RP.closing) speak(fill(RP.closing, RP.vars), { alt: true }); return; }
      render();
    },
    photo: (el) => { const f = el.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { RP.photo = r.result; $('#photoBox').innerHTML = `<img src="${RP.photo}" alt="your photo">`; }; r.readAsDataURL(f); },
    lstep: (el) => { stopSpeech(); clearTimeout(LS.timeout); LS.step = +el.dataset.i; render(); },
    playAll: () => playLines(0),
    shadow: (el) => playLines(0, { pauseAfter: true, rate: +el.dataset.r * S.settings.rate }),
    sayLine: (el) => { const [who, fr] = LS.d.lines[+el.dataset.i]; clearTimeout(LS.timeout); document.querySelectorAll('.line').forEach((l) => l.classList.remove('hl')); el.classList.add('hl'); speak(fr, { alt: who === 'B' }); },
    record: (el) => toggleRecord(el, $('#recOut')),
    listenDone: () => { S.runs[LS.d.id] = (S.runs[LS.d.id] || 0) + 1; todayRec().done.listen = true; save(); toast('Nice work'); location.hash = 'listen'; },
    cardFrom: (el) => { location.hash = 'more/addcard'; setTimeout(() => { $('#ncEn').value = el.dataset.en; $('#ncFr').focus(); }, 50); },
    addCard: () => {
      const en = $('#ncEn').value.trim(), fr = $('#ncFr').value.trim(), ex = $('#ncEx').value.trim();
      if (!en || !fr) return toast('Fill in English and French');
      const id = 'my-' + slug(fr);
      if (cardById(id)) return toast('You already have that phrase');
      S.custom.push({ id, fr, en, ex, week: 1, tag: 'mine' }); save(); toast('Added — it will appear in today’s reviews'); render();
    },
    delCard: (el) => { S.custom = S.custom.filter((c) => c.id !== el.dataset.id); delete S.srs[el.dataset.id + '|r']; delete S.srs[el.dataset.id + '|p']; save(); render(); },
    tutorDay: (el) => { const d = +el.dataset.d; const t = S.settings.tutorDays; S.settings.tutorDays = el.checked ? [...new Set([...t, d])] : t.filter((x) => x !== d); save(); },
    export: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
      a.download = `french-sprint-${dateStr()}.json`; a.click();
    },
    import: (el) => {
      const f = el.files[0]; if (!f) return;
      f.text().then((t) => { const o = JSON.parse(t); if (!o.srs || !o.settings) throw new Error('not a backup'); S = Object.assign(defaults(), o); save(); toast('Backup restored'); render(); })
        .catch((e) => toast('Import failed: ' + e.message));
    },
    reset: () => { if (confirm('Delete all progress on this device?')) { localStorage.removeItem(KEY); S = defaults(); RQ = null; save(); render(); } },
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const fn = A[el.dataset.act]; if (!fn) return;
    if (el.tagName === 'INPUT' && el.type === 'file') return; // handled on change
    if (el.tagName === 'INPUT' && el.type === 'checkbox') return; // handled on change
    if (el.tagName === 'A') return;
    fn(el, e);
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('input[data-act]'); if (el && A[el.dataset.act]) A[el.dataset.act](el, e);
  });

  // ---------- boot
  if (!localStorage.getItem(KEY)) save();
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  // Expose for tests/debugging.
  window.__fr = { S: () => S, grade, buildQueue, compare, fill };
})();
