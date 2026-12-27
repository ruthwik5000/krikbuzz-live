import test from 'node:test';
import assert from 'node:assert/strict';
import { points, openOver, computePulse, buildInningsHighlights } from './features.js';
import { nextBall } from './scoring.js';

test('points awards 10 exact, 3 adjacent, 0 otherwise', () => {
  assert.equal(points('0-5', 0), 10);
  assert.equal(points('0-5', 5), 10);
  assert.equal(points('0-5', 6), 3);
  assert.equal(points('0-5', 11), 0);
  assert.equal(points('6-10', 8), 10);
  assert.equal(points('6-10', 3), 3);
  assert.equal(points('6-10', 12), 3);
  assert.equal(points('11+', 15), 10);
  assert.equal(points('11+', 10), 3);
  assert.equal(points('11+', 2), 0);
});

test('openOver handles start, next over, innings switch, and cycle reset', () => {
  assert.deepEqual(openOver(null), { cycle: 1, innings: 1, over: 1 });
  assert.deepEqual(openOver({ cycle: 1, innings: 1, over: 3, state: { done: false } }), { cycle: 1, innings: 1, over: 4 });
  assert.deepEqual(openOver({ cycle: 1, innings: 1, over: 20, state: { done: true } }), { cycle: 1, innings: 2, over: 1 });
  assert.deepEqual(openOver({ cycle: 1, innings: 2, over: 18, state: { done: true } }), { cycle: 2, innings: 1, over: 1 });
});

test('innings finishes on 10 wickets and starts innings 2 with target', () => {
  let ball = null;
  for (let i = 0; i < 10; i++) ball = nextBall(ball?.state, () => 0.99);
  assert.equal(ball.state.wickets, 10);
  assert.equal(ball.state.done, true);

  const firstOfSecond = nextBall(ball.state, () => 0.5);
  assert.equal(firstOfSecond.innings, 2);
  assert.equal(firstOfSecond.over, 1);
  assert.equal(firstOfSecond.state.target, ball.state.runs + 1);
  assert.equal(firstOfSecond.state.wickets, 0);
});

test('scoring wraps up innings 1 at 120 legal balls', () => {
  let ball = null;
  for (let i = 0; i < 120; i++) ball = nextBall(ball?.state, () => 0.5);
  assert.equal(ball.state.legal, 120);
  assert.equal(ball.state.done, true);
  assert.equal(ball.over, 20);
});

test('computePulse reflects win probability and what-if swings', () => {
  const chaseState = { innings: 2, runs: 110, wickets: 4, legal: 90, target: 160 };
  const live = computePulse(chaseState, [{ runs: 1, wicket: false }, { runs: 0, wicket: false }]);
  assert.equal(live.batWin + live.bowlWin, 100);
  assert.equal(live.needed, 50);
  assert.equal(live.ballsLeft, 30);

  const afterSix = computePulse(chaseState, [], { runs: 6, balls: 1 });
  assert.ok(afterSix.batWin >= live.batWin, 'A six should not lower batting win probability');

  const afterWicket = computePulse(chaseState, [], { runs: 0, balls: 1, wickets: 1 });
  assert.ok(afterWicket.batWin <= live.batWin, 'A wicket should not raise batting win probability');
  assert.ok(afterWicket.pressure >= live.pressure, 'A wicket should increase match pressure');
});

test('computePulse handles innings 1 projection cleanly', () => {
  const first = computePulse({ innings: 1, runs: 90, wickets: 2, legal: 60, target: null }, []);
  assert.ok(first.projected > 90);
  assert.equal(first.rrr, null);
  assert.ok(first.batWin >= 10 && first.batWin <= 90);
});

test('buildInningsHighlights produces 3 factual highlights without LLM', async () => {
  const deliveries = [
    { batter: 'Arjun', bowler: 'Veer', runs: 4, extra: null, wicket: false },
    { batter: 'Arjun', bowler: 'Veer', runs: 6, extra: null, wicket: false },
    { batter: 'Arjun', bowler: 'Veer', runs: 0, extra: null, wicket: true }
  ];
  const savedKey = process.env.LLM_API_KEY;
  delete process.env.LLM_API_KEY;
  const res = await buildInningsHighlights(deliveries, { innings: 1, runs: 10, wickets: 1, legal: 3, target: null });
  if (savedKey) process.env.LLM_API_KEY = savedKey;
  assert.equal(res.highlights.length, 3);
  assert.match(res.highlights[0], /10\/1/);
  assert.match(res.highlights[1], /Arjun/);
  assert.match(res.highlights[2], /Veer/);
});
