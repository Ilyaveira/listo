'use strict';
/* =====================================================================
   Logique pure (testable sous Node)
   ===================================================================== */
const pot = q => q.answers.reduce((s, a) => s + a.p, 0);
const gapRatio = (a, b) => Math.max(a, b) === 0 ? 0 : Math.abs(a - b) / Math.max(a, b);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- Difficulté des questions ----------
   Estimation a priori à partir des points (une réponse à 1 pt est trouvée ~75 % du temps, 2 pts ~45 %, 5 pts ~15 %),
   puis corrigée par vos résultats réels sur la question et vos notes facile / normale / dure. */
const P_FIND = { 1: 0.75, 2: 0.45, 5: 0.15 };
const LVL_RATE = { facile: 0.6, moyenne: 0.4, dure: 0.2 };   // estimation a priori selon le niveau annoncé par le rédacteur
const ptsRate = q => q.answers.reduce((s, a) => s + a.p * P_FIND[a.p], 0) / pot(q);
const priorRate = q => q.lvl in LVL_RATE ? (ptsRate(q) + LVL_RATE[q.lvl]) / 2 : ptsRate(q);
const RATE_OF_RATING = { easy: 0.75, ok: 0.45, hard: 0.15 };
function qRate(q, qres, ratings) {
  const r = (qres || {})[q.id] || { pts: 0, pot: 0 }, k = 2 * pot(q);     // a priori = 2 parties
  let num = Math.max(0, r.pts) + k * priorRate(q), den = r.pot + k;
  Object.values((ratings || {})[q.id] || {}).forEach(v => { num += 0.5 * pot(q) * RATE_OF_RATING[v]; den += 0.5 * pot(q); }); // une note = ½ partie
  return num / den;
}
// Difficulté = rang (0 = la plus facile, 1 = la plus dure) parmi les questions de la même sous-catégorie
// (ou de la catégorie si la sous-catégorie compte moins de 8 questions)
const subKey = q => q.cat + '/' + (q.sub || '');
function difficultyMap(questions, qres, ratings) {
  const by = {}, out = {}, n = {};
  questions.forEach(q => n[subKey(q)] = (n[subKey(q)] || 0) + 1);
  questions.forEach(q => { const k = n[subKey(q)] >= 8 ? subKey(q) : q.cat; (by[k] = by[k] || []).push(q); });
  Object.values(by).forEach(list => {
    const s = list.map(q => ({ id: q.id, r: qRate(q, qres, ratings) })).sort((a, b) => b.r - a.r);
    s.forEach((x, i) => out[x.id] = s.length > 1 ? i / (s.length - 1) : 0.5);
  });
  return out;
}

/* ---------- Profil joueur & adaptation ----------
   prof[p] = { all:{pts,pot,n}, cats:{[cat]:…}, subs:{['cat/sub']:…} } ; parties récentes plus pondérées.
   Niveau dans une sous-catégorie = lissé vers le niveau dans la catégorie, lui-même lissé vers le niveau global.
   Adaptation « dans l'absolu » : plus un joueur réussit un thème, plus on lui tire des questions dures dans ce thème
   (indépendamment de l'autre joueur). Les points restent bruts. Effet progressif (confiance) et réglable. */
const ADAPT = { off: 0, light: 0.4, normal: 0.7, strong: 1 };   // part du chemin vers la difficulté visée
const ADAPT_LABEL = { off: 'Désactivée', light: 'Légère', normal: 'Normale', strong: 'Forte' };
const K_SMOOTH = 40, PRIOR = 0.4, RAMP = 15, DECAY_CAT = 0.9, DECAY_ALL = 0.97;
const Z = { pts: 0, pot: 0 };
const smooth = (x, prior) => (Math.max(0, x.pts) + K_SMOOTH * prior) / (x.pot + K_SMOOTH);
// q = une question (ou {cat, sub}) ; sans sub, niveau de la catégorie
function rateOf(prof, p, q) {
  const pr = (prof && prof[p]) || {};
  // un thème jamais joué part à mi-chemin entre la moyenne a priori et votre niveau global (débordement modéré)
  const rAll = smooth(pr.all || Z, PRIOR), rCat = smooth((pr.cats || {})[q.cat] || Z, (rAll + PRIOR) / 2);
  return q.sub ? smooth((pr.subs || {})[subKey(q)] || Z, rCat) : rCat;
}
const confidenceOf = (prof, p) => Math.min(1, ((((prof || {})[p] || {}).all || {}).n || 0) / RAMP);
// Difficulté idéale (0..1) pour un joueur dans un thème : 0,5 pour un taux de réussite « moyen » (PRIOR), 1 vers +25 pts de réussite
const targetDiff = (prof, p, q) => Math.max(0, Math.min(1, 0.5 + (rateOf(prof, p, q) - PRIOR) * 2));
// Difficulté réellement visée : glisse progressivement de 0,5 vers l'idéal, selon le réglage et la confiance
const effTarget = (prof, p, q, level) => 0.5 + (targetDiff(prof, p, q) - 0.5) * (ADAPT[level] || 0) * confidenceOf(prof, p);
function updateProf(prof, p, q, raw, qpot) {
  const pr = prof[p] = prof[p] || { all: { pts: 0, pot: 0, n: 0 }, cats: {} }; pr.subs = pr.subs || {};
  const add = (o, k) => { const c = o[k] = o[k] || { pts: 0, pot: 0, n: 0 }; c.pts = c.pts * DECAY_CAT + raw; c.pot = c.pot * DECAY_CAT + qpot; c.n++; };
  add(pr.cats, q.cat); if (q.sub) add(pr.subs, subKey(q));
  pr.all.pts = pr.all.pts * DECAY_ALL + raw; pr.all.pot = pr.all.pot * DECAY_ALL + qpot; pr.all.n++;
  return prof;
}
// Coût d'une question pour un joueur : écart entre sa difficulté et la difficulté visée (0 si adaptation désactivée)
const costFn = (prof, dmap, level) => (p, q) => (ADAPT[level] || 0) ? Math.abs((dmap[q.id] ?? 0.5) - effTarget(prof, p, q, level)) : 0;

