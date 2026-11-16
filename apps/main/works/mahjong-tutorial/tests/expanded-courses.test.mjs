import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countTiles, meldTiles } from '../src/tiles.mjs';
import { knownTiles, legalActions, validateState } from '../src/engine.mjs';
import { startCourse, courseActions, chooseAction, advanceCourse, courseView, comparisonDetail } from '../src/course.mjs';
import { lessonDiscardComment, lessonTakeaways } from '../src/lesson-copy.mjs';

const load = id => JSON.parse(readFileSync(new URL('../scenarios/' + id + '.json', import.meta.url)));
const scripts = ['S04', 'S05', 'S06', 'S07', 'S08'].map(load);
const play = (s, tile, type = 'discard') => chooseAction(s, { type, tile });
const reply = (s, type) => chooseAction(s, { type });
const tiles = (...pairs) => pairs.map(([tile, unseen]) => ({ tile, unseen }));
const snapshot = ({ shanten, unseen, tiles }) => ({ shanten, unseen, tiles });

function ready(s, unseen, expected) {
  assert.deepEqual(snapshot(s.feedback), { shanten: 0, unseen, tiles: expected });
}

test('S04 碰二筒与过牌听口不同，再碰七条时不摸牌，按实盘重数', () => {
  const script = scripts[0];
  const start = startCourse(script);
  const firstPong = reply(start, 'pong');
  const firstPass = reply(start, 'pass');
  const advance = s => advanceCourse(script, s);
  assert.deepEqual(firstPong.game.players[0].melds, [{ kind: 'pong', tile: '2p', from: 2 }]);
  assert.deepEqual(firstPass.game.players[2].river, ['2p']);
  const afterPong = advance(firstPong);
  const afterPass = advance(firstPass);
  assert.equal(afterPong.game.drawn, null);
  assert.equal(afterPass.game.drawn, '4p');
  const pongDiscard = play(afterPong, 'B');
  const passDiscard = play(afterPass, 'B');
  ready(pongDiscard, 1, tiles(['2p', 1]));
  ready(passDiscard, 3, tiles(['3p', 3]));
  for (const [state, expected] of [[pongDiscard, tiles(['3p', 3])], [passDiscard, tiles(['2p', 1], ['5p', 4])]]) {
    const offer = advance(state);
    assert.equal(offer.game.pending.tile, '7s');
    const secondPong = advance(reply(offer, 'pong'));
    assert.equal(secondPong.game.phase, 'afterPong');
    assert.equal(secondPong.game.wall.length, offer.game.wall.length);
    assert.equal(secondPong.game.players[0].hand.includes('7s'), false);
    assert.equal(secondPong.game.players[2].river.includes('7s'), false);
    const cut = play(secondPong, '1p');
    ready(cut, expected.reduce((sum, item) => sum + item.unseen, 0), expected);
    const afterSecondPass = advance(reply(offer, 'pass'));
    assert.equal(afterSecondPass.game.drawn, offer.game.wall[0]);
    assert.equal(afterSecondPass.game.players[2].river.at(-1), '7s');
  }
  const noPair = advance(play(afterPass, '7s'));
  assert.deepEqual([noPair.scene, noPair.game.drawn], ['choose', '4s']);
});

