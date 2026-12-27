// Rules of Literature. No networking in here, so it can be tested on its own.
'use strict';
const crypto = require('crypto');

const SUITS = ['S', 'H', 'C', 'D'];
const SUIT_NAMES = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };
// The four 7s are left out. Aces are low.
const LOW = ['A', '2', '3', '4', '5', '6'];
const HIGH = ['8', '9', '10', 'J', 'Q', 'K'];

// A set is called e.g. "LS" (Low Spades) or "HD" (High Diamonds). A card is e.g. "10H".
const SETS = [];
const SET_CARDS = {};
const SET_OF = {};
const SET_NAMES = {};
for (const s of SUITS) {
  for (const [half, ranks, word] of [['L', LOW, 'Low'], ['H', HIGH, 'High']]) {
    const id = half + s;
    SETS.push(id);
    SET_CARDS[id] = ranks.map(r => r + s);
    SET_NAMES[id] = `${word} ${SUIT_NAMES[s]}`;
    for (const c of SET_CARDS[id]) SET_OF[c] = id;
  }
}
const DECK = SETS.flatMap(id => SET_CARDS[id]);

class RuleError extends Error {}
const need = (ok, msg) => { if (!ok) throw new RuleError(msg); };

function shuffle(cards) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  /**
   * @param {number} size 4 or 6
   * @param {{claimAnytime?:boolean, first?:number, deck?:string[]}} opts
   */
  constructor(size, opts = {}) {
    need(size === 4 || size === 6, 'Literature here is for 4 or 6 players.');
    this.size = size;
    this.claimAnytime = !!opts.claimAnytime;
    this.hands = Array.from({ length: size }, () => new Set());
    (opts.deck || shuffle(DECK)).forEach((c, i) => this.hands[i % size].add(c));
    this.turn = opts.first ?? crypto.randomInt(size);
    this.phase = 'play';        // play | pass | over
    this.passOptions = [];      // teammates the current player may hand the turn to
    this.results = {};          // set id -> 0 or 1, the team that won it
    this.events = [];           // everything that happened in public, oldest first
  }

  team(seat) { return seat % 2; }
  teamSeats(team) { return this.hands.map((_, i) => i).filter(i => i % 2 === team); }
  withCards(team) { return this.teamSeats(team).filter(i => this.hands[i].size > 0); }
  openSets() { return SETS.filter(id => !(id in this.results)); }
  score() {
    const v = Object.values(this.results);
    return [v.filter(x => x === 0).length, v.filter(x => x === 1).length];
  }

  /** Cards this seat may legally ask for right now. */
  askable(seat) {
    const out = [];
    for (const id of this.openSets()) {
      const cards = SET_CARDS[id];
      if (cards.some(c => this.hands[seat].has(c))) {
        out.push(...cards.filter(c => !this.hands[seat].has(c)));
      }
    }
    return out;
  }

  ask(seat, target, card) {
    need(this.phase === 'play', 'You can’t ask for cards right now.');
    need(seat === this.turn, 'It isn’t your turn.');
    need(Number.isInteger(target) && target >= 0 && target < this.size, 'Pick a player to ask.');
    need(this.team(target) !== this.team(seat), 'You can only ask someone on the other team.');
    need(this.hands[target].size > 0, 'That player has no cards left.');
    const set = Object.hasOwn(SET_OF, card) ? SET_OF[card] : null;
    need(set, 'That card isn’t in this game.');
    need(!(set in this.results), 'That set has already been claimed.');
    need(!this.hands[seat].has(card), 'You already hold that card.');
    need(SET_CARDS[set].some(c => this.hands[seat].has(c)), 'You need a card from that set before you can ask for one.');

    const got = this.hands[target].delete(card);
    if (got) this.hands[seat].add(card);
    else this.turn = target;
    this.events.push({ type: 'ask', from: seat, to: target, card, got });
    this.settle();
    return got;
  }

  /** Just name the set. If the claimer's team holds all six cards it wins the set, otherwise the other team does. */
  claim(seat, set) {
    need(this.phase !== 'over', 'The game is over.');
    need(this.phase !== 'pass', 'Wait until the turn has been passed on.');
    if (!this.claimAnytime) need(seat === this.turn, 'You can only claim on your turn.');
    need(typeof set === 'string' && Object.hasOwn(SET_CARDS, set), 'Pick a set to claim.');
    need(!(set in this.results), 'That set has already been claimed.');
    const team = this.team(seat);
    const actual = {};
    for (const c of SET_CARDS[set]) {
      const h = this.hands.findIndex(x => x.has(c));
      actual[c] = h;
      this.hands[h].delete(c);
    }
    const correct = Object.values(actual).every(h => this.team(h) === team);
    this.results[set] = correct ? team : 1 - team;
    this.events.push({ type: 'claim', from: seat, set, actual, correct, winner: this.results[set] });
    this.settle();
    return correct;
  }

  pass(seat, to) {
    need(this.phase === 'pass' && seat === this.turn, 'There is no turn to pass.');
    need(this.passOptions.includes(to), 'Pick a player who still has cards.');
    this.giveTurn(to);
    this.settle();
  }

  giveTurn(to) {
    this.events.push({ type: 'pass', from: this.turn, to });
    this.turn = to;
    this.phase = 'play';
    this.passOptions = [];
  }

  /** Work out what happens next after cards have moved. */
  settle() {
    const alive = [this.withCards(0), this.withCards(1)];
    const open = this.openSets();
    if (open.length && (!alive[0].length || !alive[1].length)) {
      // One team is out of cards, so the other team holds every set that is left and can't lose them.
      const team = alive[0].length ? 0 : 1;
      for (const id of open) this.results[id] = team;
      this.hands.forEach(h => h.clear());
      this.events.push({ type: 'rest', team, sets: open });
    }
    if (this.openSets().length === 0) { this.phase = 'over'; this.passOptions = []; return; }
    if (this.hands[this.turn].size === 0) {
      const options = alive[this.team(this.turn)];
      if (options.length > 1) { this.phase = 'pass'; this.passOptions = options; return; }
      this.giveTurn(options[0]);
    }
    this.phase = 'play';
  }
}

module.exports = { Game, RuleError, SETS, SET_CARDS, SET_OF, SET_NAMES, DECK };
