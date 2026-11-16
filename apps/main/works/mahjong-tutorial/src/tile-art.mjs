// 自绘矢量牌面。圆点与竹节数量直接对应牌值。
const corners = [[10, 12], [26, 12], [10, 36], [26, 36]];
const grid = (xs, ys) => ys.flatMap(y => xs.map(x => [x, y]));
const dots = [
  [], [[18, 24]], [[18, 13], [18, 35]], [[9, 11], [18, 24], [27, 37]], corners,
  [...corners, [18, 24]], grid([10, 26], [10, 24, 38]),
  [[9, 8], [18, 14], [27, 20], ...grid([10, 26], [29, 40])],
  grid([10, 26], [8, 19, 29, 40]), grid([8, 18, 28], [10, 24, 38]),
];
const bamboo = [
  [], [], [[18, 13], [18, 35]], [[18, 9], [9, 32], [27, 32]], corners,
  [...corners, [18, 24]], grid([8, 18, 28], [12, 35]),
  [[18, 8], ...grid([8, 18, 28], [23, 38])],
  grid([7, 15, 22, 29], [13, 34]),
  grid([8, 18, 28], [9, 24, 39]),
];

export function tileArt(tile) {
  const rank = Number(tile[0]);
  let marks;
  if (tile === 'B') {
    marks = '<rect x="7" y="8" width="22" height="32" rx="2" fill="none" stroke="#254d79" stroke-width="2.7"/><rect x="10.5" y="11.5" width="15" height="25" rx="1" fill="none" stroke="#5b84a7" stroke-width="1"/>';
  } else if (tile === 'Z' || tile === 'F') {
    marks = `<text x="18" y="34" text-anchor="middle" font-size="27" font-weight="800" fill="${tile === 'Z' ? '#a22e24' : '#23583e'}">${tile === 'Z' ? '中' : '發'}</text>`;
  } else if (tile === '1s') {
    marks = '<path d="M10 40h17M17 37l3-8m2 9l3-8" fill="none" stroke="#275e43" stroke-width="1.8"/><path d="M8 34c4-9 4-16 11-20 6-4 10 0 10 5-1 6-5 11-12 13l-10 7 3-8z" fill="#236247"/><path d="M14 29c5-3 11-5 12-10-5 0-8 2-12 10z" fill="#71a477"/><circle cx="25" cy="16" r="1" fill="#fffaf0"/><path d="M28 17l5 2-5 2M21 13l3-5 2 6" fill="#ad392b"/>';
  } else if (tile.endsWith('p')) {
    marks = dots[rank].map(([x, y], i) => {
      const radius = rank === 1 ? 10.5 : rank <= 5 ? 5.4 : 4;
      const color = rank === 1 || (rank === 5 && i === 4) || (rank === 7 && i < 3)
        ? '#a42e25' : (i + rank) % 2 ? '#276248' : '#2d5275';
      return `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}"/><circle cx="${x}" cy="${y}" r="${radius * .51}" fill="none" stroke="#fffaf0" stroke-width="${rank === 1 ? 1.8 : 1}"/>`;
    }).join('');
  } else {
    marks = bamboo[rank].map(([x, y], i) => {
      const color = (rank === 3 && i === 0) || (rank === 5 && i === 4) || (rank === 7 && i === 0)
        ? '#a93229' : '#275e43';
      return `<path d="M${x} ${y - 4}v8" stroke="${color}" stroke-width="4" stroke-linecap="round"/><path d="M${x - 2} ${y}h4" stroke="#fffaf0" stroke-width=".8"/>`;
    }).join('');
  }
  return `<svg class="tile-art" viewBox="0 0 36 48" aria-hidden="true" focusable="false">${marks}</svg>`;
}
