import { exposedWaitComment, lastLessonDiscard, lessonClaimComment, lessonDiscardComment, lessonQuestion, lessonTakeaways, lessonTip } from './lesson-copy.mjs';

const app = document.querySelector('#app');
const names = ['你', '下家', '上家'];
const actionNames = { draw: '摸到', discard: '打出', light: '亮倒打出', hu: '胡', pass: '过', pong: '碰' };
let script = null;
let session = null;
let history = [];
let selected = null;
let alternative = null;
let s02Busy = false;
let s02Review = null;

function control(label, command, primary = false, disabled = false) {
  return `<button class="control ${primary ? 'primary' : ''}" data-command="${command}" ${disabled ? 'disabled' : ''}>${label}</button>`;
}

const distanceLabel = n => n === null ? '做不了了' : n < 0 ? '已成胡' : n === 0 ? '听牌' : n + ' 向听';
const tileStats = list => list.map(({ tile, unseen }) => tileName(tile) + ' ' + unseen + ' 张').join(' · ');
const tileNames = list => list.map(({ tile }) => tileName(tile)).join('、');

function routeMarkup(routes) {
  return `<p class="routes">普通胡 ${distanceLabel(routes.standard)} <span>·</span> 七对 ${distanceLabel(routes.sevenPairs)}</p>`;
}

function structureMarkup({ changes }) {
  const show = patterns => patterns.map(p => p.tiles.map(tileName).join('、') + p.kind).join(' / ');
  const lost = changes.lost.slice(0, 3);
  const kept = changes.kept.slice(0, 4);
  return `<p><strong>拆了什么</strong> ${lost.length ? show(lost) : '原来的组、对子和搭子都还在'}</p>
    <p><strong>留下什么</strong> ${kept.length ? show(kept) : '主要是单张，等摸牌再凑'}</p>
    <p class="muted">有的搭法用的是同一张牌，得挑一种用。</p>`;
}

function waitsMarkup(stats) {
  const label = stats.shanten === 0 ? '等这些牌' : '这些牌能进';
  return `<p><strong>${label}</strong> ${stats.tiles.length ? tileStats(stats.tiles) + '（未见）' : '眼下没有'}</p>`;
}

function qualityMarkup(detail) {
  if (!detail?.nextWaits.length) return '';
  return `<details><summary>下一摸能听什么？</summary><ul>${detail.nextWaits.map(item =>
    `<li>摸${tileName(item.draw)}，打${tileName(item.discard)}${item.hitsExposedWait ? '<strong>会点亮家</strong>。单看牌形，' : '，'}听 ${tileStats(item.tiles)}（未见）${item.unseen ? '' : '，能胡的牌都见完了'}</li>`).join('')}</ul>
    <p class="muted">按现在见到的牌算。有人再打牌，就得重数。${detail.threats.length ? '没亮的那家等什么还不知道。' : ''}</p></details>`;
}

function alternativeMarkup(f, source = session) {
  const alt = alternative ? comparisonDetail(source, alternative) : null;
  return `<details class="compare" data-compare-source="${source === s02Review && source !== session ? 'review' : 'current'}" ${alt ? 'open' : ''}><summary>换一张比比</summary>
    <p class="muted">还是刚才那手牌，换一张打打看。</p>
    <div class="compare-list" role="group" aria-label="选择对照弃牌">
      ${f.comparison.map(entry => `<button class="control comparison-choice" data-compare="${entry.tile}" aria-pressed="${entry.tile === alternative}">
        打${tileName(entry.tile)}${entry.tile === f.tile ? '（刚才打的）' : ''}<small>${distanceLabel(entry.shanten)} · ${entry.liveKinds} 种 / ${entry.unseen} 张未见${entry.threats.some(threat => threat.hits) ? ' · 亮家等这张' : ''}</small>
      </button>`).join('')}
    </div>
    ${alt ? `<div class="alternative"><h3>要是打${tileName(alt.tile)}</h3>
      ${alt.threats.length ? `<p>${exposedWaitComment(alt.threats)}</p>` : ''}
      ${waitsMarkup(alt)}${structureMarkup(alt)}${qualityMarkup(alt)}</div>` : ''}
    </details>`;
}

