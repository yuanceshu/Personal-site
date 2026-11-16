import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDeck, countTiles } from '../src/tiles.mjs';
import { deal, transition, legalActions, validateState, playerView, knownTiles } from '../src/engine.mjs';

const tiles = s => s.split(' ').filter(Boolean);
const wait5 = tiles('1p 2p 3p 7p 8p 9p 1s 2s 3s 7s 7s 4p 6p');
const action = (state, player, type, tile) => transition(state, player, { type, tile });
const discard = (state, player, tile) => action(state, player, 'discard', tile);
const pass = (state, ...seats) => seats.reduce((next, seat) => action(next, seat, 'pass'), state);

function fixture({ hands = [[], [], []], melds = [[], [], []], front = [], tail = [] } = {}) {
  const pool = makeDeck();
  for (const t of [...hands.flat(), ...front, ...tail,
    ...melds.flat().flatMap(m => Array(m.kind === 'pong' ? 3 : 4).fill(m.tile))]) {
    const index = pool.indexOf(t);
    assert.notEqual(index, -1, '测试配牌超量 ' + t);
    pool.splice(index, 1);
  }
  const players = hands.map((hand, seat) => ({
    hand: [...hand, ...pool.splice(0, 13 + Number(seat === 0) - 3 * melds[seat].length - hand.length)],
    melds: melds[seat], river: [], lit: false, passedHu: false,
  }));
  return validateState({ rule: 'KWX-T1', dealer: 0, turn: 0, phase: 'act', drawn: null,
    players, wall: [...front, ...pool, ...tail], pending: null, result: null });
}

test('发牌守恒、任意庄位、拒绝牌数错误与未知牌', () => {
  const deck = makeDeck();
  const s = deal(deck, 2);
  assert.deepEqual(s.players.map(p => p.hand.length), [13, 13, 14]);
  assert.equal(s.wall.length, 44);
  assert.equal(s.turn, 2);
  assert.equal(deck.length, 84);
  assert.deepEqual(countTiles(deck), Array(21).fill(4));
  assert.throws(() => deal(deck.slice(1)), /84/);
  assert.throws(() => deal([...deck.slice(1), 'B']), /四张/);
  assert.throws(() => deal([...deck.slice(1), '1m']), /非法牌张/);
  const damaged = structuredClone(s);
  damaged.wall.pop();
  assert.throws(() => validateState(damaged), /守恒/);
});

test('轮流摸打与待认领阶段，拒绝越权、吃、重复响应和无牌弃牌', () => {
  const start = fixture({ hands: [['Z'], [], []], front: ['B'] });
  assert.throws(() => action(start, 1, 'draw'), /不能/);
  assert.throws(() => action(start, 0, 'draw'), /不能/);
  assert.throws(() => discard(start, 0, '8s'), /不能/);
  const claim = discard(start, 0, 'Z');
  assert.equal(claim.pending.tile, 'Z');
  assert.deepEqual(claim.players[0].river, ['Z']);
  assert.throws(() => action(claim, 1, 'chi'), /不能/);
  assert.throws(() => action(claim, 0, 'pass'), /不能/);
  const oneReply = pass(claim, 2);
  assert.throws(() => pass(oneReply, 2), /不能/);
  const ready = pass(oneReply, 1);
  assert.deepEqual([ready.turn, ready.phase], [1, 'draw']);
  const drawn = action(ready, 1, 'draw');
  assert.equal(drawn.drawn, 'B');
  assert.equal(drawn.wall.length, 43);
  assert.equal(drawn.players[1].hand.length, 14);
  assert.equal(start.players[0].hand.length, 14);
  assert.equal(start.players[0].river.length, 0);
});

test('碰牌跳转、弃牌从河移出、立即出牌以及公开牌去重', () => {
  const start = fixture({ hands: [['F'], [], ['F', 'F']] });
  const claim = discard(start, 0, 'F');
  const pong = pass(action(claim, 2, 'pong'), 1);
  assert.deepEqual([pong.turn, pong.phase], [2, 'afterPong']);
  assert.deepEqual(pong.players[2].melds, [{ kind: 'pong', tile: 'F', from: 0 }]);
  assert.equal(pong.players[2].hand.length, 11);
  assert.equal(pong.players[0].river.length, 0);
  assert.equal(knownTiles(playerView(pong, 0)).filter(t => t === 'F').length, 3);
  assert.throws(() => action(pong, 2, 'draw'), /不能/);
  assert.equal(discard(pong, 2, pong.players[2].hand[0]).players[2].hand.length, 10);
});

