// 桌面坐标以玩家近侧为 y=0，z 为离开桌面的高度。
// 所有桌边、牌墙、手牌和弃牌使用同一个针孔相机投影。
const S02_CAMERA = { x: 50, y: -80, z: 80, focal: 390, centerX: 180, centerY: 230 };
const S02_FORWARD = { y: 0.852, z: -0.524 };
const S02_UP = { y: 0.524, z: 0.852 };

function s02Project([x, y, z]) {
  const relativeY = y - S02_CAMERA.y;
  const relativeZ = z - S02_CAMERA.z;
  const depth = relativeY * S02_FORWARD.y + relativeZ * S02_FORWARD.z;
  return [
    S02_CAMERA.centerX + S02_CAMERA.focal * (x - S02_CAMERA.x) / depth,
    S02_CAMERA.centerY - S02_CAMERA.focal * (relativeY * S02_UP.y + relativeZ * S02_UP.z) / depth,
  ];
}

function s02Polygon(points, className) {
  return `<polygon class="${className}" points="${points.map(point => s02Project(point).map(n => n.toFixed(2)).join(',')).join(' ')}"/>`;
}

// 每副牌从持牌人的左边开始排，每排六张。
function s02RiverPosition(seat, index) {
  const row = Math.floor(index / 6);
  const column = index % 6;
  if (seat === 0) return { origin: [30 + column * 6.1, 20 + row * 8, 1.2], right: [5.4, 0, 0], up: [0, 7, 0], row };
  if (seat === 2) return { origin: [23 + row * 8, 61.9 - column * 6.1, 1.2], right: [0, -5.4, 0], up: [7, 0, 0], row };
  return { origin: [77 - row * 8, 33.1 + column * 6.1, 1.2], right: [0, 5.4, 0], up: [-7, 0, 0], row };
}

const s02Add = (a, b) => a.map((value, index) => value + b[index]);

// 牌面图案沿同一组空间基向量投影。牌面本身使用四角透视投影。
function s02FlatTile(tile, placement, className, attributes = '') {
  const { origin, right, up } = placement;
  const topLeft = s02Add(origin, up);
  const topRight = s02Add(topLeft, right);
  const bottomRight = s02Add(origin, right);
  const corners = [topLeft, topRight, bottomRight, origin];
  const bottom = corners.map(([x, y]) => [x, y, 0]);
  const [p0, p1, , p3] = corners.map(s02Project);
  const artwork = tileArt(tile).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const matrix = [(p1[0] - p0[0]) / 36, (p1[1] - p0[1]) / 36,
    (p3[0] - p0[0]) / 48, (p3[1] - p0[1]) / 48, p0[0], p0[1]];
  return `<g class="${className}" role="img" aria-label="${tileName(tile)}" ${attributes}>
    ${s02Polygon([origin, bottomRight, bottom[2], bottom[3]], 's02-tile-side')}
    ${s02Polygon(corners, 's02-tile-face')}
    <g transform="matrix(${matrix.map(n => n.toFixed(5)).join(' ')})">${artwork}</g>
  </g>`;
}

function s02StandingTile(x, y, seat, attributes = '') {
  const width = 4.6;
  const height = 8.2;
  const thickness = 2.3;
  const inner = seat === 2 ? x + thickness : x - thickness;
  const a = [x, y, 0], b = [x, y + width, 0];
  const c = [x, y + width, height], d = [x, y, height];
  const e = [inner, y, 0], f = [inner, y + width, 0];
  const g = [inner, y + width, height], h = [inner, y, height];
  return `<g class="s02-back" ${attributes}>
    ${s02Polygon([a, e, h, d], 's02-back-side')}
    ${s02Polygon([e, f, g, h], 's02-back-face')}
    ${s02Polygon([d, c, g, h], 's02-back-top')}
  </g>`;
}

function s02WallStack(index, wallCount) {
  // 前十六墩在远侧，其余沿右侧向玩家延伸。
  const far = index < 16;
  const x = far ? 9 + index * 5.1 : 88;
  const y = far ? 94 : 87 - (index - 16) * 5.1;
  const right = far ? [4.8, 0, 0] : [0, -4.8, 0];
  const up = far ? [0, 3, 0] : [-3, 0, 0];
  const count = Math.min(2, wallCount - index * 2);
  const piece = level => {
    const origin = [x, y, level * 2.5];
    const end = s02Add(origin, right);
    const top = s02Add(origin, [0, 0, 2.4]);
    const topEnd = s02Add(end, [0, 0, 2.4]);
    return `<g data-s02-wall-piece>${s02Polygon([origin, end, topEnd, top], 's02-wall-front')
      + s02Polygon([top, topEnd, s02Add(topEnd, up), s02Add(top, up)], 's02-wall-top')}</g>`;
  };
  return `<g class="s02-wall-tile" data-s02-wall>${Array.from({ length: count }, (_, level) => piece(level)).join('')}</g>`;
}

