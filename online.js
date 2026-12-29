/* =====================================================================
   Listo ! — mode en ligne : chacun sur son téléphone, dans la même pièce.
   Le téléphone qui crée la partie (l'hôte) garde les profils, les questions et les stats ;
   les autres s'y connectent en pair à pair (PeerJS / WebRTC) avec un code de 4 lettres.
   Celui qui répond voit sa liste floutée, sauf ce qu'il a trouvé ; le joueur suivant valide.
   ===================================================================== */
(function () {
  const L = window.LISTO; if (!L) return;
  const { $, $$, esc, store } = L;
  const st = it => it.hit ? (it.h ? 2 : 1) : 0;   // état d'une réponse : 0 non trouvée, 1 seul, 2 avec indice
  const slotHit = (it, plus) => it.h ? `<div class="ans hit hint"><span>💡 ${esc(it.t)}</span><b>${plus}${it.hp ?? L.hintPts(it.p)}</b></div>` : `<div class="ans hit"><span>✔ ${esc(it.t)}</span><b>${plus}${it.p}</b></div>`;
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', PREFIX = 'listo-';
  let peer = null, O = null, tick = null, localEnd = 0, lastSec = null, lastEv = 0, lastKey = '', zeroDone = false, lastRole = '';

  // Serveur de signalisation : nuage PeerJS gratuit par défaut ; ?peer=hote:port pour un serveur local (tests)
  const peerOpts = () => { const u = new URLSearchParams(location.search).get('peer'); if (!u) return { debug: 0 }; const [host, port] = u.split(':'); return { host, port: +port, path: '/', secure: false, debug: 0 }; };
  const loadLib = () => window.Peer ? Promise.resolve() : new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'peerjs.min.js'; s.onload = ok; s.onerror = () => ko(new Error('lib')); document.head.appendChild(s); });
  const myCid = () => { let c = localStorage.getItem('listo-cid'); if (!c) { c = 'c' + Math.random().toString(36).slice(2, 10); localStorage.setItem('listo-cid', c); } return c; };
  const gen = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  const stopTick = () => { clearInterval(tick); tick = null; };
  function leave() { stopTick(); if (O && O.timer) clearInterval(O.timer);
    if (O && O.kind === 'anim' && O.role === 'host') { for (const c of Object.values(O.conns)) { try { c.send({ t: 'state', s: { kind: 'anim', ph: 'closed', code: O.code } }); } catch { } } }
    L.animCast = null;
    if (O && O.role === 'host') { for (const id of Object.keys(store.people)) if (store.people[id].remote) delete store.people[id]; store.slot = store.slot.filter(id => store.people[id]); L.bindSlots(); } try { peer && peer.destroy(); } catch { } peer = null; O = null; L.keepAwake(false); L.home(); }

  /* ---------- Écran d'entrée ---------- */
  function menu(msg = '', kind = 'battle') {
    stopTick();
    if (kind === 'anim') return animMenu(msg);
    L.view(`<h1>🌐 Partie en ligne</h1>
      <p class="sub">Chacun joue sur son téléphone, dans la même pièce. Celui qui répond voit sa liste floutée ; le joueur suivant valide ce qu'il dit. Il faut du réseau sur tous les téléphones.</p>
      ${msg ? `<div class="warnbox">${esc(msg)}</div>` : ''}
      <section class="card"><h2>Créer</h2>
        <p class="small">Ce téléphone garde les profils, les stats et les questions : il doit rester allumé, l'appli ouverte, jusqu'à la fin. La partie utilise les réglages de l'accueil (catégories, questions par joueur, chrono, difficulté).</p>
        <button class="cta" id="oc">Créer une partie</button></section>
      <section class="card"><h2>Rejoindre</h2>
        <div class="row"><input type="text" id="ocode" maxlength="4" placeholder="Code (4 lettres)" autocomplete="off" style="text-transform:uppercase"><button class="cta" id="oj" style="flex:0 0 auto;width:auto">Rejoindre</button></div></section>
      <button class="ghost" id="hm">Retour</button>`, 'online');
    $('#oc').onclick = () => host();
    $('#oj').onclick = () => { const c = $('#ocode').value.trim().toUpperCase(); if (c.length === 4) join(c); };
    $('#hm').onclick = () => { leave(); };
  }
  const wait = txt => L.view(`<h1>🌐 Partie en ligne</h1><section class="card"><p class="center">${esc(txt)}</p></section><button class="ghost" id="hm">Annuler</button>`, 'online') || ($('#hm').onclick = leave);
  const stuckMsg = (code, stage, ice) => stage === 'serveur'
    ? 'Ce téléphone n’arrive pas à joindre le service de mise en relation (réseau du téléphone ? réseau d’entreprise ou d’école qui bloque ?). [diag : serveur]'
    : stage === 'hote'
    ? 'Partie ' + code + ' : pas de réponse. Vérifie le code, et que le téléphone qui l’a créée a toujours l’appli ouverte au premier plan, écran allumé. [diag : hôte]'
    : 'La partie ' + code + ' a été trouvée, mais la liaison directe entre ce téléphone et celui de l’hôte a échoué. Cause la plus probable : réseaux différents, ou Wi-Fi qui isole les appareils (Wi-Fi invité, certaines box, 4G). Solution la plus sûre : l’hôte active le partage de connexion de son téléphone et tous les autres s’y connectent en Wi-Fi ; sinon, tout le monde sur le même Wi-Fi. [diag : liaison ' + (ice || '?') + ']';
  const failMsg = e => e && e.message === 'lib' ? 'Impossible de charger le module en ligne : ouvre le jeu depuis son adresse web, avec du réseau.' : 'Connexion au service en ligne impossible (réseau du téléphone ?). Réessaie. [diag : serveur]';

  // « déjà vues » de tous les téléphones connectés (hôte + invités) : on évite les questions déjà jouées sur l'un d'eux
  const seenAll = () => { const m = { ...store.seen }; Object.entries((O && O.seenOf) || {}).forEach(([cid, sn]) => { if (!O.conns[cid]) return; for (const [id, k] of Object.entries(sn)) m[id] = (m[id] || 0) + (+k || 0); }); return m; };

  /* =================== HÔTE =================== */
  function host() {
    wait('Création de la partie…');
    loadLib().then(() => {
      const code = gen();
      peer = new Peer(PREFIX + code, peerOpts());
      O = { role: 'host', code, conns: {}, dev: {}, order: ['host'], phase: 'lobby', G: null, seq: 0 };
      peer.on('open', () => { L.keepAwake(true); push(); });
      peer.on('error', e => { if (e.type === 'unavailable-id') { try { peer.destroy(); } catch { } host(); } else if (O && O.phase === 'lobby' && !Object.keys(O.conns).length && e.type !== 'peer-unavailable') { menu(failMsg(e)); } });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch { } });
      peer.on('connection', c => {
        c.on('data', d => { if (d && d.t === 'hello' && d.cid) { O.conns[d.cid] = c; c.cid = d.cid; if (d.seen && typeof d.seen === 'object') (O.seenOf = O.seenOf || {})[d.cid] = d.seen; if (!O.order.includes(d.cid) && O.phase === 'lobby') O.order.push(d.cid); push(); } else if (c.cid) act(c.cid, d); });
        c.on('close', () => { if (c.cid && O && O.conns[c.cid] === c) { delete O.conns[c.cid]; if (O.phase === 'lobby' && !O.dev[c.cid]) O.order = O.order.filter(x => x !== c.cid); push(); } });
      });
    }).catch(e => menu(failMsg(e)));
  }
  const online = cid => cid === 'host' || !!O.conns[cid];
  const cidOf = id => Object.keys(O.dev).find(c => O.dev[c] === id);
  const nameOf = id => (store.people[id] || {}).name || '?';
  const turn = () => O.G.order[O.G.i];
  const valIdx = () => (turn().p + 1) % O.G.N;
  // Le validateur est le joueur suivant ; s'il est déconnecté, l'hôte valide à sa place
  const canValidate = cid => { const vc = cidOf(O.G.players[valIdx()]); return cid === vc || (cid === 'host' && !online(vc)); };
  const isAnswerer = cid => O.dev[cid] && O.dev[cid] === O.G.players[turn().p];

  function act(cid, a) {
    if (!O || !a || !a.t) return;
    const G = O.G;
    if (a.t === 'pick' && O.phase === 'lobby') {
      let id = a.id;
      if (id === '@own') {   // le joueur vient avec son propre profil : utilisé pour adapter ses questions, jamais enregistré ici
        const n = String(a.name || '').trim().slice(0, 16) || 'Joueur', pr = a.prof && typeof a.prof === 'object' && a.prof.all ? a.prof : L.newProf();
        id = 'r' + cid; store.people[id] = { name: n, prof: JSON.parse(JSON.stringify(pr)), stats: {}, subStats: {}, guest: true, remote: true };
      }
      else if (id === '+') { const n = String(a.name || '').trim().slice(0, 16); if (!n) return; id = L.newId(); store.people[id] = { name: n }; }
      else if (id === '__guest') { const used = Object.values(O.dev).map(x => store.people[x]).filter(pp => pp && pp.guest).map(pp => pp.name); let n = 1; while (used.includes('Invité ' + n)) n++; id = 'g' + L.newId(); store.people[id] = { name: 'Invité ' + n, guest: true }; }
      else if (!store.people[id]) return;
      if (Object.keys(O.dev).some(c => c !== cid && O.dev[c] === id)) return;   // déjà pris par un autre téléphone
      const old = O.dev[cid]; O.dev[cid] = id;
      if (old && old !== id && store.people[old] && store.people[old].guest && !(old === 'r' + cid && id === old)) delete store.people[old];
      L.save();
    } else if (a.t === 'up' && cid === 'host' && O.phase === 'lobby') { const k = O.order.indexOf(a.c); if (k > 0) [O.order[k - 1], O.order[k]] = [O.order[k], O.order[k - 1]]; }
    else if (a.t === 'start' && cid === 'host' && (O.phase === 'lobby' || O.phase === 'end')) { if (!startGame()) return; }
    else if (a.t === 'lobby' && cid === 'host' && O.phase === 'end') O.phase = 'lobby';
    else if (a.t === 'go' && O.phase === 'intro' && (isAnswerer(cid) || canValidate(cid) || cid === 'host')) {
      G.items = L.itemsOf(turn().q); G.hit = []; G.help = []; G.over = false; G.end = Date.now() + store.prefs.seconds * 1000; O.phase = 'play';
      clearInterval(O.timer); O.timer = setInterval(() => { if (O && O.phase === 'play' && Date.now() >= G.end && !G.over) { G.over = true; clearInterval(O.timer); push(); } }, 200);   // chrono écoulé : le valideur peut encore cocher, puis valide
    } else if (a.t === 'tap' && O.phase === 'play' && canValidate(cid)) {
      const i = +a.i; if (!(i >= 0 && i < G.items.length)) return;
      const on = !G.hit.includes(i);   // 1er toucher = trouvée seul, 2e = avec indice (pas pour la bombe), 3e = annulée
      if (on) G.hit = [...G.hit, i]; else if (!G.items[i].bomb && !G.help.includes(i)) G.help = [...G.help, i]; else { G.hit = G.hit.filter(x => x !== i); G.help = G.help.filter(x => x !== i); }
      if (on && G.items[i].bomb) G.ev = { k: 'bomb', n: ++O.seq };
      clearTimeout(G.auto); if (G.hit.filter(j => !G.items[j].bomb).length === 9) G.auto = setTimeout(() => { if (O && O.phase === 'play') finish(); }, 1500);
    } else if (a.t === 'fin' && O.phase === 'play' && canValidate(cid)) { finish(); return; }
    else if (a.t === 'rate' && (O.phase === 'review') && O.dev[cid] && G.players.includes(O.dev[cid])) {
      const q = turn().q, r = store.ratings[q.id] = store.ratings[q.id] || {}, me = O.dev[cid];
      r[me] === a.v ? delete r[me] : r[me] = a.v; L.save(); L.fb(q.id, nameOf(me), { rate: r[me] || '' });
    } else if (a.t === 'report' && O.phase === 'review' && Array.isArray(a.kinds)) {
      const by = O.dev[cid] ? nameOf(O.dev[cid]) : 'Spectateur';
      L.saveReport(turn().q, { kinds: a.kinds.filter(k => typeof k === 'string').slice(0, 6), comment: String(a.comment || '').slice(0, 600), bomb: cid === 'host' && typeof a.bomb === 'string' ? a.bomb.slice(0, 60) : undefined }, by);
      O.reported = O.reported || {}; O.reported[cid + ':' + G.i] = true;
    } else if (a.t === 'remove' && cid === 'host' && O.phase === 'review') { const id = turn().q.id; if (!store.removed.includes(id)) store.removed.push(id); L.save(); }
    else if (a.t === 'next' && O.phase === 'review' && O.dev[cid] && G.players.includes(O.dev[cid]) || (a.t === 'next' && cid === 'host' && O.phase === 'review')) {
      if (G.i === G.order.length - 1) O.phase = 'end'; else { G.i++; O.phase = 'intro'; }
    } else return;
    push();
  }
  const pts = G => L.sumPts(G.items, new Set(G.hit), new Set(G.help || []));
  const itemsState = G => G.items.map((it, i) => ({ t: it.t, p: it.p, hp: L.hintPts(it.p), bomb: it.bomb, hit: G.hit.includes(i), h: (G.help || []).includes(i) ? 1 : 0 }));
  function startGame() {
    const ids = O.order.filter(c => O.dev[c]).map(c => O.dev[c]);
    if (ids.length < 2) return false;
    store.slot = ids; L.bindSlots();
    const pf = store.prefs, N = ids.length, dmap = difficultyMap(L.data().questions, store.qres, store.ratings);
    const r = pickRoundN(L.poolFor(pf.subs), seenAll(), N, pf.n, 0.10, costFn(store.prof, dmap, pf.hcap));
    if (!r) { O.msg = `Pas assez de questions dans les catégories choisies (${N * pf.n} nécessaires).`; return true; }
    O.msg = '';
    const order = []; for (let i = 0; i < pf.n; i++) for (let k = 0; k < N; k++) order.push({ p: k, q: r.hands[k][(i + k) % pf.n] });
    O.G = { N, players: ids, order, i: 0, totals: Array(N).fill(0), pots: r.hands.map(h => h.reduce((s, q) => s + pot(q), 0)), results: [], dmap, hit: [], help: [], items: null, ev: null };
    O.phase = 'intro'; return true;
  }
  function finish() {
    const G = O.G; clearInterval(O.timer);
    if (O.phase !== 'play') return;
    const t = turn(), raw = pts(G);
    const found = G.hit.filter(j => !G.items[j].bomb).length, boom = G.hit.some(j => G.items[j].bomb), hints = G.help.map(i => G.items[i].t);
    G.totals[t.p] += raw; G.results.push({ p: t.p, q: t.q, raw, found, boom, hints, name: nameOf(G.players[t.p]) });
    L.applyResult(t.p, t.q, raw, hints.length);
    const owner = G.players[t.p];
    for (const [c, conn] of Object.entries(O.conns)) { try { conn.send({ t: 'res', qid: t.q.id, raw, nh: hints.length, mine: O.dev[c] === owner }); } catch { } }
    G.last = { timeUp: Date.now() >= G.end - 150, raw, found, boom, hints: hints.length };
    O.phase = 'review'; push();
  }
  // État vu par chaque téléphone (la liste n'est envoyée en clair qu'au validateur)
  function build(cid) {
    const s = { phase: O.phase, code: O.code, isHost: cid === 'host', msg: O.msg || '', me: O.dev[cid] || null };
    s.devices = O.order.map(c => ({ c, name: O.dev[c] ? nameOf(O.dev[c]) : null, on: online(c), mine: c === cid }));
    if (O.phase === 'lobby') {
      s.profiles = L.saved().map(([id, pp]) => ({ id, name: pp.name, taken: Object.keys(O.dev).some(c => c !== cid && O.dev[c] === id) }));
      s.myGuest = s.me && store.people[s.me] && store.people[s.me].guest ? nameOf(s.me) : null;
      const pf = store.prefs; s.settings = `${pf.n} question${pf.n > 1 ? 's' : ''} par joueur · chrono ${pf.seconds} s · ${pf.subs.length ? pf.subs.length + ' sous-catégories choisies' : 'toutes catégories'}`;
      return s;
    }
    const G = O.G, t = turn(), k = G.players.indexOf(s.me), v = valIdx();
    Object.assign(s, { players: G.players.map((id, j) => ({ name: nameOf(id), on: online(cidOf(id)) })), totals: G.totals, i: G.i, prog: G.order.map(o => o.p), p: t.p, v, myK: k });
    s.role = O.phase === 'end' ? 'watch' : k === t.p ? 'answer' : canValidate(cid) ? 'validate' : 'watch';
    s.cat = L.catLabel(t.q); s.q = t.q.q;
    if (O.phase === 'intro') { const d = G.dmap[t.q.id] ?? 0.5; s.lvl = d < 0.34 ? '★☆☆ Question plutôt facile' : d < 0.67 ? '★★☆ Question moyenne' : '★★★ Question plutôt dure'; s.canGo = s.role !== 'watch' || cid === 'host'; s.secs = store.prefs.seconds; }
    if (O.phase === 'play') {
      s.left = Math.max(0, G.end - Date.now()); s.secs = store.prefs.seconds; s.ev = G.ev; s.over = !!G.over;
      s.raw = pts(G); s.cnt = G.hit.filter(j => !G.items[j].bomb).length;
      if (s.role === 'validate') s.items = itemsState(G);
      else { const hit = i => G.hit.includes(i); s.slots = G.items.map((it, i) => it.bomb ? null : hit(i) ? { t: it.t, p: it.p, hp: L.hintPts(it.p), hit: 1, h: G.help.includes(i) ? 1 : 0 } : { p: it.p, n: Math.max(4, Math.min(14, it.t.length)) }).filter(Boolean); s.boom = G.items.some((it, i) => it.bomb && hit(i)) ? G.items.find(it => it.bomb).t : null; }
    }
    if (O.phase === 'review') {
      s.items = itemsState(G); Object.assign(s, G.last);
      s.pot = pot(t.q); s.note = t.q.note || ''; s.qid = t.q.id; s.last = G.i === G.order.length - 1;
      s.canNext = !!(s.me && G.players.includes(s.me)) || cid === 'host'; s.reported = !!(O.reported && O.reported[cid + ':' + G.i]); s.myRate = s.me ? (store.ratings[t.q.id] || {})[s.me] || null : null; s.removed = store.removed.includes(t.q.id);
    }
    if (O.phase === 'end') {
      const T = G.totals; s.rank = [...Array(G.N).keys()].sort((a, b) => T[b] - T[a]).map(j => ({ k: j, pts: T[j], pot: G.pots[j], place: 1 + T.filter(x => x > T[j]).length }));
      s.gap = Math.round(gapRatio(Math.max(...G.pots), Math.min(...G.pots)) * 1000) / 10;
      const ids = new Set(G.results.map(r => r.q.id)), es = Object.values(store.journal).filter(e => ids.has(e.qid));
      s.fbN = { notes: es.filter(e => e.rate).length, reps: es.filter(e => e.kinds || e.comment || e.bomb).length };
      s.fbText = L.feedbackText(`Compte rendu de partie en ligne (hôte : ${nameOf(O.dev.host) || '?'})`, es, G.results, G.players.map(nameOf));
    }
    return s;
  }
  function push() {
    if (!O || O.role !== 'host') return;
    for (const [cid, c] of Object.entries(O.conns)) { try { c.send({ t: 'state', s: build(cid) }); } catch { } }
    render(build('host'));
  }

  /* =================== INVITÉ (téléphone qui rejoint) =================== */
  function join(code) {
    wait('Connexion à la partie ' + code + '…');
    loadLib().then(() => {
      peer = new Peer(undefined, peerOpts()); O = { role: 'guest', code, s: null };
      let stage = 'serveur', ice = '';
      const timeout = setTimeout(() => { if (O && !O.s) { try { peer.destroy(); } catch { } menu(stuckMsg(code, stage, ice)); } }, 20000);
      peer.on('open', () => {
        stage = 'hote'; const c = peer.connect(PREFIX + code, { reliable: true }); O.conn = c;
        const watch = () => { const pc = c.peerConnection; if (!pc) return setTimeout(watch, 300); stage = 'direct'; ice = pc.iceConnectionState; pc.addEventListener('iceconnectionstatechange', () => { ice = pc.iceConnectionState; if (ice === 'failed' && O && !O.s) { clearTimeout(timeout); try { peer.destroy(); } catch { } menu(stuckMsg(code, 'direct', ice)); } }); };
        watch();
        c.on('open', () => { c.send({ t: 'hello', cid: myCid(), seen: store.seen }); L.keepAwake(true); });
        c.on('data', d => {
          if (d && d.t === 'state') { clearTimeout(timeout); O.s = d.s; render(d.s); }
          else if (d && d.t === 'res') { const q = L.data().questions.find(x => x.id === d.qid); if (!q || typeof d.raw !== 'number') return;
            L.learn(q, d.raw, d.nh); const pid = localStorage.getItem('listo-mypid'); if (d.mine && pid && store.people[pid]) L.credit(pid, q, d.raw); L.bindSlots(); }
        });
        c.on('close', () => { if (O && O.role === 'guest' && !(O.s && O.s.ph === 'closed')) lost(); });
      });
      peer.on('error', e => { clearTimeout(timeout); if (!O || O.role !== 'guest') return; if (e.type === 'peer-unavailable') menu('Partie ' + code + ' introuvable : vérifie le code, et que le téléphone qui l’a créée a l’appli ouverte au premier plan (s’il est passé en veille ou sur une autre appli, recrée la partie). [diag : code]'); else if (O.s) lost(); else menu(failMsg(e)); });
    }).catch(e => menu(failMsg(e)));
  }
  function lost() {
    stopTick(); const code = O.code;
    L.view(`<h1>🌐 Connexion perdue</h1><section class="card"><p>Le lien avec la partie ${esc(code)} est coupé (réseau, ou téléphone hôte en veille).</p>
      <button class="cta" id="re">Se reconnecter</button></section><button class="ghost" id="hm">Quitter</button>`, 'online');
    $('#re').onclick = () => { try { peer.destroy(); } catch { } join(code); };
    $('#hm').onclick = leave;
  }
  const send = a => { if (!O) return; if (O.role === 'host') act('host', a); else if (O.conn && O.conn.open) O.conn.send(a); };

  /* =================== AFFICHAGE (commun) =================== */
  const C = k => L.COLORS[k];
  const who = (s, k) => `<span class="who ${C(k)}">${esc(s.players[k].name)}</span>`;
  const board = (s, turnK) => `<div class="score ${s.players.length > 3 ? 'many' : ''}">${s.players.map((p, k) => `<div class="${C(k)} ${turnK === k ? 'turn' : ''}"><span>${esc(p.name)}${p.on ? '' : ' ⚠️'}</span><big>${s.totals[k]}</big></div>`).join('')}</div>`;
  const dots = s => `<div class="dots">${s.prog.map((p, i) => `<i class="${C(p)} ${i < s.i ? 'done' : i === s.i ? 'now' : ''}"></i>`).join('')}</div>`;
  const tag = s => `<div class="otag">🌐 ${esc(s.code)}${s.isHost ? ' · hôte' : ''}</div>`;

  function render(s) {
    if (!s) return;
    if (s.kind === 'anim') { const k = 'anim:' + s.ph + ':' + (s.n || 0), st = k === lastKey; lastKey = k; return animView(s, st); }
    const key = s.phase + ':' + (s.i ?? '');
    const stay = key === lastKey; lastKey = key;
    // son de fin du temps : joué dès que l'hôte clôt le tour au chrono (le compte à rebours local peut ne pas atteindre 0 avant)
    if (s.phase === 'play' && !stay) zeroDone = false;
    if (s.phase === 'review' && !stay && s.timeUp && !zeroDone && (lastRole === 'validate' || lastRole === 'answer')) { zeroDone = true; L.SFX.zero(); }
    if (s.phase !== 'play') { stopTick(); lastSec = null; }
    if (s.phase === 'lobby') return lobby(s, stay);
    if (s.phase === 'intro') return intro(s, stay);
    if (s.phase === 'play') return play(s, stay);
    if (s.phase === 'review') return review(s, stay);
    if (s.phase === 'end') return end(s, stay);
  }

  function lobby(s, stay) {
    const myPid = localStorage.getItem('listo-mypid');
    const picks = s.isHost ? s.profiles.map(p => `<option value="${p.id}" ${s.me === p.id ? 'selected' : ''} ${p.taken ? 'disabled' : ''}>${esc(p.name)}${p.taken ? ' (pris)' : ''}</option>`).join('')
      : L.saved().map(([id, pp]) => `<option value="own:${id}" ${s.me && myPid === id ? 'selected' : ''}>${esc(pp.name)}</option>`).join('');
    const UP = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    const ready = s.devices.filter(d => d.name).length;
    L.view(`${tag(s)}<h1>🌐 Salon</h1>
      <section class="card center"><p class="small">Code de la partie, à taper sur les autres téléphones (Accueil › ⚔️ Battle › 🌐 En ligne › Lancer › Rejoindre)</p><div class="bigcode">${esc(s.code)}</div></section>
      <section class="card"><h2>Mon profil</h2>${s.isHost ? '' : '<p class="small">Tes profils de ce téléphone : tes résultats y seront enregistrés après chaque question.</p>'}
        <select id="opick"><option value="" ${s.me ? '' : 'selected'} disabled>— choisis ton profil —</option>${picks}${s.myGuest ? `<option value="${s.me}" selected>👤 ${esc(s.myGuest)} (non enregistré)</option>` : ''}<option value="__guest">👤 Nouvel invité (non enregistré)</option><option value="+">＋ Nouveau profil…</option></select></section>
      <section class="card"><div class="head"><h2>Joueurs</h2><span class="small">dans l'ordre de jeu</span></div>
        ${s.devices.map((d, k) => `<div class="prow"><i class="dot ${C(k)}"></i><span class="pname">${d.name ? esc(d.name) : '<span class="mut">choisit son profil…</span>'}${d.mine ? ' <span class="mut small">(toi)</span>' : ''}${d.on ? '' : ' <span class="small">⚠️ déconnecté</span>'}</span>${s.isHost && k ? `<button class="ib" data-up="${esc(d.c)}" aria-label="Monter">${UP}</button>` : ''}</div>`).join('')}
        ${s.isHost ? `<p class="small">${esc(s.settings)} (réglages de l'accueil).</p>` : ''}</section>
      ${s.msg ? `<div class="warnbox">${esc(s.msg)}</div>` : ''}
      ${s.isHost ? `<button class="cta" id="ogo" ${ready < 2 ? 'disabled' : ''}>▶ Lancer la partie (${ready} joueur${ready > 1 ? 's' : ''})</button>` : `<p class="sub center">En attente du lancement par le téléphone hôte…</p>`}
      <button class="ghost" id="oq">${s.isHost ? 'Fermer la partie' : 'Quitter'}</button>`, 'online lobby', stay);
    const pickOwn = pid => { const pp = store.people[pid]; localStorage.setItem('listo-mypid', pid); send({ t: 'pick', id: '@own', name: pp.name, prof: pp.prof || L.newProf() }); };
    $('#opick').onchange = e => { let id = e.target.value;
      if (id === '+') { const n = (prompt('Nom du nouveau profil') || '').trim().slice(0, 16); if (!n) return render(s); if (s.isHost) send({ t: 'pick', id: '+', name: n }); else { const pid = L.newId(); store.people[pid] = { name: n, prof: L.newProf(), stats: {}, subStats: {} }; L.save(); pickOwn(pid); } }
      else if (id.startsWith('own:')) pickOwn(id.slice(4));
      else { if (!s.isHost) localStorage.removeItem('listo-mypid'); send({ t: 'pick', id }); } };
    $$('[data-up]').forEach(b => b.onclick = () => send({ t: 'up', c: b.dataset.up }));
    if ($('#ogo')) $('#ogo').onclick = () => { L.audio(); send({ t: 'start' }); };
    $('#oq').onclick = () => { if (!s.isHost || confirm('Fermer la partie pour tout le monde ?')) leave(); };
  }

  function intro(s, stay) {
    const me = s.myK, role = s.role, v = s.v;
    const line = role === 'answer' ? `<b>C'est à toi de répondre !</b> ${who(s, v)} valide.` : role === 'validate' ? `${who(s, s.p)} répond · <b>c'est toi qui valides</b> : tu verras toutes les réponses.` : `${who(s, s.p)} répond · ${who(s, v)} valide.`;
    L.view(`${tag(s)}${dots(s)}<section class="card">${board(s, s.p)}</section>
      <section class="card turncard ${C(s.p)}"><div class="cat">${s.cat}</div><p class="q">${esc(s.q)}</p><p class="roles">${line}</p><p class="hbadge">${esc(s.lvl)}</p>
        ${s.canGo ? `<button class="cta big" id="ogo">▶ Jouer · ${s.secs} s</button>` : '<p class="small center">Le chrono démarre quand celui qui répond ou qui valide appuie sur Jouer.</p>'}</section>`, 'online intro', stay);
    if ($('#ogo')) $('#ogo').onclick = () => { L.audio(); send({ t: 'go' }); };
  }

  function play(s, stay) {
    const R = 52, CIRC = 2 * Math.PI * R, val = s.role === 'validate', ans = s.role === 'answer'; lastRole = s.role;
    localEnd = Date.now() + s.left;
    let list;
    if (val) list = `<div id="olist" class="list">${s.items.map((it, i) => `<button class="${L.ansCls(it, st(it))}" data-i="${i}">${L.ansIn(it, st(it))}</button>`).join('')}</div>`;
    else list = `<div class="list">${s.slots.map(it => it.hit ? slotHit(it, '+') : `<div class="ans veil"><span class="blur">${'█'.repeat(it.n)}</span><b>${it.p}</b></div>`).join('')}${s.boom ? `<div class="ans hit bomb"><span>💣 ${esc(s.boom)}</span><b>−5</b></div>` : ''}</div>`;
    const head = val ? `Tu valides : touche ce que dit ${who(s, s.p)}` : ans ? 'À toi ! Dis tes réponses à voix haute' : `${who(s, s.p)} répond · ${who(s, s.v)} valide`;
    L.view(`${tag(s)}${dots(s)}<section class="card playcard">
        <div class="playhead"><div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="bg"/><circle cx="60" cy="60" r="${R}" class="fg" id="rg" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><b id="tm">${Math.ceil(s.left / 1000)}</b></div>
          <div class="pq"><div class="cat">${s.cat}</div><p class="q sm">${esc(s.q)}</p></div></div>
        <p class="small center">${head}</p>${list}
        <div class="playfoot"><span class="live"><b>${s.raw}</b> pt · ${s.cnt}/9</span>${val ? '<button id="ofin" class="sec">Terminer</button>' : ''}</div>
      </section>`, 'online play', stay);
    if (s.over) { L.timeUp('#ofin'); if (!val) { const t = $('#tup'); if (t) t.innerHTML = `⏰ Temps écoulé : ${who(s, s.v)} coche encore ce qui a été dit à temps, puis valide.`; } }
    if (val) { $('#olist').onclick = e => { const b = e.target.closest('.ans'); if (!b) return; const i = +b.dataset.i, it = s.items[i], cur = b.classList.contains('hint') ? 2 : b.classList.contains('hit') ? 1 : 0, nx = L.nextSt(it, cur), on = nx === 1; L.setAns(b, it, nx); if (nx === 2) { L.floatText(b, '💡 +' + (it.hp ?? L.hintPts(it.p)), false); L.buzz(15); } if (on) { L.floatText(b, it.bomb ? '−5' : '+' + it.p, it.bomb); if (it.bomb) { L.SFX.bomb(); L.buzz([80, 40, 80]); } else { L.SFX.hit(it.p); L.buzz(15); } } send({ t: 'tap', i }); }; $('#ofin').onclick = () => send({ t: 'fin' }); }
    // bombe : effet une seule fois sur le téléphone de celui qui répond
    if (s.ev && s.ev.n !== lastEv) { lastEv = s.ev.n; if (ans) { L.SFX.bomb(); L.buzz([80, 40, 80]); const a = document.getElementById('app'); a.classList.remove('shake'); void a.offsetWidth; a.classList.add('shake'); } }
    if (!tick) tick = setInterval(() => {
      const left = Math.max(0, localEnd - Date.now()), sec = Math.ceil(left / 1000), tm = $('#tm'), rg = $('#rg'); if (!tm || tm.textContent === '⏰') return;
      tm.textContent = sec; rg.style.strokeDashoffset = CIRC * (1 - left / (s.secs * 1000));
      if (sec !== lastSec) { lastSec = sec; const ring = $('.ring'); if (sec <= 10 && ring) ring.classList.add('hot');
        if (sec === 0 && !zeroDone && (val || ans)) { zeroDone = true; L.SFX.zero(); } else if (val) { if (sec === 0) { } else if (sec <= 3) L.SFX.last(); else if (sec <= 10) L.SFX.tick(); } }
    }, 100);
  }

  let pendingReview = null;
  function review(s, stay) {
    // formulaire de signalement ouvert : on ne redessine pas (sinon la saisie serait perdue) ; mise à jour à la fermeture
    const open = $('details.more');
    if (stay && open && open.open) { pendingReview = s; return; }
    pendingReview = null;
    const inGame = s.myK >= 0;
    L.view(`${tag(s)}${dots(s)}<section class="card">${board(s, -1)}</section>
      <section class="card"><div class="verdict ${s.raw >= s.pot * 0.6 ? 'good' : s.raw <= 0 ? 'bad' : ''}"><big>${s.raw > 0 ? '+' : ''}${s.raw}</big><span>${esc(s.players[s.p].name)} · ${s.found}/9 trouvées${s.hints ? ` dont ${s.hints} 💡` : ''}${s.boom ? ' · 💣' : ''} · ${s.pot} pts possibles</span></div>
        <p class="small center">${esc(s.q)}</p>
        <div class="list">${s.items.map(it => `<div class="${L.ansCls(it, st(it), true)}">${L.ansIn(it, st(it))}</div>`).join('')}</div>
        ${L.noteHtml(s.note)}
        ${inGame ? `<div class="blk">${L.rateHead('Difficulté ressentie')}<div class="rate" id="orate">${[['easy', 'Facile'], ['ok', 'Normale'], ['hard', 'Dure']].map(([v, l]) => `<button data-v="${v}" class="${s.myRate === v ? 'on' : ''}">${l}</button>`).join('')}</div><p class="small rsaved" id="rsaved"></p></div>` : ''}
        <details class="more"><summary>⚑ Signaler un problème${s.reported ? ' · ✔ envoyé' : ''}</summary>${L.reportForm({}, s.isHost)}</details>
        ${s.isHost ? `<button class="danger" id="orm" ${s.removed ? 'disabled' : ''}>${s.removed ? 'Question retirée' : 'Retirer cette question du panel'}</button>` : ''}
      </section>
      ${s.canNext ? `<button class="cta" id="onx">${s.last ? '🏁 Voir le bilan' : 'Question suivante →'}</button>` : ''}`, 'online review', stay);
    if ($('#orate')) $('#orate').onclick = e => { const b = e.target.closest('button'); if (!b) return; send({ t: 'rate', v: b.dataset.v }); L.markRate($('#orate'), b.classList.contains('on') ? '' : b.dataset.v);
      const pid = localStorage.getItem('listo-mypid'); if (!s.isHost && pid && store.people[pid] && s.qid) { const r = store.ratings[s.qid] = store.ratings[s.qid] || {}; r[pid] === b.dataset.v ? delete r[pid] : r[pid] = b.dataset.v; L.save(); L.fb(s.qid, store.people[pid].name, { rate: r[pid] || '' }); } };
    L.bindReportForm(r => { send({ t: 'report', kinds: r.kinds, comment: r.comment, bomb: r.bomb });
      const pid = localStorage.getItem('listo-mypid'); if (!s.isHost && pid && store.people[pid]) L.fb(s.qid, store.people[pid].name, { kinds: r.kinds, comment: r.comment }); $('details.more').open = false; });
    $('details.more').ontoggle = e => { if (!e.target.open && pendingReview) review(pendingReview, true); };
    if ($('#orm')) $('#orm').onclick = () => { if (confirm('Retirer définitivement cette question ?')) send({ t: 'remove' }); };
    if ($('#onx')) $('#onx').onclick = () => send({ t: 'next' });
  }

  function end(s, stay) {
    const top = s.rank[0].pts, winners = s.rank.filter(r => r.pts === top), win = winners.length === 1 ? winners[0].k : -1;
    const title = win >= 0 ? `${esc(s.players[win].name)} gagne !` : winners.length === s.players.length ? 'Égalité !' : `Égalité : ${winners.map(r => esc(s.players[r.k].name)).join(' et ')} !`;
    L.view(`${tag(s)}<div class="trophy">${win < 0 ? '🤝' : '🏆'}</div><h1 class="center">${title}</h1>
      <section class="card">${board(s, win)}
        <table><tr><th></th><th></th><th>Points</th><th>Possibles</th><th>Réussite</th></tr>
        ${s.rank.map(r => `<tr><td>${['🥇', '🥈', '🥉'][r.place - 1] || r.place}</td><td>${who(s, r.k)}</td><td>${r.pts}</td><td>${r.pot}</td><td>${Math.round(100 * r.pts / r.pot)} %</td></tr>`).join('')}</table>
        <p class="small">Écart des points possibles (max / min) : ${s.gap} %.</p></section>
      ${L.feedbackCard(s.fbN, 'ofb')}
      ${s.isHost ? '<button class="cta" id="oag">🔁 Revanche</button><button class="sec" id="olb">Retour au salon</button>' : '<p class="sub center">L’hôte peut relancer une revanche.</p>'}
      <button class="ghost" id="oq">${s.isHost ? 'Fermer la partie' : 'Quitter'}</button>`, 'online end', stay);
    if (!stay && win >= 0) { L.SFX.win(); L.confetti(); }
    $('#ofb').onclick = () => L.copyText(s.fbText);
    if ($('#oag')) $('#oag').onclick = () => send({ t: 'start' });
    if ($('#olb')) $('#olb').onclick = () => send({ t: 'lobby' });
    $('#oq').onclick = () => { if (!s.isHost || confirm('Fermer la partie pour tout le monde ?')) leave(); };
  }

  /* =================== QUIZ LIBRE EN LIGNE ===================
     L'hôte est l'animateur : il joue le mode animateur habituel (app.js) qui lui envoie chaque étape via L.animCast ;
     les autres téléphones voient la question, le chrono et les réponses trouvées (les autres restent floutées). */
  function animMenu(msg) {
    L.view(`<h1>🎤 Quiz libre en ligne</h1>
      <p class="sub">Une personne anime sur son téléphone : elle lit les questions et coche les réponses dites. Les autres suivent sur leur téléphone les réponses déjà trouvées. Il faut du réseau sur tous les téléphones.</p>
      ${msg ? `<div class="warnbox">${esc(msg)}</div>` : ''}
      <section class="card"><h2>Animer</h2>
        <p class="small">Ce téléphone affiche toutes les réponses : il doit rester allumé, l'appli ouverte, jusqu'à la fin. La partie utilise les réglages de l'accueil (catégories, chrono, niveau).</p>
        <button class="cta" id="oc">Créer la partie (je suis l'animateur)</button></section>
      <section class="card"><h2>Rejoindre</h2>
        <div class="row"><input type="text" id="ocode" maxlength="4" placeholder="Code (4 lettres)" autocomplete="off" style="text-transform:uppercase"><button class="cta" id="oj" style="flex:0 0 auto;width:auto">Rejoindre</button></div></section>
      <button class="ghost" id="hm">Retour</button>`, 'online');
    $('#oc').onclick = () => animHost();
    $('#oj').onclick = () => { const c = $('#ocode').value.trim().toUpperCase(); if (c.length === 4) join(c); };
    $('#hm').onclick = () => { leave(); };
  }
  const nConn = () => O ? Object.keys(O.conns).length : 0;
  const connTxt = () => { const n = nConn(); return n ? `${n} téléphone${n > 1 ? 's' : ''} connecté${n > 1 ? 's' : ''}` : 'aucun téléphone connecté'; };
  const animState = () => Object.assign({ kind: 'anim', code: O.code }, O.as);
  function animPush() { if (!O || O.kind !== 'anim') return; const st = animState(); for (const c of Object.values(O.conns)) { try { c.send({ t: 'state', s: st }); } catch { } }
    const tg = document.getElementById('atag'); if (tg) tg.textContent = `🌐 ${O.code} · ${connTxt()}`; if (O.as.ph === 'lobby') animLobby(); }
  function animHost() {
    wait('Création de la partie…');
    loadLib().then(() => {
      const code = gen();
      peer = new Peer(PREFIX + code, peerOpts());
      O = { role: 'host', kind: 'anim', code, conns: {}, as: { ph: 'lobby' } };
      peer.on('open', () => { L.keepAwake(true); animPush(); });
      peer.on('error', e => { if (e.type === 'unavailable-id') { try { peer.destroy(); } catch { } animHost(); } else if (O && O.as.ph === 'lobby' && !nConn() && e.type !== 'peer-unavailable') animMenu(failMsg(e)); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch { } });
      peer.on('connection', c => {
        c.on('data', d => { if (d && d.t === 'hello' && d.cid) { O.conns[d.cid] = c; c.cid = d.cid; animPush(); } });
        c.on('close', () => { if (c.cid && O && O.conns[c.cid] === c) { delete O.conns[c.cid]; animPush(); } });
      });
    }).catch(e => animMenu(failMsg(e)));
  }
  function animLobby() {
    L.view(`<div class="otag" id="atag">🌐 ${esc(O.code)} · ${connTxt()}</div><h1>🎤 Salon</h1>
      <section class="card center"><p class="small">Code de la partie, à taper sur les autres téléphones (Accueil › 🎤 Quiz libre › 🌐 En ligne › Lancer › Rejoindre)</p><div class="bigcode">${esc(O.code)}</div>
        <p>${connTxt()}</p></section>
      <button class="cta" id="ogo">▶ Lancer le quiz</button>
      <button class="ghost" id="oq">Fermer la partie</button>`, 'online lobby', true);
    $('#ogo').onclick = () => { L.audio(); L.animCast = st => { O.as = st; animPush(); }; L.animStart(); };
    $('#oq').onclick = leave;
  }
  L.animTag = () => O && O.kind === 'anim' ? `<div class="otag" id="atag">🌐 ${esc(O.code)} · ${connTxt()}</div>` : '';
  L.animStop = () => leave();

  // Téléphone qui suit (invité)
  function animView(s, stay) {
    const tg = `<div class="otag">🌐 ${esc(s.code)} · 🎤 Quiz libre</div>`, head = s.n ? `<p class="small center anum">🎤 Question ${s.n}</p>` : '';
    if (s.ph !== 'play') { stopTick(); lastSec = null; }
    if (s.ph === 'lobby') { L.view(`${tg}<h1>🎤 Quiz libre</h1><section class="card center"><p>Connecté à la partie <b>${esc(s.code)}</b>.</p><p class="small">En attente du lancement par l'animateur…</p></section><button class="ghost" id="oq">Quitter</button>`, 'online lobby', stay); }
    else if (s.ph === 'intro') { L.view(`${tg}${head}<section class="card turncard p0"><div class="cat">${s.cat}</div><p class="q">${esc(s.q)}</p><p class="small center">L'animateur lit la question et lance le chrono.</p></section><button class="ghost" id="oq">Quitter</button>`, 'online intro', stay); }
    else if (s.ph === 'play') {
      const R = 52, CIRC = 2 * Math.PI * R; localEnd = Date.now() + s.left;
      const list = `<div class="list">${s.slots.map(it => it.hit ? slotHit(it, '') : `<div class="ans veil"><span class="blur">${'█'.repeat(it.n)}</span><b>${it.p}</b></div>`).join('')}${s.boom ? `<div class="ans hit bomb"><span>💣 ${esc(s.boom)}</span><b>−5</b></div>` : ''}</div>`;
      L.view(`${tg}${head}<section class="card playcard">
        <div class="playhead"><div class="ring ${s.over ? 'over' : s.left <= 10000 ? 'hot' : ''}"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="bg"/><circle cx="60" cy="60" r="${R}" class="fg" id="rg" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><b id="tm">${s.over ? '⏰' : Math.ceil(s.left / 1000)}</b></div>
          <div class="pq"><div class="cat">🎤 ${s.cat}</div><p class="q sm">${esc(s.q)}</p></div></div>
        <p class="small center ${s.over ? 'tup' : ''}">${s.over ? '⏰ Temps écoulé : l’animateur coche encore ce qui a été dit à temps.' : 'Dites vos réponses à voix haute : celles trouvées apparaissent ici.'}</p>${list}
        <div class="playfoot"><span class="live"><b>${s.cnt}</b> / 9 trouvées</span></div></section>`, 'online play', stay);
      if (!tick) tick = setInterval(() => {
        const left = Math.max(0, localEnd - Date.now()), sec = Math.ceil(left / 1000), tm = $('#tm'), rg = $('#rg'); if (!tm || tm.textContent === '⏰') return;
        tm.textContent = sec; rg.style.strokeDashoffset = CIRC * (1 - left / ((s.secs || 60) * 1000));
        if (sec !== lastSec) { lastSec = sec; const ring = $('.ring'); if (sec <= 10 && ring) ring.classList.add('hot'); }
      }, 100);
    }
    else if (s.ph === 'review') { L.view(`${tg}${head}<section class="card"><div class="verdict ${s.found >= 6 ? 'good' : s.found <= 2 ? 'bad' : ''}"><big>${s.found}/9</big><span>réponses trouvées par le groupe${s.hints ? ` dont ${s.hints} 💡 avec indice` : ''}${s.boom ? ' · 💣 bombe dite' : ''}</span></div>
        <p class="small center">${esc(s.q)}</p>
        <div class="list">${s.items.map(it => `<div class="${L.ansCls(it, st(it), true)}">${L.ansIn(it, st(it))}</div>`).join('')}</div>
        ${L.noteHtml(s.note)}<p class="small center">L'animateur passe à la question suivante.</p></section><button class="ghost" id="oq">Quitter</button>`, 'online review', stay); }
    else if (s.ph === 'end') { L.view(`${tg}<div class="trophy">🎤</div><h1 class="center">Partie terminée</h1><section class="card center"><p>${s.count} question${s.count > 1 ? 's' : ''} · ${s.tot} réponse${s.tot > 1 ? 's' : ''} trouvée${s.tot > 1 ? 's' : ''} au total</p><p class="small">L'animateur peut relancer une partie : restez connectés.</p></section><button class="ghost" id="oq">Quitter</button>`, 'online end', stay); }
    else if (s.ph === 'closed') { try { peer && peer.destroy(); } catch { } L.view(`<h1>🎤 Partie fermée</h1><section class="card"><p>L'animateur a fermé la partie ${esc(s.code)}.</p></section><button class="cta" id="oq">Accueil</button>`, 'online', false); }
    const q = $('#oq'); if (q) q.onclick = leave;
  }

  L.online = k => menu('', k);
})();
