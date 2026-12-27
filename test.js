// Checks the rules, then plays a few thousand whole games. Run with: node test.js
'use strict';
const assert = require('assert');
const { Game, RuleError, SETS, SET_CARDS, DECK } = require('./engine');
const { decide, deduce } = require('./bot');

const bad = (fn, re) => assert.throws(fn, e => e instanceof RuleError && re.test(e.message));
/** Build a game with exact hands. */
function setup(size, hands, opts = {}) {
  const g = new Game(size, { first: 0, ...opts });
  g.hands = hands.map(h => new Set(h));
  const inPlay = new Set(hands.flat());
  for (const id of SETS) if (!SET_CARDS[id].some(c => inPlay.has(c))) g.results[id] = 0;
  g.settle();
  return g;
}

// --- Deck and deal
assert.equal(DECK.length, 48);
assert.equal(new Set(DECK).size, 48);
assert(!DECK.some(c => c.startsWith('7')), 'no 7s');
for (const s of 'SHCD') {
  assert.deepEqual(SET_CARDS['L' + s], ['A', '2', '3', '4', '5', '6'].map(r => r + s));
  assert.deepEqual(SET_CARDS['H' + s], ['8', '9', '10', 'J', 'Q', 'K'].map(r => r + s));
}
for (const [n, each] of [[4, 12], [6, 8]]) {
  const g = new Game(n);
  assert(g.hands.every(h => h.size === each));
  assert.equal(new Set(g.hands.flatMap(h => [...h])).size, 48);
}
bad(() => new Game(5), /4 or 6/);

// --- Asking
{
  const g = setup(4, [['AS', '2S', '8H'], ['3S', '9H'], ['4S', '5S', '10H', 'JH'], ['6S', 'QH', 'KH']]);
  bad(() => g.ask(1, 0, 'AS'), /turn/);
  bad(() => g.ask(0, 2, '4S'), /other team/);
  bad(() => g.ask(0, 1, 'AS'), /already hold/);
  bad(() => g.ask(0, 1, '2D'), /already been claimed/);
  bad(() => g.ask(0, 1, '7S'), /isn’t in this game/);
  bad(() => g.ask(0, 1, 'constructor'), /isn’t in this game/);
  assert.equal(g.ask(0, 1, '3S'), true);
  assert.equal(g.turn, 0);
  assert(g.hands[0].has('3S') && !g.hands[1].has('3S'));
  assert.equal(g.ask(0, 1, '6S'), false);
  assert.equal(g.turn, 1);
  bad(() => g.ask(1, 0, 'AS'), /need a card from that set/);
}
// --- Claiming: name the set only
{
  const h = [['AS', '2S', '8H'], ['9H', '10H'], ['3S', '4S', '5S', '6S', 'JH'], ['QH', 'KH']];
  let g = setup(4, h);
  bad(() => g.claim(2, 'LS'), /your turn/);
  bad(() => g.claim(0, 'XX'), /Pick a set/);
  assert.equal(g.claim(0, 'LS'), true);
  assert.equal(g.results.LS, 0);
  assert.equal(g.turn, 0);
  bad(() => g.claim(0, 'LS'), /already been claimed/);
  g = setup(4, h, { claimAnytime: true });
  assert.equal(g.claim(2, 'LS'), true);
  assert.equal(g.turn, 0, 'claiming out of turn does not move the turn');
}
{ // one card with the other team: they win it
  const g = setup(4, [['AS', '2S', '8H'], ['6S', '9H', '10H'], ['3S', '4S', '5S', 'JH'], ['QH', 'KH']]);
  assert.equal(g.claim(0, 'LS'), false);
  assert.equal(g.results.LS, 1);
}
// --- Running out of cards
{ // claimer empties own hand, two teammates left: they choose
  const g = setup(6, [['AS', '2S'], ['9H'], ['3S', '4S', '5S', '6S', 'JH'], ['QH', 'KH'], ['10H'], ['8H']]);
  g.claim(0, 'LS');
  assert.equal(g.phase, 'pass');
  assert.deepEqual(g.passOptions, [2, 4]);
  bad(() => g.pass(0, 1), /still has cards/);
  bad(() => g.pass(2, 4), /no turn/);
  g.pass(0, 4);
  assert.equal(g.turn, 4);
  assert.equal(g.phase, 'play');
}
{ // taking the other team's last card ends the game: the rest is ours
  const g = setup(4, [['AS', '2S'], ['6S'], ['3S', '4S', '5S'], []]);
  g.ask(0, 1, '6S');
  assert.equal(g.phase, 'over');
  assert.equal(g.results.LS, 0);
}
{ // a team that claims its last cards leaves the rest to the other team
  const g = setup(4, [['AS', '2S'], ['8H', '9H', '10H'], ['3S', '4S', '5S', '6S'], ['JH', 'QH', 'KH']]);
  g.claim(0, 'LS');
  assert.equal(g.phase, 'over');
  assert.equal(g.results.LS, 0);
  assert.equal(g.results.HH, 1);
}
console.log('Rules: all checks passed');

// --- Whole games, computer against computer
for (const size of [4, 6]) for (const claimAnytime of [false, true]) {
  const N = 1000;
  let moves = 0, longest = 0, wins = [0, 0, 0], claims = 0, wrong = 0;
  for (let i = 0; i < N; i++) {
    const g = new Game(size, { claimAnytime });
    let m = 0;
    while (g.phase !== 'over') {
      assert(++m < 3000, 'game never ended');
      const { can } = deduce(g, g.turn, m % 2 ? Infinity : 20);
      for (const c in can) assert(can[c].has(g.hands.findIndex(h => h.has(c))), 'deduction ruled out the real holder');
      const d = decide(g, g.turn);
      if (d.type === 'ask') g.ask(g.turn, d.to, d.card);
      else if (d.type === 'pass') g.pass(g.turn, d.to);
      else { claims++; if (!g.claim(g.turn, d.set)) wrong++; }
      const left = g.hands.reduce((a, h) => a + h.size, 0);
      assert.equal(left, g.openSets().length * 6, 'cards went missing');
      if (g.phase === 'play') assert(g.hands[g.turn].size > 0 && g.askable(g.turn).length + 1 > 0);
    }
    assert.equal(Object.keys(g.results).length, 8);
    const [a, b] = g.score();
    wins[a > b ? 0 : b > a ? 1 : 2]++;
    moves += m; longest = Math.max(longest, m);
  }
  console.log(`${size} players, ${claimAnytime ? 'claim anytime' : 'claim on turn'}: ${N} games finished, average ${Math.round(moves / N)} moves, longest ${longest}, wins/losses/ties ${wins.join('/')}, wrong claims ${(100 * wrong / claims).toFixed(1)}%`);
}