function s02MeldPosition(seat, meldIndex, tileIndex) {
  const offset = meldIndex * 4 + tileIndex;
  if (seat === 0) return { origin: [74 + (tileIndex - meldIndex * 4) * 5.6, 12, 1.2], right: [5.4, 0, 0], up: [0, 7, 0] };
  if (seat === 2) return { origin: [13, 72 - offset * 5.6, 1.2], right: [0, -5.4, 0], up: [7, 0, 0] };
  return { origin: [87, 18 + offset * 5.6, 1.2], right: [0, 5.4, 0], up: [-7, 0, 0] };
}

function s02OpenPosition(seat, index, separated) {
  const shift = separated ? 2 : 0;
  if (seat === 0) return { origin: [9.5 + index * 5.75 + shift, 4, 1.2], right: [5.2, 0, 0], up: [0, 7, 0] };
  if (seat === 2) return { origin: [5, 83.5 - index * 5.15 - shift, 1.2], right: [0, -4.7, 0], up: [7, 0, 0] };
  return { origin: [95, 25.5 + index * 5.15 + shift, 1.2], right: [0, 4.7, 0], up: [-7, 0, 0] };
}

function s02OwnTile(tile, x, drawn, selected, playable, index, arrived, won) {
  const corners = [[x, 4, 8.2], [x + 5.2, 4, 8.2], [x + 5.2, 4, 0], [x, 4, 0]].map(s02Project);
  const topBack = [[x, 6.3, 8.2], [x + 5.2, 6.3, 8.2]].map(s02Project);
  const bottomBack = s02Project([x + 5.2, 6.3, 0]);
  const outline = [...corners, ...topBack, bottomBack];
  const minX = Math.min(...outline.map(p => p[0]));
  const maxX = Math.max(...outline.map(p => p[0]));
  const minY = Math.min(...outline.map(p => p[1]));
  const maxY = Math.max(...outline.map(p => p[1]));
  const tag = playable ? 'button' : 'span';
  const width = maxX - minX;
  const height = maxY - minY;
  const [topLeft, topRight, , bottomLeft] = corners;
  const matrix = [(topRight[0] - topLeft[0]) / 36, (topRight[1] - topLeft[1]) / 36,
    (bottomLeft[0] - topLeft[0]) / 48, (bottomLeft[1] - topLeft[1]) / 48,
    topLeft[0] - minX, topLeft[1] - minY];
  const points = corners.map(([px, py]) => `${(px - minX).toFixed(2)},${(py - minY).toFixed(2)}`).join(' ');
  const artwork = tileArt(tile).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const localPoints = vertices => vertices.map(([px, py]) => `${(px - minX).toFixed(2)},${(py - minY).toFixed(2)}`).join(' ');
  const topPoints = localPoints([corners[0], corners[1], topBack[1], topBack[0]]);
  const sidePoints = localPoints([corners[1], corners[2], bottomBack, topBack[1]]);
  const face = `<svg class="tile-art" viewBox="0 0 ${width} ${height}" aria-hidden="true">
    <polygon class="s02-own-side" points="${sidePoints}"/>
    <polygon class="s02-own-top" points="${topPoints}"/>
    <polygon class="s02-own-face" points="${points}"/>
    <g transform="matrix(${matrix.map(n => n.toFixed(5)).join(' ')})">${artwork}</g></svg>`;
  const attrs = playable ? `type="button" data-tile="${tile}" data-index="${index}" aria-pressed="${selected}"` : 'role="img"';
  return `<${tag} class="tile s02-own-tile ${drawn ? 'drawn' : ''} ${selected ? 'selected' : ''}"
    style="--left:${(minX / 3.6).toFixed(3)}%;--top:${((minY - 125) / 2.35).toFixed(3)}%;--width:${((maxX - minX) / 3.6).toFixed(3)}%;--height:${((maxY - minY) / 2.35).toFixed(3)}%"
    aria-label="${tileName(tile)}${won ? '，胡进' : drawn ? '，新摸' : ''}" ${attrs} ${arrived ? 'data-s02-arrival' : ''}>${face}</${tag}>`;
}

