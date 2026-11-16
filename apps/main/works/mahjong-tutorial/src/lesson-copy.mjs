import { tileName } from './tiles.mjs';

export function lessonQuestion(id, view, prompt) {
  if (id === 'S05' && view.step === 1 && !['4p', '6p'].every(tile => view.players[0].hand.includes(tile))) {
    return '摸到三筒，这手还能怎么听？';
  }
  if (id === 'S06' && view.step === 1 && !['1s', '2s'].every(tile => view.players[0].hand.includes(tile))) {
    return '摸到三条，这手还留条子吗？';
  }
  if (id === 'S07' && view.step === 1 && view.players[0].lit) {
    return '亮倒了，这张三筒要打回去。';
  }
  if (id === 'S07' && view.step === 1 && view.trail[0]?.shanten > 0) return '三筒来了，这手能听了吗？';
  if (id === 'S08' && view.step === 1 && !view.players[0].hand.includes('5p')) {
    return '六条来了，这手怎么打？';
  }
  return prompt;
}

export function lessonTip(id, view, tip) {
  const { hand, lit } = view.players[0];
  if (id === 'S05' && view.step === 1 && !['4p', '6p'].every(tile => hand.includes(tile))) {
    return '看看三筒能跟手里哪些牌接起来，再数牌河里已经打过的牌。';
  }
  if (id === 'S06' && view.step === 1 && !['1s', '2s'].every(tile => hand.includes(tile))) {
    return '先看三条还能接成什么，再想做清一色得换掉哪些牌。';
  }
  if (id === 'S07' && view.step === 1 && lit) return '手里摊开的牌都得留着，只有新摸的三筒能打。';
  if (id === 'S07' && view.step === 1 && view.trail[0]?.shanten > 0) return '看看三筒跟哪几张能接上，再找一张打出去。';
  if (id === 'S08' && view.step === 1 && !hand.includes('5p')) return '先对照亮家的听口，再看六条能不能帮自己成听。';
  return tip;
}

export function exposedWaitComment(threats) {
  if (!threats.length) return '';
  const hit = threats.find(threat => threat.hits);
  if (hit) return '这张正是亮家等的牌，打出去会点炮。';
  return '这张不在亮家的听口里。另一家还没亮，得另看。';
}

export function lessonDiscardComment(id, f, source) {
  const { step, trail } = source;
  const heard = f.shanten === 0;
  const waitsFor = tile => f.tiles.some(entry => entry.tile === tile);
  if (id === 'S04') {
    const first = trail.find(item => item.tile === '2p' && ['pong', 'pass'].includes(item.type));
    if (f.tile === 'B' && first?.type === 'pong' && step === 1) return '碰走两个二筒，留下的一三筒只能等二筒。';
    if (f.tile === 'B' && first?.type === 'pass' && step === 2) return '没碰，四筒接进来了。二三四筒能成一组，另留一二筒等三筒。';
    if (step === 4) return heard ? '七条碰出去不能当将了。上面是按剩下的牌重新数的听口。'
      : '七条碰出去不能当将了。这一打还没凑成听。';
  }
  if (id === 'S05') {
    if (step === 0 && f.tile === 'F') return '留四六筒卡五。桌上已经打过一张五筒。';
    if (step === 1 && f.tile === '3p' && heard && waitsFor('5p')) return '留四六筒还是卡五。桌上又打过一张五筒，未见只剩两张。';
    if (step === 1 && f.tile === '6p' && heard && waitsFor('2p') && waitsFor('5p')) return '留三四筒改两面。除了五筒，还能胡二筒。';
  }
  if (id === 'S06') {
    if (f.threats.length) return exposedWaitComment(f.threats);
    if (step === 1 && f.tile === '1p' && f.offSuit.join() === '1s,2s,3s' && f.unseen === 15) return '留住一二三条这组顺子，还是听牌，能胡的牌更多。';
    if (step === 1 && f.tile === '3s' && f.offSuit.join() === '1s,2s' && heard) return '拆了三条，手里还有一二条。想做清一色还得换掉这两张，听口也窄了。';
    if (f.offSuit.length) return `手里还留着 ${f.offSuit.length} 张非筒子。想做清一色，这些都得换掉。`;
    return '手里只剩筒子了，再看有没有听牌。';
  }
  if (id === 'S07') {
    if (f.declared) return '手牌亮给大家看了。往后摸到能胡的牌就胡，否则只能打回新摸的牌。';
    if (source.analysisView.players[0].lit) return '亮倒后只能打回这张，听口没变。';
    if (step === 0 && heard) return '先不亮，照样听。下一摸还可以换听口。';
    if (step === 1 && f.tile === '6p' && heard && waitsFor('2p') && waitsFor('5p')) return '没亮还能换听。留三四筒，比原来多了二筒这个听口。';
  }
  if (id === 'S08') {
    if (step === 0 && f.tile === '4s') return '四条避开了亮家的五筒听口，自己退到一向听。另一家还得另看。';
    return exposedWaitComment(f.threats);
  }
  return '';
}

