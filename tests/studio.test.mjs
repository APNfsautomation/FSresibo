import test from 'node:test';
import assert from 'node:assert/strict';
import { receiptFixture, settle } from './helpers/receiptUiFixture.mjs';
import { readFile } from 'node:fs/promises';

const data = [
  { dbId: 'a', store: 'Alpha', amount: 125, receiptDate: '2026-12-01' },
  { dbId: 'b', store: 'Beta', amount: 50, receiptDate: '2026-12-02' }
];
const setup = async () => {
  const view = { decorateRow() {}, renderSelection(rows, manual) { this.rows = rows; this.manual = manual; } };
  const fixture = await receiptFixture({ loaded: data, studio: view });
  return { ...fixture, view };
};

test('Studio tracks the full manual export, including hidden rows, and allows removal without resetting filters', async () => {
  const { elements, cards, view, ui } = await setup();
  elements.exportModeManual.checked = true;
  await elements.exportModeManual.emit('change');
  for (const store of ['Alpha','Beta']) {
    await cards().find(row => row.part('.compact-store').textContent === store).part('.manual-select').emit('change');
  }
  elements.optimizationStoreFilter.value = 'beta';
  await elements.optimizationStoreFilter.emit('change');
  await settle();
  assert.equal(view.manual, true);
  assert.deepEqual(view.rows.map(row => row.store), ['Alpha','Beta']);
  assert.equal(elements.manualHidden.textContent, '1');
  view.rows[0].remove();
  assert.deepEqual(view.rows.map(row => row.store), ['Beta']);
  assert.equal(elements.optimizationStoreFilter.value, 'beta');
  ui.clearForLogout();
  assert.deepEqual(view.rows, []);
});

test('Studio Best Match uses the calculated snapshot and does not offer manual removal', async () => {
  const { elements, click, view, ui } = await setup();
  elements.target.value = '175';
  await click(elements.calculate);
  assert.equal(view.manual, false);
  assert.equal(view.rows.length, 2);
  assert.equal(view.rows.reduce((sum, row) => sum + Number(row.amount), 0), 175);
  assert.ok(view.rows.every(row => row.remove === null));
  ui.clearForLogout();
  assert.deepEqual(view.rows, []);
});

test('Studio uses shared native disclosures and ships without comparison features', async () => {
  const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
  const [html, script, css] = await Promise.all(['index.html','ui/studio.js','ui/studio.css'].map(read));
  for (const selector of ['.kept-details','.admin','.monthly-more-actions','.quick-bulk','#encodingMoreFilters']) {
    assert.ok(script.includes("'" + selector + "'"));
    assert.ok(html.includes(selector.slice(1) + '"'));
  }
  assert.match(css, /\.studioDisclosure\[open\] \.disclosureAction svg/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(html + script + css, /setupDemo|Sample data|data-view=|demo\.js|studioGuide/);
});
