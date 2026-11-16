export const TILES = Object.freeze([
  ...Array.from({ length: 9 }, (_, i) => (i + 1) + 'p'),
  ...Array.from({ length: 9 }, (_, i) => (i + 1) + 's'),
  'Z', 'F', 'B',
]);
export const makeDeck = () => TILES.flatMap(tile => Array(4).fill(tile));
export const tileName = tile => ({ Z: '红中', F: '发财', B: '白板' })[tile]
  ?? tile[0] + (tile[1] === 'p' ? '筒' : '条');

export function countTiles(tiles) {
  const counts = Array(21).fill(0);
  for (const tile of tiles) {
    const index = TILES.indexOf(tile);
    if (index === -1 || ++counts[index] > 4) throw new Error('非法牌张或超过四张：' + tile);
  }
  return counts;
}

export function meldTiles(meld) {
  return Array(meld.kind === 'pong' ? 3 : 4).fill(meld.tile);
}
