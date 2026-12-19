import test from 'node:test';
import assert from 'node:assert/strict';
import { releases } from '../ui/patchNotes.js';
import { appMetadata } from '../config/appMetadata.js';
test('Latest patch notes follow the app version and retain release dates', () => {
  assert.equal(releases[0][0], appMetadata.version);
  assert.deepEqual(releases.slice(-5).map(row => row[0]), ['3.9.0','3.8.1','3.8.0','3.7.1','3.7.0']);
  for (const [, title, uat, production, changes] of releases) {
    assert.ok(title && uat && production && changes.length);
  }
});
