import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const binary = process.env.KWX_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = await mkdtemp(join(tmpdir(), 'kwx-chrome-'));
const chrome = spawn(binary, [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-component-update',
  '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank',
], { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });

let id = 0;
let buffer = '';
const pending = new Map();
const events = [];
chrome.stdio[4].setEncoding('utf8');
chrome.stdio[4].on('data', data => {
  buffer += data;
  for (let end = buffer.indexOf('\0'); end >= 0; end = buffer.indexOf('\0')) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id) {
      const reply = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reply.reject(new Error(message.error.message));
      else reply.resolve(message.result);
    } else events.push(message);
  }
});

function fail(error) {
  for (const reply of pending.values()) reply.reject(error);
  pending.clear();
}
chrome.on('error', fail);
chrome.on('exit', (code, signal) => fail(new Error('Chrome 已退出：' + (signal ?? code))));
let completed = false;
process.on('beforeExit', () => {
  if (!completed) process.exitCode = 1;
});
const timeout = setTimeout(() => {
  fail(new Error('Chrome 验证超时'));
  chrome.kill();
}, 180000);
let sessionId;
function cdp(method, params = {}, target = sessionId) {
  const message = { id: ++id, method, params };
  if (target) message.sessionId = target;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    chrome.stdio[3].write(JSON.stringify(message) + '\0');
  });
}
async function evaluate(expression) {
  const reply = await cdp('Runtime.evaluate', { expression, returnByValue: true });
  assert.ok(!reply.exceptionDetails, JSON.stringify(reply.exceptionDetails));
  return reply.result.value;
}
const page = new URL('../../../public/projects/mahjong-tutorial/index.html', import.meta.url).href;
const directPage = new URL('../../../public/projects/mahjong-tutorial/S02.html', import.meta.url).href;
const command = name => `[data-command="${name}"]`;
const tile = name => `[data-tile="${name}"]`;

