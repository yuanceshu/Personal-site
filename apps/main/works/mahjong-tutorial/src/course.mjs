import { deal, knownTiles, legalActions, playerView, transition } from './engine.mjs';
import { effectiveTiles, routeDistances, winningShapes } from './analysis.mjs';
import { compareDiscards, evaluateDiscard, previewWaits } from './teaching.mjs';

const learner = 0;
const comparisons = new WeakMap();

export function startCourse(script) {
  if (script.rule !== 'KWX-T1') throw new Error('剧本规则版本不符');
  if (![0, 1, 2].includes(script.dealer) || script.hands.length !== 3
      || script.hands.some((hand, seat) => hand.length !== (seat === script.dealer ? 14 : 13))
      || script.steps.length === 0) throw new Error('课程需要完整的庄家与闲家配牌');
  const ordered = [0, 1, 2].flatMap(offset => script.hands[(script.dealer + offset) % 3]);
  const game = deal([...ordered, ...script.wall], script.dealer);
  let session = { game, step: 0, scene: 'choose', feedback: null, events: [], trail: [],
    opponentIndex: 0, route: null, analysisView: null, teachesPong: Boolean(script.teachesPong),
    canDeclare: Boolean(script.steps[0].light) };
  for (const [i, beat] of (script.prelude ?? []).entries()) {
    const isClaimStart = i === script.prelude.length - 1 && Boolean(script.steps[0].claim);
    session = playBeat(session, beat, isClaimStart);
  }
  if (script.steps[0].claim) {
    if (session.scene !== 'claim') throw new Error('课程开局缺少认领机会');
    return { ...session, initialView: playerView(session.game, learner) };
  }
  if (session.game.phase === 'draw') session = drawForLearner(session);
  if (session.game.turn !== learner || session.game.phase !== 'act') throw new Error('课程开局轮次非法');
  return { ...session, initialView: playerView(session.game, learner) };
}

function apply(session, seat, action) {
  return { ...session, game: transition(session.game, seat, action) };
}

function record(session, event) {
  return { ...session, events: [...session.events, event] };
}

function completeWin(session) {
  const { winner, tile } = session.game.result;
  return { ...record(session, { seat: winner, tile, type: winner === null ? 'drawEnd' : 'hu' }),
    scene: 'complete', feedback: null };
}

function settleClaims(session, allowLearner = true, onBeat) {
  let current = session;
  while (current.game.phase === 'claim') {
    const { player, responses } = current.game.pending;
    const unresolved = [0, 1, 2].filter(seat => seat !== player && responses[seat] === null);
    const seat = unresolved.find(seat => seat !== learner) ?? learner;
    const choices = legalActions(current.game, seat);
    const canWin = choices.some(a => a.type === 'hu');
    const canPong = current.teachesPong && choices.some(a => a.type === 'pong');
    if (allowLearner && seat === learner && (canWin || canPong)) return { ...current, scene: 'claim' };
    current = apply(current, seat, { type: canWin && seat !== learner ? 'hu' : 'pass' });
  }
  if (current.game.result?.type === 'discardHu') {
    const { winner: seat, from } = current.game.result;
    onBeat?.({ type: 'hu', seat, from, view: playerView(current.game, learner) });
  }
  return current.game.result ? completeWin(current) : current;
}

function playBeat(session, { seat, discard, light }, allowLearner = true, onBeat) {
  let next = session.game.phase === 'draw' ? apply(session, seat, { type: 'draw' }) : session;
  if (next !== session && onBeat) onBeat({ type: 'draw', seat, view: playerView(next.game, learner) });
  if (seat !== learner && legalActions(next.game, seat).some(a => a.type === 'hu')) {
    return completeWin(apply(next, seat, { type: 'hu' }));
  }
  const type = light ? 'light' : 'discard';
  const fromDraw = next.game.drawn === discard;
  next = apply(next, seat, { type, tile: discard });
  if (onBeat) onBeat({ type, seat, fromDraw, view: playerView(next.game, learner) });
  return settleClaims(record(next, { seat, type, tile: discard }), allowLearner, onBeat);
}

function drawForLearner(session) {
  const next = apply(session, learner, { type: 'draw' });
  return record(next, { seat: learner, type: 'draw', tile: next.game.drawn });
}