function discardComment(f, source) {
  const peer = f.strongestPeer;
  if (f.shanten > f.best) {
    const better = f.comparison[0];
    return better.shanten === 0
      ? `打${tileName(better.tile)}就能听，这一打还没听。`
      : `打${tileName(better.tile)}只差 ${better.shanten} 步听，这手还差 ${f.shanten} 步。`;
  }
  if (peer) {
    const delta = f.unseen - peer.unseen;
    const name = tileName(peer.tile);
    if (delta) {
      const same = f.shanten === 0 ? '都能听' : f.shanten === 1 ? '都差一步听' : '都差 ' + f.shanten + ' 步听';
      return `${same}，按未见牌算，比打${name}${delta > 0 ? '多' : '少'} ${Math.abs(delta)} 张。`;
    }
    if (f.shanten === 0 && tileNames(f.tiles) !== tileNames(peer.tiles)) {
      return `跟打${name}一样多，但那一手等${tileNames(peer.tiles)}。`;
    }
    const peerLost = shapeChanges(source.analysisView.players[0].hand, peer.tile).lost;
    const lost = f.changes.lost.find(pattern => !peerLost.some(p => p.tiles.join() === pattern.tiles.join()));
    if (lost) {
      const shape = lost.kind === '对子' ? '一对' + tileName(lost.tiles[0]) : lost.tiles.map(tileName).join('、') + '的' + lost.kind;
      return `跟打${name}一样多，但这一打拆了${shape}。`;
    }
    return `跟打${name}一样多，但这一打手里多留一张${name}。`;
  }
  return f.shanten === 0 ? '这张一打就听了。' : '这样打，离听牌最近。';
}

function discardFeedback(f, source = session) {
  const distance = f.shanten === 0
    ? !f.unseen ? '能胡的牌都见完了' : f.tiles.length <= 2 ? '听 ' + tileNames(f.tiles) : '听牌'
    : distanceLabel(f.shanten);
  const comment = lessonDiscardComment(script.id, f, source) || discardComment(f, source);
  return `<p class="metrics">${f.declared ? '亮倒打' : '打'}${tileName(f.tile)} · ${distance} · ${f.unseen} 张未见</p>
    <p class="short-comment">${comment}</p>
    <details class="why"><summary>为什么</summary>
      ${waitsMarkup(f)}${structureMarkup(f)}${script.teachesPong ? routeMarkup(f.routes) : ''}
      ${f.threats.map(({ seat, tiles }) => `<p><strong>${names[seat]}亮倒</strong>，等${tiles.map(tileName).join('、')}。</p>`).join('')}
      ${script.id === 'S06' ? `<p><strong>还留着的异色牌</strong> ${f.offSuit.map(tileName).join('、') || '没有'}</p>` : ''}
      ${script.id === 'S05' && f.shanten === 0 ? '<p>卡五星怎么算分，要看你们这桌的约定。</p>' : ''}
      ${f.declared ? '<p>别人能看见你摊开的牌。亮倒怎么算分，按你们这桌的约定。</p>' : ''}
      ${f.shanten === 1 ? qualityMarkup(comparisonDetail(source, f.tile)) : ''}
      <p class="muted">未见的牌也可能在别人手里。</p>
    </details>${alternativeMarkup(f, source)}`;
}

function summaryMarkup(view, shape) {
  const actual = view.trail.map(item => actionNames[item.type] + tileName(item.tile)
    + (item.type === 'discard' || item.type === 'light' ? `（${distanceLabel(item.shanten)}，${item.unseen} 张未见）` : ''));
  if (view.result?.winner === 0) actual.push((view.result.type === 'selfHu' ? '自摸' : '胡') + tileName(view.result.tile));
  if (view.result?.winner > 0) actual.push(names[view.result.winner] + '胡' + tileName(view.result.tile));
  const lastDiscard = lastLessonDiscard(view.trail);
  const claim = view.trail.find(item => item.type === 'pong' || item.type === 'pass');
  let takeaways = lessonTakeaways(script.id, view, script.takeaways);
  if (script.id === 'S02') {
    takeaways = ['数听口时，桌上打过的牌要扣掉。', '没见过的牌，也可能在别人手里。'];
  } else if (script.id === 'S03' && claim) {
    takeaways = claim.type === 'pong'
      ? ['碰了红中，要先打一张，七对就做不成了。', '如果过牌，还可以先留着对子，考虑七对。']
      : ['过了红中，先留住了七对的机会。', '如果碰红中，就要改走普通胡。'];
  }
  const lastChoice = lastDiscard
    ? `<p class="key-choice">你这局最后${lastDiscard.type === 'light' ? '亮倒' : ''}打${tileName(lastDiscard.tile)}，${distanceLabel(lastDiscard.shanten)}，${lastDiscard.unseen} 张未见。</p>`
    : claim ? `<p class="key-choice">你这局选择了${claim.type === 'pong' ? '碰' : '过'}${tileName(claim.tile)}。</p>` : '';
  const lastFeedback = view.feedback?.comparison ? session : s02Review;
  return `<div class="takeaways"><ul>${takeaways.map(t => `<li>${t}</li>`).join('')}</ul>${lastChoice}</div>
    <details class="recap"><summary>回看这局</summary>
      ${actual.length ? `<p>你这局怎么打｜${actual.join(' → ')}</p>` : ''}
      ${shape ? `<p>${shape}</p>` : ''}
      ${lastFeedback?.feedback?.comparison ? `<details><summary>最后一打</summary>${discardFeedback(lastFeedback.feedback, lastFeedback)}</details>` : ''}
    </details>`;
}

