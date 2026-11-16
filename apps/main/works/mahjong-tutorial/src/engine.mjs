import { TILES, countTiles, meldTiles } from './tiles.mjs';
import { isWin, waits } from './analysis.mjs';

const seats = [0, 1, 2];
const nextSeat = player => (player + 1) % 3;
const copies = (hand, tile) => hand.filter(t => t === tile).length;
const remove = (hand, tile) => hand.splice(hand.indexOf(tile), 1);
const meldKinds = ['pong', 'openKong', 'closedKong', 'addedKong'];

export function validateState(state) {
  const { players, wall, turn, phase, drawn, pending, result } = state;
  if (state.rule !== 'KWX-T1' || !seats.includes(turn) || !seats.includes(state.dealer)
      || players.length !== 3 || !['draw', 'act', 'afterPong', 'replacement', 'claim', 'ended'].includes(phase)) {
    throw new Error('牌局阶段非法');
  }
  const extraTile = ['act', 'afterPong'].includes(phase) || pending?.kind === 'robKong';
  for (const [seat, player] of players.entries()) {
    const extra = (seat === turn && extraTile) || (phase === 'ended' && result?.winner === seat);
    if (player.melds.length > 4 || player.hand.length + 3 * player.melds.length !== 13 + Number(extra)
        || player.melds.some(meld => !meldKinds.includes(meld.kind))
        || typeof player.lit !== 'boolean' || typeof player.passedHu !== 'boolean') {
      throw new Error('暗手张数或副露非法');
    }
  }
  if (countTiles([...wall, ...players.flatMap(p => [...p.hand, ...p.river, ...p.melds.flatMap(meldTiles)])])
    .some(n => n !== 4)) throw new Error('84 张牌守恒失败');
  if ((phase === 'claim') !== Boolean(pending) || (phase === 'ended') !== Boolean(result)
      || (drawn !== null && (phase !== 'act' || !players[turn].hand.includes(drawn)))
      || (phase === 'act' && players[turn].lit && drawn === null)
      || (['draw', 'replacement'].includes(phase) && !wall.length)) throw new Error('待处理状态非法');
  if (pending) {
    const source = players[turn];
    if (pending.player !== turn || !TILES.includes(pending.tile)
        || !['discard', 'robKong'].includes(pending.kind)
        || (pending.kind === 'discard' && source.river.at(-1) !== pending.tile)
        || (pending.kind === 'robKong' && (!source.hand.includes(pending.tile)
          || !source.melds.some(m => m.kind === 'pong' && m.tile === pending.tile)))
        || pending.responses.length !== 3 || pending.responses[turn] !== null
        || pending.responses.some(reply => ![null, 'pass', 'hu', 'pong', 'openKong'].includes(reply))) {
      throw new Error('待认领牌非法');
    }
  }
  if (result) {
    if (result.type === 'draw') {
      if (wall.length || result.winner !== null) throw new Error('流局状态非法');
    } else {
      const winner = players[result.winner];
      if (!['selfHu', 'discardHu', 'robKongHu'].includes(result.type) || !winner
          || !winner.hand.includes(result.tile) || !isWin(winner.hand, winner.melds)) {
        throw new Error('胡牌结果非法');
      }
    }
  }
  return state;
}

// 牌序含全部实体牌。庄家先拿14张，随后两家各13张，余下按序入墙。
export function deal(deck, dealer = 0) {
  if (!seats.includes(dealer) || countTiles(deck).some(n => n !== 4)) throw new Error('发牌需要完整84张');
  const wall = deck.slice();
  const players = [];
  for (let offset = 0; offset < 3; offset++) {
    players[(dealer + offset) % 3] = {
      hand: wall.splice(0, offset === 0 ? 14 : 13), river: [], melds: [], lit: false, passedHu: false,
    };
  }
  return validateState({ rule: 'KWX-T1', players, wall, dealer, turn: dealer,
    phase: 'act', drawn: null, pending: null, result: null });
}

export function legalActions(state, player) {
  const { phase, turn, wall, drawn, pending } = state;
  const own = state.players[player];
  if (!own || phase === 'ended') return [];
  if (phase === 'claim') {
    if (player === turn || pending.responses[player] !== null) return [];
    const { tile, kind } = pending;
    const actions = [{ type: 'pass' }];
    if (!own.passedHu && isWin([...own.hand, tile], own.melds)) actions.push({ type: 'hu' });
    if (kind === 'discard' && !own.lit && own.melds.length < 4) {
      const held = copies(own.hand, tile);
      if (held >= 2) actions.push({ type: 'pong' });
      if (held === 3 && wall.length) actions.push({ type: 'openKong' });
    }
    return actions;
  }
  if (turn !== player) return [];
  if (phase === 'draw' || phase === 'replacement') return [{ type: 'draw' }];
  const unique = [...new Set(own.hand)];
  const actions = (own.lit ? [drawn] : unique).map(tile => ({ type: 'discard', tile }));
  if (phase === 'afterPong') return actions;
  if (isWin(own.hand, own.melds)) actions.push({ type: 'hu' });
  if (own.lit) return actions;
  for (const tile of unique) {
    if (waits(without(own.hand, tile), own.melds).length) actions.push({ type: 'light', tile });
    if (wall.length && copies(own.hand, tile) === 4) actions.push({ type: 'closedKong', tile });
    if (wall.length && own.melds.some(m => m.kind === 'pong' && m.tile === tile)) {
      actions.push({ type: 'addedKong', tile });
    }
  }
  return actions;
}

