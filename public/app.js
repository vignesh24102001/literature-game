'use strict';
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Cards ----------
  const GLYPH = { S: '♠\uFE0E', H: '♥\uFE0E', C: '♣\uFE0E', D: '♦\uFE0E' };
  const SUIT = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };
  const RANKS = { L: ['A', '2', '3', '4', '5', '6'], H: ['8', '9', '10', 'J', 'Q', 'K'] };
  const SETS = ['LS', 'HS', 'LH', 'HH', 'LC', 'HC', 'LD', 'HD'];
  const cardsOf = set => RANKS[set[0]].map(r => r + set[1]);
  const rank = c => c.slice(0, -1), suit = c => c.slice(-1);
  const setOf = c => (RANKS.L.includes(rank(c)) ? 'L' : 'H') + suit(c);
  const setName = s => `${s[0] === 'L' ? 'Low' : 'High'} ${SUIT[s[1]]}`;
  const short = c => rank(c) + GLYPH[suit(c)];
  const longName = c => `${{ J: 'Jack', Q: 'Queen', K: 'King', A: 'Ace' }[rank(c)] || rank(c)} of ${SUIT[suit(c)]}`;
  const red = c => (suit(c) === 'H' || suit(c) === 'D' ? ' red' : '');
  const face = c => `<b>${rank(c)}</b><i>${GLYPH[suit(c)]}</i>`;
  const cardHtml = (c, cls = '') => `<span class="card${red(c)} ${cls}" role="img" aria-label="${longName(c)}">${face(c)}</span>`;
  const TEAM = ['Mango', 'Peacock'];
  const cards = n => `${n} card${n === 1 ? '' : 's'}`;

  // ---------- State ----------
  let view = null, session = null, epoch = 0;
  let sheet = null;                    // the open ask or claim sheet, with what has been picked so far
  let fresh = null, revealUntil = 0, revealTimer = 0, muted = false;
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('literature') || '{}'); } catch { return {}; } },
    set(p) { try { localStorage.setItem('literature', JSON.stringify({ ...this.get(), ...p })); } catch { /* private mode */ } },
  };
  muted = !!store.get().muted;

  let toastTimer;
  function toast(msg, stay) {
    $('toast').textContent = msg;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => $('toast').classList.remove('show'), 4200);
  }
  const hideToast = () => $('toast').classList.remove('show');

  // ---------- Talking to the server ----------
  async function post(route, body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 32000);
    try {
      const r = await fetch('/api/' + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      const data = await r.json();
      if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: r.status });
      return data;
    } finally { clearTimeout(t); }
  }
  async function act(type, extra = {}) {
    try { await post('act', { ...session, type, ...extra }); return true; }
    catch (e) { toast(e.status ? e.message : 'No connection. Try again.'); return false; }
  }
  async function listen() {
    const mine = ++epoch;
    let v = 0, fails = 0;
    while (mine === epoch) {
      try {
        const next = await post('poll', { ...session, v });
        if (mine !== epoch) return;
        if (fails > 1) hideToast();
        fails = 0;
        v = next.v;
        update(next);
      } catch (e) {
        if (mine !== epoch) return;
        if (e.status === 410) { goHome(e.message); return; }
        if (++fails > 1) toast('Connection lost. Trying again…', true);
        await new Promise(r => setTimeout(r, Math.min(1000 * fails, 5000)));
      }
    }
  }
  function enter(s) {
    session = { code: s.code, token: s.token };
    store.set({ session });
    history.replaceState(null, '', '/?room=' + s.code);
    view = null;
    listen();
  }
  function goHome(msg) {
    epoch++;
    session = null; view = null;
    store.set({ session: null });
    closeSheet();
    history.replaceState(null, '', '/');
    show('home');
    setInvite('');
    document.title = 'Literature card game';
    if (msg) toast(msg);
  }
  const show = id => ['home', 'lobby', 'game'].forEach(x => { $(x).hidden = x !== id; });

  // ---------- Home ----------
  $('fan').innerHTML = cardsOf('HH').map((c, i) => `<span class="card red" style="--i:${i}">${face(c)}</span>`).join('');
  $('name').value = store.get().name || '';
  function setInvite(code) {
    $('createBox').hidden = !!code;
    $('ownRoom').hidden = !code;
    $('code').value = code;
    $('homeLead').textContent = code ? `You’re invited to room ${code}. Type your name and join.`
      : 'The card game of asking, remembering and claiming. Two teams, 4 or 6 players.';
    $('join').classList.toggle('main', !!code);
  }
  async function begin(btn, route, body) {
    const name = $('name').value.trim();
    if (!name) { toast('Type your name first.'); $('name').focus(); return; }
    store.set({ name });
    btn.disabled = true;
    try { enter(await post(route, { name, ...body })); }
    catch (e) { toast(e.status ? e.message : 'Can’t reach the game server. Try again in a moment.'); }
    btn.disabled = false;
  }
  $('create').onclick = e => begin(e.currentTarget, 'create', { size: Number(document.querySelector('[name=size]:checked').value) });
  $('join').onclick = e => {
    const code = $('code').value.trim().toUpperCase();
    if (code.length !== 4) { toast('Room codes have 4 letters.'); $('code').focus(); return; }
    begin(e.currentTarget, 'join', { code });
  };
  $('code').onkeydown = e => { if (e.key === 'Enter') $('join').click(); };
  $('name').onkeydown = e => { if (e.key === 'Enter') ($('createBox').hidden ? $('join') : $('create')).click(); };
  $('ownRoom').onclick = () => { history.replaceState(null, '', '/'); setInvite(''); };

  // ---------- New information from the server ----------
  function update(next) {
    const prev = view;
    view = next;
    if (next.stage === 'lobby') { closeSheet(); show('lobby'); drawLobby(); document.title = `Room ${next.code} · Literature`; return; }

    const sameGame = prev && prev.stage === 'game' && prev.round === next.round;
    const news = sameGame && next.moves > prev.moves && next.last;
    const from = news && next.last.type === 'ask' ? seatRect(next.last.to) : null;
    fresh = news && next.last.type === 'ask' && next.last.got && next.last.from === next.you ? next.last.card : null;
    const lastClaim = e => (e && e.type === 'claim' ? e.set : null);
    if (news && lastClaim(next.last) && lastClaim(next.last) !== lastClaim(prev.last)) {
      revealUntil = Date.now() + 7000;
      clearTimeout(revealTimer);
      revealTimer = setTimeout(drawGame, 7050);
    } else if (!sameGame || (news && next.last.type === 'ask')) revealUntil = 0;

    const myMove = next.turn === next.you && next.phase !== 'over';
    if (sheet && ((sheet.kind === 'ask' && !(myMove && next.phase === 'play')) || (sheet.kind === 'claim' && !canClaim()))) closeSheet();
    show('game');
    drawGame();
    if (sheet) drawSheet();
    if (from && next.last.got) fly(next.last.card, from, seatRect(next.last.from));
    if (myMove && !(sameGame && prev.turn === prev.you && prev.phase !== 'over')) ping();
    document.title = myMove ? 'Your turn! · Literature' : `Room ${next.code} · Literature`;
  }
  const isHost = () => view.host === view.you;
  const seatName = i => (i === view.you ? 'You' : view.seats[i].name);
  const nm = i => `<b class="t${i % 2}" style="color:var(--team)">${esc(seatName(i))}</b>`;
  const canClaim = () => view.stage === 'game' && view.phase === 'play'
    && (view.turn === view.you || view.settings.claimAnytime);

  let audio;
  addEventListener('pointerdown', () => { try { audio ||= new AudioContext(); audio.resume(); } catch { /* no sound */ } });
  function ping() {
    if (muted || !audio) return;
    [660, 880].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.13;
      o.frequency.value = f; o.type = 'triangle';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.32);
    });
  }
  const seatRect = i => document.querySelector(`[data-seat="${i}"]`)?.getBoundingClientRect() || null;
  function fly(card, a, b) {
    if (!a || !b || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = document.createElement('span');
    el.className = 'card fly' + red(card);
    el.innerHTML = face(card);
    document.body.append(el);
    const at = r => `translate(${r.left + r.width / 2 - 26}px, ${r.top + r.height / 2 - 37}px)`;
    el.animate([{ transform: at(a) + ' scale(.6)', opacity: 0 }, { transform: at(a) + ' scale(1.2)', opacity: 1, offset: 0.25 },
      { transform: at(b) + ' scale(1.2)', opacity: 1, offset: 0.85 }, { transform: at(b) + ' scale(.5)', opacity: 0 }],
    { duration: 1100, easing: 'ease-in-out' }).onfinish = () => el.remove();
  }

  // ---------- Lobby ----------
  const inviteLink = () => `${location.origin}/?room=${view.code}`;
  function drawLobby() {
    const v = view, host = isHost();
    const place = i => {
      const s = v.seats[i];
      if (!s) {
        return `<li class="vacant"><button class="place" data-do="sit" data-n="${i}"><div>Empty seat<small>Tap to sit here</small></div></button>${host ? `<button data-do="addBot" data-n="${i}" aria-label="Add a computer player here">+ Computer</button>` : ''}</li>`;
      }
      const tag = [i === v.you && 'You', i === v.host && 'Host', s.bot && 'Computer', !s.online && 'Away'].filter(Boolean).join(' · ');
      return `<li class="place"><span class="face">${esc(s.name[0].toUpperCase())}</span><div>${esc(s.name)}<small>${tag}</small></div>${host && i !== v.you ? `<button class="x" data-do="remove" data-n="${i}" aria-label="Remove ${esc(s.name)}">×</button>` : ''}</li>`;
    };
    const team = t => `<section class="team t${t}"><h2>${TEAM[t]}</h2><ul>${v.seats.map((_, i) => i).filter(i => i % 2 === t).map(place).join('')}</ul></section>`;
    const empty = v.seats.filter(s => !s).length;
    const local = ['localhost', '127.0.0.1'].includes(location.hostname);
    const text = encodeURIComponent(`Join my Literature game! Room code ${v.code}\n${inviteLink()}`);
    const opt = (key, on, title, sub) => `<label class="tick"><input type="checkbox" id="o_${key}" data-set="${key}" ${on ? 'checked' : ''} ${host ? '' : 'disabled'}><span>${title}<small>${sub}</small></span></label>`;
    $('lobby').innerHTML = `
      <div class="ticket">
        <span>Share this room code</span><strong>${v.code}</strong>
        <div class="row"><button data-do="copy">Copy invite link</button><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${text}">Send on WhatsApp</a></div>
        ${local ? '<p class="note">You opened the game as “localhost”, so this link works only on this computer. For friends on your Wi-Fi, open the “Same Wi-Fi” address from the server window.</p>' : ''}
      </div>
      <div class="teams">${team(0)}${team(1)}</div>
      <div class="go">
        ${host ? `<button class="main" data-do="start" ${empty ? 'disabled' : ''}>${empty ? `Waiting for ${empty} more player${empty > 1 ? 's' : ''}` : 'Start the game'}</button>
          ${empty ? '<button data-do="fillBots">Fill with computer players</button>' : ''}`
        : `<p>${empty ? `Waiting for ${empty} more player${empty > 1 ? 's' : ''}.` : `Everyone is here. ${esc(v.seats[v.host].name)} can start the game.`}</p>`}
      </div>
      <section class="house"><h2>House rules</h2>
        ${host ? `<div class="sizes" role="group" aria-label="Number of players">${[4, 6].map(n => `<button data-do="size" data-n="${n}" aria-pressed="${v.size === n}">${n} players</button>`).join('')}</div>` : `<p>${v.size} players${host ? '' : '. Only the host can change these.'}</p>`}
        ${opt('claimAnytime', v.settings.claimAnytime, 'Claim at any time', 'Off: you can claim only on your own turn.')}
        ${opt('history', v.settings.history, 'Show past moves', 'Easier for beginners. Off: only the last question is shown, so you have to remember.')}
      </section>
      <div class="row"><button class="link" data-rules>How to play</button><button class="link" data-do="leave">Leave room</button></div>`;
  }

  // ---------- Table ----------
  const SPOTS = {
    4: [[50, 88], [15, 50], [50, 13], [85, 50]],
    6: [[50, 88], [15, 70], [15, 30], [50, 12], [85, 30], [85, 70]],
  };
  function handHtml() {
    const groups = SETS.map(s => [s, cardsOf(s).filter(c => view.hand.includes(c))]).filter(g => g[1].length);
    if (!groups.length) return '<p class="note">You have no cards left.</p>';
    return groups.map(([s, cs]) => `<div class="grp"><small>${s[0] === 'L' ? 'Low' : 'High'} ${GLYPH[s[1]]}</small><div>${cs.map(c => cardHtml(c, c === fresh ? 'fresh' : '')).join('')}</div></div>`).join('');
  }
  function describe(e) {
    if (e.type === 'ask') return `${nm(e.from)} asked ${e.to === view.you ? '<b>you</b>' : nm(e.to)} for`;
    if (e.type === 'rest') return `${TEAM[1 - e.team]} ran out of cards. ${TEAM[e.team]} got the sets that were left.`;
    if (e.type === 'pass') return `${nm(e.from)} passed the turn to ${e.to === view.you ? '<b>you</b>' : nm(e.to)}`;
    return `${nm(e.from)} claimed ${setName(e.set)}`;
  }
  const verdict = e => e.type === 'ask' ? (e.got ? 'Got it!' : 'No luck')
    : `${TEAM[e.winner]} wins the set`;
  const why = e => (e.correct ? `${TEAM[e.winner]} had all six cards.` : `${TEAM[e.winner]} was holding ${cards(Object.values(e.actual).filter(h => h % 2 === e.winner).length)} of it.`);
  const restLine = () => (view.rest ? `<p>${TEAM[1 - view.rest.team]} ran out of cards, so ${TEAM[view.rest.team]} got the last ${view.rest.sets.length === 1 ? 'set' : `${view.rest.sets.length} sets`}.</p>` : '');

  function middle() {
    const e = view.last;
    if (!e) return `<p>${nm(view.turn)} ${view.turn === view.you ? 'start' : 'starts'} the game</p>`;
    return `<p>${describe(e)}</p>${e.type === 'ask' ? cardHtml(e.card) : ''}<span class="res ${e.type === 'ask' && !e.got ? 'no' : ''}">${verdict(e)}</span>`;
  }
  function reveal() {
    if (view.phase === 'over' && Date.now() > revealUntil) {
      const [a, b] = view.score, mine = view.you % 2;
      const win = a === b ? null : a > b ? 0 : 1;
      return `<div class="reveal"><h2>${win === null ? 'It’s a tie' : `${TEAM[win]} wins ${Math.max(a, b)}–${Math.min(a, b)}`}</h2>
        <p>${win === null ? `Both teams have ${a} sets.` : win === mine ? 'Well played, that’s your team!' : 'Your team lost this one.'}</p>
        ${restLine()}
        ${isHost() ? '<div class="row" style="justify-content:center"><button class="main" data-do="again">Play again</button><button data-do="lobby">Change teams</button></div>' : `<p class="note">Waiting for ${esc(view.seats[view.host].name)} to start another game.</p>`}</div>`;
    }
    const e = view.last;
    if (!e || e.type !== 'claim' || Date.now() > revealUntil) return '';
    return `<div class="reveal"><p>${describe(e)}</p><h2>${verdict(e)}</h2>
      <div class="six">${cardsOf(e.set).map(c => `<div>${cardHtml(c)}<span class="t${e.actual[c] % 2}" style="color:var(--team);font-weight:700">${esc(seatName(e.actual[c]))}</span></div>`).join('')}</div>
      <p class="note">${why(e)}</p><button data-do="continue">Continue</button></div>`;
  }
  function status() {
    const v = view, me = v.turn === v.you, t = esc(v.seats[v.turn].name);
    const claimBtn = canClaim() ? '<button data-do="openClaim">Claim a set</button>' : '';
    if (v.phase === 'over') return ['Game over', '', false];
    if (v.phase === 'pass') {
      if (!me) return [`${t} is choosing who goes next`, '', false];
      return ['You’re out of cards. Who takes your turn?',
        v.passOptions.map(i => `<button class="main" data-do="pass" data-n="${i}">${esc(v.seats[i].name)}</button>`).join(''), true];
    }
    if (me) return ['Your turn', `<button class="main" data-do="openAsk">Ask for a card</button>${claimBtn}`, true];
    return [`${t}’s turn`, claimBtn, false];
  }
  function drawGame() {
    if (!view || view.stage !== 'game') return;
    const v = view, mine = v.turn === v.you && v.phase === 'play';
    const seats = v.seats.map((s, i) => {
      const [x, y] = SPOTS[v.size][(i - v.you + v.size) % v.size];
      const canAsk = mine && i % 2 !== v.you % 2 && s.count > 0;
      const tag = canAsk ? 'button' : 'div';
      const extra = !s.online ? 'Away' : s.auto || s.bot ? 'Computer' : '';
      return `<${tag} class="seat t${i % 2} ${x === 50 ? 'flat' : ''} ${i === v.turn && v.phase !== 'over' ? 'on' : ''} ${s.count ? '' : 'out'}" data-seat="${i}" style="--x:${x}%;--y:${y}%" ${canAsk ? `data-do="openAsk" data-n="${i}" aria-label="Ask ${esc(s.name)}, ${cards(s.count)}"` : ''}>
        <span class="face">${esc(s.name[0].toUpperCase())}</span><span class="nm">${esc(seatName(i))}</span><span class="ct">${cards(s.count)}</span>${extra ? `<span class="ct">${extra}</span>` : ''}</${tag}>`;
    }).join('');
    const books = SETS.map(s => {
      const r = v.results[s];
      const cls = r === undefined ? '' : `won t${r}`;
      return `<div class="book ${cls}" title="${setName(s)}: ${r === undefined ? 'still open' : TEAM[r]}">${s[0] === 'L' ? 'Low' : 'High'}<i>${GLYPH[s[1]]}</i></div>`;
    }).join('');
    const score = t => `<div class="score t${t}"><b>${v.score[t]}</b>${TEAM[t]}${v.you % 2 === t ? ' (you)' : ''}</div>`;
    const [line, buttons, hot] = status();
    const away = isHost() && v.phase !== 'over' ? v.seats.map((s, i) => (!s.bot && !s.auto && !s.online ? i : -1)).filter(i => i >= 0) : [];
    $('game').innerHTML = `
      <header class="top"><h1>Literature<small>Room ${v.code}</small></h1>
        <nav>${v.history ? '<button data-do="openHist">Moves</button>' : ''}<button data-do="mute" aria-pressed="${muted}">${muted ? 'Sound off' : 'Sound on'}</button><button data-rules>Rules</button><button data-do="openLeave">Leave</button></nav></header>
      <div class="shelf">${score(0)}<div class="books">${books}</div>${score(1)}</div>
      <div class="table">${seats}<div class="mid">${middle()}</div>${reveal()}</div>
      <div class="bar ${hot ? 'mine' : ''}"><p>${line}</p><div class="row">${buttons}${away.map(i => `<button data-do="standIn" data-n="${i}">Let the computer play for ${esc(v.seats[i].name)}</button>`).join('')}</div></div>
      <div class="hand" aria-label="Your cards">${handHtml()}</div>`;
    fresh = null;
  }

  // ---------- Ask and claim sheets ----------
  function openSheet(s) { sheet = s; drawSheet(); if (!$('sheet').open) $('sheet').showModal(); }
  function closeSheet() { sheet = null; if ($('sheet').open) $('sheet').close(); }
  $('sheet').addEventListener('close', () => { sheet = null; });
  const head = t => `<div class="sheethead"><h2 id="sheetTitle">${t}</h2><button class="x" data-close aria-label="Close">×</button></div>`;
  const openSets = () => SETS.filter(s => !(s in view.results));

  function drawSheet() {
    const v = view, el = $('sheet'), scroll = el.scrollTop;
    if (sheet.kind === 'leave') {
      el.innerHTML = `${head('Leave this game?')}<div class="sheetbody"><p>The computer will play your cards. You can come back with the room code while a seat is free.</p></div><div class="sheetfoot"><button class="main" data-do="leave">Leave game</button></div>`;
    } else if (sheet.kind === 'hist') {
      el.innerHTML = `${head('Past moves')}<ul class="hist">${[...(v.history || [])].reverse().map(e => `<li>${describe(e)} ${e.type === 'ask' ? `the ${short(e.card)}. ${e.got ? 'Got it.' : 'No.'}` : e.type === 'claim' ? `. ${verdict(e)}.` : ''}</li>`).join('') || '<li>Nothing yet.</li>'}</ul>`;
    } else if (sheet.kind === 'ask') {
      const foes = v.seats.map((_, i) => i).filter(i => i % 2 !== v.you % 2 && v.seats[i].count > 0);
      if (!foes.includes(sheet.to)) sheet.to = foes.length === 1 ? foes[0] : null;
      const sets = openSets().filter(s => cardsOf(s).some(c => v.hand.includes(c)) && cardsOf(s).some(c => !v.hand.includes(c)));
      if (sheet.card && (v.hand.includes(sheet.card) || !sets.includes(setOf(sheet.card)))) sheet.card = null;
      const ready = sheet.to !== null && sheet.card;
      el.innerHTML = `${head('Ask for a card')}<div class="sheetbody">
        <div><h3>Who do you want to ask?</h3><div class="who">${foes.map(i => `<button class="t${i % 2}" data-do="pickTo" data-n="${i}" aria-pressed="${sheet.to === i}">${esc(v.seats[i].name)}<small>${cards(v.seats[i].count)}</small></button>`).join('')}</div></div>
        <div><h3>For which card?</h3><div class="sets">${sets.map(s => `<div class="grp"><small>${setName(s)}</small><div>${cardsOf(s).filter(c => !v.hand.includes(c)).map(c => `<button class="card${red(c)}" data-do="pickCard" data-c="${c}" aria-pressed="${sheet.card === c}" aria-label="${longName(c)}">${face(c)}</button>`).join('')}</div></div>`).join('') || '<p>You hold only complete sets. Claim one of them.</p>'}</div></div>
        </div><div class="sheetfoot"><button class="main" data-do="sendAsk" ${ready ? '' : 'disabled'}>${ready ? `Ask ${esc(v.seats[sheet.to].name)} for the ${short(sheet.card)}` : 'Pick a player and a card'}</button></div>`;
    } else {
      if (sheet.set && sheet.set in v.results) sheet.set = null;
      const have = s => cardsOf(s).filter(c => v.hand.includes(c));
      const missing = sheet.set ? 6 - have(sheet.set).length : 0;
      el.innerHTML = `${head('Claim a set')}<div class="sheetbody">
        <div><h3>Which set does your team have?</h3><div class="chips">${openSets().map(s => `<button data-do="pickSet" data-c="${s}" aria-pressed="${sheet.set === s}">${setName(s)}<small>You hold ${have(s).length} of 6</small></button>`).join('')}</div></div>
        ${sheet.set ? `<p>${missing ? `Your teammate${v.size > 4 ? 's' : ''} must have the other ${cards(missing)}. If anyone on the other team has even one, they win the set.` : 'You hold all six, so this set is yours.'}</p>` : ''}
        </div><div class="sheetfoot"><button class="main" data-do="sendClaim" ${sheet.set ? '' : 'disabled'}>${sheet.set ? `Claim ${setName(sheet.set)}` : 'Pick a set'}</button></div>`;
    }
    el.scrollTop = scroll;
  }

  // ---------- Clicks ----------
  const doing = {
    async copy() {
      try { await navigator.clipboard.writeText(inviteLink()); toast('Invite link copied'); }
      catch { toast(inviteLink()); }
    },
    openAsk(n) { openSheet({ kind: 'ask', to: Number.isInteger(n) ? n : null, card: null }); },
    openClaim() { openSheet({ kind: 'claim', set: null }); },
    openLeave() { openSheet({ kind: 'leave' }); },
    openHist() { openSheet({ kind: 'hist' }); },
    pickTo(n) { sheet.to = n; drawSheet(); },
    pickCard(n, c) { sheet.card = c; drawSheet(); },
    pickSet(n, c) { sheet.set = c; drawSheet(); },
    async sendAsk() { const { to, card } = sheet; if (await act('ask', { to, card })) closeSheet(); },
    async sendClaim() { const { set } = sheet; if (await act('claim', { set })) closeSheet(); },
    continue() { revealUntil = 0; drawGame(); },
    mute() { muted = !muted; store.set({ muted }); drawGame(); },
    async leave() { if (await act('leave')) goHome('You left the room.'); },
    pass(n) { act('pass', { to: n }); },
    size(n) { act('size', { size: n }); },
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-do],[data-rules],[data-close]');
    if (e.target.matches('dialog')) { e.target.close(); return; }
    if (!el || el.disabled) return;
    if ('rules' in el.dataset) return $('rules').showModal();
    if ('close' in el.dataset) return el.closest('dialog').close();
    const { do: what, n, c } = el.dataset;
    const num = n === undefined ? undefined : Number(n);
    if (Object.hasOwn(doing, what)) {
      const inSheet = el.closest('#sheet');
      const key = inSheet && `[data-do="${what}"]${n === undefined ? '' : `[data-n="${n}"]`}${c === undefined ? '' : `[data-c="${c}"]`}`;
      doing[what](num, c);
      if (key && sheet) $('sheet').querySelector(key)?.focus({ preventScroll: true });   // keep keyboard focus after redraw
    } else act(what, num === undefined ? {} : { seat: num });
  });
  document.addEventListener('change', e => {
    const key = e.target.dataset?.set;
    if (!key) return;
    act('settings', { [key]: e.target.checked });
  });

  // ---------- Start ----------
  const invited = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  const saved = store.get().session;
  if (saved && saved.token && (!invited || invited === saved.code)) {
    session = saved;
    listen();
  } else {
    show('home');
    setInvite(invited);
  }
}
