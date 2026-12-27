// Computer player. It only uses what a person in that seat could know:
// its own cards, everyone's card counts, and the questions asked out loud.
'use strict';
const { SETS, SET_CARDS, SET_OF } = require('./engine');

/** For every card still in play, the seats that could be holding it, as seen by `seat`. */
function deduce(game, seat, memory) {
  const n = game.size;
  const events = game.events.slice(-memory);
  const can = {};
  for (const id of game.openSets()) {
    for (const c of SET_CARDS[id]) can[c] = new Set(Array.from({ length: n }, (_, i) => i));
  }
  let hints = [];                                  // "seat holds at least one card of set"
  for (const e of events) {
    if (e.type !== 'ask' || !can[e.card]) continue;
    const set = SET_OF[e.card];
    if (e.got) {
      can[e.card] = new Set([e.from]);
      hints = hints.filter(h => !(h.seat === e.to && h.set === set));
    } else {
      can[e.card].delete(e.from);
      can[e.card].delete(e.to);
    }
    hints.push({ seat: e.from, set, not: e.card });
  }
  for (const c in can) {
    if (game.hands[seat].has(c)) can[c] = new Set([seat]);
    else can[c].delete(seat);
    for (const s of [...can[c]]) if (game.hands[s].size === 0) can[c].delete(s);
  }
  // Keep narrowing down until nothing changes.
  for (let changed = true; changed;) {
    changed = false;
    for (let s = 0; s < n; s++) {
      if (s === seat) continue;
      const known = Object.keys(can).filter(c => can[c].size === 1 && can[c].has(s)).length;
      const maybe = Object.keys(can).filter(c => can[c].size > 1 && can[c].has(s));
      const room = game.hands[s].size - known;
      if (maybe.length && room === 0) { maybe.forEach(c => can[c].delete(s)); changed = true; }
      else if (maybe.length && room === maybe.length) { maybe.forEach(c => { can[c] = new Set([s]); }); changed = true; }
    }
    for (const h of hints) {
      if (h.seat === seat) continue;
      const cards = (SET_CARDS[h.set] || []).filter(c => can[c] && c !== h.not && can[c].has(h.seat));
      if (cards.length === 1 && can[cards[0]].size > 1) { can[cards[0]] = new Set([h.seat]); changed = true; }
    }
  }
  return { can, hints };
}

/** Returns {type:'ask'|'claim'|'pass', ...} for a computer player whose turn it is. */
function decide(game, seat, rand = Math.random) {
  if (game.phase === 'pass') {
    const best = Math.max(...game.passOptions.map(s => game.hands[s].size));
    return { type: 'pass', to: game.passOptions.find(s => game.hands[s].size === best) };
  }
  const team = game.team(seat);
  // Remembers the last few rounds only, so it isn't unbeatable. Long games and endings use everything.
  const endgame = game.events.length > 140 || game.openSets().length <= 2;
  const { can, hints } = deduce(game, seat, endgame ? Infinity : game.size * 5);

  // Claim as soon as no opponent can be holding any card of a set.
  for (const set of game.openSets()) {
    if (SET_CARDS[set].every(c => [...can[c]].every(s => game.team(s) === team))) return { type: 'claim', set };
  }

  const asks = [];
  for (const card of game.askable(seat)) {
    const set = SET_OF[card];
    const held = SET_CARDS[set].filter(c => game.hands[seat].has(c)).length;
    for (const to of can[card]) {
      if (game.team(to) === team || !game.hands[to].size) continue;
      let p = 1 / can[card].size;
      if (p < 1 && hints.some(h => h.seat === to && h.set === set)) p = Math.min(0.9, p * 1.6);
      asks.push({ type: 'ask', to, card, score: p * 3 + held * 0.12 + rand() * 0.5 });
    }
  }
  asks.sort((a, b) => b.score - a.score);
  const { type, to, card } = asks[0];
  return { type, to, card };
}

module.exports = { decide, deduce };
