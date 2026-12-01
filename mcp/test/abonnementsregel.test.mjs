// Tester regelen for om et abonnement gir tilgang. Kjør: node --test mcp/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vurderAbonnement } from '../src/abonnementsregel.js';

const DAG = 864e5;
const naa = Date.parse('2026-12-15T12:00:00Z');
const kontrakt = (status, sisteOrdre, linje = 'Kløver for Claude') => ({
  status,
  billingPolicy: { interval: 'MONTH', intervalCount: { count: 1 } },
  lines: { nodes: [{ title: linje }] },
  orders: { nodes: sisteOrdre ? [{ processedAt: '2026-09-01T10:00:00Z' }, { processedAt: sisteOrdre }] : [] },
});

test('aktivt abonnement gir tilgang', () => {
  assert.equal(vurderAbonnement([kontrakt('ACTIVE', '2026-12-01T10:00:00Z')], 'Kløver for Claude', naa).aktiv, true);
});

test('oppsagt abonnement gir tilgang ut den betalte perioden', () => {
  const r = vurderAbonnement([kontrakt('CANCELLED', '2026-11-30T10:00:00Z')], 'Kløver for Claude', naa);
  assert.equal(r.aktiv, true);
  assert.equal(r.til, '2026-12-30T10:00:00.000Z');
});

test('oppsagt abonnement stenger når perioden er over', () => {
  const r = vurderAbonnement([kontrakt('CANCELLED', '2026-11-30T10:00:00Z')], 'Kløver for Claude', Date.parse('2026-12-30T10:00:01Z'));
  assert.equal(r.aktiv, false);
});

test('oppsagt uten betalte ordre gir ikke tilgang', () => {
  assert.equal(vurderAbonnement([kontrakt('CANCELLED', null)], 'Kløver for Claude', naa).aktiv, false);
});

test('pause, mislykket betaling og utløpt gir ikke tilgang', () => {
  for (const s of ['PAUSED', 'FAILED', 'EXPIRED', 'STALE']) {
    assert.equal(vurderAbonnement([kontrakt(s, '2026-12-14T10:00:00Z')], 'Kløver for Claude', naa).aktiv, false, s);
  }
});

test('abonnement på et annet produkt gir ikke tilgang', () => {
  assert.equal(vurderAbonnement([kontrakt('ACTIVE', '2026-12-01T10:00:00Z', 'Noe annet')], 'Kløver for Claude', naa).aktiv, false);
});

test('ingen abonnement gir ikke tilgang', () => {
  assert.equal(vurderAbonnement([], 'Kløver for Claude', naa).aktiv, false);
  assert.equal(vurderAbonnement(undefined, 'Kløver for Claude', naa).aktiv, false);
});

test('ett aktivt av flere abonnement er nok', () => {
  const r = vurderAbonnement([kontrakt('CANCELLED', '2026-01-01T10:00:00Z'), kontrakt('ACTIVE', '2026-12-01T10:00:00Z')], 'Kløver for Claude', naa);
  assert.equal(r.aktiv, true);
});

test('årsabonnement varer ett år etter siste betaling', () => {
  const k = { ...kontrakt('CANCELLED', null), orders: { nodes: [{ processedAt: '2026-03-01T10:00:00Z' }] }, billingPolicy: { interval: 'YEAR', intervalCount: { count: 1 } } };
  assert.equal(vurderAbonnement([k], 'Kløver for Claude', naa).aktiv, true);
  assert.equal(vurderAbonnement([k], 'Kløver for Claude', naa + 100 * DAG).aktiv, false);
});

test('siste betaling teller, ikke den første', () => {
  const k = kontrakt('CANCELLED', '2026-12-01T10:00:00Z'); // har også en ordre fra september
  assert.equal(vurderAbonnement([k], 'Kløver for Claude', naa).til, '2027-01-01T10:00:00.000Z');
});

test('produktnavnet Kløver gjelder både gamle («Kløver for Claude») og nye abonnementer', () => {
  assert.equal(vurderAbonnement([kontrakt('ACTIVE', '2026-12-01T10:00:00Z', 'Kløver for Claude')], 'Kløver', naa).aktiv, true);
  assert.equal(vurderAbonnement([kontrakt('ACTIVE', '2026-12-01T10:00:00Z', 'Kløver')], 'Kløver', naa).aktiv, true);
});
