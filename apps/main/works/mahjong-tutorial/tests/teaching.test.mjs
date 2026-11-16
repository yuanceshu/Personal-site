import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countTiles, meldTiles } from '../src/tiles.mjs';
import { validateState, legalActions } from '../src/engine.mjs';
import { startCourse, chooseAction, courseActions, advanceCourse, courseView, comparisonDetail } from '../src/course.mjs';

const load = id => JSON.parse(readFileSync(new URL('../scenarios/' + id + '.json', import.meta.url)));
const s1 = load('S01');
const s2 = load('S02');
const s3 = load('S03');
const discard = (session, tile) => chooseAction(session, { type: 'discard', tile });
const choose = (session, type) => chooseAction(session, { type });
const counts = ({ shanten, liveKinds, unseen, tiles }) => [shanten, liveKinds, unseen, tiles];

test('S01 同为一向听也要区别进张，舍孤字与拆对子给出不同结构解释', () => {
  const start = startCourse(s1);
  const honor = discard(start, 'Z');
  const pair = discard(start, '7s');
  assert.equal(honor.feedback.shanten, 1);
  assert.equal(pair.feedback.shanten, 1);
  assert.equal(honor.feedback.unseen, 16);
  assert.equal(pair.feedback.unseen, 14);
  assert.equal(pair.feedback.strongestPeer.unseen, 16);
  assert.equal(honor.feedback.strongestPeer.tile, '7s');
  assert.deepEqual(honor.feedback.changes.lost, []);
  assert.ok(honor.feedback.changes.kept.some(p => p.kind === '对子' && p.tiles.every(t => t === '7s')));
  assert.ok(pair.feedback.changes.lost.some(p => p.kind === '对子' && p.tiles.every(t => t === '7s')));
  assert.ok(pair.feedback.changes.kept.some(p => p.kind === '顺子' && p.tiles.join() === '7s,8s,9s'));
  assert.equal(honor.feedback.comparison.length, courseActions(start).length);
});

test('S01 比较同一时点的听口，先舍孤字与先拆七条可有不同进张和后续听法', () => {
  const start = startCourse(s1);
  const played = discard(start, 'Z');
  const left = comparisonDetail(played, 'Z');
  const right = comparisonDetail(played, '7s');
  assert.deepEqual(left.nextWaits.find(t => t.draw === '7s'), {
    draw: '7s', copies: 2, discard: 'B',
    tiles: [{ tile: '3s', unseen: 4 }, { tile: '6s', unseen: 4 }], liveKinds: 2, unseen: 8, hitsExposedWait: false,
  });
  assert.equal(right.nextWaits.some(t => t.draw === '7s'), false);
  assert.ok(right.nextWaits.some(t => t.liveKinds === 1));
  assert.deepEqual(comparisonDetail(played, '7s'), comparisonDetail(discard(start, '7s'), '7s'));
  assert.equal(played.game.players[0].river.at(-1), 'Z');
});

test('S02 两面对照双碰，同形复现后公开牌改变未见张优劣', () => {
  const start = startCourse(s2);
  assert.equal(start.game.wall.length, 29);
  assert.deepEqual(start.game.players.map(p => p.river), [
    ['B', '8p', 'B', '2p', '9p'], ['2s', '3p', '7p', '3p', '1p'], ['2s', '6p', '9p', '6p', 'B'],
  ]);
  const wide = discard(start, '4p');
  const narrow = discard(start, '5p');
  assert.deepEqual(counts(wide.feedback), [0, 2, 4, [{ tile: '3p', unseen: 2 }, { tile: '6p', unseen: 2 }]]);
  assert.deepEqual(counts(narrow.feedback), [0, 2, 4, [{ tile: '4p', unseen: 2 }, { tile: 'F', unseen: 2 }]]);
  const beats = [];
  const offered = advanceCourse(s2, wide, beat => beats.push(beat));
  assert.deepEqual(beats.map(({ type, seat }) => [type, seat]), [['draw', 1], ['discard', 1]]);
  assert.equal(beats[0].view.players[1].handCount, 14);
  assert.equal(beats[0].view.players[1].hand, null);
  assert.equal(beats[1].view.players[1].river.at(-1), '3p');
  assert.equal(offered.scene, 'claim');
  assert.equal(choose(offered, 'hu').game.result.type, 'discardHu');
  beats.length = 0;
  const next = advanceCourse(s2, choose(offered, 'pass'), beat => beats.push(beat));
  assert.deepEqual(beats.map(({ type, seat }) => [type, seat]), [['draw', 2], ['discard', 2], ['draw', 0]]);
  assert.equal(beats[1].view.players[2].river.at(-1), '6p');
  assert.equal(beats[2].view.drawn, '4p');
  assert.equal(next.game.players[0].passedHu, false);
  assert.deepEqual(next.game.players[0].hand.slice().sort(), start.game.players[0].hand.slice().sort());
  assert.deepEqual(next.game.players.slice(1).map(p => p.river), [
    ['2s', '3p', '7p', '3p', '1p', '3p'], ['2s', '6p', '9p', '6p', 'B', '6p'],
  ]);
  assert.deepEqual(counts(discard(next, '4p').feedback), [0, 2, 2, [{ tile: '3p', unseen: 1 }, { tile: '6p', unseen: 1 }]]);
  assert.deepEqual(counts(discard(next, '5p').feedback), [0, 2, 3, [{ tile: '4p', unseen: 1 }, { tile: 'F', unseen: 2 }]]);
  const draw = advanceCourse(s2, narrow);
  assert.equal(draw.game.drawn, '4p');
  assert.equal(choose(draw, 'hu').game.result.type, 'selfHu');
});