export function courseActions(session) {
  const choices = legalActions(session.game, learner);
  if (session.scene === 'choose') return choices.filter(a => ['discard', 'hu'].includes(a.type)
    || (session.canDeclare && a.type === 'light'));
  if (session.scene === 'claim') {
    const types = session.teachesPong ? ['pass', 'hu', 'pong'] : ['pass', 'hu'];
    return choices.filter(a => types.includes(a.type));
  }
  return [];
}

export function chooseAction(session, action) {
  if (!courseActions(session).some(a => a.type === action.type && a.tile === action.tile)) {
    throw new Error('此教学节点没有该选项');
  }
  const next = apply(session, learner, action);
  if (action.type === 'discard' || action.type === 'light') {
    const view = playerView(session.game, learner);
    const allowed = courseActions(session).filter(a => a.type === 'discard').map(a => a.tile);
    if (!comparisons.has(session.game)) comparisons.set(session.game, compareDiscards(view, allowed));
    const feedback = evaluateDiscard(view, action.tile, comparisons.get(session.game));
    feedback.declared = action.type === 'light';
    return { ...next, scene: 'feedback', events: [{ seat: learner, ...action }], route: 'discard',
      analysisView: view, feedback, trail: [...session.trail, { type: action.type, tile: action.tile,
        shanten: feedback.shanten, unseen: feedback.unseen, routes: feedback.routes,
        tiles: feedback.tiles, threats: feedback.threats, offSuit: feedback.offSuit }] };
  }
  if (session.game.phase !== 'claim') return completeWin(next);
  const tile = session.game.pending?.tile;
  const response = { seat: learner, type: action.type, tile };
  const withResponse = record({ ...next, trail: action.type === 'hu' ? session.trail
    : [...session.trail, { type: action.type, tile }] }, response);
  const settled = next.game.result ? completeWin(withResponse) : settleClaims(withResponse);
  if (settled.game.result) return settled;
  const own = settled.game.players[learner];
  const postClaim = routeDistances(own.hand, own.melds);
  const passedHu = !session.game.players[learner].passedHu && own.passedHu;
  const passedWaits = passedHu ? effectiveTiles(own.hand, own.melds, knownTiles(playerView(settled.game, learner))) : null;
  return { ...settled, scene: 'feedback', analysisView: null, route: session.route ?? action.type,
    feedback: { response: action.type, tile, routes: postClaim, passedHu, passedWaits } };
}

export function advanceCourse(script, session, onBeat) {
  if (session.scene !== 'feedback') throw new Error('请先完成当前选择');
  const step = script.steps[session.step];
  let next = settleClaims(session, true, onBeat);
  if (next.scene !== 'feedback') return next;
  const beats = step.opponents ?? [];
  for (let i = next.opponentIndex; i < beats.length; i++) {
    const beat = beats[i];
    next = playBeat(next, beat, true, onBeat);
    if (next.scene === 'claim' && beat.claimStep !== undefined) {
      return { ...next, step: beat.claimStep, opponentIndex: 0, route: null,
        canDeclare: false, feedback: null, analysisView: null };
    }
    next = { ...next, opponentIndex: i + 1 };
    if (next.scene !== 'feedback') return next;
  }
  const route = step.routes?.[session.route] ?? { step: step.end ? null : session.step + 1 };
  if (route.step === null || route.step === script.steps.length) return { ...next, scene: 'complete' };
  if (route.draw !== false) {
    next = drawForLearner(next);
    if (onBeat) onBeat({ type: 'draw', seat: learner, view: playerView(next.game, learner) });
  }
  return {
    ...next, step: route.step, scene: 'choose', opponentIndex: 0, feedback: null,
    route: null, analysisView: null, canDeclare: Boolean(script.steps[route.step].light),
  };
}

export function comparisonDetail(session, tile) {
  const { analysisView, feedback } = session;
  if (!analysisView || !feedback.comparison.some(candidate => candidate.tile === tile)) return null;
  const detail = evaluateDiscard(analysisView, tile, feedback.comparison);
  return { ...detail, nextWaits: previewWaits(analysisView, detail) };
}

export function courseView(session) {
  const view = playerView(session.game, learner);
  const own = view.players[learner];
  return {
    ...view, step: session.step, scene: session.scene, feedback: session.feedback, events: session.events,
    initialView: session.initialView ?? null, trail: session.trail, actions: courseActions(session), routes: routeDistances(own.hand, own.melds),
    shapes: session.game.result?.winner === learner ? winningShapes(own.hand, own.melds) : [],
  };
}
