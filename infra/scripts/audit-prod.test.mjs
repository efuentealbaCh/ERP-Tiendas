// `node --test infra/scripts/audit-prod.test.mjs`: no usa red.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AuditUnavailableError,
  classify,
  parseIgnores,
  parseReport,
} from './audit-prod.mjs';

const TODAY = '2026-12-03';
const entry = {
  id: 'GHSA-aaaa-bbbb-cccc',
  package: 'sharp',
  reason: 'No fixed version yet',
  reviewedBy: 'owner',
  expiresOn: '2026-12-31',
};
const advisory = {
  github_advisory_id: entry.id,
  module_name: 'sharp',
  severity: 'high',
};
const report = (advisories, counts) =>
  JSON.stringify({ advisories, metadata: { vulnerabilities: counts } });

test('an ignore is valid up to and including its expiry day', () => {
  assert.equal(
    parseIgnores([{ ...entry, expiresOn: TODAY }], TODAY).active.length,
    1,
  );
  assert.equal(
    parseIgnores([{ ...entry, expiresOn: '2026-12-02' }], TODAY).expired.length,
    1,
  );
});

test('rejects an ignore without reason, with an impossible day or too far away', () => {
  for (const bad of [
    { reason: ' ' },
    { expiresOn: '2026-02-30' },
    { expiresOn: '2027-12-31' },
  ]) {
    assert.throws(
      () => parseIgnores([{ ...entry, ...bad }], TODAY),
      AuditUnavailableError,
    );
  }
});

test('blocks moderate and unknown severities, not low ones', () => {
  const list = ['low', 'moderate', 'whatever'].map((severity) => ({
    ...advisory,
    severity,
  }));
  const result = classify(list, []);
  assert.equal(result.blocking.length, 2);
  assert.equal(result.tolerated.length, 1);
});

test('an ignore only covers its own advisory and package', () => {
  assert.equal(classify([advisory], [entry]).blocking.length, 0);
  const other = classify([{ ...advisory, module_name: 'other' }], [entry]);
  assert.equal(other.blocking.length, 1);
  assert.deepEqual(other.unused, [entry]);
});

test('anything that is not a complete report counts as not checked', () => {
  for (const output of [
    '',
    'ERR_PNPM_AUDIT_BAD_RESPONSE',
    '{}',
    report({}, { high: 1 }),
  ]) {
    assert.throws(() => parseReport(output), AuditUnavailableError);
  }
  assert.deepEqual(parseReport(report({ 1: advisory }, { high: 1 })), [
    advisory,
  ]);
});
