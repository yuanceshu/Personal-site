import { TILES, countTiles } from './tiles.mjs';
import { effectiveTiles, routeDistances, waits } from './analysis.mjs';
import { knownTiles } from './engine.mjs';

function cut(hand, tile) {
  const copy = hand.slice();
  copy.splice(copy.indexOf(tile), 1);
  return copy;
}

function patterns(hand) {
  const counts = countTiles(hand);
  const groups = [];
  const pairs = [];
  const shapes = [];
  for (let i = 0; i < TILES.length; i++) {
    const tile = TILES[i];
    if (counts[i] >= 3) groups.push({ kind: '刻子', tiles: [tile, tile, tile] });
    if (counts[i] >= 2) pairs.push({ kind: '对子', tiles: [tile, tile] });
    if (!counts[i] || i >= 18) continue;
    const rank = i % 9;
    if (rank <= 6 && counts[i + 1] && counts[i + 2]) {
      groups.push({ kind: '顺子', tiles: TILES.slice(i, i + 3) });
    }
    if (rank <= 7 && counts[i + 1]) {
      shapes.push({ kind: rank === 0 || rank === 7 ? '边搭' : '两面搭', tiles: TILES.slice(i, i + 2) });
    }
    if (rank <= 6 && counts[i + 2]) shapes.push({ kind: '嵌搭', tiles: [tile, TILES[i + 2]] });
  }
  return [...groups, ...pairs, ...shapes];
}

export function shapeChanges(hand, tile) {
  const after = patterns(cut(hand, tile));
  const before = patterns(hand);
  const keys = new Set(after.map(p => p.tiles.join(',')));
  const lost = before.filter(p => !keys.has(p.tiles.join(',')));
  const related = new Set(lost.flatMap(p => p.tiles));
  const remaining = cut(hand, tile);
  const kept = [];
  const pairs = after.filter(pattern => pattern.kind === '对子');
  // 唯一的对子优先作为候选将展示。完整组另用剩余的实体牌。
  const representative = pairs.length === 1 ? [...pairs, ...after.filter(pattern => pattern !== pairs[0])] : after;
  for (const pattern of representative) {
    if (pattern.tiles.length === 2 && pattern.kind !== '对子') continue;
    const rest = remaining.slice();
    if (pattern.tiles.every(t => {
      const index = rest.indexOf(t);
      if (index < 0) return false;
      rest.splice(index, 1);
      return true;
    })) {
      kept.push(pattern);
      remaining.splice(0, remaining.length, ...rest);
    }
  }
  const partial = after.filter(p => p.kind.endsWith('搭'));
  const relevant = partial.find(p => p.tiles.every(t => related.has(t)));
  if (relevant) kept.splice(Math.min(2, kept.length), 0, relevant);
  else kept.push(...partial.filter(p => p.tiles.every(t => remaining.includes(t))));
  return { lost, kept };
}

// 所有比较使用同一决策时点的已知牌。舍牌从手中进河，已知总数不变。
export function compareDiscards(view, allowed = [...new Set(view.players[0].hand)]) {
  const { hand, melds } = view.players[0];
  const known = knownTiles(view);
  const exposed = view.players.flatMap((player, seat) => seat && player.lit && player.hand
    ? [{ seat, tiles: waits(player.hand, player.melds) }] : []);
  return allowed.map(tile => {
    const rest = cut(hand, tile);
    const stats = effectiveTiles(rest, melds, known);
    const threats = exposed.map(opponent => ({ ...opponent, hits: opponent.tiles.includes(tile) }));
    return { tile, ...stats, threats, liveKinds: stats.tiles.filter(t => t.unseen > 0).length };
  }).sort((a, b) => a.shanten - b.shanten || b.unseen - a.unseen
    || b.liveKinds - a.liveKinds || TILES.indexOf(a.tile) - TILES.indexOf(b.tile));
}

export function evaluateDiscard(view, chosen, comparison = compareDiscards(view)) {
  const { hand, melds } = view.players[0];
  const stats = comparison.find(candidate => candidate.tile === chosen);
  const best = comparison[0].shanten;
  const peers = comparison.filter(candidate => candidate.shanten === stats.shanten && candidate.tile !== chosen);
  const strongestPeer = peers.find(peer => peer.unseen !== stats.unseen) ?? peers[0];
  const rest = cut(hand, chosen);
  return {
    ...stats, best, strongestPeer: strongestPeer ?? null,
    comparison, changes: shapeChanges(hand, chosen), routes: routeDistances(rest, melds),
    offSuit: [...rest, ...melds.map(meld => meld.tile)].filter(tile => !tile.endsWith('p')),
  };
}

// 一向听的下一摸优先展示避开公开听口且仍有未见胡张的切法。
export function previewWaits(view, candidate) {
  if (candidate.shanten !== 1) return [];
  const { hand, melds } = view.players[0];
  const rest = cut(hand, candidate.tile);
  const seen = countTiles(knownTiles(view));
  return candidate.tiles.filter(entry => entry.unseen > 0).map(entry => {
    const drawn = rest.concat(entry.tile);
    const best = [...new Set(drawn)].map(discard => {
      const tiles = waits(cut(drawn, discard), melds).map(tile => {
        const index = TILES.indexOf(tile);
        return { tile, unseen: 4 - seen[index] - Number(tile === entry.tile) };
      });
      const liveKinds = tiles.filter(tile => tile.unseen > 0).length;
      const hitsExposedWait = candidate.threats.some(threat => threat.tiles.includes(discard));
      return { discard, tiles, liveKinds, hitsExposedWait, unseen: tiles.reduce((sum, tile) => sum + tile.unseen, 0) };
    }).filter(candidate => candidate.tiles.length)
      .sort((a, b) => Number(b.unseen > 0 && !b.hitsExposedWait) - Number(a.unseen > 0 && !a.hitsExposedWait)
        || b.unseen - a.unseen || Number(a.hitsExposedWait) - Number(b.hitsExposedWait) || b.liveKinds - a.liveKinds)[0];
    // 有效进张按结构定义，至少存在一种成听切法。
    return { draw: entry.tile, copies: entry.unseen, ...best };
  });
}
