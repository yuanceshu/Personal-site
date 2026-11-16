import { TILES, countTiles, meldTiles } from './tiles.mjs';

function setup(hand, melds, sizes) {
  const own = countTiles(melds.flatMap(meldTiles));
  const counts = countTiles(hand);
  if (melds.length > 4 || !sizes.includes(hand.length + 3 * melds.length)
      || own.some((n, i) => n + counts[i] > 4)) throw new Error('非法暗手或副露数量');
  return { counts, own, groups: 4 - melds.length };
}

function* splitGroups(counts, sequenceStart = -1) {
  const i = counts.findIndex(n => n > 0);
  if (i < 0) {
    yield [];
    return;
  }
  // 同一位置的刻子先于顺子，避免按两种顺序重复输出同一拆解。
  if (counts[i] >= 3 && i !== sequenceStart) {
    const next = counts.slice();
    next[i] -= 3;
    for (const rest of splitGroups(next)) yield [[TILES[i], TILES[i], TILES[i]], ...rest];
  }
  if (i < 18 && i % 9 < 7 && counts[i + 1] && counts[i + 2]) {
    const next = counts.slice();
    for (let j = i; j < i + 3; j++) next[j]--;
    for (const rest of splitGroups(next, i)) yield [TILES.slice(i, i + 3), ...rest];
  }
}

function* winShapes(counts, groups) {
  if (groups === 4 && counts.every(n => n % 2 === 0)) yield { type: 'sevenPairs' };
  for (let i = 0; i < 21; i++) {
    if (counts[i] < 2) continue;
    const rest = counts.slice();
    rest[i] -= 2;
    for (const melds of splitGroups(rest)) yield { type: 'standard', pair: TILES[i], melds };
  }
}

export function winningShapes(hand, melds = []) {
  const { counts, groups } = setup(hand, melds, [14]);
  return [...winShapes(counts, groups)];
}

export function isWin(hand, melds = []) {
  const { counts, groups } = setup(hand, melds, [14]);
  return !winShapes(counts, groups).next().done;
}

export function waits(hand, melds = []) {
  const { counts, own, groups } = setup(hand, melds, [13]);
  return TILES.filter((_, i) => {
    if (counts[i] + own[i] >= 4) return false;
    const next = counts.slice();
    next[i]++;
    return !winShapes(next, groups).next().done;
  });
}

// 每段枚举目标形状的缺牌数，再分配全手所需的面子和将。
// 从左向右时，一张牌仅受此前两处开始的顺子、自己的刻子及将影响。
const segmentCache = new Map();
function segmentCosts(hand, own) {
  const key = hand.join('') + '/' + own.join('');
  if (segmentCache.has(key)) return segmentCache.get(key);
  const memo = new Map();
  function visit(i, prior, older, groups, pair) {
    if (i === hand.length) return groups === 0 && pair === 0 ? 0 : Infinity;
    const key = i + 10 * (prior + 5 * (older + 5 * (groups + 5 * pair)));
    if (memo.has(key)) return memo.get(key);
    let best = Infinity;
    const maxStarts = hand.length === 9 && i <= 6 ? groups : 0;
    for (let start = 0; start <= maxStarts; start++) {
      for (let triplet = 0; triplet <= Math.min(1, groups - start); triplet++) {
        for (let usePair = 0; usePair <= pair; usePair++) {
          const count = prior + older + start + 3 * triplet + 2 * usePair;
          if (count + own[i] > 4) continue;
          best = Math.min(best, Math.max(0, count - hand[i])
            + visit(i + 1, start, prior, groups - start - triplet, pair - usePair));
        }
      }
    }
    memo.set(key, best);
    return best;
  }
  const costs = Array.from({ length: 5 }, (_, g) => [visit(0, 0, 0, g, 0), visit(0, 0, 0, g, 1)]);
  if (segmentCache.size >= 4096) segmentCache.clear();
  segmentCache.set(key, costs);
  return costs;
}

function standardMissing(counts, own, groups) {
  const costs = [[0, 9], [9, 18], [18, 21]]
    .map(([start, end]) => segmentCosts(counts.slice(start, end), own.slice(start, end)));
  let standard = Infinity;
  for (let p = 0; p <= groups; p++) {
    for (let s = 0; s <= groups - p; s++) {
      const z = groups - p - s;
      const parts = [costs[0][p], costs[1][s], costs[2][z]];
      for (let pair = 0; pair < 3; pair++) {
        standard = Math.min(standard, parts.reduce((sum, part, i) => sum + part[Number(i === pair)], 0));
      }
    }
  }
  return standard;
}

function sevenPairsMissing(counts) {
  // 同种第一对的缺牌数不大于第二对，可直接取最小的七项。
  const pairCosts = counts.flatMap(n => [Math.max(0, 2 - n), Math.min(2, 4 - n)]);
  pairCosts.sort((a, b) => a - b);
  return pairCosts.slice(0, 7).reduce((sum, n) => sum + n, 0);
}

function distance(counts, own, groups) {
  const standard = standardMissing(counts, own, groups);
  return (groups === 4 ? Math.min(standard, sevenPairsMissing(counts)) : standard) - 1;
}

export function routeDistances(hand, melds = []) {
  const { counts, own, groups } = setup(hand, melds, [13, 14]);
  return {
    standard: standardMissing(counts, own, groups) - 1,
    sevenPairs: groups === 4 ? sevenPairsMissing(counts) - 1 : null,
  };
}

export function shanten(hand, melds = []) {
  const { counts, own, groups } = setup(hand, melds, [13, 14]);
  return distance(counts, own, groups);
}

// known 包含自己的暗手、副露以及公开牌，且各实体只统计一次。
export function effectiveTiles(hand, melds = [], known = [...hand, ...melds.flatMap(meldTiles)]) {
  const { counts, own, groups } = setup(hand, melds, [13]);
  const seen = countTiles(known);
  if (seen.some((n, i) => n < counts[i] + own[i])) throw new Error('可见牌遗漏自身牌');
  const base = distance(counts, own, groups);
  const tiles = [];
  for (let i = 0; i < 21; i++) {
    if (counts[i] + own[i] === 4) continue;
    const next = counts.slice();
    next[i]++;
    if (distance(next, own, groups) < base) tiles.push({ tile: TILES[i], unseen: 4 - seen[i] });
  }
  return { shanten: base, tiles, unseen: tiles.reduce((sum, item) => sum + item.unseen, 0) };
}