test('S05 五筒两次公开、点胡确实组成四五六，过后两面比卡五多四张', () => {
  const script = scripts[1];
  const start = startCourse(script);
  const first = play(start, 'F');
  ready(first, 3, tiles(['5p', 3]));
  const offer = advanceCourse(script, first);
  assert.deepEqual(offer.game.players[2].river.filter(t => t === '5p'), ['5p', '5p']);
  const won = reply(offer, 'hu');
  assert.deepEqual(won.game.result, { type: 'discardHu', winner: 0, from: 2, tile: '5p' });
  assert.ok(courseView(won).shapes.some(shape => shape.melds?.some(group => group.join() === '4p,5p,6p')));
  assert.equal(won.game.players[2].river.filter(t => t === '5p').length, 1);
  const passed = reply(offer, 'pass');
  assert.equal(passed.feedback.passedHu, true);
  assert.deepEqual(passed.feedback.passedWaits.tiles, tiles(['5p', 2]));
  assert.equal(passed.game.players[0].passedHu, true);
  const next = advanceCourse(script, passed);
  assert.equal(next.game.players[0].passedHu, false);
  assert.equal(next.game.drawn, '3p');
  ready(play(next, '3p'), 2, tiles(['5p', 2]));
  ready(play(next, '6p'), 6, tiles(['2p', 4], ['5p', 2]));
  assert.doesNotMatch(lessonTakeaways('S05', courseView(won), script.takeaways).join(), /又打过|改两面/);
});

test('S06 保留异色顺子与拆组的听口差异，亮手公开后另算点炮', () => {
  const script = scripts[2];
  const next = advanceCourse(script, play(startCourse(script), 'B'));
  assert.equal(next.game.drawn, '3s');
  assert.equal(reply(next, 'hu').game.result.type, 'selfHu');
  const keep = play(next, '1p');
  const cut = play(next, '3s');
  ready(keep, 15, tiles(['1p', 2], ['3p', 3], ['4p', 3], ['6p', 3], ['9p', 4]));
  ready(cut, 3, tiles(['3s', 3]));
  assert.deepEqual(keep.feedback.offSuit, ['1s', '2s', '3s']);
  assert.deepEqual(cut.feedback.offSuit, ['1s', '2s']);
  assert.match(lessonDiscardComment('S06', cut.feedback, cut), /还有一二条/);
  const other = play(advanceCourse(script, play(startCourse(script), '1s')), '3s');
  assert.deepEqual(other.feedback.offSuit, ['2s', 'B']);
  assert.doesNotMatch(lessonDiscardComment('S06', other.feedback, other), /还有一二条/);
  for (const earlier of [keep, cut]) {
    const live = advanceCourse(script, earlier);
    assert.equal(live.game.drawn, '5p');
    assert.equal(courseView(live).players[2].hand.length, 13);
    const dangerous = play(live, '5p');
    assert.deepEqual(dangerous.feedback.threats, [{ seat: 2, tiles: ['5p'], hits: true }]);
    assert.equal(dangerous.feedback.shanten, 0);
    assert.deepEqual(advanceCourse(script, dangerous).game.result, { type: 'discardHu', winner: 2, from: 0, tile: '5p' });
  }
});

test('S07 亮与不亮走同一墙序，锁手只对照能打的牌，未亮可从两张换成五张', () => {
  const script = scripts[3];
  const start = startCourse(script);
  const ordinary = play(start, 'B');
  const declared = play(start, 'B', 'light');
  ready(ordinary, 2, tiles(['5p', 2]));
  ready(declared, 2, tiles(['5p', 2]));
  assert.equal(declared.game.players[0].lit, true);
  assert.equal(ordinary.game.players[0].lit, false);
  const open = advanceCourse(script, declared);
  const concealed = advanceCourse(script, ordinary);
  assert.equal(open.game.drawn, '3p');
  assert.deepEqual(open.game.wall, concealed.game.wall);
  assert.deepEqual(courseActions(open), [{ type: 'discard', tile: '3p' }]);
  assert.throws(() => play(open, '6p'));
  const forced = play(open, '3p');
  ready(forced, 2, tiles(['5p', 2]));
  assert.deepEqual(forced.feedback.comparison.map(a => a.tile), ['3p']);
  assert.equal(comparisonDetail(forced, '6p'), null);
  const changed = play(concealed, '6p');
  ready(changed, 5, tiles(['2p', 3], ['5p', 2]));
  assert.match(lessonTakeaways('S07', courseView(advanceCourse(script, changed)), script.takeaways)[0], /没亮.*换了听口/);
});

