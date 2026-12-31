const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  FEATURE_IDS,
  validateOverrides,
  createCommercialEntitlementsStore,
} = require('../commercial-entitlements')

test('commercial feature identifiers match the 17-feature contract', () => {
  assert.equal(FEATURE_IDS.size, 17)
  assert.ok(FEATURE_IDS.has('multi_company_10'))
})

test('validates plan and feature override values strictly', () => {
  const result = validateOverrides({
    shop: { gmail_outlook_sending: true, third_party_api: false },
    enterprise: { multi_company_10: true },
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.value.shop, { gmail_outlook_sending: true, third_party_api: false })
})

test('rejects unknown plans, unknown features and non-boolean values', () => {
  assert.equal(validateOverrides({ unknown: {} }).ok, false)
  assert.equal(validateOverrides({ shop: { unknown_feature: true } }).ok, false)
  assert.equal(validateOverrides({ shop: { third_party_api: 'yes' } }).ok, false)
  assert.equal(validateOverrides([]).ok, false)
})

test('persists complete override snapshots with monotonic revisions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saip-commercial-'))
  try {
    let tick = 0
    const store = createCommercialEntitlementsStore(dir, () => '2026-12-31T00:00:0' + (++tick) + 'Z')
    assert.deepEqual(store.get().overrides, {})
    const first = store.replace({ shop: { gmail_outlook_sending: true } }, 'sainvoicepro@gmail.com')
    assert.equal(first.revision, 1)
    assert.equal(first.overrides.shop.gmail_outlook_sending, true)
    const second = store.replace({ enterprise: { multi_company_10: true } }, 'sainvoicepro@gmail.com')
    assert.equal(second.revision, 2)
    assert.equal(second.overrides.shop, undefined)
    const reloaded = createCommercialEntitlementsStore(dir)
    assert.equal(reloaded.get().revision, 2)
    assert.equal(reloaded.get().overrides.enterprise.multi_company_10, true)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('invalid replacement does not overwrite the last valid snapshot', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saip-commercial-'))
  try {
    const store = createCommercialEntitlementsStore(dir)
    store.replace({ shop: { gmail_outlook_sending: true } }, 'sainvoicepro@gmail.com')
    assert.throws(() => store.replace({ shop: { gmail_outlook_sending: 'true' } }, 'sainvoicepro@gmail.com'))
    assert.equal(store.get().overrides.shop.gmail_outlook_sending, true)
    assert.equal(store.get().revision, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