function noteMarkup(view) {
  const f = view.feedback;
  if (view.scene === 'complete') {
    let result = '这局打完了';
    let shape = '';
    if (view.result?.winner === 0) {
      const ordinary = view.shapes.find(s => s.type === 'standard');
      const groups = [...view.players[0].melds.map(meldTiles), ...(ordinary?.melds ?? [])];
      shape = ordinary ? groups.map(group => group.map(tileName).join('、')).join(' / ')
        + `。一对${tileName(ordinary.pair)}做将。` : '手里刚好凑齐七对。';
      result = (view.result.type === 'selfHu' ? '自摸' : '胡') + tileName(view.result.tile)
        + (ordinary ? '！' : '，七对！');
    } else if (view.result) {
      result = view.result.winner === null ? '牌摸完了，这局流局' : names[view.result.winner] + '胡' + tileName(view.result.tile);
    }
    return `<h2>${result}</h2>${summaryMarkup(view, shape)}`;
  }
  if (f?.response) {
    const name = tileName(f.tile);
    const title = f.response === 'pong' ? '碰' + name : script.teachesPong ? '过' + name : '过胡';
    const explanation = lessonClaimComment(script.id, f) || (f.response === 'pong'
      ? '碰了就得打牌，这手做不了七对了。'
      : script.teachesPong ? '照常摸牌，七对还能做。'
        : '先看看桌上还会打什么，你下次摸牌前，不能胡别人打的牌。');
    const remaining = f.passedWaits?.tiles.find(entry => entry.tile === f.tile);
    const result = script.id === 'S05' && remaining ? `${title} · ${name}剩 ${remaining.unseen} 张未见` : title;
    return `<h2>${result}</h2><p class="short-comment">${explanation}</p>
      ${script.teachesPong ? `<details class="why"><summary>为什么</summary>${routeMarkup(f.routes)}</details>` : ''}`;
  }
  return f ? discardFeedback(f) : '';
}

function renderS02() {
  const view = courseView(session);
  const can = type => view.actions.some(action => action.type === type);
  const complete = view.scene === 'complete';
  const paused = view.scene === 'feedback';
  const step = script.steps[view.step];
  const actions = view.scene === 'claim'
    ? (can('pong') ? control('碰' + tileName(view.pending.tile), 'pong', true) : '')
      + (can('hu') ? control('胡', 'hu', !can('pong')) : '') + control('过', 'pass')
    : complete ? control('再打一局', 'reset', true)
      : paused ? control(step.end || view.step === script.steps.length - 1 ? '查看结果' : '继续牌局', 'next', true)
        : control('出牌', 'discard', true, !selected) + (can('hu') ? control('胡', 'hu') : '')
          + (step.light ? control('亮倒并打出', 'light', false, !view.actions.some(a => a.type === 'light' && a.tile === selected?.tile)) : '');
  const review = s02Review && !complete && !paused ? s02Review : null;
  let question = lessonQuestion(script.id, view, step.prompt);
  if (view.scene === 'claim') {
    const offered = tileName(view.pending.tile);
    question = can('hu') && can('pong') ? `${offered}来了，胡、碰还是过？`
      : can('hu') ? `${offered}来了，胡还是过？` : `${offered}来了，碰还是过？`;
  } else if (view.scene === 'choose' && can('hu')) {
    question = view.drawn ? `摸到${tileName(view.drawn)}能胡，胡还是继续打？` : '这手能胡，胡还是继续打？';
  } else if (view.scene === 'choose' && script.id === 'S02' && view.step === 0) {
    question = '留四五筒还是四筒对子？这手打哪张？';
  }
  app.innerHTML = `<div class="s02-game">
    <header class="lesson-heading"><h1>${script.title}</h1><p>${script.objective}</p></header>
    ${['choose', 'claim'].includes(view.scene) ? `<p class="lesson-question" id="lesson-question">${question}</p>` : ''}
    ${s02Table(view, null, selected?.index)}
    <div class="actions s02-actions">${actions}</div>
    ${(complete || paused) ? `<section class="note" aria-live="polite">${noteMarkup(view)}</section>` : ''}
    ${['choose', 'claim'].includes(view.scene) ? `<details class="table-tip"><summary>看提示</summary><p>${lessonTip(script.id, view, step.tip)}</p></details>` : ''}
    ${review && script.id === 'S02' ? `<details class="s02-review"><summary>复盘</summary>${discardFeedback(review.feedback, review)}</details>` : ''}
    <nav class="utility" aria-label="练习操作">${control('上一步', 'undo', false, !history.length)}
      ${complete ? '' : control('重练', 'reset')}${control('选课', 'menu')}</nav>
  </div>`;
}