async function tap(selector) {
  const coords = await evaluate(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target || target.disabled) throw Error('按钮不可点');
    target.scrollIntoView({block: 'nearest'});
    const {x, y, width, height} = target.getBoundingClientRect();
    return {x: x + width / 2, y: y + height / 2};
  })()`);
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [coords] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function load(url = page) {
  const mark = events.length;
  const response = await cdp('Page.navigate', { url });
  assert.ok(!response.errorText, response.errorText);
  while (!events.slice(mark).some(event => event.method === 'Page.loadEventFired')) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.equal(await evaluate('location.protocol'), 'file:');
  assert.equal(await evaluate('typeof Array.prototype.findLast'), 'undefined');
}
const read = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
const tileCount = () => evaluate("document.querySelectorAll('.hand button, .s02-hand button').length");

try {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true }));
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Array.prototype.findLast;' });
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  async function inViewport(selector) {
    return evaluate(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight;
    })()`);
  }

  async function assertFaceDirection(selector, direction) {
    const faces = await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), tile => {
      const {a, b, c, d, f} = tile.querySelector('g[transform]').transform.baseVal.getItem(0).matrix;
      return { determinant: a * d - b * c, y: f };
    })`);
    assert.ok(faces.length > 1, selector);
    assert.ok(faces.every((face, i) => face.determinant > 0
      && (!i || (face.y - faces[i - 1].y) * direction > 0)), JSON.stringify(faces));
  }

  async function play(name) {
    await tap(tile(name));
    await tap(command('discard'));
  }

  async function waitS02() {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate("!!document.querySelector('.s02-game:not([aria-busy=true])')")) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('S02 牌面动作没有结束');
  }

  async function selectCourse(id) {
    await tap(command('start-' + id));
    await waitS02();
    assert.ok(await inViewport('.lesson-heading'));
    assert.ok(await inViewport('#lesson-question'));
  }

  async function act(name) {
    await tap(command(name));
    if (name === 'menu') assert.equal(await evaluate('document.querySelectorAll(".lesson").length'), 8);
    else await waitS02();
  }

  async function discard(name) {
    const hits = await evaluate(`Array.from(document.querySelectorAll('.s02-hand button'), tile => {
      const r = tile.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === tile;
    })`);
    assert.ok(hits.length && hits.every(Boolean), JSON.stringify(hits));
    await play(name);
    await waitS02();
    for (const selector of ['.metrics', '.short-comment', command('next')]) assert.ok(await inViewport(selector), selector);
    assert.equal(await evaluate('document.documentElement.scrollWidth'), await evaluate('innerWidth'));
  }

  async function expandedLessons() {
    await selectCourse('S04');
    await act('pong');
    assert.match(await read('.short-comment'), /一二三筒就拆开/);
    await act('next');
    await discard('B');
    assert.match(await read('.metrics'), /听 2筒 · 1 张未见/);
    await act('next');
    assert.match(await read('#lesson-question'), /7条.*碰还是过/);
    await act('pong');
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-melds=\"0\"] [data-s02-meld-tile]').length"), 6);
    assert.ok(await evaluate(`(() => {
      const table = document.querySelector('.s02-table').getBoundingClientRect();
      return [...document.querySelectorAll('[data-s02-melds="0"] [data-s02-meld-tile]')].every(tile => {
        const box = tile.getBoundingClientRect();
        return box.left >= table.left && box.right <= table.right && box.top >= table.top && box.bottom <= table.bottom;
      });
    })()`));
    await act('undo');
    assert.equal(await evaluate("document.querySelector('[data-s02-offered]').dataset.s02RiverTile"), '7s');
    await act('pong');
    await act('next');
    await discard('1p');
    await act('next');
    assert.match(await read('.takeaways'), /碰了二筒.*碰了七条/s);
    await act('reset');
    await act('pass');
    await act('next');
    await discard('B');
    assert.match(await read('.metrics'), /听 3筒 · 3 张未见/);
    await act('menu');

    await selectCourse('S05');
    await discard('F');
    assert.match(await read('.metrics'), /听 5筒 · 3 张未见/);
    await act('next');
    await act('hu');
    assert.match(await read('.note h2'), /胡5筒/);
    assert.equal(await evaluate("document.querySelector('[data-river=\"2\"] [data-s02-offered]')"), null);
    assert.equal(await evaluate("document.querySelector('.s02-hand .drawn').getAttribute('aria-label')"), '5筒，胡进');
    await tap('.recap > summary');
    assert.match(await read('.recap'), /4筒、5筒、6筒/);
    await act('undo');
    await act('pass');
    assert.match(await read('.note h2'), /5筒剩 2 张未见/);
    await act('next');
    await discard('6p');
    assert.match(await read('.metrics'), /听 2筒、5筒 · 6 张未见/);
    await tap('.compare > summary');
    await tap('[data-compare="3p"]');
    assert.match(await read('.alternative'), /5筒 2 张/);
    await act('next');
    assert.match(await read('.takeaways'), /改成听二筒、五筒.*6 张未见.*过了五筒/s);
    await act('menu');

    await selectCourse('S06');
    await discard('B');
    await act('next');
    assert.match(await read('#lesson-question'), /胡还是继续打/);
    await discard('1p');
    assert.match(await read('.metrics'), /15 张未见/);
    await tap('.compare > summary');
    await tap('[data-compare="3s"]');
    assert.match(await read('.alternative'), /3条 3 张/);
    await act('next');
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-open-hand=\"2\"] [data-s02-open-tile]').length"), 13);
    await discard('5p');
    assert.match(await read('.short-comment'), /亮家等的牌.*点炮/);
    await act('next');
    assert.match(await read('.note h2'), /上家胡5筒/);
    await act('menu');

    await selectCourse('S07');
    await tap(tile('1s'));
    assert.equal(await evaluate('document.querySelector(\'[data-command="light"]\').disabled'), true);
    await tap(tile('B'));
    await act('light');
    assert.match(await read('.metrics'), /亮倒打白板 · 听 5筒 · 2 张未见/);
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-open-hand=\"0\"] [data-s02-open-tile]').length"), 13);
    await act('next');
    assert.equal(await tileCount(), 1);
    await discard('3p');
    await tap('.compare > summary');
    assert.equal(await evaluate('document.querySelectorAll("[data-compare]").length'), 1);
    await act('next');
    assert.match(await read('.takeaways'), /你打白板亮倒/);
    await act('reset');
    await discard('B');
    await act('next');
    await discard('6p');
    assert.match(await read('.metrics'), /听 2筒、5筒 · 5 张未见/);
    await act('next');
    assert.match(await read('.takeaways'), /没亮.*换了听口/);
    await act('menu');

    await selectCourse('S08');
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-open-hand=\"2\"] [data-s02-open-tile]').length"), 13);
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-concealed=\"1\"]').length"), 13);
    const openHand = '[data-s02-open-hand="2"]';
    await assertFaceDirection(openHand + ' [data-s02-open-tile]', 1);
    assert.ok(await evaluate(`(() => {
      const tiles = [...document.querySelectorAll('[data-s02-open-tile]')];
      const river = [...document.querySelectorAll('[data-river="2"] [data-s02-river-tile]')];
      return tiles.every(tile => river.every(discard => {
        const a = tile.getBoundingClientRect(), b = discard.getBoundingClientRect();
        return a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
      }));
    })()`));
    if (process.env.KWX_S08_SCREENSHOT && await evaluate('innerWidth') === 360) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
      await writeFile(process.env.KWX_S08_SCREENSHOT, Buffer.from(data, 'base64'));
    }
    await discard('5p');
    assert.match(await read('.metrics'), /听 3条、6条 · 6 张未见/);
    assert.match(await read('.short-comment'), /点炮/);
    await act('next');
    assert.equal(await evaluate("document.querySelector('[data-s02-win]').getAttribute('aria-label')"), '5筒');
    assert.equal(await evaluate("document.querySelector('[data-river=\"0\"] [data-s02-river-tile=\"5p\"]')"), null);
    await assertFaceDirection(openHand + ' [role="img"]', 1);
    await act('reset');
    await discard('4s');
    assert.match(await read('.short-comment'), /退到一向听.*另一家/);
    await tap('.why > summary');
    await tap('.why details > summary');
    assert.match(await read('.why details'), /摸4条，打5筒会点亮家。单看牌形，听 3条 2 张 · 6条 4 张/);
    await act('next');
    await discard('5p');
    await act('next');
    assert.match(await read('.takeaways'), /5筒.*点了炮/);
  }

  for (const [width, height] of [[360, 740], [320, 640]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await load();
    console.log('竖屏', width, 'S01');
    await evaluate(`(() => {
      window.s01Beats = [];
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node.dataset?.s02Beat) window.s01Beats.push(node.dataset.s02Beat);
        }
      }).observe(document.querySelector('#app'), { subtree: true, childList: true });
    })()`);
    await tap(command('start-S01'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s01Beats'), []);
    assert.equal(await tileCount(), 14);
    assert.match(await read('.lesson-heading'), /起手先理什么牌.*先看看手里有几组/s);
    assert.equal(await read('#lesson-question'), '你先出牌，打哪张？');
    assert.ok(await inViewport('.lesson-heading'));
    assert.ok(await inViewport('#lesson-question'));
    assert.equal(await evaluate("document.querySelector('.s02-scene > g[aria-label]').getAttribute('aria-label')"), '牌墙还剩 44 张');
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-wall]').length"), 22);
    assert.ok(await evaluate(`(() => {
      const table = document.querySelector('.s02-table').getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-s02-wall]')).every(tile => {
        const rect = tile.getBoundingClientRect();
        return rect.left >= table.left && rect.right <= table.right && rect.top >= table.top && rect.bottom <= table.bottom;
      });
    })()`));
    if (process.env.KWX_S01_SCREENSHOT && width === 360) {
      const rect = await evaluate(`(() => {
        const box = document.querySelector('.s02-game').getBoundingClientRect();
        return { x: Math.max(0, box.left), y: Math.max(0, box.top), width: box.width, height: box.height, scale: 1 };
      })()`);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: rect });
      await writeFile(process.env.KWX_S01_SCREENSHOT, Buffer.from(data, 'base64'));
    }
    assert.equal(await evaluate('document.documentElement.scrollWidth'), width);
    assert.equal(await evaluate("document.querySelector('.s02-hand .drawn')"), null);
    const initialHits = await evaluate(`Array.from(document.querySelectorAll('.s02-hand button'), tile => {
      const rect = tile.getBoundingClientRect();
      const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest('button');
      return { expected: tile.dataset.index, actual: target?.dataset.index };
    })`);
    assert.ok(initialHits.every(hit => hit.expected === hit.actual), JSON.stringify(initialHits));
    await tap(tile('Z'));
    assert.equal(await read(command('discard')), '打出红中');
    await tap(command('discard'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s01Beats'), ['discard-0']);
    assert.equal(await read('.metrics'), '打红中 · 1 向听 · 16 张未见');
    assert.match(await read('.short-comment'), /都差一步听.*比打7条多 2 张/);
    assert.ok(await inViewport('.metrics'));
    assert.ok(await inViewport('.short-comment'));
    assert.ok(await inViewport('[data-command="next"]'));
    assert.equal(await evaluate("document.querySelectorAll('[data-river=\"1\"] [data-s02-river-tile]').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('.note details[open]').length"), 0);
    await tap('.why > summary');
    assert.match(await evaluate("document.querySelector('.why').innerText"), /这些牌能进.*3条 4 张.*留下什么/s);
    await tap('.compare > summary');
    assert.equal(await evaluate("document.querySelectorAll('[data-compare]').length"), 13);
    await tap('[data-compare="7s"]');
    assert.match(await read('.alternative'), /要是打7条.*拆了什么.*7条、7条对子/s);
    await tap(command('next'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s01Beats'), ['discard-0', 'draw-1', 'discard-1', 'draw-2', 'discard-2', 'draw-0']);
    assert.equal(await evaluate("document.querySelector('.s02-scene > g[aria-label]').getAttribute('aria-label')"), '牌墙还剩 41 张');
    assert.equal(await evaluate("document.querySelector('.s02-hand .drawn').getAttribute('aria-label')"), '7条，新摸');
    assert.equal(await read('#lesson-question'), '七条来了，这手你打哪张？');
    await play('B');
    await waitS02();
    assert.equal(await read('.metrics'), '打白板 · 听 3条、6条 · 8 张未见');
    await tap(command('next'));
    await waitS02();
    assert.equal(await read('#lesson-question'), '摸到3条能胡，胡还是继续打？');
    await tap(command('hu'));
    await waitS02();
    assert.equal(await read('.note h2'), '自摸3条！');
    assert.match(await read('.key-choice'), /最后打白板/);
    await tap('.recap > summary');
    assert.match(await evaluate("document.querySelector('.recap').innerText"), /打出红中.*打出白板.*自摸3条.*一对7条做将/s);
    await tap(command('undo'));
    await waitS02();
    assert.equal(await tileCount(), 14);
    await tap(command('reset'));
    await waitS02();
    assert.equal(await tileCount(), 14);
    await play('2p');
    await waitS02();
    assert.match(await read('.short-comment'), /只差 1 步听，这手还差 2 步/);

    await tap(command('menu'));
    await evaluate(`(() => {
      window.s02Beats = [];
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node.dataset?.s02Beat) window.s02Beats.push(node.dataset.s02Beat);
        }
      }).observe(document.querySelector('#app'), { subtree: true, childList: true });
    })()`);
    console.log('竖屏', width, 'S02');
    await tap(command('start-S02'));
    await waitS02();
    assert.equal(await tileCount(), 14);
    assert.equal(await evaluate('document.documentElement.scrollWidth'), width);
    assert.match(await read('.lesson-heading'), /两面也会变窄.*看看桌上打过什么/s);
    assert.equal(await read('#lesson-question'), '留四五筒还是四筒对子？这手打哪张？');
    assert.ok(await inViewport('.lesson-heading'));
    assert.ok(await inViewport('#lesson-question'));
    assert.deepEqual(await evaluate("window.s02Beats"), ['draw-0']);
    const riverTiles = seat => evaluate(`Array.from(document.querySelectorAll('[data-river="${seat}"] [data-s02-river-tile]'), el => el.dataset.s02RiverTile)`);
    assert.deepEqual(await riverTiles(2), ['2s', '6p', '9p', '6p', 'B']);
    assert.deepEqual(await riverTiles(1), ['2s', '3p', '7p', '3p', '1p']);
    assert.deepEqual(await riverTiles(0), ['B', '8p', 'B', '2p', '9p']);
    assert.equal(await evaluate("document.querySelector('.s02-table').dataset.activeSeat"), '0');
    assert.equal(await evaluate("document.querySelectorAll('.s02-table p, .s02-table h2, .s02-table strong').length"), 0);
    const hitTargets = await evaluate(`Array.from(document.querySelectorAll('.s02-hand button'), tile => {
      const box = tile.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('button');
      return { expected: tile.dataset.index, actual: hit?.dataset.index };
    })`);
    assert.ok(hitTargets.every(target => target.expected === target.actual), JSON.stringify(hitTargets));
    if (process.env.KWX_S02_SCREENSHOT && width === 360) {
      const rect = await evaluate(`(() => {
        const box = document.querySelector('.s02-game').getBoundingClientRect();
        return { x: Math.max(0, box.left), y: Math.max(0, box.top), width: box.width, height: box.height, scale: 1 };
      })()`);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: rect });
      await writeFile(process.env.KWX_S02_SCREENSHOT, Buffer.from(data, 'base64'));
    }
    await tap('.s02-hand .drawn');
    await tap(command('discard'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s02Beats'), ['draw-0', 'discard-0']);
    assert.equal(await read('.metrics'), '打4筒 · 听 3筒、6筒 · 4 张未见');
    assert.match(await read('.short-comment'), /跟打5筒一样多/);
    assert.ok(await inViewport('.metrics'));
    assert.ok(await inViewport('.short-comment'));
    assert.ok(await inViewport('[data-command="next"]'));
    await tap('.why > summary');
    assert.match(await evaluate("document.querySelector('.why').innerText"), /3筒 2 张.*6筒 2 张.*未见.*别人手里/s);
    await tap('.compare > summary');
    await tap('[data-compare="5p"]');
    assert.match(await read('.alternative'), /4筒 2 张.*发财 2 张/s);
    await tap(command('next'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s02Beats'), ['draw-0', 'discard-0', 'draw-1', 'discard-1']);
    assert.equal(await evaluate("document.querySelector('[data-river=\"1\"] [data-s02-offered]').getAttribute('aria-label')"), '3筒');
    assert.equal(await read('#lesson-question'), '3筒来了，胡还是过？');
    await tap(command('pass'));
    await waitS02();
    assert.match(await read('.short-comment'), /下次摸牌前，不能胡别人打的牌/);
    assert.deepEqual(await evaluate('window.s02Beats'), ['draw-0', 'discard-0', 'draw-1', 'discard-1']);
    await tap(command('next'));
    await waitS02();
    assert.deepEqual(await evaluate('window.s02Beats'), ['draw-0', 'discard-0', 'draw-1', 'discard-1', 'draw-2', 'discard-2', 'draw-0']);
    assert.deepEqual(await riverTiles(2), ['2s', '6p', '9p', '6p', 'B', '6p']);
    assert.deepEqual(await riverTiles(1), ['2s', '3p', '7p', '3p', '1p', '3p']);
    await assertFaceDirection('[data-river="2"] [data-s02-river-row="0"]', 1);
    await assertFaceDirection('[data-river="1"] [data-s02-river-row="0"]', -1);
    assert.equal(await evaluate("document.querySelector('.s02-hand .drawn').getAttribute('aria-label')"), '4筒，新摸');
    assert.equal(await read('#lesson-question'), '牌又变了，这手怎么打？');
    await play('5p');
    await waitS02();
    assert.equal(await evaluate("document.querySelector('[data-river=\"0\"] [data-s02-river-row=\"1\"]').dataset.s02RiverTile"), '5p');
    assert.equal(await read('.metrics'), '打5筒 · 听 4筒、发财 · 3 张未见');
    assert.match(await read('.short-comment'), /比打4筒多 1 张/);
    await tap(command('next'));
    await waitS02();
    assert.equal(await evaluate("document.querySelectorAll('.takeaways li').length"), 2);
    assert.match(await read('.key-choice'), /最后打5筒.*3 张未见/);
    await tap('.recap > summary');
    assert.match(await evaluate("document.querySelector('.recap').innerText"), /打出4筒.*过3筒.*打出5筒/s);
    await tap('.recap details > summary');
    await tap('.compare > summary');
    await tap('[data-compare="4p"]');
    assert.match(await evaluate("document.querySelector('.alternative').innerText"), /3筒 1 张.*6筒 1 张/s);

    await tap(command('reset'));
    await waitS02();
    await play('4p');
    await waitS02();
    await tap(command('next'));
    await waitS02();
    await tap(command('hu'));
    await waitS02();
    assert.match(await read('.note h2'), /胡3筒/);
    assert.match(await read('.key-choice'), /最后打4筒/);
    assert.doesNotMatch(await read('.takeaways'), /后来|摸回/);
    await tap('.recap > summary');
    await tap('.recap details > summary');
    await tap('.compare > summary');
    await tap('[data-compare="5p"]');
    assert.match(await read('.alternative'), /4筒 2 张.*发财 2 张/s);

    await tap(command('menu'));
    console.log('竖屏', width, 'S03');
    await tap(command('start-S03'));
    await waitS02();
    assert.match(await read('.lesson-heading'), /七对还是碰.*碰红中和过牌/s);
    assert.equal(await read('#lesson-question'), '红中来了，碰还是过？');
    assert.equal(await evaluate("document.querySelector('[data-river=\"2\"] [data-s02-offered]').getAttribute('aria-label')"), '红中');
    assert.equal(await evaluate("document.querySelectorAll('.s02-hand [aria-label=红中]').length"), 2);
    assert.equal(await tileCount(), 0);
    await tap(command('pong'));
    await waitS02();
    assert.match(await read('.short-comment'), /碰了就得打牌，这手做不了七对/);
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-melds=\"0\"] [aria-label=红中]').length"), 3);
    assert.equal(await evaluate("document.querySelectorAll('[data-river=\"2\"] [data-s02-river-tile]').length"), 0);
    assert.equal(await evaluate("document.querySelectorAll('.s02-hand [aria-label=红中]').length"), 0);
    assert.ok((await evaluate('window.s02Beats')).includes('pong-0'));
    if (process.env.KWX_S03_SCREENSHOT && width === 360) {
      const rect = await evaluate(`(() => {
        const box = document.querySelector('.s02-game').getBoundingClientRect();
        return { x: Math.max(0, box.left), y: Math.max(0, box.top), width: box.width, height: box.height, scale: 1 };
      })()`);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip: rect });
      await writeFile(process.env.KWX_S03_SCREENSHOT, Buffer.from(data, 'base64'));
    }
    await tap(command('undo'));
    await waitS02();
    assert.equal(await evaluate("document.querySelectorAll('.s02-hand [aria-label=红中]').length"), 2);
    assert.equal(await evaluate("document.querySelectorAll('[data-river=\"2\"] [data-s02-offered]').length"), 1);
    await tap(command('pong'));
    await waitS02();
    await tap(command('next'));
    await waitS02();
    assert.equal(await tileCount(), 11);
    assert.equal(await read('#lesson-question'), '碰了红中，接着打哪张？');
    await play('F');
    await waitS02();
    assert.match(await read('.metrics'), /听 4条、5条/);
    await tap(command('next'));
    await waitS02();
    await tap(command('hu'));
    await waitS02();
    assert.equal(await read('.note h2'), '自摸5条！');
    assert.match(await read('.takeaways'), /碰了红中.*如果过牌/s);
    await tap(command('reset'));
    await waitS02();
    await tap(command('pass'));
    await waitS02();
    assert.match(await read('.short-comment'), /照常摸牌，七对还能做/);
    assert.equal(await evaluate("document.querySelectorAll('[data-river=\"2\"] [data-s02-river-tile]').length"), 1);
    assert.equal(await evaluate("document.querySelectorAll('[data-s02-melds=\"0\"] [data-s02-meld-tile]').length"), 0);
    await tap('.why > summary');
    assert.match(await evaluate("document.querySelector('.why').innerText"), /七对 听牌/);
    await tap(command('next'));
    await waitS02();
    assert.equal(await tileCount(), 14);
    await play('4s');
    await waitS02();
    await tap(command('next'));
    await waitS02();
    await tap(command('hu'));
    await waitS02();
    assert.equal(await read('.note h2'), '自摸发财，七对！');
    assert.equal(await evaluate("document.querySelectorAll('.takeaways li').length"), 2);
    assert.match(await read('.takeaways'), /过了红中.*如果碰红中/s);
    await act('menu');
    console.log('竖屏', width, 'S04–S08');
    await expandedLessons();
    await load(directPage);
    await waitS02();
    assert.equal(await read('#lesson-question'), '留四五筒还是四筒对子？这手打哪张？');
    await discard('4p');
    assert.match(await read('.metrics'), /听 3筒、6筒 · 4 张未见/);
  }

  await cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false });
  console.log('桌面 1100 S01–S08');
  await load();
  await selectCourse('S01');
  assert.equal(await tileCount(), 14);
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 1100);
  await discard('Z'); await act('next'); await discard('B'); await act('next'); await act('hu');
  await act('menu');
  await selectCourse('S02');
  await discard('4p'); await act('next'); await act('hu');
  await act('menu');
  await selectCourse('S03');
  await act('pong'); await act('next'); await discard('F'); await act('next'); await act('hu');
  await act('menu');
  await expandedLessons();
  console.log('桌面 S02 直达');
  await load(directPage);
  await waitS02();
  assert.equal(await tileCount(), 14);
  assert.match(await read('.lesson-heading'), /两面也会变窄.*看看桌上打过什么/s);
  assert.equal(await read('#lesson-question'), '留四五筒还是四筒对子？这手打哪张？');
  await discard('4p'); await act('next'); await act('pass'); await act('next'); await discard('5p'); await act('next');
  assert.equal(events.some(e => e.method === 'Runtime.exceptionThrown'), false);
  assert.deepEqual(events.filter(e => e.method === 'Network.requestWillBeSent'
    && /^https?:/.test(e.params.request.url)), []);
  console.log('Chrome 断网 file:// 验证通过：禁用 findLast 后，320px、360px 与 1100px 八课回归，S02 直达走到结课，零 HTTP 请求。');
  completed = true;
} finally {
  clearTimeout(timeout);
  if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const stopped = new Promise(resolve => chrome.once('exit', resolve));
    if (!chrome.killed) chrome.kill();
    let cleanupTimeout;
    await Promise.race([stopped, new Promise(resolve => { cleanupTimeout = setTimeout(resolve, 3000); })]);
    clearTimeout(cleanupTimeout);
  }
  await rm(profile, { force: true, recursive: true });
}
