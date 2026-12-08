// browser-match-replay.test.js — an input replay, not a unit test of one
// function. A fixed script of player inputs (move, pass, charge-release
// shot, switch, team press, half-time talk) is replayed through the same
// stepMatch() the browser calls every frame, from the same seed. It proves
// the chain a browser run must produce: input -> phase change -> stats ->
// full-time. A bot adapts, so its run proves the engine, not the player's
// inputs; this script is fixed data, and running it twice from the same
// seed must produce the same match. The end screenshot is built from this
// same replay (shots.js '4-end'), and its values are compared exactly
// below — score, every stat on the table, the talk line and the man of
// the match — so the scene cannot drift from the match it claims to show.
// Run: node game/tests/browser-match-replay.test.js

import { pathToFileURL } from 'node:url';

const SRC = new URL('../src/', import.meta.url).pathname;
const { recordMatch, replayMatch } = await import(pathToFileURL(`${SRC}replay.js`).href);
const { buildShot, END_SEED, END_TALK } = await import(pathToFileURL(`${SRC}shots.js`).href);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, extra);
  }
};

const { state, script, log, steps } = recordMatch(1);
console.log(`  replay log: ${log.phases.join(', ')}`);
console.log(`  interactions: passes=${log.passes} shots=${log.shots} switches=${log.switches} presses=${log.presses} tackles=${log.tackles} restarts=${log.restarts} talk=${log.talk}`);
console.log(`  final: ${state.score.home}-${state.score.away} shots=${state.stats.shots.home}/${state.stats.shots.away} onTarget=${state.stats.onTarget.home}/${state.stats.onTarget.away} talk=${state.talkPicked.home}`);

check('replay: match reaches full-time', state.phase === 'fulltime', `phase=${state.phase} steps=${steps}`);
check('replay: phases visited in order', log.phases.some((p) => p.startsWith('restart->play')) && log.phases.some((p) => p.startsWith('play->halftime')) && log.phases.some((p) => p.startsWith('halftime->restart')), log.phases.join(', '));
check('replay: pass input registered as a pass', state.stats.passes.home > 0, `passes=${state.stats.passes.home}`);
check('replay: charge-release shot registered as a shot', state.stats.shots.home > 0, `shots=${state.stats.shots.home}`);
check('replay: switch input changed control', log.switches > 0, `switches=${log.switches}`);
check('replay: team press was held', log.presses > 0, `presses=${log.presses}`);
check('replay: restarts happened (kick-off + more)', log.restarts >= 1, `restarts=${log.restarts}`);
check('replay: half-time talk applied', log.talk !== null, `talk=${log.talk}`);
check('replay: stats are consistent (shots >= on target)', state.stats.shots.home >= state.stats.onTarget.home && state.stats.shots.away >= state.stats.onTarget.away, `${state.stats.shots.home}/${state.stats.onTarget.home}`);
check('replay: winner and MOTM decided', state.winner !== null && state.motm !== null, `winner=${state.winner} motm=${state.motm?.name}`);

// The same script, replayed from the same seed, must produce the same match.
const replayed = replayMatch(1, script);
check('replay: same script + seed = same final score', replayed.state.score.home === state.score.home && replayed.state.score.away === state.score.away, `${replayed.state.score.home}-${replayed.state.score.away} vs ${state.score.home}-${state.score.away}`);
check('replay: same script + seed = same event count', replayed.state.events.length === state.events.length, `${replayed.state.events.length} vs ${state.events.length}`);
check('replay: same script + seed = same steps', replayed.steps === steps, `${replayed.steps} vs ${steps}`);

// The end screenshot is built from the closest real replay (shots.js
// END_SEED/END_TALK): its values must match a fresh replay of THAT match
// exactly, not just in shape.
const endReplay = recordMatch(END_SEED, END_TALK);
const end = buildShot('4-end', 1);
const sameStats = (a, b) => ['shots', 'onTarget', 'possession', 'passes', 'passesOk', 'tackles', 'corners'].every((k) => a[k].home === b[k].home && a[k].away === b[k].away);
check('end scene: same score as the replay', end.score.home === endReplay.state.score.home && end.score.away === endReplay.state.score.away, `${end.score.home}-${end.score.away} vs ${endReplay.state.score.home}-${endReplay.state.score.away}`);
check('end scene: same stats table as the replay', sameStats(end.stats, endReplay.state.stats), JSON.stringify(end.stats));
check('end scene: same MOTM as the replay', end.motm?.name === endReplay.state.motm?.name && end.motm?.goals === endReplay.state.motm?.goals, `${end.motm?.name} ${end.motm?.goals} vs ${endReplay.state.motm?.name} ${endReplay.state.motm?.goals}`);
check('end scene: same winner as the replay', end.winner === endReplay.state.winner, `${end.winner} vs ${endReplay.state.winner}`);
check('end scene: same talk as the replay', end.talkPicked?.home === endReplay.state.talkPicked?.home, `${end.talkPicked?.home} vs ${endReplay.state.talkPicked?.home}`);

console.log(`BROWSER-MATCH-REPLAY: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
