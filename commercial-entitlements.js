/**
 * Owner-only commercial plan overrides.
 *
 * Overrides are stored server-side and are never accepted from ordinary user
 * sessions or browser storage. This module does not grant entitlements itself;
 * it supplies a signed-owner-controlled override document for licence checks.
 */
const fs = require('fs')
const path = require('path')
const jwt = require('jsonwebtoken')

const OWNER_EMAIL = 'sainvoicepro@gmail.com'
const PLAN_IDS = new Set(['trial', 'solo', 'shop', 'multi', 'lifetime', 'enterprise'])
const FEATURE_IDS = new Set([
  'unlimited_clients_invoices',
  'remove_vendor_branding',
  'gmail_outlook_sending',
  'branded_customer_domain',
  'professional_invoice_templates',
  'invoice_design_customisation',
  'recurring_auto_billing',
  'third_party_api',
  'password_protected_portal',
  'automatic_invoice_reminders',
  'invoice_pdf_email_attachment',
  'client_invoice_signatures',
  'terms_acceptance',
  'advanced_business_reports',
  'bulk_document_email',
  'multi_company_10',
  'custom_payment_reminders',
])

function validateOverrides(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'overrides object required' }
  }
  const clean = {}
  for (const [plan, features] of Object.entries(value)) {
    if (!PLAN_IDS.has(plan)) return { ok: false, error: 'Unknown plan: ' + plan }
    if (!features || typeof features !== 'object' || Array.isArray(features)) {
      return { ok: false, error: 'Feature overrides for ' + plan + ' must be an object' }
    }
    clean[plan] = {}
    for (const [feature, enabled] of Object.entries(features)) {
      if (!FEATURE_IDS.has(feature)) return { ok: false, error: 'Unknown feature: ' + feature }
      if (typeof enabled !== 'boolean') return { ok: false, error: 'Feature values must be boolean: ' + feature }
      clean[plan][feature] = enabled
    }
  }
  return { ok: true, value: clean }
}

function createCommercialEntitlementsStore(dataDir, now = () => new Date().toISOString()) {
  const file = path.join(dataDir, 'commercial-plan-overrides.json')
  function read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      const validated = validateOverrides(parsed.overrides || {})
      if (validated.ok) return { overrides: validated.value, updated_at: parsed.updated_at || null, updated_by: parsed.updated_by || null, revision: Number(parsed.revision) || 0 }
    } catch {}
    return { overrides: {}, updated_at: null, updated_by: null, revision: 0 }
  }
  function get() { return { ok: true, ...read() } }
  function replace(overrides, actor) {
    const validated = validateOverrides(overrides)
    if (!validated.ok) throw new Error(validated.error)
    const current = read()
    const next = {
      overrides: validated.value,
      updated_at: now(),
      updated_by: String(actor || OWNER_EMAIL).slice(0, 254),
      revision: current.revision + 1,
    }
    fs.mkdirSync(dataDir, { recursive: true })
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(tmp, file)
    return { ok: true, ...next }
  }
  return { get, replace }
}

function mountCommercialEntitlements(app, { JWT_SECRET, DATA_DIR, now }) {
  const store = createCommercialEntitlementsStore(DATA_DIR || path.join(__dirname, 'data'), now)
  function ownerControlOnly(req, res, next) {
    const header = req.headers.authorization || ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!token) return res.status(401).json({ error: 'Owner control session required' })
    try {
      const payload = jwt.verify(token, JWT_SECRET, {
        issuer: 'saip-sync',
        audience: 'saip-owner-control',
      })
      if (payload.owner_control !== true || payload.email !== OWNER_EMAIL) {
        return res.status(403).json({ error: 'Verified product owner access required' })
      }
      req.ownerControl = { email: OWNER_EMAIL }
      res.setHeader('Cache-Control', 'no-store')
      return next()
    } catch {
      return res.status(401).json({ error: 'Invalid or expired owner control session' })
    }
  }

  app.get('/api/admin/commercial-entitlements', ownerControlOnly, (_req, res) => {
    try { return res.json(store.get()) }
    catch (e) { return res.status(500).json({ error: e.message }) }
  })

  app.put('/api/admin/commercial-entitlements', ownerControlOnly, (req, res) => {
    try {
      const result = store.replace(req.body?.overrides, req.ownerControl.email)
      return res.json(result)
    } catch (e) {
      return res.status(400).json({ error: e.message })
    }
  })
  console.log('[admin] owner-only commercial entitlement overrides mounted')
}

module.exports = { FEATURE_IDS, PLAN_IDS, validateOverrides, createCommercialEntitlementsStore, mountCommercialEntitlements }