function s02Lock() {
  s02Busy = true;
  app.querySelector('.s02-game').setAttribute('aria-busy', 'true');
  app.querySelectorAll('button').forEach(button => { button.disabled = true; });
}

async function animateS02(beat, sourceTile = null) {
  const table = app.querySelector('.s02-table');
  let source = sourceTile;
  if (!source) {
    source = beat.type === 'draw' ? [...table.querySelectorAll('[data-s02-wall-piece]')].at(-1)
      : beat.type === 'hu' ? table.querySelector(`[data-river="${beat.from}"] [data-s02-offered]`)
        : table.querySelector(beat.fromDraw ? `[data-s02-back="${beat.seat}"]`
          : `[data-s02-concealed="${beat.seat}"]:nth-child(7)`);
  }
  const origin = source?.getBoundingClientRect();
  table.outerHTML = s02Table(beat.view, beat);
  const target = app.querySelector('[data-s02-arrival]');
  if (target && origin && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const destination = target.getBoundingClientRect();
    const dx = origin.left + origin.width / 2 - destination.left - destination.width / 2;
    const dy = origin.top + origin.height / 2 - destination.top - destination.height / 2;
    await target.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], {
      duration: beat.type === 'draw' ? 310 : 360,
      easing: 'cubic-bezier(.22,.73,.31,1)',
    }).finished;
  }
  await new Promise(resolve => setTimeout(resolve, beat.type === 'discard' ? 200 : 125));
}

async function openS02() {
  renderS02();
  window.scrollTo(0, 0);
  s02Lock();
  try {
    const view = courseView(session);
    if (!view.drawn) return;
    const before = { ...view, actions: [], drawn: null, wallCount: view.wallCount + 1,
      players: view.players.map((player, seat) => seat === 0
        ? { ...player, hand: player.hand.slice(0, -1) } : player) };
    app.querySelector('.s02-table').outerHTML = s02Table(before);
    await animateS02({ type: 'draw', seat: 0, view: { ...view, actions: [] } });
  } finally {
    s02Busy = false;
    renderS02();
  }
}

async function animatePong(before, after) {
  const sourceTable = app.querySelector('.s02-table');
  const tile = before.game.pending.tile;
  const hand = [...sourceTable.querySelectorAll('.s02-hand [aria-label]')]
    .filter(element => element.getAttribute('aria-label') === tileName(tile)).slice(0, 2);
  const offered = sourceTable.querySelector('[data-s02-offered]');
  if (hand.length !== 2 || !offered) throw new Error('碰牌动画缺少来源牌');
  const origins = [offered, ...hand].map(element => element.getBoundingClientRect());
  sourceTable.outerHTML = s02Table(courseView(after), { type: 'pong', seat: 0 });
  const targets = [...app.querySelectorAll('[data-s02-melds="0"] [data-s02-meld-tile]')].slice(-3);
  if (targets.length !== 3) throw new Error('碰牌动画缺少目标牌');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await Promise.all(targets.map((target, index) => {
      const end = target.getBoundingClientRect();
      const origin = origins[index];
      const dx = origin.left + origin.width / 2 - end.left - end.width / 2;
      const dy = origin.top + origin.height / 2 - end.top - end.height / 2;
      return target.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }],
        { duration: 450, easing: 'cubic-bezier(.22,.73,.31,1)' }).finished;
    }));
  }
  await new Promise(resolve => setTimeout(resolve, 200));
}

