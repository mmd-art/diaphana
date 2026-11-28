// Run: node --test atlas/app/bodyCase.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bodyCase} from './bodyCase.js';
import {spineFindings} from '../../server/routes/mri_spine.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const manifest = read('../../frontend/public/anatomy/body.manifest.json');
const {parts} = read('../public/models/atlas.json');

test('every lumbar structure of the body pack is an atlas part', () => {
  const c = bodyCase('lumbar-spine', [], manifest, parts);
  assert.deepEqual(c.items.map((x) => parts[x.index].name), [
    'First lumbar vertebra', 'Intervertebral disk of first lumbar vertebra', 'Second lumbar vertebra', 'Intervertebral disk of second lumbar vertebra',
    'Third lumbar vertebra', 'Intervertebral disk of third lumbar vertebra', 'Fourth lumbar vertebra', 'Intervertebral disk of fourth lumbar vertebra',
    'Fifth lumbar vertebra', 'Intervertebral disk of fifth lumbar vertebra', 'Sacrum']);
  assert.ok(c.items.every((x) => x.kind === null));
});

test("Jonas's graded levels light the three lower discs with the report's kinds", () => {
  // The SPIDER patient 4 grades as web/src/stage/sample.ts states them (sample data)
  const ids = new Set(manifest.map((p) => p.id));
  const marks = spineFindings('Disc herniation at L3-L4. Disc bulging at L4-L5 and L5-S1.', ids).map(({id, kind}) => ({id, kind}));
  const c = bodyCase('lumbar-spine', marks, manifest, parts);
  const lit = c.items.filter((x) => x.kind).map((x) => [parts[x.index].name, x.kind]);
  assert.deepEqual(lit, [
    ['Intervertebral disk of third lumbar vertebra', 'damaged'],
    ['Intervertebral disk of fourth lumbar vertebra', 'noted'],
    ['Intervertebral disk of fifth lumbar vertebra', 'noted']]);
  const [lo, hi] = c.box;
  assert.ok(lo[1] < 0.9 && hi[1] > 1.1, 'the box spans L1 to the sacrum');
});

test('an id the body pack does not name lights nothing; knee regions stay with regions.json', () => {
  const c = bodyCase('lumbar-spine', [{id: 'no_such_part', kind: 'damaged'}], manifest, parts);
  assert.equal(c.items.length, 11);
  assert.equal(bodyCase('left-knee', [], manifest, parts), null);
  assert.equal(bodyCase('constructor', [], manifest, parts), null);
});

test('a known body part outside the lumbar spine lights nothing in a lumbar case', () => {
  assert.ok(manifest.some((p) => p.id === 'left_femur'));
  const c = bodyCase('lumbar-spine', [{id: 'left_femur', kind: 'damaged'}, {id: 'twelfth_thoracic_vertebra', kind: 'noted'}], manifest, parts);
  assert.equal(c.items.length, 11);
  assert.ok(c.items.every((x) => x.kind === null));
});

test('a whole-body case marks only the named parts', () => {
  const c = bodyCase('body', [{id: 'sacrum', kind: 'damaged'}, {id: 'left_femur', kind: 'noted'}], manifest, parts);
  assert.deepEqual(c.items.map((x) => [parts[x.index].name, x.kind]), [['Sacrum', 'damaged'], ['Left femur', 'noted']]);
});
