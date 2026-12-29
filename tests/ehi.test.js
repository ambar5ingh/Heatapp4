import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { ehi } from '../docs/js/ehi.js';

// Reference values were produced with the authors' package: heatindex 0.0.2 on PyPI.
const ref = JSON.parse(readFileSync(new URL('./ehi-reference.json', import.meta.url)));
test('EHI port matches the published Lu & Romps package', () => {
  for (const [t, rh, want] of ref) assert.ok(Math.abs(ehi(t, rh) - want) < 1e-3, `T=${t} RH=${rh}: ${ehi(t, rh)} vs ${want}`);
});
test('invalid input gives NaN, never zero', () => {
  assert.ok(Number.isNaN(ehi(30, 101))); assert.ok(Number.isNaN(ehi(NaN, 50)));
});