test('直杠、暗杠均从墙尾补牌，暗杠牌值仅本人可见', () => {
  const start = fixture({ hands: [['Z'], ['Z', 'Z', 'Z'], []], front: ['F'], tail: ['B'] });
  const kong = pass(action(discard(start, 0, 'Z'), 1, 'openKong'), 2);
  assert.equal(kong.phase, 'replacement');
  assert.deepEqual(kong.players[1].melds, [{ kind: 'openKong', tile: 'Z', from: 0 }]);
  const filled = action(kong, 1, 'draw');
  assert.equal(filled.drawn, 'B');
  assert.equal(filled.wall[0], 'F');
  assert.equal(filled.players[1].hand.length, 11);

  const closed = action(fixture({ hands: [['Z', 'Z', 'Z', 'Z'], [], []], tail: ['B'] }), 0, 'closedKong', 'Z');
  assert.deepEqual(playerView(closed, 1).players[0].melds, [{ kind: 'closedKong' }]);
  assert.equal(knownTiles(playerView(closed, 1)).includes('Z'), false);
  assert.equal(knownTiles(playerView(closed, 0)).filter(t => t === 'Z').length, 4);
  assert.equal(action(closed, 0, 'draw').drawn, 'B');
});

test('补杠先等抢杠，过则升级，抢胡则移走第四张并保留原碰', () => {
  const start = fixture({
    hands: [['5p'], wait5, []], melds: [[{ kind: 'pong', tile: '5p', from: 2 }], [], []], tail: ['B'],
  });
  const window = action(start, 0, 'addedKong', '5p');
  assert.equal(window.pending.kind, 'robKong');
  assert.equal(window.players[0].melds[0].kind, 'pong');
  assert.equal(knownTiles(playerView(window, 1)).filter(t => t === '5p').length, 4);
  const safe = pass(window, 1, 2);
  assert.equal(safe.players[0].melds[0].kind, 'addedKong');
  assert.equal(action(safe, 0, 'draw').drawn, 'B');
  const robbed = pass(action(window, 1, 'hu'), 2);
  assert.equal(robbed.players[0].melds[0].kind, 'pong');
  assert.equal(robbed.wall.length, start.wall.length);
  assert.deepEqual(robbed.result, { type: 'robKongHu', winner: 1, tile: '5p', from: 0 });
});

test('胡优先于碰，同报胡按下家优先，不按报牌顺序', () => {
  const first = fixture({ hands: [['5p'], ['5p', '5p'], wait5] });
  const win = action(action(discard(first, 0, '5p'), 1, 'pong'), 2, 'hu');
  assert.equal(win.result.winner, 2);
  assert.equal(win.players[1].melds.length, 0);
  assert.equal(win.players[0].river.length, 0);

  const second = fixture({ hands: [['5p'], wait5, wait5] });
  const double = action(action(discard(second, 0, '5p'), 2, 'hu'), 1, 'hu');
  assert.equal(double.result.winner, 1);
  assert.equal(double.players[2].hand.length, 13);
});

test('过胡到下一次本人摸牌解锁，亮倒只能摸打且隐藏摸牌', () => {
  const start = fixture({ hands: [[...wait5, 'Z'], ['5p'], ['5p']], front: ['B', 'F', '5p'] });
  assert.throws(() => action(start, 0, 'light', '2p'), /不能/);
  const lit = action(start, 0, 'light', 'Z');
  assert.deepEqual(playerView(lit, 1).players[0].hand, wait5);
  const first = discard(action(pass(lit, 1, 2), 1, 'draw'), 1, '5p');
  assert.ok(legalActions(first, 0).some(a => a.type === 'hu'));
  const second = action(pass(first, 0, 2), 2, 'draw');
  assert.equal(second.players[0].passedHu, true);
  const blocked = discard(second, 2, '5p');
  assert.ok(!legalActions(blocked, 0).some(a => a.type === 'hu'));
  assert.throws(() => action(blocked, 0, 'hu'), /不能/);
  const drawn = action(pass(blocked, 0, 1), 0, 'draw');
  assert.equal(drawn.players[0].passedHu, false);
  assert.deepEqual(playerView(drawn, 1).players[0].hand, wait5);
  assert.deepEqual(legalActions(drawn, 0), [{ type: 'discard', tile: '5p' }, { type: 'hu' }]);
  assert.equal(action(drawn, 0, 'hu').result.type, 'selfHu');
});

test('最后一张仍开放点胡窗口，放弃后牌墙空则流局', () => {
  const start = fixture({ hands: [['5p'], wait5, []] });
  start.players[2].river.push(...start.wall.splice(0));
  validateState(start);
  const pending = discard(start, 0, '5p');
  assert.equal(pending.phase, 'claim');
  assert.equal(pass(action(pending, 1, 'hu'), 2).result.type, 'discardHu');
  const ended = pass(pending, 1, 2);
  assert.equal(ended.result.type, 'draw');
  assert.deepEqual(legalActions(ended, 1), []);
});