// Clé de tri « nom de famille » d'une réponse qui est un nom de personne (questions marquées person:true)
const NK_TITLES = /^(saint|sainte|st|roi|reine|pape|empereur|impératrice|sir|lady|lord|général|maréchal|amiral|capitaine|commandant|colonel|docteur|dr|madame|mme|monsieur|mère|sœur|frère|abbé|cardinal|prince|princesse|duc|duchesse|comte|comtesse|vicomte|marquis|marquise|baron|baronne|tsar|tsarine|sultan|président|professeur|inspecteur|commissaire|oncle|tante|fée|père|seigneur|chevalier)$/i;
const NK_COMPOUND = ['Mendès France', 'Kolo Muani', 'Fillon Maillet', 'García Márquez', 'Vargas Llosa', 'Pérez de Cuéllar', 'Vigée Le Brun', 'Saint Laurent', 'Duns Scot', 'Lund Svindal'];
const NK_WHOLE = /\bet\b|\bthe\b|Cœur de Lion|Pic de la Mirandole|Prince Noir/;
const NK_FAMILY_FIRST = /^(Mao|Deng|Zhou|Xi|Hu|Jiang|Sun|Tchang|Chiang|Kim|Ho|Hô|Hua|Yuan|Liu|Ngô|Ngo|Pol|Li|Park)$/;
const NK_PART = /^(de|d'|d’|du|des|von|van|der|den|da|di|del|della|dos|das|ten|ter|zu|le|la|Le|La|Les|Du|Des|De|Van|Von|Da|Di|Del|Della|Mac|Mc|El|Al|Ben)$/;
function nameKey(raw) {
  let t = String(raw).replace(/\s*\(.*?\)\s*/g, ' ').replace(/«.*?»/g, ' ').split(/\s+\/\s+/)[0].replace(/\s+/g, ' ').trim();
  if (NK_WHOLE.test(t)) return t;
  let w = t.split(' ');
  const art = /^(Le|La|Les|L'|L’)$/.test(w[0]);
  if (art) w = w.slice(1);
  while (w.length > 1 && NK_TITLES.test(w[0]) && (/^[A-ZÀ-Ý]/.test(w[1]) || /^(de|d'|d’|du)$/.test(w[1]))) w = w.slice(1);
  while (w.length > 1 && /^(de|d'|d’|du)$/.test(w[0])) w = w.slice(1);                 // « Madame de Sévigné » → Sévigné
  if (art || w.length < 2) return w.join(' ');
  if (w.some(x => /^(?:[IVXLC]+|Ier|Ire)$/.test(x)) || w.slice(1).some(x => /^(le|la|l'|l’)$/.test(x) && !/^(de|d'|d’)$/.test(w[w.indexOf(x) - 1]))) return w.join(' ');
  if (NK_FAMILY_FIRST.test(w[0])) return w.join(' ');
  const j = w.join(' '), c = NK_COMPOUND.find(x => j.endsWith(' ' + x));
  let i;
  if (c) i = w.length - c.split(' ').length;
  else {
    i = w.length - 1;
    if (/^(d'|d’)/.test(w[i]) && i > 1) i--;                                                // Giscard d'Estaing
    while (i > 1 && NK_PART.test(w[i - 1])) i--;
  }
  let s = w.slice(i);
  while (s.length > 1 && /^(de|d'|d’|von|der|den)$/.test(s[0])) s = s.slice(1);                   // particules « de » (français) et « von » (allemand) retirées ; « van », « Le », « Di »… gardées
  return s.join(' ').replace(/^(d'|d’)(?=[A-ZÀ-Ý])/, '') + ' ' + w.slice(0, i).join(' ');
}

/* Grandes catégories d'une manche : n catégories toutes différentes si possible (sinon réparties au plus juste),
   parmi celles qui ont assez de questions pour que chaque joueur en ait une par case. Ordre aléatoire. */
function pickCats(pool, P, n) {
  const cnt = {}; pool.forEach(q => cnt[q.cat] = (cnt[q.cat] || 0) + 1);
  const cats = shuffle(Object.keys(cnt)), slots = [], use = {};
  while (slots.length < n) {
    const ok = cats.filter(c => cnt[c] >= P * ((use[c] || 0) + 1));
    if (!ok.length) { slots.push('*'); continue; }          // plus assez de questions par catégorie : case « toutes catégories »
    const m = Math.min(...ok.map(c => use[c] || 0)), c = ok.find(c => (use[c] || 0) === m);
    slots.push(c); use[c] = (use[c] || 0) + 1;
  }
  return slots;
}
/* Tire P×n questions (moins vues en priorité) : chaque joueur reçoit une question de chacune des n grandes
   catégories de la manche (les mêmes pour tous). Répartition qui minimise le coût d'adaptation, sous contrainte :
   écart des points possibles entre le plus riche et le plus pauvre <= maxGap. hands[p][s] = question de la case s. */
function pickRoundN(pool, seen, P, n, maxGap = 0.10, cost = null) {
  if (pool.length < P * n) return null;
  const slots = pickCats(pool, P, n);
  const ranked = shuffle(pool).sort((a, b) => (seen[a.id] || 0) - (seen[b.id] || 0)), byCat = {};
  [...new Set(slots)].forEach(c => { const k = slots.filter(x => x === c).length, all = c === '*' ? ranked : ranked.filter(q => q.cat === c); byCat[c] = c === '*' ? all : all.slice(0, Math.min(all.length, Math.max(P * k * 3, cost ? P * k * 6 : 0))); });
  const c = cost || (() => 0), iters = P > 2 ? 1200 : 2000;
  let best = null;
  for (let t = 0; t < iters; t++) {
    const used = new Set(), hands = [...Array(P)].map(() => Array(n)), order = shuffle([...Array(P).keys()]);
    for (const s of shuffle([...Array(n).keys()]).sort((a, b) => (slots[a] === '*') - (slots[b] === '*'))) for (const p of order) {   // cases « * » en dernier
      const q = byCat[slots[s]].filter(q => !used.has(q)).map(q => ({ q, k: c(p, q) + Math.random() * 0.12 })).sort((a, b) => a.k - b.k)[0].q;
      used.add(q); hands[p][s] = q;
    }
    const pots = hands.map(h => h.reduce((x, q) => x + pot(q), 0)), gap = gapRatio(Math.max(...pots), Math.min(...pots));
    const score = (gap > maxGap ? 100 + gap : 0) + hands.reduce((x, h, p) => x + h.reduce((y, q) => y + c(p, q), 0), 0);
    if (!best || score < best.score) best = { hands, A: hands[0], B: hands[1], gap, score, slots };
  }
  return best;
}
const pickRound = (pool, seen, n, maxGap = 0.10, cost = null) => pickRoundN(pool, seen, 2, n, maxGap, cost);

if (typeof module !== 'undefined') module.exports = { pickCats, nameKey, pot, gapRatio, pickRound, pickRoundN, rateOf, confidenceOf, targetDiff, effTarget, updateProf, priorRate, subKey, qRate, difficultyMap, costFn, ADAPT };

/* =====================================================================
   Application (navigateur)
   ===================================================================== */
if (typeof document !== 'undefined') (function () {
  const LS = 'neuf-v1';
  const APP_V = '0.20.0 (59)';
  const $app = document.getElementById('app');
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const defaults = () => ({ players: ['Joueur 1', 'Joueur 2'], seen: {}, removed: [], ratings: {}, stats: {}, fixes: {}, prof: {}, qres: {}, subStats: {}, prefs: { subs: [], n: 5, seconds: 60, sound: true, hcap: 'normal' } });
  const store = (() => { const d = defaults(); try { const s = JSON.parse(localStorage.getItem(LS)) || {}; return Object.assign(d, s, { prefs: Object.assign(d.prefs, s.prefs || {}) }); } catch { return d; } })();
  // Les données par joueur vivent dans store.people[id] ; stats/subStats/prof/players sont des vues par case (0 = gauche, 1 = droite), non sauvegardées.
  const VIEWS = ['players', 'stats', 'subStats', 'prof'];
  // Les profils « remote » (joueurs en ligne venus avec leur propre profil) ne sont jamais enregistrés ici
  const clean = o => { const c = Object.fromEntries(Object.entries(o).filter(([k]) => !VIEWS.includes(k))); if (c.people) c.people = Object.fromEntries(Object.entries(c.people).filter(([, pp]) => !pp.remote)); return c; };
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(clean(store))); } catch { } };
  // Migration v0.6 : Football devient une sous-catégorie de Sport ; sélection par sous-catégories
  [0, 1].forEach(k => { const st = store.stats[k]; if (st && st.football) { const s = st.sport = st.sport || { pts: 0, pot: 0, n: 0 }; ['pts', 'pot', 'n'].forEach(x => s[x] += st.football[x]); delete st.football; }
    const pc = ((store.prof[k] || {}).cats) || {}; if (pc.football) { const s = pc.sport = pc.sport || { pts: 0, pot: 0, n: 0 }; ['pts', 'pot', 'n'].forEach(x => s[x] += pc.football[x]); delete pc.football; } });
  if (store.prefs.cats) { delete store.prefs.cats; store.prefs.subs = store.prefs.subs || []; }
  // Migration : amorce le profil joueur avec les stats déjà jouées
  if (!Object.keys(store.prof).length) [0, 1].forEach(k => Object.entries(store.stats[k] || {}).forEach(([cat, s]) => {
    const pr = store.prof[k] = store.prof[k] || { all: { pts: 0, pot: 0, n: 0 }, cats: {} };
    pr.cats[cat] = { pts: s.pts, pot: s.pot, n: s.n }; pr.all.pts += s.pts; pr.all.pot += s.pot; pr.all.n += s.n;
  }));
  // Migration v0.7 : profils nommés (avant, le profil suivait la case gauche/droite)
  if (!store.people) {
    store.people = {}; store.slot = ['j1', 'j2'];
    [0, 1].forEach(k => { store.people['j' + (k + 1)] = { name: store.players[k] || 'Joueur ' + (k + 1), stats: store.stats[k] || {}, subStats: store.subStats[k] || {}, prof: store.prof[k] || null }; });
    Object.values(store.ratings).forEach(r => ['0', '1'].forEach(k => { if (k in r) { r['j' + (+k + 1)] = r[k]; delete r[k]; } }));
  }
  const newProf = () => ({ all: { pts: 0, pot: 0, n: 0 }, cats: {}, subs: {} });
  const MAXP = 6;
  const saved = () => Object.entries(store.people).filter(([, pp]) => !pp.guest).sort((a, b) => a[1].name.localeCompare(b[1].name, 'fr', { sensitivity: 'base' }));
  const newId = () => 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  // Invité : profil temporaire (non enregistré), supprimé dès qu'il quitte la partie
  const newGuest = () => { const used = store.slot.map(id => store.people[id]).filter(pp => pp && pp.guest).map(pp => pp.name); let i = 1; while (used.includes('Invité ' + i)) i++; const id = 'g' + newId(); store.people[id] = { name: 'Invité ' + i, guest: true }; return id; };
  function bindSlots() {
    store.slot = [...new Set((store.slot || []).filter(id => store.people[id]))].slice(0, MAXP);
    for (const [id] of saved()) if (store.slot.length < 2 && !store.slot.includes(id)) store.slot.push(id);
    while (store.slot.length < 2) { const id = newId(); store.people[id] = { name: 'Joueur ' + (store.slot.length + 1) }; store.slot.push(id); }
    for (const id of Object.keys(store.people)) if (store.people[id].guest && !store.slot.includes(id)) delete store.people[id];
    store.players = []; store.stats = {}; store.subStats = {}; store.prof = {};
    store.slot.forEach((id, k) => { const pp = store.people[id]; pp.stats = pp.stats || {}; pp.subStats = pp.subStats || {}; pp.prof = pp.prof || newProf();
      store.players[k] = pp.name; store.stats[k] = pp.stats; store.subStats[k] = pp.subStats; store.prof[k] = pp.prof; });
    save();
  }
  bindSlots();
  let DATA = null, G = null, timer = null, wake = null;
  let openCat = null;
  const COLORS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
  let statSel = null;

  /* ---------- Sons (Web Audio, générés : hors ligne) ---------- */
  let AC = null;
  const audio = () => { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (C) AC = new C(); } if (AC && AC.state === 'suspended') AC.resume(); return AC; };
  function tone(freq, dur, { type = 'sine', vol = 0.3, to = null, at = 0 } = {}) {
    const ac = audio(); if (!ac || !store.prefs.sound) return;
    const t0 = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0); if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, vol) {
    const ac = audio(); if (!ac || !store.prefs.sound) return;
    const b = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 900; g.gain.value = vol; s.buffer = b; s.connect(f).connect(g).connect(ac.destination); s.start();
  }
  function buzzer() { // buzzer de jeu télé : son grave tenu, deux ondes carrées désaccordées
    const ac = audio(); if (!ac || !store.prefs.sound) return; const t0 = ac.currentTime, g = ac.createGain(), f = ac.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1800; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02); g.gain.setValueAtTime(0.22, t0 + 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
    f.connect(g).connect(ac.destination); [146, 151].forEach(fr => { const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = fr; o.connect(f); o.start(t0); o.stop(t0 + 0.9); });
  }
  const SFX = {
    tick: () => tone(880, 0.09, { vol: 0.25 }),
    last: () => tone(1320, 0.22, { type: 'square', vol: 0.22 }),
    zero: () => (store.prefs.endSnd === 'buzz' ? buzzer() : (tone(1046, 1.5, { vol: 0.3 }), tone(2093, 0.8, { vol: 0.08 }), tone(2887, 0.45, { vol: 0.04 }))),
    bomb: () => { noise(0.7, 0.9); tone(160, 0.6, { type: 'square', vol: 0.3, to: 40 }); },
    hit: p => tone(p >= 5 ? 1046 : p >= 2 ? 784 : 659, 0.12, { vol: 0.12, type: 'triangle' }),
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, { at: i * 0.12, vol: 0.18, type: 'triangle' })),
  };
  const buzz = p => { if (navigator.vibrate) navigator.vibrate(p); };
  const keepAwake = async on => { try { if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); else if (!on && wake) { await wake.release(); wake = null; } } catch { } };

  const boot = d => { DATA = d; if (!store.prefs.tuto && !Object.keys(store.seen).length) tuto(0); else home(); };
  if (window.NEUF_DATA) setTimeout(() => boot(window.NEUF_DATA));
  else fetch('questions.json').then(r => r.json()).then(boot).catch(() => { $app.innerHTML = '<p style="color:#fff">Impossible de charger questions.json</p>'; });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });


  // Tutoriel : 3 écrans au premier lancement (aucune question encore vue), puis via « Aide » sur l'accueil
  const TUTO = [
    ['🎯', 'Le principe', `<p>Chaque question demande de <b>citer 9 choses</b>. Les 9 réponses sont cachées et un chrono tourne : dites-en le plus possible à voix haute avant la fin.</p>
      <div class="tdemo"><p class="q sm">Citez 9 pays d'Amérique du Sud</p><div class="list"><div class="ans hit"><span>✔ Brésil</span><b>1</b></div><div class="ans hit"><span>✔ Pérou</span><b>1</b></div><div class="ans veil"><span class="blur">████████</span><b>2</b></div><div class="ans veil"><span class="blur">██████</span><b>5</b></div></div></div>`],
    ['⭐', 'Les points', `<p>Chaque réponse vaut <b>1, 2 ou 5 points</b> : plus elle est rare, plus elle rapporte.</p>
      <p>💣 Une <b>bombe</b> se cache aussi : une réponse piège qui a l'air juste mais ne l'est pas. La dire coûte <b>5 points</b>.</p>
      <p>💡 Un joueur a eu besoin d'un <b>indice</b> ? On touche sa réponse <b>une 2e fois</b> : elle ne vaut plus que la moitié des points, arrondie au-dessus (réglable). Un 3e toucher l'annule.</p>
      <div class="tdemo"><div class="list"><div class="ans"><span>Argentine</span><b>1</b></div><div class="ans"><span>Uruguay</span><b>2</b></div><div class="ans hit hint"><span>💡 Suriname</span><b><s>5</s>3</b></div><div class="ans bomb"><span>💣 Mexique</span><b>−5</b></div></div></div>`],
    ['🎮', 'Les modes', `<p><b>⚔️ Battle</b> : compétition, chacun son tour, le plus de points gagne. Sur un seul téléphone, c'est le joueur suivant qui le tient et touche les réponses dites.</p>
      <p><b>🎤 Quiz libre</b> : pour le plaisir, sans points. Une personne lit les questions et coche, les autres répondent.</p>
      <p>Les deux se jouent sur <b>📱 1 téléphone</b> (on se le passe) ou <b>🌐 En ligne</b> (chacun le sien, avec un code de 4 lettres).</p>`],
  ];
  function tuto(i) {
    const [ic, ti, body] = TUTO[i], last = i === TUTO.length - 1;
    view(`<div class="tuto"><p class="tstep">${TUTO.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</p>
      <section class="card"><div class="tic">${ic}</div><h2 class="center">${ti}</h2>${body}</section>
      <button class="cta" id="tnx">${last ? "▶ C'est parti !" : 'Suivant →'}</button>
      ${last ? (i ? '<button class="ghost" id="tpv">← Précédent</button>' : '') : `<button class="ghost" id="tsk">Passer</button>`}</div>`, 'tutorial');
    const done = () => { store.prefs.tuto = true; save(); home(); };
    $('#tnx').onclick = () => last ? done() : tuto(i + 1);
    if ($('#tsk')) $('#tsk').onclick = done;
    if ($('#tpv')) $('#tpv').onclick = () => tuto(i - 1);
  }

  const TX = () => DATA.taxonomy;
  const catIcon = c => (TX()[c] || {}).icon || '❓';
  const catName = c => (TX()[c] || {}).label || c;
  const subName = q => (((TX()[q.cat] || {}).subs || {})[q.sub] || [q.sub])[0];
  const catLabel = q => `${catIcon(q.cat)} ${esc(catName(q.cat))}${q.sub ? ` › ${esc(subName(q))}` : ''}`;
  const allSubs = c => Object.keys(TX()[c].subs).map(s => c + '/' + s);
  const poolFor = subs => DATA.questions.filter(q => TX()[q.cat] && !store.removed.includes(q.id) && (!subs.length || subs.includes(subKey(q))));
  const P = k => esc(store.players[k]);
  const who = k => `<span class="who ${COLORS[k]}">${P(k)}</span>`;
  // stay = mise à jour sur place (réglages de l'accueil) : ni animation d'entrée ni retour en haut de page
  // Remplace seulement les nœuds qui ont changé (évite de redessiner tout l'écran)
  const morph = (a, b, depth) => {
    if (a.outerHTML === b.outerHTML) return;
    if (depth > 0 && a.tagName === b.tagName && a.children.length === b.children.length && a.children.length && a.childNodes.length === b.childNodes.length) {
      [...a.attributes].forEach(x => { if (!b.hasAttribute(x.name)) a.removeAttribute(x.name); });
      [...b.attributes].forEach(x => { if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); });
      const ac = [...a.childNodes], bc = [...b.childNodes];
      ac.forEach((n, i) => { if (n.nodeType === 1) morph(n, bc[i], depth - 1); else if (n.textContent !== bc[i].textContent) n.textContent = bc[i].textContent; });
    } else a.replaceWith(b);
  };
  const view = (html, cls = '', stay = false) => {
    $$('.confetti,.float').forEach(e => e.remove());
    if (stay && cls && cls.split(' ').every(c => $app.classList.contains(c))) {
      const t = document.createElement('div'); t.innerHTML = html; $app.classList.add('still');
      const ac = [...$app.children], bc = [...t.children];
      if (ac.length === bc.length) { ac.forEach((n, i) => morph(n, bc[i], 6)); return; }
      const y = window.scrollY; $app.innerHTML = html; window.scrollTo(0, y); return;
    }
    $app.className = cls; $app.innerHTML = html; window.scrollTo(0, 0);
  };
  const stepper = (id, val, unit) => `<div class="stepper" data-id="${id}"><button class="st" data-d="-1">−</button><span><b id="${id}">${val}</b> ${unit}</span><button class="st" data-d="1">+</button></div>`;

  /* ---------- Accueil ---------- */
  let cfgOpen = true, cfgAuto = true, mode = 'one';   // réglages ouverts par défaut si l'écran le permet, puis au choix de l'utilisateur            // mode : 'one' | 'online' | 'anim' — imposé avant de lancer, non mémorisé
  const MODE_DESC = { 'battle/one': '🏆 Compétition : chacun son tour, sur ce seul téléphone.', 'battle/online': '🏆 Compétition : chacun sur son téléphone ; celui qui répond voit ce qu’il a déjà trouvé.', 'libre/one': '🤝 Pour le plaisir, sans points : une personne lit les questions, les autres répondent.', 'libre/online': '🤝 Pour le plaisir, sans points : l’animateur coche sur son téléphone, les autres voient les réponses trouvées.' };
  const MODES = [['battle', '⚔️', 'Battle'], ['libre', '🎤', 'Quiz libre']], WHERES = [['one', '📱', '1 téléphone'], ['online', '🌐', 'En ligne']];
  let kind = 'battle', where = 'one';
  const setMode = () => { mode = kind === 'battle' ? where : 'anim'; };
  const animPool = () => poolFor(store.prefs.subs).filter(q => store.prefs.animLvl !== 'easy' || q.lvl === 'facile');
  const CAT_SHORT = { sport: 'Sport', arts: 'Arts', divertissement: 'Culture pop', histoire: 'Histoire', geo: 'Géo', gastro: 'Gastro', science: 'Sciences', divers: 'Société' };
  let homeGap = 0;                               // espace ajouté entre les sections de l'accueil, selon la place libre
  function fitHome() {
    if (!$app.classList.contains('home')) return;
    if (!openCat) {
      $app.style.setProperty('--hg', '0px');
      const d = $('#cfg'), over = () => { const nv = $('.tabs.icons'); return nv && nv.getBoundingClientRect().bottom + window.scrollY + 6 > window.innerHeight; };
      if (cfgAuto && d) { d.open = true; if (over()) d.open = false; cfgOpen = d.open; }
      const n = $$('.sp').length + 1, nav = $('.tabs.icons'), slack = window.innerHeight - 6 - (nav ? nav.getBoundingClientRect().bottom + window.scrollY : window.innerHeight);
      homeGap = Math.max(0, Math.min(16, Math.floor(slack / n)));
    }
    $app.style.setProperty('--hg', homeGap + 'px');
  }
  window.addEventListener('resize', fitHome);
  function home(stay = false) {
    if ((window.LISTO || {}).animCast && window.LISTO.animStop) return window.LISTO.animStop();   // quiz libre en ligne : on ferme la partie, puis retour ici
    clearInterval(timer); keepAwake(false);
    const pf = store.prefs, pool = poolFor(pf.subs), total = DATA.questions.length - store.removed.length, need = store.slot.length * pf.n;
    const apl = mode === 'anim' ? animPool().length : 0, short = mode === 'one' && pool.length < need;
    const ok = mode === 'one' ? !short : mode === 'online' ? pool.length > 0 : mode === 'anim' ? apl > 0 : false;
    const sum = mode === 'anim' ? `questions à l'infini · ${pf.seconds} s · ${pf.animLvl === 'easy' ? 'plutôt faciles' : 'toutes difficultés'}` : `${pf.n} q./joueur · ${pf.seconds} s · adapt. ${ADAPT_LABEL[pf.hcap].toLowerCase()}`;
    view(`
      <header class="hero ${mode ? 'picked' : ''}"><div class="logo"><svg width="42" height="42" style="border-radius:18px;display:block" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5b21b6"/></linearGradient></defs><rect width="512" height="512" fill="url(#lg)"/><circle cx="256" cy="280" r="136" fill="none" stroke="#ffffff33" stroke-width="30"/><circle cx="256" cy="280" r="136" fill="none" stroke="#14b8a6" stroke-width="30" stroke-linecap="round" stroke-dasharray="640 1000" transform="rotate(-90 256 280)"/><rect x="226" y="100" width="60" height="34" rx="10" fill="#fff"/><path d="M196 282l40 40 80-88" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div><h1>Listo !</h1><p class="sub">9 réponses à trouver. 1 bombe à éviter.</p></div></header>
<i class="sp sp2"></i>
      <p class="mtitle">${mode ? 'Mode de jeu' : '👇 Choisis un mode de jeu'}</p>
      <div class="modes two" id="modes">${MODES.map(([k, i, l]) => `<button data-m="${k}" class="${kind === k ? 'on' : ''}" aria-pressed="${kind === k}"><i>${i}</i>${l}</button>`).join('')}</div>
      <div class="seg wh" id="wh">${WHERES.map(([k, i, l]) => `<button data-w="${k}" class="${where === k ? 'on' : ''}" aria-pressed="${where === k}">${i} ${l}</button>`).join('')}</div>
      <p class="mdesc">${MODE_DESC[kind + '/' + where]}</p>
<i class="sp"></i>
      ${mode === 'one' ? `<section class="card ${store.slot.length > 3 ? 'many' : ''}">
        <div class="head"><h2>Joueurs <span class="small">${store.slot.some(id => /^(Joueur|Invité) \d+$/.test(store.people[id].name)) ? '· ✏️ = vos prénoms' : '· ordre de jeu'}</span></h2>${store.slot.length < MAXP ? '<button class="sm addp" id="addp">＋ Ajouter</button>' : `<span class="small">${MAXP}/${MAXP}</span>`}</div>
        ${store.slot.map((id, k) => `<div class="prow"><i class="dot ${COLORS[k]}"></i><select data-k="${k}">${saved().map(([sid, pp]) => `<option value="${sid}" ${id === sid ? 'selected' : ''}>${esc(pp.name)}</option>`).join('')}${store.people[id].guest ? `<option value="${id}" selected>👤 ${esc(store.people[id].name)} (non enregistré)</option>` : ''}<option value="__guest">👤 Nouvel invité (non enregistré)</option><option value="+">＋ Nouveau profil…</option></select><button class="ib ren" data-ren="${k}" aria-label="Renommer ${esc(store.people[id].name)}" title="Renommer">✏️</button>${k ? `<button class="ib" data-up="${k}" aria-label="Monter"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>` : '<span class="ib0"></span>'}${store.slot.length > 2 ? `<button class="ib" data-rm="${k}" aria-label="Retirer">✕</button>` : ''}</div>`).join('')}
      </section>` : ''}
<i class="sp"></i>
      <p class="mtitle row"><span>Choisis les catégories</span><span class="qcount">${mode === 'anim' ? apl : pool.length} / ${total} q.</span></p>
      <section class="card catcard">
        <div class="cgrid" id="cats">
          <span class="cc"><button class="ccm ${pf.subs.length === 0 ? 'on' : ''}" data-c=""><i>✨</i>Toutes</button></span>
          ${Object.keys(TX()).map(c => { const all = allSubs(c), k = all.filter(x => pf.subs.includes(x)).length;
            return `<span class="cc"><button class="ccm ${k === all.length ? 'on' : k ? 'part' : ''}" data-c="${c}" title="${esc(catName(c))}"><i>${catIcon(c)}</i>${esc(CAT_SHORT[c] || catName(c))}${k && k < all.length ? ` <small>${k}/${all.length}</small>` : ''}</button><button class="cco ${openCat === c ? 'open' : ''}" data-o="${c}" aria-label="Sous-catégories de ${esc(catName(c))}">▾</button></span>`; }).join('')}
        </div>
        <div class="subs" ${openCat ? '' : 'hidden'}>${openCat ? `<p class="small">${catIcon(openCat)} ${esc(catName(openCat))} : choisis des sous-catégories</p><div class="chips" id="subs">${Object.entries(TX()[openCat].subs).map(([s, v]) => { const key = openCat + '/' + s, n = DATA.questions.filter(q => subKey(q) === key && !store.removed.includes(q.id)).length; return `<button class="chip ${pf.subs.includes(key) ? 'on' : ''}" data-s="${key}">${esc(v[0])} <small>${n}</small></button>`; }).join('')}</div>` : ''}</div>
      </section>
<i class="sp"></i>
      <section class="card cfgcard"><details class="cfg" id="cfg" ${cfgOpen ? 'open' : ''}><summary><span>⚙️ Réglages</span><span class="small">${sum}</span><span class="small fold">▲ replier</span></summary>
        <div class="cfgrow2">${mode === 'anim' ? `<div class="setting"><span>Niveau</span><div class="seg" id="alv">${[['all', 'Toutes'], ['easy', 'Plutôt faciles']].map(([k, l]) => `<button data-l="${k}" class="${(pf.animLvl || 'all') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : `<div class="setting"><span>Questions / joueur</span>${stepper('n', pf.n, 'q./joueur')}</div>`}
        <div class="setting"><span>Chrono</span>${stepper('s', pf.seconds, 's')}</div></div>
        ${mode === 'anim' ? '' : `<div class="setting"><span>Adaptatif <button class="info" id="hi">?</button></span>
          <div class="seg" id="hc">${Object.keys(ADAPT).map(k => `<button data-h="${k}" class="${pf.hcap === k ? 'on' : ''}">${{ off: 'Non', light: 'Léger', normal: 'Normal', strong: 'Fort' }[k]}</button>`).join('')}</div></div>`}
        ${mode === 'anim' ? '' : `<div class="setting"><span>💡 Avec indice</span><div class="seg" id="hv">${Object.entries(HINT).map(([k, [l]]) => `<button data-v="${k}" class="${(pf.hint || 'half') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`}
        ${pf.sound ? `<div class="setting"><span>Son de fin</span><div class="seg" id="es">${[['ding', '🔔 Ding'], ['buzz', '📢 Buzzer']].map(([k, l]) => `<button data-e="${k}" class="${(pf.endSnd || 'ding') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
        <p class="small" id="hinfo" hidden>Le jeu apprend, pour chacun et pour chaque thème, votre taux de réussite, et estime la difficulté de chaque question (d'après ses points, puis vos résultats et vos notes). Plus tu réussis un thème, plus tes questions de ce thème sont dures, indépendamment de l'autre joueur. Les points restent bruts et l'écart de points possibles reste ≤ 10 %. L'effet monte progressivement : nul au départ, plein après ${RAMP} questions jouées. ${mode === 'one' ? handicapStatus() : ''}</p>
      </details></section>
      ${short ? `<div class="warnbox">Pas assez de questions pour ${pf.n} par joueur à ${store.slot.length} (${need} nécessaires, ${pool.length} dispo). Élargis les catégories ou réduis le nombre.</div>` : ''}
      ${mode === 'anim' && !apl ? `<div class="warnbox">Aucune question disponible avec ces catégories et ce niveau.</div>` : ''}
<i class="sp"></i>
      <button class="cta" id="go" ${ok ? '' : 'disabled'}>${mode ? '▶ Lancer la partie' : '▶ Lancer la partie <small>· choisis un mode</small>'}</button>
<i class="sp"></i>
      <nav class="tabs icons"><button id="hlp"><i>❓</i>Règles</button><button id="st"><i>📊</i>Stats</button><button id="dt"><i>🗂️</i>Données</button><button id="snd"><i>${pf.sound ? '🔊' : '🔇'}</i>${pf.sound ? 'Son' : 'Muet'}</button></nav>`, 'home', stay);
    fitHome();
    $('#cfg').ontoggle = () => { if ($('#cfg').open === cfgOpen) return; cfgOpen = $('#cfg').open; cfgAuto = false; fitHome(); };
    const readNames = () => { };
    $$('.prow select').forEach(sel => sel.onchange = e => {
      const k = +sel.dataset.k; let id = e.target.value;
      if (id === '+') { const n = (prompt('Nom du nouveau profil') || '').trim().slice(0, 16); if (!n) return home(true); id = newId(); store.people[id] = { name: n }; }
      if (id === '__guest') id = newGuest();
      const j = store.slot.indexOf(id); if (j >= 0 && j !== k) store.slot[j] = store.slot[k];
      store.slot[k] = id; bindSlots(); home(true);
    });
    $$('[data-ren]').forEach(b => b.onclick = () => { const pp = store.people[store.slot[+b.dataset.ren]], n = (prompt(pp.guest ? 'Prénom du joueur (il sera enregistré comme profil)' : 'Nouveau nom', pp.guest ? '' : pp.name) || '').trim().slice(0, 16); if (!n) return; pp.name = n; delete pp.guest; bindSlots(); home(true); });
    $$('[data-up]').forEach(b => b.onclick = () => { const k = +b.dataset.up; [store.slot[k - 1], store.slot[k]] = [store.slot[k], store.slot[k - 1]]; bindSlots(); home(true); });
    $$('[data-rm]').forEach(b => b.onclick = () => { store.slot.splice(+b.dataset.rm, 1); bindSlots(); home(true); });
    if ($('#addp')) $('#addp').onclick = () => { const free = saved().find(([id]) => !store.slot.includes(id)); store.slot.push(free ? free[0] : newGuest()); bindSlots(); home(true); };
    if ($('#hv')) $('#hv').onclick = e => { const b = e.target.closest('button'); if (!b) return; pf.hint = b.dataset.v; save(); home(true); };
    $$('.stepper').forEach(s => s.onclick = e => {
      const b = e.target.closest('.st'); if (!b) return; const id = s.dataset.id, d = +b.dataset.d;
      if (id === 'n') pf.n = Math.max(1, Math.min(10, pf.n + d)); else pf.seconds = Math.max(15, Math.min(180, pf.seconds + d * 15));
      readNames(); save(); home(true);
    });
    $('#cats').onclick = e => {
      const b = e.target.closest('button'); if (!b) return; readNames();
      if (b.dataset.o) { openCat = openCat === b.dataset.o ? null : b.dataset.o; return home(true); }
      const c = b.dataset.c; if (!c) { pf.subs = []; openCat = null; }
      else { const all = allSubs(c), full = all.every(x => pf.subs.includes(x)); pf.subs = full ? pf.subs.filter(x => !all.includes(x)) : [...new Set([...pf.subs, ...all])]; }
      save(); home(true);
    };
    if ($('#subs')) $('#subs').onclick = e => { const b = e.target.closest('button'); if (!b) return; readNames(); const k = b.dataset.s; pf.subs = pf.subs.includes(k) ? pf.subs.filter(x => x !== k) : [...pf.subs, k]; save(); home(true); };
    $('#modes').onclick = e => { const b = e.target.closest('button'); if (!b || kind === b.dataset.m) return; kind = b.dataset.m; setMode(); home(true); };
    $('#wh').onclick = e => { const b = e.target.closest('button'); if (!b || where === b.dataset.w) return; where = b.dataset.w; setMode(); home(true); };
    if ($('#alv')) $('#alv').onclick = e => { const b = e.target.closest('button'); if (!b) return; pf.animLvl = b.dataset.l; save(); home(true); };
    if ($('#hc')) $('#hc').onclick = e => { const b = e.target.closest('button'); if (!b) return; readNames(); pf.hcap = b.dataset.h; save(); home(true); };
    if ($('#hi')) $('#hi').onclick = () => { $('#hinfo').hidden = !$('#hinfo').hidden; };
    if ($('#es')) $('#es').onclick = e => { const b = e.target.closest('button'); if (!b) return; readNames(); pf.endSnd = b.dataset.e; save(); SFX.zero(); home(true); };
    $('#snd').onclick = () => { readNames(); pf.sound = !pf.sound; save(); if (pf.sound) SFX.hit(5); home(true); };
    $('#go').onclick = () => { if (!ok) return; readNames(); audio(); if (mode === 'one') startRound(); else if (mode === 'online') window.LISTO.online(); else if (where === 'online') window.LISTO.online('anim'); else animStart(); };
    $('#st').onclick = () => { readNames(); stats(); };
    $('#hlp').onclick = () => tuto(0);
    $('#dt').onclick = () => { readNames(); data(); };
  }
  function handicapStatus() {
    return `Aujourd'hui : ${store.slot.map((_, k) => `${P(k)} ${Math.round(confidenceOf(store.prof, k) * 100)} %`).join(', ')}.`;
  }

  /* ---------- Manche ---------- */
  function startRound() {
    const pf = store.prefs, dmap = difficultyMap(DATA.questions, store.qres, store.ratings);
    const N = store.slot.length, r = pickRoundN(poolFor(pf.subs), store.seen, N, pf.n, 0.10, costFn(store.prof, dmap, pf.hcap));
    if (!r) return home();
    const order = [];
    for (let i = 0; i < pf.n; i++) for (let k = 0; k < N; k++) order.push({ p: k, q: r.hands[k][(i + k) % pf.n] });   // décalage : au même tour, les joueurs n'ont pas la même catégorie
    G = { N, order, i: 0, totals: Array(N).fill(0), pots: r.hands.map(h => h.reduce((s, q) => s + pot(q), 0)), results: [], dmap };
    intro();
  }
  const progress = () => `<div class="dots">${G.order.map((o, i) => `<i class="${COLORS[o.p]} ${i < G.i ? 'done' : i === G.i ? 'now' : ''}"></i>`).join('')}</div>`;
  const scoreBoard = turn => `<div class="score ${G.N > 3 ? 'many' : ''}">${G.totals.map((_, k) => `<div class="${COLORS[k]} ${turn === k ? 'turn' : ''}"><span>${P(k)}</span><big data-k="${k}">${G.totals[k]}</big></div>`).join('')}</div>`;
  const bombOf = q => (store.fixes[q.id] || {}).bomb || q.forbidden.t;
  // Types de signalement : chacun vise une partie distincte de la question
  const KINDS = [['question', 'Question ambiguë ou mal formulée'], ['wrong', 'Une réponse attendue est fausse'], ['missing', 'Une bonne réponse importante manque'], ['points', 'Points (1/2/5) mal répartis'], ['bomb', 'Bombe fausse, contestable ou pas tentante'], ['other', 'Autre']];
  const kindName = k => (KINDS.find(x => x[0] === k) || [k, k])[1];
  const reportForm = (fx, withBomb) => `<div class="fix"><p class="lab">⚑ Signaler un problème <small>Seulement si la question ou une réponse pose problème. Pas besoin pour la note de difficulté.</small></p>
      <div class="chips" id="rk">${KINDS.map(([k, l]) => `<button class="chip ${(fx.kinds || []).includes(k) ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
      <label class="f">Précisions (quelle réponse, pourquoi, source si vous en avez une)</label>
      <textarea id="fxc" rows="3" maxlength="600">${esc(fx.comment || '')}</textarea>
      ${withBomb ? `<label class="f">Bombe de remplacement (facultatif, appliquée tout de suite sur ce téléphone)</label><input type="text" id="fxb" maxlength="60" value="${esc(fx.bomb || '')}" placeholder="ex. une erreur tentante">` : ''}
      <button class="sec" id="fxs" disabled>${fx.at ? '✔ Signalement enregistré' : 'Envoyer le signalement'}</button></div>`;
  // Le bouton ne s'active que lorsqu'il y a quelque chose à signaler (type coché, précision ou bombe) ; tout se met à jour sur place
  const bindReportForm = onSave => {
    const btn = $('#fxs'), has = () => $$('#rk .chip.on').length || $('#fxc').value.trim() || ($('#fxb') && $('#fxb').value.trim());
    const upd = () => { btn.classList.remove('done'); btn.disabled = !has(); if (!btn.disabled) btn.textContent = btn.dataset.done ? 'Mettre à jour le signalement' : 'Envoyer le signalement'; };
    if (/enregistré/.test(btn.textContent)) { btn.dataset.done = '1'; btn.classList.add('done'); }
    $('#rk').onclick = e => { const b = e.target.closest('button'); if (b) { b.classList.toggle('on'); upd(); } };
    $('#fxc').oninput = upd; if ($('#fxb')) $('#fxb').oninput = upd;
    btn.onclick = () => { onSave({ kinds: $$('#rk .chip.on').map(b => b.dataset.kind), comment: $('#fxc').value.trim(), bomb: $('#fxb') ? $('#fxb').value.trim() : undefined }); btn.dataset.done = '1'; btn.disabled = true; btn.classList.add('done'); btn.textContent = '✔ Signalement enregistré'; };
  };
  // Note de difficulté : boutons mis à jour sur place (pas de redessin de l'écran : ni flash, ni retour en haut)
  const markRate = (box, v) => { box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); const m = $('#rsaved'); if (m) { m.textContent = v ? '✔ Note enregistrée, rien d’autre à faire' : 'Note retirée'; m.classList.add('show'); } };
  const rateHead = txt => `<p class="lab">⭐ ${txt} <small>Facultatif. Enregistrée dès que tu touches un choix.</small></p>`;
  const bombRefresh = q => { const sp = $('.list .ans.bomb span'); if (sp) sp.textContent = '💣 ' + bombOf(q); };
  const removedBtn = () => { const b = $('#rm'); if (b) { b.disabled = true; b.textContent = 'Question retirée'; } };
  const noteHtml = note => note ? `<p class="small qnote" onclick="this.classList.toggle('open')">ℹ️ ${esc(note)}</p>` : '';
  // Enregistre (ou fusionne) un signalement sur la question
  // Journal des retours pour Claude : une entrée par (question, personne), marquée « envoyée » ou non
  store.journal = store.journal || {};
  if (!Object.keys(store.journal).length) Object.entries(store.fixes).forEach(([id, f]) => { if ((f.kinds || []).length || f.comment || f.bomb) store.journal[id + '|(avant)'] = { qid: id, by: '(signalement antérieur)', kinds: f.kinds || [], comment: f.comment || '', bomb: f.bomb || '', at: f.at, sent: false }; });
  const RATE_NAME = { easy: 'Facile', ok: 'Normale', hard: 'Dure' };
  function fb(qid, by, patch) {
    const k = qid + '|' + by, e = Object.assign({ qid, by }, store.journal[k] || {}, patch, { at: new Date().toISOString(), sent: false });
    ['rate', 'comment', 'bomb'].forEach(f => { if (!e[f]) delete e[f]; }); if (!e.kinds || !e.kinds.length) delete e.kinds;
    if (!e.rate && !e.kinds && !e.comment && !e.bomb) delete store.journal[k]; else store.journal[k] = e;
    save();
  }
  // Texte lisible (à coller dans la conversation) : regroupé par question
  function feedbackText(title, entries, results = [], names = []) {
    const qs = DATA.questions, byId = id => qs.find(x => x.id === id) || { q: '(question absente de cette version)', forbidden: { t: '?' } };
    const ids = [...new Set([...results.map(r => r.q.id), ...entries.map(e => e.qid)])];
    const lines = [`${title} — ${new Date().toISOString().slice(0, 10)} — Listo ${APP_V}`];
    if (names.length) lines.push('Joueurs : ' + names.join(', '));
    lines.push(`${entries.filter(e => e.rate).length} notes · ${entries.filter(e => e.kinds || e.comment || e.bomb).length} signalements`, '');
    ids.forEach(id => {
      const q = byId(id); lines.push(`[${id}] ${q.q}`);
      results.filter(r => r.q.id === id).forEach(r => lines.push(`- Jouée par ${r.name} : ${r.raw} pts / ${pot(q)} possibles${r.found != null ? `, ${r.found}/9 trouvées${r.hints && r.hints.length ? ` dont ${r.hints.length} avec indice (${r.hints.join(', ')})` : ''}${r.boom ? ', bombe touchée' : ''}` : ''}`));
      const es = entries.filter(e => e.qid === id), rates = es.filter(e => e.rate);
      if (rates.length) lines.push('- Notes : ' + rates.map(e => `${e.by} = ${RATE_NAME[e.rate] || e.rate}`).join(' ; '));
      es.filter(e => e.kinds || e.comment || e.bomb).forEach(e => lines.push(`- Signalement (${e.by}) : ${(e.kinds || []).map(kindName).join(' ; ') || 'non précisé'}${e.comment ? ` — « ${e.comment.replace(/\n/g, ' / ')} »` : ''}${e.bomb ? ` — bombe proposée : ${e.bomb} (actuelle : ${q.forbidden.t})` : ''}`));
      lines.push('');
    });
    return lines.join('\n').trim();
  }
  function copyText(t) {
    const ok = () => alert('Copié ✔\n\nOuvre ta conversation avec Claude et colle le texte (appui long › Coller).');
    if (navigator.clipboard && window.isSecureContext !== false) navigator.clipboard.writeText(t).then(ok, () => prompt('Copie ce texte :', t)); else prompt('Copie ce texte :', t);
  }
  const feedbackCard = (n, idCopy) => `<section class="card fbcard"><h2>📮 Retours pour Claude</h2>
      <p class="small">${n.notes} note${n.notes > 1 ? 's' : ''} · ${n.reps} signalement${n.reps > 1 ? 's' : ''} pendant cette partie. Le compte rendu liste aussi les questions jouées et les scores.</p>
      <button class="sec" id="${idCopy}">📋 Copier le compte rendu de la partie</button>
      <p class="small">Puis colle-le dans ta conversation avec Claude. Tout reste aussi dans 🗂️ Données › Retours pour Claude.</p></section>`;
  function saveReport(q, r, by, jby) {
    fb(q.id, jby || by || '?', { kinds: r.kinds, comment: r.comment, bomb: r.bomb || '' });
    const old = store.fixes[q.id] || {}, bomb = r.bomb !== undefined ? r.bomb : old.bomb || '';
    const comment = by ? [old.comment, r.comment ? `${by} : ${r.comment}` : ''].filter(Boolean).join('\n') : r.comment;
    const kinds = by ? [...new Set([...(old.kinds || []), ...r.kinds])] : r.kinds;
    if (!bomb && !comment && !kinds.length) { delete store.fixes[q.id]; save(); return; }
    store.fixes[q.id] = { kinds, comment, bomb, at: new Date().toISOString(), original: q.forbidden.t };
    save();
  }
  const itemsOf = q => { const k = q.person ? nameKey : t => t; return [...q.answers.map(a => ({ t: a.t, p: a.p, bomb: false })).sort((a, b) => k(a.t).localeCompare(k(b.t), 'fr', { sensitivity: 'base' })), { t: bombOf(q), p: -5, bomb: true }]; };
  // Indices (0.20) : 1 toucher = trouvée seul, 2 = trouvée avec indice (moitié des points, arrondie au-dessus), 3 = annulée ; pas d'indice sur la bombe
  const HINT = { half: ['Moitié', p => Math.ceil(p / 2)], minus: ['−1 pt', p => p - 1], one: ['1 pt', () => 1], zero: ['0 pt', () => 0] };
  const hintPts = p => (HINT[store.prefs.hint] || HINT.half)[1](p);   // réglage « Réponse avec indice » (Battle), moitié arrondie au-dessus par défaut
  const ptsOf = (it, h) => it.bomb ? it.p : h ? hintPts(it.p) : it.p;
  const sumPts = (items, hit, help) => [...hit].reduce((s, i) => s + ptsOf(items[i], help.has(i)), 0);
  const cycle = (items, hit, help, i) => { if (!hit.has(i)) { hit.add(i); return 1; } if (!items[i].bomb && !help.has(i)) { help.add(i); return 2; } hit.delete(i); help.delete(i); return 0; };
  const ansIn = (it, st) => `<span>${it.bomb ? '💣 ' : st === 2 ? '💡 ' : ''}${esc(it.t)}</span><b>${it.bomb ? '−5' : st === 2 ? `<s>${it.p}</s>${it.hp ?? hintPts(it.p)}` : it.p}</b>`;
  const ansCls = (it, st, rev) => `ans${it.bomb ? ' bomb' : ''}${st === 1 ? ' hit' : st === 2 ? ' hit hint' : rev && !it.bomb ? ' miss' : ''}`;
  const setAns = (b, it, st) => { b.className = ansCls(it, st); b.innerHTML = ansIn(it, st); };
  const stOf = (hit, help, i) => hit.has(i) ? (help.has(i) ? 2 : 1) : 0;
  const nextSt = (it, cur) => cur === 0 ? 1 : cur === 1 && !it.bomb ? 2 : 0;
  const hintTxt = r => r.hints && r.hints.length ? ` · 💡 ${r.hints.length}` : '';

  function intro() {
    const t = G.order[G.i], other = (t.p + 1) % G.N, d = G.dmap[t.q.id] ?? 0.5;
    const lvl = d < 0.34 ? ['★☆☆', 'plutôt facile'] : d < 0.67 ? ['★★☆', 'moyenne'] : ['★★★', 'plutôt dure'];
    const adapt = (ADAPT[store.prefs.hcap] || 0) * confidenceOf(store.prof, t.p) > 0.05;
    view(`
      ${progress()}
      <section class="card">${scoreBoard(t.p)}</section>
      <section class="card turncard ${COLORS[t.p]}">
        <div class="cat">${catLabel(t.q)}</div>
        <p class="q">${esc(t.q.q)}</p>
        <p class="roles">${who(t.p)} répond · ${who(other)} tient le téléphone</p>
        <p class="hbadge">${lvl[0]} Question ${lvl[1]} dans ce thème${adapt ? ` · choisie selon le niveau de ${P(t.p)}` : ''}</p>
        <button class="cta big" id="play">▶ Jouer · ${store.prefs.seconds} s</button>
      </section>`, 'intro');
    $('#play').onclick = play;
  }

  function play() {
    const t = G.order[G.i], secs = store.prefs.seconds, items = itemsOf(t.q);
    const hit = new Set(), help = new Set(), end = Date.now() + secs * 1000; let done = false, auto = 0;
    const raw = () => sumPts(items, hit, help);
    const R = 52, C = 2 * Math.PI * R;
    view(`
      ${progress()}
      <section class="card playcard">
        <div class="playhead">
          <div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="bg"/><circle cx="60" cy="60" r="${R}" class="fg" id="rg" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg><b id="tm">${secs}</b></div>
          <div class="pq"><div class="cat">${catLabel(t.q)} · ${who(t.p)}</div><p class="q sm">${esc(t.q.q)}</p></div>
        </div>
        <div id="list" class="list">${items.map((it, i) => `<button class="ans ${it.bomb ? 'bomb' : ''}" data-i="${i}"><span>${it.bomb ? '💣 ' : ''}${esc(it.t)}</span><b>${it.bomb ? '−5' : it.p}</b></button>`).join('')}</div>
        <div class="playfoot"><span class="live"><b id="pts">0</b> pt · <span id="cnt">0</span>/9</span><button id="fin" class="sec">Terminer</button></div>
      </section>`, 'play');
    keepAwake(true);
    const finish = () => { if (done) return; done = true; clearInterval(timer); keepAwake(false); const r = raw(); record(t, r, hit, items, help); };
    $('#list').onclick = e => {
      const b = e.target.closest('.ans'); if (!b || done) return; const i = +b.dataset.i, it = items[i], st = cycle(items, hit, help, i), on = st === 1;
      setAns(b, it, st);
      $('#pts').textContent = raw(); $('#cnt').textContent = [...hit].filter(j => !items[j].bomb).length;
      if (st === 2) { floatText(b, '💡 +' + hintPts(it.p), false); buzz(15); }
      if (on) { floatText(b, it.bomb ? '−5' : '+' + it.p, it.bomb); if (it.bomb) { SFX.bomb(); buzz([80, 40, 80]); $app.classList.remove('shake'); void $app.offsetWidth; $app.classList.add('shake'); } else { SFX.hit(it.p); buzz(15); } }
      clearTimeout(auto); if ([...hit].filter(j => !items[j].bomb).length === 9) auto = setTimeout(finish, 1500);   // délai : laisse le temps d'un 2e toucher (indice)
    };
    $('#fin').onclick = finish;
    let lastSec = secs;
    timer = setInterval(() => {
      const left = Math.max(0, end - Date.now()), sec = Math.ceil(left / 1000);
      $('#tm').textContent = sec; $('#rg').style.strokeDashoffset = C * (1 - left / (secs * 1000));
      if (sec !== lastSec) { lastSec = sec; if (sec <= 10) $('.ring').classList.add('hot'); if (sec === 0) SFX.zero(); else if (sec <= 3) { SFX.last(); pulse(); } else if (sec <= 10) SFX.tick(); }
      if (left <= 0) { clearInterval(timer); timeUp('#fin'); }
    }, 100);
  }
  // Chrono écoulé : on ne clôt plus la question, on laisse cocher ce qui a été dit à temps, puis « Valider »
  const timeUp = (btn, msgSel) => { const r = $('.ring'); if (r) r.classList.add('over'); const tm = $('#tm'); if (tm) tm.textContent = '⏰';
    const b = $(btn); if (b) { b.textContent = '✔ Valider'; b.classList.add('go'); }
    const msg = '⏰ Temps écoulé : coche encore ce qui a été dit à temps, puis valide.', h = $('.playcard > p.small.center');
    if (h) { h.id = 'tup'; h.classList.add('tup'); h.textContent = msg; } else { const f = $('.playfoot'); if (f) f.insertAdjacentHTML('beforebegin', `<p class="small center tup" id="tup">${msg}</p>`); } };
  const pulse = () => { const r = $('.ring'); if (!r) return; r.classList.remove('pulse'); void r.offsetWidth; r.classList.add('pulse'); };
  function floatText(el, txt, bad) {
    const r = el.getBoundingClientRect(), f = document.createElement('div');
    f.className = 'float' + (bad ? ' bad' : ''); f.textContent = txt; f.style.left = (r.right - 60) + 'px'; f.style.top = (r.top + window.scrollY) + 'px';
    document.body.appendChild(f); setTimeout(() => f.remove(), 800);
  }

  // Enregistre une seule fois le résultat d'une question
  // Met à jour stats, profil, difficulté apprise et « déjà vues » pour le joueur de la case p (partagé avec le mode en ligne)
  // Ce que tout téléphone apprend d'un résultat : difficulté de la question et « déjà vue »
  function learn(q, raw, nh) {
    const r0 = store.qres[q.id] = store.qres[q.id] || { pts: 0, pot: 0, n: 0 };
    r0.pts += raw; r0.pot += pot(q); r0.n++; if (nh) r0.h = (r0.h || 0) + nh;   // h = réponses trouvées avec indice
    store.seen[q.id] = (store.seen[q.id] || 0) + 1;
  }
  // Crédite un résultat au profil d'une personne (stats, sous-stats, niveau)
  function credit(pid, q, raw) {
    const pp = store.people[pid]; if (!pp) return;
    const s = pp.stats = pp.stats || {}, c = s[q.cat] = s[q.cat] || { pts: 0, pot: 0, n: 0 };
    c.pts += raw; c.pot += pot(q); c.n++;
    const ss = pp.subStats = pp.subStats || {}, sc = ss[subKey(q)] = ss[subKey(q)] || { pts: 0, pot: 0, n: 0 };
    sc.pts += raw; sc.pot += pot(q); sc.n++;
    const w = { 0: pp.prof || newProf() }; updateProf(w, 0, q, raw, pot(q)); pp.prof = w[0];
  }
  function applyResult(p, q, raw, nh) { learn(q, raw, nh); credit(store.slot[p], q, raw); bindSlots(); }
  function record(t, raw, hit, items, help) {
    const bonus = 0;
    const found = [...hit].filter(j => !items[j].bomb).length, boom = [...hit].some(j => items[j].bomb), hints = [...help].map(i => items[i].t);
    G.totals[t.p] += raw + bonus; G.results.push({ p: t.p, q: t.q, raw, bonus, found, boom, hints, name: store.players[t.p] });
    applyResult(t.p, t.q, raw, hints.length);
    review(t, items, hit, raw, bonus, false, help);
  }

  function review(t, items, hit, raw, bonus, open, help = new Set()) {
    const last = G.i === G.order.length - 1, fx = store.fixes[t.q.id] || {}, removed = store.removed.includes(t.q.id);
    const found = [...hit].filter(j => !items[j].bomb).length, boom = [...hit].some(j => items[j].bomb);
    const rateRow = k => { const cur = (store.ratings[t.q.id] || {})[store.slot[k]]; return `<div class="rl">${who(k)}<div class="rate" data-k="${k}">${[['easy', 'Facile'], ['ok', 'Normale'], ['hard', 'Dure']].map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`; };
    view(`
      ${progress()}
      <section class="card">${scoreBoard(-1)}</section>
      <section class="card">
        <div class="verdict ${raw >= pot(t.q) * 0.6 ? 'good' : raw <= 0 ? 'bad' : ''}">
          <big>${raw > 0 ? '+' : ''}${raw}${bonus ? ` <small>+${bonus} ⚖️</small>` : ''}</big>
          <span>${P(t.p)} · ${found}/9 trouvées${help.size ? ` dont ${help.size} 💡` : ''}${boom ? ' · 💣' : ''} · ${pot(t.q)} pts possibles</span>
        </div>
        <p class="small center">${esc(t.q.q)}</p>
        <div class="list">${items.map((it, i) => `<div class="${ansCls(it, stOf(hit, help, i), true)}">${ansIn(it, stOf(hit, help, i))}</div>`).join('')}</div>
        ${noteHtml(t.q.note)}
        <details class="more" ${open ? 'open' : ''}><summary>⭐ Noter · ⚑ signaler · retirer</summary>
          <div class="blk">${rateHead('Difficulté ressentie (chacun peut noter)')}${G.totals.map((_, k) => rateRow(k)).join('')}<p class="small rsaved" id="rsaved"></p></div>
          <div class="blk">${reportForm(fx, true)}</div>
          <button class="danger" id="rm" ${removed ? 'disabled' : ''}>${removed ? 'Question retirée' : 'Retirer cette question du panel'}</button>
        </details>
      </section>
      <button class="cta" id="nx">${last ? '🏁 Voir le bilan' : 'Question suivante →'}</button>`, 'review');
    if (raw > 0 && !open && raw >= pot(t.q) * 0.6) SFX.win();
    $$('.rate').forEach(box => box.onclick = e => { const b = e.target.closest('button'); if (!b) return; const k = store.slot[box.dataset.k], r = store.ratings[t.q.id] = store.ratings[t.q.id] || {}; r[k] === b.dataset.v ? delete r[k] : r[k] = b.dataset.v; save(); fb(t.q.id, store.people[k].name, { rate: r[k] || '' }); markRate(box, r[k]); });
    bindReportForm(r => { saveReport(t.q, r, null, store.players.join(' / ')); items[items.length - 1].t = bombOf(t.q); bombRefresh(t.q); });
    $('#rm').onclick = () => { if (confirm('Retirer définitivement cette question ? (récupérable dans Données)')) { store.removed.push(t.q.id); save(); removedBtn(); } };
    $('#nx').onclick = () => { if (last) roundEnd(); else { G.i++; intro(); } };
  }

  function gameFb() {
    const ids = new Set(G.results.map(r => r.q.id)), es = Object.values(store.journal).filter(e => ids.has(e.qid));
    return { n: { notes: es.filter(e => e.rate).length, reps: es.filter(e => e.kinds || e.comment || e.bomb).length }, text: feedbackText('Compte rendu de partie (un téléphone)', es, G.results, store.players) };
  }
  function roundEnd() {
    const N = G.N, T = G.totals, rank = [...Array(N).keys()].sort((a, b) => T[b] - T[a]);
    const top = T[rank[0]], winners = rank.filter(k => T[k] === top), win = winners.length === 1 ? winners[0] : -1;
    const place = k => 1 + T.filter(x => x > T[k]).length;
    const potGap = Math.round(gapRatio(Math.max(...G.pots), Math.min(...G.pots)) * 1000) / 10;
    const title = win >= 0 ? `${P(win)} gagne !` : winners.length === N ? 'Égalité !' : `Égalité : ${winners.map(P).join(' et ')} !`;
    view(`
      <div class="trophy">${win < 0 ? '🤝' : '🏆'}</div>
      <h1 class="center">${title}</h1>
      <section class="card">${scoreBoard(win)}
        <table><tr><th></th><th></th><th>Points</th><th>Possibles</th><th>Réussite</th></tr>
          ${rank.map(k => `<tr><td>${['🥇', '🥈', '🥉'][place(k) - 1] || place(k)}</td><td>${who(k)}</td><td>${T[k]}</td><td>${G.pots[k]}</td><td>${Math.round(100 * T[k] / G.pots[k])} %</td></tr>`).join('')}</table>
        <p class="small">Écart des points possibles (max / min) : ${potGap} %${potGap > 10 ? ' (au-delà de 10 % : pas assez de questions pour mieux équilibrer)' : ''}. Difficulté adaptative : ${ADAPT_LABEL[store.prefs.hcap]}.</p>
      </section>
      <section class="card"><h2>Détail</h2>
        <table>${G.results.map(r => `<tr><td><i class="dot ${COLORS[r.p]}"></i>${catIcon(r.q.cat)} ${esc(r.q.q.replace(/^Citez (les )?9 /, ''))}</td><td>${r.raw}${r.bonus ? `+${r.bonus}` : ''}</td></tr>`).join('')}</table>
      </section>
      ${feedbackCard(gameFb().n, 'rcopy')}
      <button class="cta" id="again">🔁 Revanche</button><button class="ghost" id="hm">Accueil</button>`, 'end');
    $('#rcopy').onclick = () => copyText(gameFb().text);
    if (win >= 0) { SFX.win(); confetti(); }
    $('#again').onclick = startRound; $('#hm').onclick = home;
  }
  /* ---------- Mode animateur : une personne lit les questions et coche ce que le groupe trouve ----------
     Pas de points ni de gagnant ; aucun profil n'est modifié (ni stats, ni niveau). On retient seulement
     « déjà vue » et, si le groupe note la question, sa difficulté (note du groupe, clé '_anim'). */
  let A = null;
  const ANIM_BY = 'Le groupe (mode animateur)';
  function animStart() {                          // questions à l'infini : tirées une à une (les moins vues d'abord), jusqu'à « Terminer »
    clearInterval(timer); A = { done: new Set(), q: null, n: 0, results: [] }; animNext();
  }
  function animNext() {
    const pl = animPool().filter(q => !A.done.has(q.id));
    if (!pl.length) { A.empty = true; return animEnd(); }
    // tour des grandes catégories : aucune ne revient avant que toutes les autres disponibles soient passées
    A.cycle = A.cycle || []; let pc = pl.filter(q => !A.cycle.includes(q.cat));
    if (!pc.length) { A.cycle = []; pc = pl; }
    const cats = [...new Set(pc.map(q => q.cat))], cat = cats[Math.floor(Math.random() * cats.length)], pk = pc.filter(q => q.cat === cat);
    const min = Math.min(...pk.map(q => store.seen[q.id] || 0)), cand = pk.filter(q => (store.seen[q.id] || 0) === min);
    A.q = cand[Math.floor(Math.random() * cand.length)]; A.cycle.push(A.q.cat); A.done.add(A.q.id); A.n++; animIntro();
  }
  const cast = st => { const L = window.LISTO; if (L.animCast) L.animCast(Object.assign({ n: A.n }, st)); };
  const animDots = () => `${window.LISTO.animCast && window.LISTO.animTag ? window.LISTO.animTag() : ''}<p class="small center anum">🎤 Question ${A.n}${A.results.length ? ` · ${A.results.reduce((s, r) => s + r.found, 0)} réponses trouvées jusqu'ici` : ''}</p>`;
  function animIntro() {
    const q = A.q;
    view(`${animDots()}<section class="card turncard p0">
        <p class="small">Lisez-la à voix haute</p>
        <div class="cat">${catLabel(q)}</div><p class="q">${esc(q.q)}</p>
        <button class="cta big" id="aplay">▶ Lancer le chrono · ${store.prefs.seconds} s</button>
        <button class="ghost sm" id="askip">Passer cette question</button>
      </section><button class="ghost" id="aq">🏁 Terminer la partie</button>`, 'intro');
    cast({ ph: 'intro', cat: catLabel(q), q: q.q });
    $('#aplay').onclick = animPlay;
    $('#askip').onclick = () => { A.n--; animNext(); };
    $('#aq').onclick = () => { if (confirm('Terminer la partie ?')) animEnd(); };
  }
  function animPlay() {
    const q = A.q, secs = store.prefs.seconds, items = itemsOf(q), hit = new Set(), help = new Set(), end = Date.now() + secs * 1000; let done = false, auto = 0;
    const R = 52, C = 2 * Math.PI * R, cnt = () => [...hit].filter(j => !items[j].bomb).length;
    view(`${animDots()}<section class="card playcard">
        <div class="playhead"><div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="bg"/><circle cx="60" cy="60" r="${R}" class="fg" id="rg" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg><b id="tm">${secs}</b></div>
          <div class="pq"><div class="cat">🎤 ${catLabel(q)}</div><p class="q sm">${esc(q.q)}</p></div></div>
        <p class="small center">Touchez chaque réponse dite (une 2e fois si indice 💡)</p>
        <div id="list" class="list">${items.map((it, i) => `<button class="ans ${it.bomb ? 'bomb' : ''}" data-i="${i}"><span>${it.bomb ? '💣 ' : ''}${esc(it.t)}</span><b>${it.bomb ? '−5' : it.p}</b></button>`).join('')}</div>
        <div class="playfoot"><span class="live"><b id="cnt">0</b> / 9 trouvées</span><button id="fin" class="sec">Terminer</button></div>
      </section>`, 'play');
    keepAwake(true);
    let over = false;
    const send = () => cast({ ph: 'play', cat: catLabel(q), q: q.q, left: Math.max(0, end - Date.now()), secs, over, cnt: cnt(),
      slots: items.map((it, i) => it.bomb ? null : hit.has(i) ? { t: it.t, p: it.p, hit: 1, h: help.has(i) ? 1 : 0 } : { p: it.p, n: Math.max(4, Math.min(14, it.t.length)) }).filter(Boolean),
      boom: items.some((it, i) => it.bomb && hit.has(i)) ? items.find(it => it.bomb).t : null });
    send();
    const finish = () => { if (done) return; done = true; clearInterval(timer); keepAwake(!!window.LISTO.animCast); animRecord(q, items, hit, help); };
    $('#list').onclick = e => {
      const b = e.target.closest('.ans'); if (!b || done) return; const i = +b.dataset.i, it = items[i], st = cycle(items, hit, help, i), on = st === 1;
      setAns(b, it, st); $('#cnt').textContent = cnt();
      if (st === 2) { floatText(b, '💡', false); buzz(15); }
      if (on) { if (it.bomb) { SFX.bomb(); buzz([80, 40, 80]); $app.classList.remove('shake'); void $app.offsetWidth; $app.classList.add('shake'); } else { floatText(b, '✔', false); SFX.hit(it.p); buzz(15); } }
      send(); clearTimeout(auto); if (cnt() === 9) auto = setTimeout(finish, 1500);
    };
    $('#fin').onclick = finish;
    let lastSec = secs;
    timer = setInterval(() => {
      const left = Math.max(0, end - Date.now()), sec = Math.ceil(left / 1000);
      $('#tm').textContent = sec; $('#rg').style.strokeDashoffset = C * (1 - left / (secs * 1000));
      if (sec !== lastSec) { lastSec = sec; if (sec <= 10) $('.ring').classList.add('hot'); if (sec === 0) SFX.zero(); else if (sec <= 3) { SFX.last(); pulse(); } else if (sec <= 10) SFX.tick(); }
      if (left <= 0) { clearInterval(timer); timeUp('#fin'); over = true; send(); }
    }, 100);
  }
  function animRecord(q, items, hit, help) {
    const found = [...hit].filter(j => !items[j].bomb).length, boom = [...hit].some(j => items[j].bomb), hints = [...help].map(i => items[i].t);
    const raw = sumPts(items, hit, help);
    store.seen[q.id] = (store.seen[q.id] || 0) + 1; save();          // seulement « déjà vue » : ni qres, ni profil
    A.results.push({ p: 0, q, raw, found, boom, hints, name: ANIM_BY });
    animReview(q, items, hit, false, help);
  }
  function animReview(q, items, hit, open, help = new Set()) {
    const fx = store.fixes[q.id] || {}, removed = store.removed.includes(q.id);
    const found = [...hit].filter(j => !items[j].bomb).length, boom = [...hit].some(j => items[j].bomb), cur = (store.ratings[q.id] || {})._anim;
    view(`${animDots()}<section class="card">
        <div class="verdict ${found >= 6 ? 'good' : found <= 2 ? 'bad' : ''}"><big>${found}/9</big><span>réponses trouvées par le groupe${help.size ? ` dont ${help.size} 💡 avec indice` : ''}${boom ? ' · 💣 bombe dite' : ''}</span></div>
        <p class="small center">${esc(q.q)}</p>
        <div class="list">${items.map((it, i) => `<div class="${ansCls(it, stOf(hit, help, i), true)}">${ansIn(it, stOf(hit, help, i))}</div>`).join('')}</div>
        ${noteHtml(q.note)}
        <div class="blk">${rateHead('Difficulté ressentie par le groupe')}
        <div class="rate" id="arate">${[['easy', 'Facile'], ['ok', 'Normale'], ['hard', 'Dure']].map(([v, l]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div><p class="small rsaved" id="rsaved"></p></div>
        <details class="more" ${open ? 'open' : ''}><summary>Signaler · retirer</summary>
          ${reportForm(fx, true)}
          <button class="danger" id="rm" ${removed ? 'disabled' : ''}>${removed ? 'Question retirée' : 'Retirer cette question du panel'}</button>
        </details>
      </section>
      <button class="cta" id="nx">Question suivante →</button><button class="ghost" id="aq">🏁 Terminer la partie</button>`, 'review');
    cast({ ph: 'review', q: q.q, cat: catLabel(q), found, boom, note: q.note || '', hints: help.size, items: items.map((it, i) => ({ t: it.t, p: it.p, bomb: it.bomb, hit: hit.has(i), h: help.has(i) ? 1 : 0 })) });
    $('#arate').onclick = e => { const b = e.target.closest('button'); if (!b) return; const r = store.ratings[q.id] = store.ratings[q.id] || {}; r._anim === b.dataset.v ? delete r._anim : r._anim = b.dataset.v; save(); fb(q.id, ANIM_BY, { rate: r._anim || '' }); markRate($('#arate'), r._anim); };
    bindReportForm(r => { saveReport(q, r, null, ANIM_BY); items[items.length - 1].t = bombOf(q); bombRefresh(q); });
    $('#rm').onclick = () => { if (confirm('Retirer définitivement cette question ? (récupérable dans Données)')) { store.removed.push(q.id); save(); removedBtn(); } };
    $('#nx').onclick = () => animNext();
    $('#aq').onclick = () => animEnd();
  }
  function animFb() {
    const ids = new Set(A.results.map(r => r.q.id)), es = Object.values(store.journal).filter(e => ids.has(e.qid));
    return { n: { notes: es.filter(e => e.rate).length, reps: es.filter(e => e.kinds || e.comment || e.bomb).length }, text: feedbackText('Compte rendu de partie (mode animateur)', es, A.results, [ANIM_BY]) };
  }
  function animEnd() {
    clearInterval(timer); keepAwake(false);
    const R = A.results, tot = R.reduce((s, r) => s + r.found, 0), rl = { easy: 'Facile', ok: 'Normale', hard: 'Dure' };
    view(`<div class="trophy">🎤</div><h1 class="center">Partie terminée</h1>
      ${A.empty ? `<p class="small center">Plus aucune question disponible dans ces catégories.</p>` : ''}
      <section class="card"><p class="center">${R.length} question${R.length > 1 ? 's' : ''} · ${tot} réponse${tot > 1 ? 's' : ''} trouvée${tot > 1 ? 's' : ''} au total</p>
        ${R.length ? `<table>${R.map(r => `<tr><td>${catIcon(r.q.cat)} ${esc(r.q.q.replace(/^Citez (les )?9 /, ''))}</td><td>${r.found}/9${hintTxt(r)}${r.boom ? ' 💣' : ''}</td><td class="small">${rl[(store.ratings[r.q.id] || {})._anim] || ''}</td></tr>`).join('')}</table>` : ''}
      </section>
      ${R.length ? feedbackCard(animFb().n, 'rcopy') : ''}
      ${window.LISTO.animTag && window.LISTO.animCast ? window.LISTO.animTag() : ''}<button class="cta" id="again">🔁 Nouvelle partie</button><button class="ghost" id="hm">Accueil</button>`, 'end');
    cast({ ph: 'end', count: R.length, tot });
    if ($('#rcopy')) $('#rcopy').onclick = () => copyText(animFb().text);
    $('#again').onclick = () => { audio(); animStart(); }; $('#hm').onclick = () => home();
  }
  function confetti() {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'); cv.className = 'confetti'; document.body.appendChild(cv);
    const W = cv.width = innerWidth, H = cv.height = innerHeight, cols = ['#a78bfa', '#14b8a6', '#f59e0b', '#f43f5e', '#fff'];
    const ps = Array.from({ length: 120 }, () => ({ x: Math.random() * W, y: -20 - Math.random() * H / 2, v: 2 + Math.random() * 3, s: 4 + Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6 }));
    let f = 0; (function step() { ctx.clearRect(0, 0, W, H); ps.forEach(p => { p.y += p.v; p.x += Math.sin((p.a += 0.05)) * 1.5; ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, p.s, p.s * 0.6); }); if (++f < 180) requestAnimationFrame(step); else cv.remove(); })();
  }

  /* ---------- Stats & profil ---------- */
  function stats(stay = false) {
    const lvl = store.prefs.hcap, stars = x => x < 0.34 ? '★☆☆' : x < 0.67 ? '★★☆' : '★★★';
    const all = [...store.slot.filter(id => store.people[id].guest), ...saved().map(([id]) => id)];
    statSel = (statSel || store.slot).filter(id => store.people[id]); if (!statSel.length) statSel = store.slot.slice();
    const cols = statSel, col = id => { const k = store.slot.indexOf(id); return k >= 0 ? COLORS[k] : 'px'; };
    const cell = (id, s, q) => { const tg = stars(effTarget({ 0: store.people[id].prof }, 0, q, lvl));
      if (!s) return `<td class="mut">–<br><small>${tg}</small></td>`; const pc = Math.round(100 * Math.max(0, s.pts) / s.pot);
      return `<td><div class="mini"><i style="width:${pc}%" class="${col(id)}"></i></div>${pc}%<span class="mut"> ·${s.n}</span><br><small class="who ${col(id)}">${tg}</small></td>`; };
    const rows = Object.keys(TX()).map(c => {
      const head = `<tr class="crow"><td>${catIcon(c)} ${esc(catName(c))}</td>${cols.map(id => cell(id, store.people[id].stats[c], { cat: c })).join('')}</tr>`;
      const subs = Object.entries(TX()[c].subs).filter(([s]) => cols.some(id => store.people[id].subStats[c + '/' + s]))
        .map(([s, v]) => `<tr class="srow"><td>› ${esc(v[0])}</td>${cols.map(id => cell(id, store.people[id].subStats[c + '/' + s], { cat: c, sub: s })).join('')}</tr>`).join('');
      return head + subs;
    }).join('');
    view(`<h1>📊 Stats</h1>
      <section class="card"><h2>Profils enregistrés</h2>
        ${saved().map(([id, pp]) => `<div class="setting"><span>${esc(pp.name)} <span class="mut small">· ${((pp.prof || {}).all || {}).n || 0} questions</span></span><span><button class="sec sm" data-ren="${id}">Renommer</button> <button class="danger sm" data-del="${id}" ${store.slot.includes(id) ? 'disabled' : ''}>Supprimer</button></span></div>`).join('')}
        <p class="small">Un profil en jeu (choisi à l'accueil) ne peut pas être supprimé. Pour ajouter un profil : « ＋ Nouveau profil… » dans la liste des joueurs de l'accueil (ou ✏️ pour renommer depuis l'accueil). L'invité n'est pas enregistré : il repart de zéro à chaque fois qu'on le choisit.</p></section>
      <p class="sub">Réussite = points bruts / points possibles (· nb de questions). Étoiles = niveau des questions que le jeu choisit pour chacun dans ce thème (adaptation : ${ADAPT_LABEL[lvl]}). Les sous-catégories apparaissent une fois jouées.</p>
      <section class="card"><div class="chips" id="ssel">${all.map(id => `<button class="chip ${cols.includes(id) ? 'on' : ''}" data-id="${id}">${esc(store.people[id].name)}</button>`).join('')}</div>
        <div class="hscroll"><table class="stats"><tr><th></th>${cols.map(id => `<th><span class="who ${col(id)}">${esc(store.people[id].name)}</span></th>`).join('')}</tr>${rows}</table></div></section>
      <button class="cta" id="hm">Retour</button>`, 'stats', stay);
    $$('[data-ren]').forEach(b => b.onclick = () => { const pp = store.people[b.dataset.ren], n = (prompt('Nouveau nom', pp.name) || '').trim().slice(0, 16); if (n) { pp.name = n; bindSlots(); stats(true); } });
    $$('[data-del]').forEach(b => b.onclick = () => { const id = b.dataset.del; if (confirm(`Supprimer ${store.people[id].name} et tout son profil ?`)) { delete store.people[id]; Object.values(store.ratings).forEach(r => delete r[id]); bindSlots(); stats(true); } });
    $('#ssel').onclick = e => { const b = e.target.closest('button'); if (!b) return; const id = b.dataset.id; statSel = cols.includes(id) ? cols.filter(x => x !== id) : [...cols, id]; if (!statSel.length) statSel = [id]; stats(true); };
    $('#hm').onclick = home;
  }

  /* ---------- Données ---------- */
  function data() {
    const rated = Object.keys(store.ratings).length, fixed = Object.keys(store.fixes).length;
    const all = Object.values(store.journal), unsent = all.filter(e => !e.sent), sentN = all.length - unsent.length, bombs = Object.values(store.fixes).filter(f => f.bomb).length;
    view(`<h1>🗂️ Données</h1><p class="sub">Tout reste sur ce téléphone. Version de l'appli : ${APP_V}</p>
      <section class="card"><p class="small">${Object.keys(store.seen).length} questions déjà vues · ${store.removed.length} retirées · ${rated} notées · ${fixed} signalées · ${DATA.questions.length} questions dans la base.</p>
        <p class="small" id="pst"></p></section>
      <section class="card fbcard"><h2>📮 Retours pour Claude ${unsent.length ? `<span class="badge">${unsent.length} à envoyer</span>` : ''}</h2>
        <p class="small">Vos notes de difficulté et vos signalements, avec le nom de chacun, pour que Claude corrige et améliore les questions.</p>
        ${unsent.length ? `<ol class="steps"><li>Appuie sur <b>Copier</b>.</li><li>Ouvre ta conversation avec Claude et <b>colle</b> le texte (appui long › Coller), puis envoie.</li><li>Reviens ici et appuie sur <b>C’est envoyé</b> : la prochaine copie ne contiendra que les nouveautés.</li></ol>
        <button class="cta" id="rcp">📋 Copier (${unsent.filter(e => e.rate).length} notes · ${unsent.filter(e => e.kinds || e.comment || e.bomb).length} signalements)</button>
        <button class="sec" id="rsent">✔ C’est envoyé</button>
        <details class="more"><summary>Voir le détail · autres options</summary><pre class="fbtext">${esc(feedbackText('Retours', unsent))}</pre>
          <button class="sec" id="rgh">Publier sur GitHub à la place (dépôt public : visible par tous)</button></details>`
        : `<p class="small">✔ Rien de nouveau à envoyer. Après une question : « Noter · signaler · retirer » (un téléphone) ou « ⚑ Signaler » (en ligne).</p>`}
        ${sentN ? `<button class="ghost sm" id="rall">Recopier tout l’historique (${sentN} déjà envoyés)</button>` : ''}
        ${bombs ? `<p class="small">${bombs} bombe${bombs > 1 ? 's' : ''} remplacée${bombs > 1 ? 's' : ''} sur ce téléphone. <button class="ghost sm" id="rclr">Annuler les remplacements</button></p>` : ''}
      </section>
      <section class="card">
        <button class="cta" id="ex">Sauvegarder tout (profils, stats, notes, corrections)</button>
        <button class="sec" id="im">Restaurer une sauvegarde</button><input type="file" id="imf" accept="application/json,.json" hidden>
        <button class="sec" id="rs" ${store.removed.length ? '' : 'disabled'}>Remettre les questions retirées</button>
        <button class="sec" id="sn">Oublier l'historique « déjà vues »</button>
        <button class="danger" id="rp">Remettre le profil de niveau à zéro</button></section>
      <button class="ghost" id="hm">Retour</button>`, 'data');
    $('#ex').onclick = () => {
      const fixes = Object.fromEntries(Object.entries(store.fixes).map(([id, f]) => [id, { ...f, question: (DATA.questions.find(q => q.id === id) || {}).q }]));
      const blob = new Blob([JSON.stringify({ app: 'listo', exportedAt: new Date().toISOString(), ...clean(store), fixes }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'listo-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
    };
    if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then(ok => { const e = $('#pst'); if (e) e.textContent = ok ? '🔒 Stockage protégé : le navigateur ne l’effacera pas pour faire de la place.' : '⚠️ Stockage non protégé : pensez à sauvegarder de temps en temps.'; });
    if ($('#rcp')) $('#rcp').onclick = () => copyText(feedbackText('Retours Listo', unsent));
    if ($('#rsent')) $('#rsent').onclick = () => { if (confirm('Marquer ces retours comme envoyés à Claude ?')) { unsent.forEach(e => e.sent = true); save(); data(); } };
    if ($('#rall')) $('#rall').onclick = () => copyText(feedbackText('Retours Listo (historique complet)', all));
    if ($('#rgh')) $('#rgh').onclick = () => { const t = feedbackText('Retours Listo', unsent), body = t.length > 6000 ? t.slice(0, 6000) + '\n…(tronqué : copier le reste à la main)' : t;
      window.open('https://github.com/Ilyaveira/listo/issues/new?title=' + encodeURIComponent('Retours ' + new Date().toISOString().slice(0, 10)) + '&body=' + encodeURIComponent(body), '_blank'); };
    if ($('#rclr')) $('#rclr').onclick = () => { if (confirm('Remettre les bombes d’origine sur ce téléphone ? (les retours restent)')) { Object.values(store.fixes).forEach(f => f.bomb = ''); save(); data(); } };
    $('#im').onclick = () => $('#imf').click();
    $('#imf').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(t => {
        let d; try { d = JSON.parse(t); } catch { return alert('Fichier illisible.'); }
        if (!d || typeof d !== 'object' || !(d.people || (d.prof && d.stats))) return alert('Ce fichier n’est pas une sauvegarde complète de Listo.');
        if (!confirm('Remplacer les profils, stats, notes et corrections de ce téléphone par ceux de la sauvegarde du ' + String(d.exportedAt || '?').slice(0, 10) + ' ?')) return;
        delete d.app; delete d.exportedAt;
        for (const id in d.fixes || {}) delete d.fixes[id].question;
        try { localStorage.setItem(LS, JSON.stringify(d)); } catch { return alert('Restauration impossible (stockage plein ?).'); } location.reload();
      });
    };
    $('#rs').onclick = () => { store.removed = []; save(); data(); };
    $('#sn').onclick = () => { if (confirm('Les questions déjà vues pourront revenir.')) { store.seen = {}; save(); data(); } };
    $('#rp').onclick = () => { if (confirm('Effacer ce que le jeu a appris de vos niveaux et de la difficulté des questions ? (les stats restent)')) { Object.values(store.people).forEach(pp => pp.prof = newProf()); store.qres = {}; bindSlots(); data(); } };
    $('#hm').onclick = home;
  }
  window.LISTO = { hintPts, sumPts, ansIn, ansCls, setAns, nextSt, timeUp, fb, feedbackText, feedbackCard, copyText, learn, credit, newProf, reportForm, bindReportForm, markRate, rateHead, noteHtml, saveReport, store, save, bindSlots, saved, newId, newGuest, view, $, $$, esc, catLabel, itemsOf, bombOf, SFX, buzz, keepAwake, audio, COLORS, home, poolFor, applyResult, confetti, floatText, data: () => DATA, animStart, online: () => alert('Mode en ligne indisponible (fichier online.js absent).') };
})();
