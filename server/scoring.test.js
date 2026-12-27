import test from 'node:test';
import assert from 'node:assert';
import { nextBall } from './scoring.js';
test('a wide adds a run but not a legal ball', () => {
  const b = nextBall(null, () => 0.01);
  assert.equal(b.state.runs, 1);
  assert.equal(b.state.legal, 0);
});
test('a wicket counts and uses a legal ball', () => {
  const b = nextBall(null, () => 0.99);
  assert.equal(b.state.wickets, 1);
  assert.equal(b.state.legal, 1);
});