function without(hand, tile) {
  const rest = hand.slice();
  remove(rest, tile);
  return rest;
}

function claimWindow(state, kind, tile) {
  state.phase = 'claim';
  state.drawn = null;
  state.pending = { kind, tile, player: state.turn, responses: [null, null, null] };
}

function finish(state, type, winner, tile, from) {
  state.phase = 'ended';
  state.drawn = null;
  state.pending = null;
  state.result = { type, winner, tile, from };
}

function resolve(state) {
  const { kind, player, tile, responses } = state.pending;
  const order = [nextSeat(player), (player + 2) % 3];
  if (order.some(seat => responses[seat] === null)) return;
  const source = state.players[player];
  state.pending = null;
  const winner = order.find(seat => responses[seat] === 'hu');
  if (winner !== undefined) {
    if (kind === 'discard') source.river.pop();
    else remove(source.hand, tile);
    state.players[winner].hand.push(tile);
    finish(state, kind === 'discard' ? 'discardHu' : 'robKongHu', winner, tile, player);
    return;
  }
  if (kind === 'robKong') {
    remove(source.hand, tile);
    source.melds.find(m => m.kind === 'pong' && m.tile === tile).kind = 'addedKong';
    state.phase = 'replacement';
    return;
  }
  const taker = order.find(seat => ['pong', 'openKong'].includes(responses[seat]));
  if (taker === undefined) {
    state.turn = nextSeat(player);
    if (state.wall.length) state.phase = 'draw';
    else finish(state, 'draw', null, null, null);
    return;
  }
  const claim = responses[taker];
  const recipient = state.players[taker];
  source.river.pop();
  const count = claim === 'pong' ? 2 : 3;
  for (let i = 0; i < count; i++) remove(recipient.hand, tile);
  recipient.melds.push({ kind: claim, tile, from: player });
  state.turn = taker;
  state.phase = claim === 'pong' ? 'afterPong' : 'replacement';
}

export function transition(state, player, action) {
  const choices = legalActions(state, player);
  if (!choices.some(choice => choice.type === action.type && choice.tile === action.tile)) {
    throw new Error('当前不能执行此动作');
  }
  const next = JSON.parse(JSON.stringify(state));
  const own = next.players[player];
  const { type, tile } = action;
  if (state.phase === 'claim') {
    if (type !== 'hu' && choices.some(choice => choice.type === 'hu')) own.passedHu = true;
    next.pending.responses[player] = type;
    resolve(next);
  } else if (type === 'draw') {
    const drawn = state.phase === 'replacement' ? next.wall.pop() : next.wall.shift();
    own.hand.push(drawn);
    own.passedHu = false;
    next.drawn = drawn;
    next.phase = 'act';
  } else if (type === 'discard' || type === 'light') {
    remove(own.hand, tile);
    own.river.push(tile);
    if (type === 'light') own.lit = true;
    claimWindow(next, 'discard', tile);
  } else if (type === 'closedKong') {
    for (let i = 0; i < 4; i++) remove(own.hand, tile);
    own.melds.push({ kind: type, tile, from: null });
    next.phase = 'replacement';
    next.drawn = null;
  } else if (type === 'addedKong') {
    claimWindow(next, 'robKong', tile);
  } else {
    finish(next, 'selfHu', player, state.drawn, null);
    // 起手即胡时没有单独的摸牌。
    next.result.tile = state.drawn ?? own.hand.at(-1);
  }
  return validateState(next);
}

export function playerView(state, seat) {
  const { turn, phase, drawn, pending } = state;
  return {
    dealer: state.dealer, turn, phase, wallCount: state.wall.length,
    drawn: seat === turn ? drawn : null, result: state.result ? { ...state.result } : null,
    pending: pending ? { kind: pending.kind, tile: pending.tile, player: pending.player } : null,
    players: state.players.map((player, index) => {
      let hand = null;
      if (index === seat || player.lit || index === state.result?.winner) hand = player.hand.slice();
      if (hand && index !== seat && index === turn && phase === 'act' && drawn !== null) remove(hand, drawn);
      if (hand && index !== seat && pending?.kind === 'robKong' && pending.player === index) remove(hand, pending.tile);
      return {
        hand, handCount: player.hand.length, lit: player.lit, river: player.river.slice(),
        melds: player.melds.map(m => index !== seat && m.kind === 'closedKong' ? { kind: m.kind } : { ...m }),
      };
    }),
  };
}

export function knownTiles(view) {
  const tiles = view.players.flatMap(p => [
    ...(p.hand ?? []), ...p.river, ...p.melds.filter(m => m.tile).flatMap(meldTiles),
  ]);
  if (view.pending?.kind === 'robKong' && view.players[view.pending.player].hand === null) {
    tiles.push(view.pending.tile);
  }
  return tiles;
}
