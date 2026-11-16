import test from 'node:test';
import assert from 'node:assert/strict';
import { TILES, makeDeck } from '../src/tiles.mjs';
import { isWin, winningShapes, waits, shanten, effectiveTiles } from '../src/analysis.mjs';

const hand = s => s.split(' ');
const narrow = hand('1p 2p 3p 7p 8p 9p 1s 2s 3s 7s 7s 4p 6p');
const wide = narrow.slice(0, -1).concat('5p');

test('普通胡、双花色、非二五八将与全部胡牌分解', () => {
  assert.equal(isWin(narrow.concat('5p')), true);
  assert.equal(isWin(narrow.concat('8s')), false);
  assert.equal(isWin(hand('1p 2p 3p 4p 5p 6p 7p 8p 9p 1s 2s 3s Z F')), false);
  assert.equal(isWin(hand('Z F B 1p 2p 3p 4p 5p 6p 7s 8s 9s Z Z')), false);
  const ambiguous = hand('1p 1p 2p 2p 3p 3p 4p 4p 5p 5p 6p 6p 7p 7p');
  const shapes = winningShapes(ambiguous);
  assert.deepEqual(shapes.map(s => s.type === 'standard' ? s.pair : s.type), ['sevenPairs', '1p', '4p', '7p']);
  assert.equal(winningShapes(hand('1p 1p 1p 1p 2p 3p 4p 5p 6p 7s 8s 9s Z Z')).length, 1);
  assert.throws(() => isWin(narrow.concat('1m')), /非法牌张/);
});

test('四张可以作为闭门七对的两对，已杠四张不可参与听口', () => {
  const seven = hand('1p 1p 1p 1p 2p 2p 3p 3p 4s 4s Z Z F');
  assert.deepEqual(waits(seven), ['F']);
  assert.equal(shanten(seven), 0);
  assert.equal(shanten(seven.concat('F')), -1);
  const fixed = [{ kind: 'closedKong', tile: '5p' }];
  const blocked = hand('1s 2s 3s 7s 8s 9s Z Z 4p 6p');
  assert.deepEqual(waits(blocked, fixed), []);
  assert.equal(shanten(blocked, fixed), 1);
  assert.equal(isWin(blocked.concat('5s'), fixed), false);
  assert.throws(() => isWin(blocked.concat('5p'), fixed), /非法/);
});

test('结构听口和公开余量独立，死听标零，不将未知牌当作牌墙', () => {
  assert.deepEqual(waits(narrow), ['5p']);
  assert.deepEqual(waits(wide), ['3p', '6p']);
  assert.deepEqual(effectiveTiles(wide), {
    shanten: 0, tiles: [{ tile: '3p', unseen: 3 }, { tile: '6p', unseen: 4 }], unseen: 7,
  });
  assert.deepEqual(effectiveTiles(wide, [], [...wide, '3p', '3p', '3p', '6p']), {
    shanten: 0, tiles: [{ tile: '3p', unseen: 0 }, { tile: '6p', unseen: 3 }], unseen: 3,
  });
  assert.throws(() => effectiveTiles(wide, [], []), /遗漏/);
  assert.throws(() => effectiveTiles(wide, [], [...wide, '3p', '3p', '3p', '3p']), /四张/);
});

test('向听按可行目标缺牌数计，已知进张用实际公开张扣减', () => {
  const start = hand('1p 2p 3p 4p 5p 6p 4s 5s 7s 7s 8s 9s B');
  assert.equal(shanten(start), 1);
  assert.deepEqual(effectiveTiles(start, [], [...start, '7s', '7s', 'B']), {
    shanten: 1, unseen: 13, tiles: [
      { tile: '3s', unseen: 4 }, { tile: '4s', unseen: 3 },
      { tile: '6s', unseen: 4 }, { tile: '7s', unseen: 0 }, { tile: 'B', unseen: 2 },
    ],
  });
  const distant = hand('1p 1p 4p 7p 1s 1s 4s 7s Z Z F F B');
  assert.equal(shanten(distant), 2);
  assert.equal(shanten(distant.concat('B')), 1);
});

test('动态规划与直接枚举摸打一轮交叉检查零向听、一向听及进张', () => {
  let seed = 731;
  function index(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  }
  // 独立于距离实现。只用胡牌分解验证一轮摸打后能否听牌。
  const addable = (tiles, fixed = []) => TILES.filter(t => [...tiles, ...fixed].filter(x => x === t).length < 4);
  const shuffle = tiles => {
    const copy = tiles.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = index(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const seeds = [narrow, wide, ...Array.from({ length: 48 }, (_, i) => {
    const base = shuffle(i % 2 ? narrow : wide).slice(i % 4);
    const pool = makeDeck();
    for (const t of base) pool.splice(pool.indexOf(t), 1);
    return base.concat(shuffle(pool).slice(0, 13 - base.length));
  })];
  for (const tiles of seeds) {
    const wait = waits(tiles);
    const distance = shanten(tiles);
    assert.equal(distance === 0, wait.length > 0, tiles.join(' '));
    if (wait.length) {
      assert.deepEqual(effectiveTiles(tiles).tiles.map(t => t.tile), wait);
      continue;
    }
    const toTenpai = addable(tiles).filter(t => {
      const drawn = tiles.concat(t);
      return drawn.some((_, i) => waits(drawn.filter((__, j) => j !== i)).length);
    });
    assert.equal(distance === 1, toTenpai.length > 0, tiles.join(' '));
    if (distance === 1) assert.deepEqual(effectiveTiles(tiles).tiles.map(t => t.tile), toTenpai);
  }
});