async function playS02(command) {
  if (command === 'undo') {
    const previous = history.pop();
    session = previous.session;
    s02Review = previous.review;
    selected = alternative = null;
    renderS02();
    return;
  }
  const before = session;
  const review = s02Review;
  const source = selected && app.querySelector(`[data-index="${selected.index}"]`);
  const beats = [];
  let acted;
  let next;
  if (command === 'next') {
    acted = before;
    next = advanceCourse(script, before, beat => beats.push(beat));
  } else {
    const action = ['discard', 'light'].includes(command) ? { type: command, tile: selected.tile } : { type: command };
    acted = chooseAction(before, action);
    next = acted;
  }
  history.push({ session: before, review });
  selected = alternative = null;
  s02Lock();
  try {
    if (command === 'discard' || command === 'light') {
      s02Review = acted;
      await animateS02({ type: command, seat: 0, view: courseView(acted) }, source);
    } else if (command === 'pong' && acted.scene !== 'complete') {
      await animatePong(before, acted);
    } else if (acted.game.result?.type === 'discardHu' && command !== 'next') {
      const { winner: seat, from } = acted.game.result;
      await animateS02({ type: 'hu', seat, from, view: courseView(acted) });
    }
    for (const beat of beats) await animateS02(beat);
  } finally {
    session = next;
    s02Busy = false;
    renderS02();
  }
}

function render() {
  if (!session) {
    app.innerHTML = `<section class="intro"><div class="eyebrow">连续实战 · 三人卡五星</div>
      <h1>选择一节练习</h1><p>实验版 · 本练习基于一套三人卡五星教学规则，不同牌桌玩法可能不同。</p><div class="lesson-list">${SCRIPTS.map(item => `<article class="lesson">
        <h2>${item.id} · ${item.title}</h2><p>${item.objective}</p>
        ${control('开始练习', 'start-' + item.id, true)}</article>`).join('')}</div></section>`;
    return;
  }
  renderS02();
}

app.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled || s02Busy) return;
  const command = button.dataset.command;
  if (button.dataset.compare) {
    alternative = button.dataset.compare;
    const source = button.closest('[data-compare-source="review"]') ? s02Review : session;
    button.closest('.compare').outerHTML = alternativeMarkup(source.feedback, source);
    app.querySelector(`[data-compare="${alternative}"]`).focus({ preventScroll: true });
    return;
  }
  if (button.dataset.tile) {
    const index = Number(button.dataset.index);
    selected = selected?.index === index ? null : { index, tile: button.dataset.tile };
    for (const tile of app.querySelectorAll('button[data-tile]')) {
      const active = selected?.index === Number(tile.dataset.index);
      tile.classList.toggle('selected', active);
      tile.setAttribute('aria-pressed', String(active));
    }
    const confirm = app.querySelector('[data-command="discard"]');
    confirm.disabled = !selected;
    confirm.textContent = selected ? '打出' + tileName(selected.tile) : '出牌';
    const light = app.querySelector('[data-command="light"]');
    if (light) light.disabled = !courseActions(session).some(a => a.type === 'light' && a.tile === selected?.tile);
    return;
  }
  if (command === 'menu' || command.startsWith('start-') || command === 'reset') {
    if (command !== 'reset') script = SCRIPTS.find(item => command === 'start-' + item.id) ?? null;
    session = script ? startCourse(script) : null;
    history = [];
    s02Review = null;
    if (script) {
      selected = alternative = null;
      void openS02();
      return;
    }
  } else if (script) {
    void playS02(command);
    return;
  } else if (command === 'undo') {
    session = history.pop();
  } else {
    const next = command === 'next' ? advanceCourse(script, session) : chooseAction(session,
      command === 'discard' ? { type: 'discard', tile: selected.tile } : { type: command });
    history.push(session);
    session = next;
  }
  selected = null;
  alternative = null;
  render();
  const target = app.querySelector('#step-title, .note h2, .note > .metrics') ?? app.querySelector('h1');
  if (target) {
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    (target.closest('.note') ?? target).scrollIntoView({ block: 'nearest' });
  }
});
const directCourse = document.body.dataset.initialCourse;
if (directCourse === 'S02') {
  script = SCRIPTS.find(item => item.id === directCourse);
  session = startCourse(script);
  void openS02();
} else render();