export function s02Table(view, beat = null, selectedIndex = null) {
  const playerCanAct = view.actions?.some(action => ['discard', 'hu', 'pass'].includes(action.type));
  const active = playerCanAct ? 0 : beat?.seat ?? view.turn;
  const fresh = view.pending?.kind === 'discard' ? view.pending : null;
  const claimed = view.result?.type === 'discardHu' ? view.result : null;
  const own = view.players[0].hand.slice().sort((a, b) => TILES.indexOf(a) - TILES.indexOf(b));
  const ownExtra = view.drawn ?? (claimed?.winner === 0 ? claimed.tile : null);
  if (ownExtra) own.splice(own.indexOf(ownExtra), 1);
  const walls = Array.from({ length: Math.ceil(view.wallCount / 2) }, (_, index) => s02WallStack(index, view.wallCount)).join('');
  const sides = [2, 1].map(seat => {
    const player = view.players[seat];
    const drawn = view.turn === seat && view.phase === 'act' && (view.wallCount < 44 || Boolean(beat?.type === 'draw'));
    if (player.hand) {
      const hand = player.hand.slice().sort((a, b) => TILES.indexOf(a) - TILES.indexOf(b));
      const won = claimed?.winner === seat;
      if (won) hand.splice(hand.indexOf(claimed.tile), 1);
      const faceUp = [...hand, ...(won ? [claimed.tile] : [])].map((tile, index) => {
        const winning = won && index === hand.length;
        return s02FlatTile(tile, s02OpenPosition(seat, index, winning), 's02-open-tile',
          `${winning ? 'data-s02-win data-s02-arrival' : 'data-s02-open-tile'}`);
      }).join('');
      let back = '';
      if (drawn) {
        const { origin: [x, y], right } = s02OpenPosition(seat, hand.length, true);
        back = s02StandingTile(x, Math.min(y, y + right[1]), seat,
          `data-s02-back="${seat}" ${beat?.type === 'draw' && beat.seat === seat ? 'data-s02-arrival' : ''}`);
      }
      return `<g data-s02-open-hand="${seat}" aria-label="${seat === 2 ? '左边' : '右边'}摊开的手牌">${faceUp}${back}</g>`;
    }
    const x = seat === 2 ? 5 : 95;
    // 从远到近绘制，近处的牌遮住远处的牌。
    return `<g aria-label="${seat === 2 ? '左边' : '右边'}的手牌">${Array.from({ length: player.handCount }, (_, index) => {
      const freshDraw = drawn && index === player.handCount - 1;
      const y = 88 - index * 5.1 - (freshDraw ? 2 : 0);
      return s02StandingTile(x, y, seat, `data-s02-concealed="${seat}"
        ${freshDraw ? 'data-s02-back="' + seat + '"' : ''}
        ${freshDraw && beat?.type === 'draw' && beat.seat === seat ? 'data-s02-arrival' : ''}`);
    }).join('')}</g>`;
  }).join('');
  const rivers = [2, 1, 0].map(seat => {
    const tiles = view.players[seat].river;
    return `<g data-river="${seat}" aria-label="${['你', '右边', '左边'][seat]}打过的牌">${tiles.map((tile, index) => {
      const placement = s02RiverPosition(seat, index);
      const last = index === tiles.length - 1;
      const arrived = last && ['discard', 'light'].includes(beat?.type) && beat.seat === seat;
      const offered = last && fresh?.player === seat;
      return s02FlatTile(tile, placement, 's02-flat' + (offered ? ' s02-fresh' : ''),
        `data-s02-river-tile="${tile}" data-s02-river-row="${placement.row}" ${arrived ? 'data-s02-arrival' : ''}${offered ? ' data-s02-offered' : ''}`);
    }).join('')}</g>`;
  }).join('');
  const melds = view.players.map((player, seat) => `<g data-s02-melds="${seat}" aria-label="${['你', '右边', '左边'][seat]}的副露">${player.melds.map((meld, group) =>
    meldTiles(meld).map((tile, index) => s02FlatTile(tile, s02MeldPosition(seat, group, index), 's02-meld-tile',
      `data-s02-meld-tile="${tile}" data-s02-meld-index="${index}"`)).join('')).join('')}</g>`).join('');
  const hand = [...own, ...(ownExtra ? [ownExtra] : [])].map((tile, index) => {
    const drawn = Boolean(ownExtra) && index === own.length;
    const playable = (!view.players[0].lit || drawn)
      && view.actions?.some(action => action.type === 'discard' && action.tile === tile);
    if (view.players[0].lit && !drawn) return '';
    return s02OwnTile(tile, drawn ? 87.2 : 9.5 + index * 5.75, drawn, selectedIndex === index,
      playable, index, drawn && ['draw', 'hu'].includes(beat?.type) && beat.seat === 0,
      drawn && claimed?.winner === 0);
  }).join('');
  const ownOpen = view.players[0].lit ? `<g data-s02-open-hand="0" aria-label="你摊开的手牌">${own.map((tile, index) =>
    s02FlatTile(tile, s02OpenPosition(0, index, false), 's02-open-tile', 'data-s02-open-tile')).join('')}</g>` : '';
  return `<section class="s02-table" aria-label="从你座位看三人牌桌" data-active-seat="${active}" ${beat ? `data-s02-beat="${beat.type}-${beat.seat}"` : ''}>
    <svg class="s02-scene" viewBox="0 125 360 235" role="group" aria-label="牌墙、对手手牌与三家弃牌">
      ${s02Polygon([[-5, -4, -3], [105, -4, -3], [105, 106, -3], [-5, 106, -3]], 's02-table-edge')}
      ${s02Polygon([[0, 0, 0], [100, 0, 0], [100, 100, 0], [0, 100, 0]], 's02-felt-face')}
      <g aria-label="牌墙还剩 ${view.wallCount} 张">${walls}</g>
      ${sides}${rivers}${melds}${ownOpen}
    </svg>
    <div class="s02-hand" aria-label="你的手牌">${hand}</div>
  </section>`;
}