test('S08 两次打五筒都点亮家，打四条先退一步，暗手保持未知', () => {
  const script = scripts[4];
  const start = startCourse(script);
  const opening = courseView(start);
  assert.equal(opening.players[1].hand, null);
  assert.equal(opening.players[2].hand.length, 13);
  assert.equal(opening.drawn, '5p');
  const firstHit = play(start, '5p');
  ready(firstHit, 6, tiles(['3s', 2], ['6s', 4]));
  const evade = play(start, '4s');
  assert.equal(evade.feedback.shanten, 1);
  assert.deepEqual(evade.feedback.threats, [{ seat: 2, tiles: ['5p'], hits: false }]);
  const next = advanceCourse(script, evade);
  assert.equal(next.game.drawn, '6s');
  assert.equal(courseView(next).players[1].hand, null);
  const secondHit = play(next, '5p');
  for (const hit of [firstHit, secondHit]) {
    assert.deepEqual(hit.feedback.threats, [{ seat: 2, tiles: ['5p'], hits: true }]);
    const beats = [];
    const end = advanceCourse(script, hit, beat => beats.push(beat));
    assert.deepEqual(end.game.result, { type: 'discardHu', winner: 2, from: 0, tile: '5p' });
    assert.equal(end.game.players[0].river.includes('5p'), false);
    assert.deepEqual(beats.map(({ type, seat, from }) => ({ type, seat, from })), [{ type: 'hu', seat: 2, from: 0 }]);
    assert.match(lessonTakeaways('S08', courseView(end), script.takeaways)[0], /5筒.*点了炮/);
  }
  assert.equal(advanceCourse(script, play(next, '6s')).game.result, null);
});

test('下一摸优先避开亮家，有点炮风险的成听切法明确标出', () => {
  const [s06, s08] = [scripts[2], scripts[4]];
  const advance = s => advanceCourse(s06, play(s, '1p'));
  const middle = play(advance(advance(startCourse(s06))), '4p');
  const nextWhite = comparisonDetail(middle, '4p').nextWaits.find(item => item.draw === 'B');
  assert.equal(nextWhite.discard, '8p');
  assert.equal(nextWhite.hitsExposedWait, false);
  assert.deepEqual(nextWhite.tiles, tiles(['1p', 2], ['4p', 2]));

  const firstFour = play(startCourse(s08), '4s');
  const nextFour = comparisonDetail(firstFour, '4s').nextWaits.find(item => item.draw === '4s');
  assert.equal(nextFour.discard, '5p');
  assert.equal(nextFour.hitsExposedWait, true);
  assert.deepEqual(nextFour.tiles, tiles(['3s', 2], ['6s', 4]));
});

const expected = [
  { limit: 421, discardHu: 0, selfHu: 0, claims: 21 },
  { limit: 123, discardHu: 1, selfHu: 0, claims: 1 },
  { limit: 929, discardHu: 112, selfHu: 5, claims: 0 },
  { limit: 159, discardHu: 0, selfHu: 0, claims: 0 },
  { limit: 145, discardHu: 13, selfHu: 0, claims: 0 },
];

