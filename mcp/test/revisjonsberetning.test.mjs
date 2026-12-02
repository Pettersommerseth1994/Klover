// Sidefinneren for revisjonsberetningen (beretningssider i pdfsider.js), med sidestørrelsene fra ekte kopier av
// årsregnskap for 2024. Brønnøysunds egne sider er 1728 x 2312, de andre vedleggene har hver sin størrelse.
// Kjør: node --test mcp/test/*.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beretningssider } from '../src/pdfsider.js';

// Lager sidene fra bolker: [antall, bredde, høyde]
const sider = (...bolker) => bolker.flatMap(([n, w, h]) => Array.from({ length: n }, () => ({ w, h })));
const BRREG = [1728, 2312];

test('beretningen rett etter Brønnøysunds sider (Kiwi Norge)', () => {
  const r = beretningssider(sider([5, ...BRREG], [3, 1653, 2338], [12, 1653, 2340]));
  assert.deepEqual(r.sider, [6, 7, 8]);
  assert.equal(r.eget_vedlegg, true);
});

test('beretningen til slutt, med en enkelt avvikende side midt i regnskapet (Equinor)', () => {
  const r = beretningssider(sider([10, ...BRREG], [36, 1653, 2944], [1, 1653, 2963], [343, 1653, 2944], [6, 1653, 2339]));
  assert.deepEqual(r.sider, [391, 392, 393, 394, 395, 396]);
  assert.ok(r.andre.includes('47'));
});

test('to like gode kandidater sendes sammen (Active Brands: et brev først, beretningen til slutt)', () => {
  const r = beretningssider(sider([6, ...BRREG], [2, 1653, 2338], [6, 1653, 2340], [13, 1653, 2338], [2, 1653, 2140], [4, 1653, 2340]));
  assert.deepEqual(r.sider, [7, 8, 30, 31, 32, 33]);
});

test('et vedlegg på én side får med sidene rundt (ACD Pharmaceuticals og Action Transport)', () => {
  assert.deepEqual(beretningssider(sider([6, ...BRREG], [11, 1653, 2339], [1, 1653, 2337])).sider, [16, 17, 18]);
  assert.deepEqual(beretningssider(sider([5, ...BRREG], [1, 1653, 2338], [7, 1653, 2339])).sider, [6, 7]);
});

test('uten eget vedlegg: starten og slutten av regnskapet (Kiwi Norge 2015)', () => {
  const r = beretningssider(sider([4, ...BRREG], [13, 1653, 2339]));
  assert.deepEqual(r.sider, [5, 6, 16, 17]);
  assert.equal(r.eget_vedlegg, false);
});

test('bare Brønnøysunds sider (revisjon valgt bort)', () => {
  assert.deepEqual(beretningssider(sider([7, ...BRREG])).sider, []);
});