export function lessonClaimComment(id, f) {
  if (f.passedHu && id !== 'S02') return '这张本来能胡。过了以后，下次摸牌前不能胡别人打的牌。';
  if (id === 'S04') {
    if (f.tile === '2p') return f.response === 'pong' ? '碰走两个二筒，一二三筒就拆开了。现在得先打一张。'
      : '先留着一二二三筒，照常摸牌。看看还能接成什么。';
    if (f.tile === '7s') return f.response === 'pong' ? '七条从对子变成了明刻，不能拿来做将了。接着出一张。'
      : '留着这对七条做将，先按顺序摸牌。';
    return f.response === 'pong' ? '两张手牌进了明刻，接着出一张。' : '这对先留在手里，按顺序往下摸。';
  }
  return '';
}

export function lastLessonDiscard(trail) {
  for (let i = trail.length - 1; i >= 0; i--) {
    const item = trail[i];
    if (item.type === 'discard' || item.type === 'light') return item;
  }
}

export function lessonTakeaways(id, view, fallback) {
  const first = view.trail[0];
  const last = lastLessonDiscard(view.trail);
  if (id === 'S04') {
    const second = view.trail.find(item => item.tile === '7s' && ['pong', 'pass'].includes(item.type));
    return [
      first.type === 'pong' ? '碰了二筒，一二三筒这组被拆开。' : '过了二筒，一二二三筒留在手里，摸进四筒还能重新配。',
      second ? (second.type === 'pong' ? '碰了七条，得另找一对做将。' : '过了七条，手里还能留这对做将。') : fallback[1],
    ];
  }
  if (id === 'S05') {
    if (view.result?.winner === 0 && view.result.tile === '5p') return ['这局胡进五筒，四六筒正好接成四五六筒。', '胡之前桌上见过一张五筒，未见只剩三张。'];
    const passedFive = view.trail.some(item => item.type === 'pass' && item.tile === '5p');
    const second = passedFive ? '你过了五筒。它留在牌河里，下一手数听口得再扣掉这张。' : fallback[1];
    if (last?.shanten !== 0) return ['最后一打还没听，先凑到能听，再比较听口。', second];
    const kinds = last.tiles.map(item => item.tile).join();
    if (kinds === '5p') return [`最后一打只等五筒，${last.unseen} 张未见。`, second];
    if (kinds === '2p,5p') return [`最后一打改成听二筒、五筒，共 ${last.unseen} 张未见。`, second];
    return fallback;
  }
  if (id === 'S06') {
    if (view.result?.type === 'selfHu' && view.result.winner === 0 && view.result.tile === '3s') {
      return ['这局摸三条接成一二三条，直接自摸。', '筒子多时也先看看，留下的条子能不能很快成组。'];
    }
    const count = last?.offSuit.length;
    return [count ? `最后一打还留着 ${count} 张非筒子，做清一色得接着换。`
      : '最后一打只留筒子了，能不能胡还得数牌形。', last?.threats.length
      ? '亮家能胡哪张，和自己打完能不能听，要分开算。' : fallback[1]];
  }
  if (id === 'S07') {
    const light = view.trail.find(item => item.type === 'light');
    const changed = !light && last && last !== first && first.shanten === 0 && last.shanten === 0
      && first.tiles.map(t => t.tile).join() !== last.tiles.map(t => t.tile).join();
    return [light ? `你打${tileName(light.tile)}亮倒，后面只能打回新摸的牌。`
      : changed ? '你没亮，下一摸换了听口。' : '你没亮，手牌留在自己面前，还能按下一摸改打别张。', fallback[1]];
  }
  if (id === 'S08') {
    const hit = view.result?.type === 'discardHu' && view.result.winner === 2 && view.result.from === 0;
    return [hit ? `你打的${tileName(view.result.tile)}正好是亮家等的牌，这一打点了炮。`
      : '这局你打出的牌避开了亮家的听口。', fallback[1]];
  }
  return fallback;
}