test('S03 碰后立即舍牌、七对关闭，过后先摸牌且可以闭门七对胡', () => {
  const start = startCourse(s3);
  assert.deepEqual(courseView(start).routes, { standard: 1, sevenPairs: 0 });
  assert.deepEqual(courseActions(start), [{ type: 'pass' }, { type: 'pong' }]);
  assert.deepEqual(start.game.players[2].river, ['Z']);
  const called = choose(start, 'pong');
  assert.equal(called.game.phase, 'afterPong');
  assert.equal(called.game.wall.length, 44);
  assert.equal(called.game.players[0].hand.length, 11);
  assert.deepEqual(called.game.players[2].river, []);
  assert.deepEqual(called.game.players[0].melds, [{ kind: 'pong', tile: 'Z', from: 2 }]);
  assert.deepEqual(called.feedback.routes, { standard: 0, sevenPairs: null });
  const pongTurn = advanceCourse(s3, called);
  assert.equal(pongTurn.game.drawn, null);
  const ordinary = discard(pongTurn, 'F');
  assert.deepEqual(counts(ordinary.feedback), [0, 2, 4, [{ tile: '4s', unseen: 2 }, { tile: '5s', unseen: 2 }]]);
  const ordinaryWin = choose(advanceCourse(s3, ordinary), 'hu');
  assert.equal(ordinaryWin.game.result.tile, '5s');
  assert.deepEqual(courseView(ordinaryWin).shapes.map(s => s.type), ['standard']);

  const passed = choose(start, 'pass');
  assert.equal(passed.game.turn, 0);
  assert.equal(passed.game.phase, 'draw');
  assert.deepEqual(passed.game.players[2].river, ['Z']);
  const passTurn = advanceCourse(s3, passed);
  assert.equal(passTurn.game.drawn, '4s');
  assert.equal(passTurn.game.wall.length, 43);
  assert.deepEqual(passTurn.game.players[0].melds, []);
  const closed = discard(passTurn, '4s');
  assert.deepEqual(closed.feedback.routes, { standard: 1, sevenPairs: 0 });
  assert.deepEqual(closed.feedback.tiles, [{ tile: 'F', unseen: 3 }]);
  const closedWin = choose(advanceCourse(s3, closed), 'hu');
  assert.equal(closedWin.game.result.tile, 'F');
  assert.deepEqual(courseView(closedWin).shapes, [{ type: 'sevenPairs' }]);
  assert.deepEqual(startCourse(s3), start);
});

for (const [script, expected] of [[s2, { lesson: 93, selfHu: 1, discardHu: 1 }], [s3, { lesson: 84, selfHu: 2 }]]) {
  test(script.id + ' 完整遍历所有弃牌及认领路径，验证牌张、阶段、结局与重置', () => {
    const first = startCourse(script);
    const snapshot = structuredClone(first);
    const tally = {};
    function walk(session) {
      const { game } = session;
      validateState(game);
      const tiles = [...game.wall, ...game.players.flatMap(p => [...p.hand, ...p.river, ...p.melds.flatMap(meldTiles)])];
      assert.equal(tiles.length, 84);
      assert.deepEqual(countTiles(tiles), Array(21).fill(4));
      assert.equal(courseView(session).players[1].hand, null);
      if (session.scene === 'complete') {
        const ending = game.result?.type ?? 'lesson';
        if (game.result) assert.equal(game.result.winner, 0);
        else {
          assert.equal(game.phase, 'draw');
          assert.equal(game.turn, 1);
          assert.equal(session.step, script.steps.length - 1);
        }
        tally[ending] = (tally[ending] ?? 0) + 1;
        return;
      }
      if (session.scene === 'feedback') return walk(advanceCourse(script, session));
      const actions = courseActions(session);
      assert.ok(actions.length);
      if (session.scene === 'choose') assert.deepEqual(actions.filter(a => a.type === 'discard'),
        legalActions(game, 0).filter(a => a.type === 'discard'));
      for (const action of actions) {
        const next = chooseAction(session, action);
        if (action.type === 'discard') {
          assert.equal(next.game.players[0].river.at(-1), action.tile);
          assert.equal(next.game.players[0].hand.length, game.players[0].hand.length - 1);
        }
        walk(next);
      }
    }
    walk(first);
    assert.deepEqual(tally, expected);
    assert.deepEqual(first, snapshot);
    assert.deepEqual(startCourse(script), snapshot);
  });
}