for (const [index, script] of scripts.entries()) {
  test(script.id + ' 全分支核对守恒、公开信息、认领归属、撤回及重置', () => {
    const tally = { limit: 0, discardHu: 0, selfHu: 0, claims: 0 };
    const initial = startCourse(script);
    const saved = structuredClone(initial);
    const assertState = game => {
      validateState(game);
      assert.deepEqual(countTiles([...game.wall, ...game.players.flatMap(p => [...p.hand, ...p.river, ...p.melds.flatMap(meldTiles)])]), Array(21).fill(4));
      assert.deepEqual(game.wall, script.wall.slice(44 - game.wall.length));
    };

    function walk(session) {
      const { game } = session;
      assertState(game);
      if (session.scene === 'complete') {
        const result = game.result;
        if (!result) {
          assert.ok(script.steps[session.step].end);
          assert.deepEqual([game.phase, game.turn], ['draw', 1]);
        } else {
          assert.equal(game.phase, 'ended');
          assert.ok(['discardHu', 'selfHu'].includes(result.type));
          assert.ok(game.players[result.winner].hand.includes(result.tile));
          if (result.type === 'discardHu') {
            assert.equal(game.players[result.from].hand.length, 13 - 3 * game.players[result.from].melds.length);
          }
        }
        tally[result?.type ?? 'limit']++;
        return;
      }
      if (session.scene === 'feedback') {
        const original = structuredClone(session);
        const next = advanceCourse(script, session);
        assert.deepEqual(session, original);
        if (next.game.result?.type === 'discardHu' && game.pending) {
          const { from, winner, tile } = next.game.result;
          assert.deepEqual(next.game.players[from].river, game.players[from].river.slice(0, -1));
          assert.deepEqual(next.game.players[winner].hand, [...game.players[winner].hand, tile]);
        }
        return walk(next);
      }
      const actions = courseActions(session);
      assert.ok(actions.length);
      const legal = legalActions(game, 0);
      if (session.scene === 'claim') {
        tally.claims++;
        assert.equal(game.phase, 'claim');
        assert.deepEqual(actions, legal.filter(a => ['pass', 'hu'].includes(a.type) || (script.teachesPong && a.type === 'pong')));
      } else {
        assert.equal(game.turn, 0);
        assert.ok(['act', 'afterPong'].includes(game.phase));
        assert.deepEqual(actions, legal.filter(a => ['discard', 'hu'].includes(a.type)
          || (script.steps[session.step].light && a.type === 'light')));
      }
      const original = structuredClone(session);
      for (const action of actions) {
        const next = chooseAction(session, action);
        assert.deepEqual(session, original);
        if (action.type === 'pong') {
          const { player, tile } = game.pending;
          assert.deepEqual(next.game.players[player].river, game.players[player].river.slice(0, -1));
          assert.deepEqual(next.game.players[0].melds.at(-1), { kind: 'pong', from: player, tile });
          assert.equal(next.game.players[0].hand.length, game.players[0].hand.length - 2);
          assert.deepEqual([next.game.phase, next.game.turn, next.game.drawn], ['afterPong', 0, null]);
          assert.deepEqual(next.game.wall, game.wall);
        }
        if (action.type === 'pass') {
          assert.deepEqual(next.game.players[game.pending.player].river, game.players[game.pending.player].river);
        }
        if (action.type === 'discard' || action.type === 'light') {
          const hand = game.players[0].hand.slice();
          hand.splice(hand.indexOf(action.tile), 1);
          assert.deepEqual(next.game.players[0].hand, hand);
          assert.deepEqual(next.game.players[0].river, [...game.players[0].river, action.tile]);
          assert.deepEqual(next.feedback.comparison.map(a => a.tile).sort(), legal.filter(a => a.type === 'discard').map(a => a.tile).sort());
          const known = knownTiles(courseView(session));
          for (const entry of next.feedback.tiles) assert.equal(entry.unseen, 4 - known.filter(t => t === entry.tile).length);
          assert.equal(next.feedback.unseen, next.feedback.tiles.reduce((sum, item) => sum + item.unseen, 0));
          assert.deepEqual(next.trail.at(-1).type, action.type);
        }
        if (action.type === 'hu' && game.pending) {
          assert.equal(next.game.result.winner, 0);
          assert.deepEqual(next.game.players[game.pending.player].river, game.players[game.pending.player].river.slice(0, -1));
          assert.deepEqual(next.game.players[0].hand, [...game.players[0].hand, game.pending.tile]);
        }
        walk(next);
      }
    }

    walk(initial);
    assert.deepEqual(tally, expected[index]);
    assert.deepEqual(initial, saved);
    assert.deepEqual(startCourse(script), saved);
  });
}
