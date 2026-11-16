import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countTiles } from '../src/tiles.mjs';
import { legalActions, validateState } from '../src/engine.mjs';
import { startCourse, courseActions, chooseAction, advanceCourse, courseView } from '../src/course.mjs';

const script = JSON.parse(readFileSync(new URL('../scenarios/S01.json', import.meta.url)));
const choose = (s, tile) => chooseAction(s, { type: 'discard', tile });
const advance = s => advanceCourse(script, s);
const stats = ({ tile, shanten, best, unseen, tiles }) => ({ tile, shanten, best, unseen, tiles });

test('主线的公开状态、进张、听口、自摸结果及重置', () => {
  const first = startCourse(script);
  const firstSnapshot = structuredClone(first);
  const view = courseView(first);
  assert.deepEqual(view.players.map(p => p.handCount), [14, 13, 13]);
  assert.equal(view.wallCount, 44);
  assert.equal(view.players[1].hand, null);
  assert.equal(view.players[2].hand, null);
  assert.equal('wall' in view, false);
  const played = choose(first, 'Z');
  assert.deepEqual(stats(played.feedback), { tile: 'Z', shanten: 1, best: 1, unseen: 16, tiles: [
    { tile: '3s', unseen: 4 }, { tile: '4s', unseen: 3 }, { tile: '6s', unseen: 4 },
    { tile: '7s', unseen: 2 }, { tile: 'B', unseen: 3 },
  ] });
  const second = advance(played);
  assert.deepEqual(second.game.players.map(p => p.river), [['Z'], ['F'], ['9p']]);
  assert.equal(second.game.drawn, '7s');
  const ready = choose(second, 'B');
  assert.deepEqual(stats(ready.feedback), { tile: 'B', shanten: 0, best: 0, unseen: 8,
    tiles: [{ tile: '3s', unseen: 4 }, { tile: '6s', unseen: 4 }] });
  const third = advance(ready);
  assert.equal(third.game.drawn, '3s');
  assert.equal(third.game.wall.length, 38);
  const done = chooseAction(third, { type: 'hu' });
  assert.equal(done.scene, 'complete');
  assert.deepEqual(done.game.result, { type: 'selfHu', winner: 0, from: null, tile: '3s' });
  assert.deepEqual(courseView(done).shapes, [{ type: 'standard', pair: '7s',
    melds: [['1p','2p','3p'], ['4p','5p','6p'], ['3s','4s','5s'], ['7s','8s','9s']] }]);
  assert.deepEqual(first, firstSnapshot);
  assert.deepEqual(startCourse(script), firstSnapshot);
});

test('相同牌序下拆组仍能打完三步，牌形和反馈随选择变化', () => {
  const start = startCourse(script);
  const first = choose(start, '2p');
  assert.equal(first.feedback.shanten, 2);
  assert.equal(first.feedback.best, 1);
  const second = choose(advance(first), '7s');
  const third = advance(second);
  assert.equal(third.game.players[0].hand.includes('2p'), false);
  assert.equal(courseActions(third).some(a => a.type === 'hu'), false);
  const done = advance(choose(third, 'Z'));
  assert.equal(done.scene, 'complete');
  assert.equal(done.game.result, null);
  assert.deepEqual(done.game.players.map(p => p.river), [['2p', '7s', 'Z'], ['F', 'Z'], ['9p', '9p']]);
  assert.equal(done.game.phase, 'draw');
  assert.equal(done.game.turn, 1);
});

test('遍历全部弃牌与胡牌路径，核对节点、实际牌归属、墙序与结局', () => {
  const tally = { chooses: [0, 0, 0], wins: 0, lessons: 0, claims: 0 };
  function walk(session) {
    const { game } = session;
    validateState(game);
    assert.deepEqual(countTiles([...game.wall, ...game.players.flatMap(p => [...p.hand, ...p.river])]), Array(21).fill(4));
    if (session.scene === 'complete') {
      assert.equal(session.step, 2);
      assert.equal(game.wall.length, 38);
      assert.deepEqual(game.players[1].river, ['F', 'Z']);
      assert.deepEqual(game.players[2].river, ['9p', '9p']);
      if (game.result) {
        assert.deepEqual(game.result, { type: 'selfHu', winner: 0, from: null, tile: '3s' });
        tally.wins++;
      } else {
        assert.equal(game.players[0].river.length, 3);
        assert.deepEqual([game.phase, game.turn], ['draw', 1]);
        tally.lessons++;
      }
      return;
    }
    if (session.scene === 'feedback') return walk(advance(session));
    if (session.scene === 'choose') {
      tally.chooses[session.step]++;
      assert.deepEqual(game.wall, script.wall.slice(3 * session.step));
      assert.equal(game.drawn, [null, '7s', '3s'][session.step]);
      assert.deepEqual(courseActions(session).filter(a => a.type === 'discard'),
        legalActions(game, 0).filter(a => a.type === 'discard'));
    } else tally.claims++;
    for (const action of courseActions(session)) {
      const next = chooseAction(session, action);
      if (action.type === 'discard') {
        const hand = game.players[0].hand.slice();
        hand.splice(hand.indexOf(action.tile), 1);
        assert.deepEqual(next.game.players[0].hand, hand);
        assert.equal(next.game.players[0].river.at(-1), action.tile);
      }
      walk(next);
    }
  }
  walk(startCourse(script));
  assert.deepEqual(tally, { chooses: [1, 13, 157], wins: 2, lessons: 1910, claims: 0 });
});
