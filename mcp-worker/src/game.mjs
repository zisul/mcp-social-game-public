export const slug = /^[a-z][a-z0-9-]{2,31}$/;
const guest = /^g-[a-f0-9]{24}$/;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function apply(state, player, command, args, now) {
  const p = Object.hasOwn(state.players,player) ? state.players[player] : null;
  if (command === "status") {
    return {result: p ? {
      player, points:p.points, last_result:p.last_result,
      activity:p.activity ? {...p.activity, ready: now >= p.activity.ready_at} : null,
    } : {player, joined:false}, changed:false};
  }
  const k = player + ":" + args.action_id;
  const intent = JSON.stringify([command, args.player ?? null]);
  const old = state.receipts[k];
  if (old) {
    return {result: old.intent === intent ? old.result : {error:"ACTION_ID_REUSED"}, changed:false};
  }
  const fail = error => ({result:{error}, changed:false});
  if (command==="join" && p) return {result:{player,joined:true},changed:false};
  const receiptKeys=Object.keys(state.receipts);
  if (receiptKeys.length >= 1200) return fail("PLAYTEST_LIMIT");
  if (guest.test(player) && (
    receiptKeys.filter(k=>k.startsWith(player+":")).length>=20 ||
    receiptKeys.filter(k=>guest.test(k.split(":",1)[0])).length>=900
  )) return fail("GUEST_PLAYTEST_WRITE_LIMIT");
  const done = result => {
    state.receipts[k] = {intent, result};
    return {result, changed:true};
  };
  if (command === "join") {
    if (guest.test(player) && Object.keys(state.players).filter(name=>guest.test(name)).length>=64)
      return fail("GUEST_PLAYTEST_FULL");
    state.players[player] = {points:0,activity:null,last_result:null};
    return done({player,joined:true});
  }
  if (!p) return fail("NOT_JOINED");
  if (command === "start") {
    if (p.activity) return fail("ALREADY_STARTED");
    p.activity = {ready_at:now + 60,helper:null,rule:"rest-v1"};
    return done({player,...p.activity});
  }
  if (command === "assist") {
    if (player === args.player) return fail("SELF_ASSIST");
    const a = Object.hasOwn(state.players,args.player) ? state.players[args.player].activity : null;
    if (!a || a.helper) return fail("NOT_ASSISTABLE");
    a.helper = player;
    return done({player:args.player,helped_by:player});
  }
  if (!p.activity) return fail("NO_ACTIVITY");
  if (now < p.activity.ready_at) return fail("NOT_READY");
  const earned = p.activity.helper ? 2 : 1;
  p.points += earned;
  p.last_result = {earned,helper:p.activity.helper};
  p.activity = null;
  return done({player,points:p.points,...p.last_result});
}

export async function run(store, player, command, args, now, wait = pause) {
  for (let i = 0; i < 4; i++) {
    const {state,version} = await store.read();
    if (state.schema !== 1) throw Error("STATE_SCHEMA");
    const {result,changed} = apply(state,player,command,args,now);
    if (!changed) return result;
    if (await store.write(state,version)) return result;
    await wait(50*(i+1));
  }
  return {error:"STATE_BUSY_RETRY_SAME_ACTION_ID"};
}
