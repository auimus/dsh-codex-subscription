import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import { DshOAuthAccountVault } from '../src/account-vault.js'
import { createCodexAuthService, DshOAuthCredentialStore } from '../src/credential-store.js'
import { CodexLoginCoordinator, createCodexRpcHandler } from '../src/login-coordinator.js'

const jwt = payload => `header.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`
const credential = (workspace, plan, revision = 1, user = 'one-user') => ({
  type: 'oauth',
  access: jwt({ 'https://api.openai.com/auth': { chatgpt_account_id: workspace, chatgpt_user_id: user, chatgpt_plan_type: plan } }),
  refresh: `fake-refresh-${revision}`, expires: 2_000_000_000_000 + revision,
  accountId: workspace, email: 'same@example.test',
})
function fixture() {
  const records = new Map(), refs = new Map()
  const credentials = {
    async readRecord(key) { parseCredentialKey(key); return structuredClone(records.get(key)) },
    async modifyRecord(key, update) { parseCredentialKey(key); const next = await update(structuredClone(records.get(key))); if (next !== undefined) records.set(key, structuredClone(next)); return structuredClone(records.get(key)) },
    async deleteRecord(key) { parseCredentialKey(key); records.delete(key) },
    async resolve(key) { return refs.has(key) ? { value: refs.get(key) } : undefined },
    async set(key, value) { refs.set(key, value) }, async unset(key) { refs.delete(key) },
  }
  let local = credential('personal-private', 'plus'), ids = 0
  const localAuth = {
    async read() { return structuredClone(local) },
    async persistRefresh(previous, next) { if (local?.access === previous.access) local = structuredClone(next); return next },
  }
  const vault = () => new DshOAuthAccountVault(credentials, { key: 'codex-subscription/accounts', legacyRef: 'CODEX_OAUTH', localAuth, createId: () => `id-${++ids}` })
  return { records, credentials, vault, local: () => local, setLocal: next => { local = next } }
}

test('local sign-in is discovered through real credential-key validation and survives restart', async () => {
  const f = fixture(), vault = f.vault()
  const [first] = await vault.list()
  assert.equal(first.planType, 'plus')
  f.setLocal(credential('team-private', 'team'))
  assert.equal((await vault.list()).length, 2)
  assert.equal((await vault.readActive()).accountId, 'personal-private')
  const restarted = f.vault()
  const team = (await restarted.list()).find(account => account.planType === 'team')
  await restarted.select(team.id)
  assert.equal((await restarted.readActive()).accountId, 'team-private')
  f.setLocal(credential('personal-private', 'plus', 2))
  assert.equal((await restarted.readAccount(first.id)).refresh, 'fake-refresh-2')
})

test('identical emails do not collapse different plans or different users', async () => {
  const f = fixture(), vault = f.vault()
  await vault.list()
  f.setLocal(credential('personal-private', 'team'))
  assert.equal((await vault.list()).length, 2)
  f.setLocal(credential('personal-private', 'plus', 1, 'other-user'))
  assert.equal((await vault.list()).length, 3)
})

test('concurrent discovery deduplicates accounts and writes only valid two-part record keys', async () => {
  const f = fixture(), vault = f.vault()
  await Promise.all(Array.from({ length: 12 }, () => vault.list()))
  assert.equal((await vault.list()).length, 1)
  for (const key of f.records.keys()) assert.equal(parseCredentialKey(key), key)
  await vault.deleteAll()
  assert.ok(f.records.has('codex-subscription/accounts-local-codex'))
})

test('removal and logout suppress reimport until the explicit RPC import action', async () => {
  const f = fixture(), vault = f.vault()
  await vault.list(); f.setLocal(credential('team-private', 'team'))
  const team = (await vault.list()).find(account => account.planType === 'team')
  await vault.remove(team.id)
  assert.equal((await f.vault().list()).length, 1)
  const store = new DshOAuthCredentialStore(f.credentials, 'CODEX_OAUTH', [], { vault })
  const auth = createCodexAuthService({ logout: () => store.delete('openai-codex') }, store, { accountVault: vault })
  const rpc = createCodexRpcHandler(new CodexLoginCoordinator(auth))
  const signal = new AbortController().signal
  assert.equal((await rpc('logout', {}, signal)).value.authenticated, false)
  assert.deepEqual(await f.vault().list(), [])
  const response = await rpc('account/import-local', {}, signal)
  assert.equal(response.ok, true)
  assert.equal(response.value.authenticated, true)
  assert.equal(response.value.accounts[0].planType, 'team')
  assert.doesNotMatch(JSON.stringify(response), /fake-refresh|header\.|team-private|one-user/)
})

test('local token rotation is written back while browser-only account refresh stays local to DSH', async () => {
  const f = fixture(), vault = f.vault()
  await vault.list()
  await vault.modifyActive(() => credential('personal-private', 'plus', 2))
  assert.equal(f.local().refresh, 'fake-refresh-2')
  await vault.modifyActive(() => credential('browser-only-private', 'pro', 3))
  assert.equal(f.local().refresh, 'fake-refresh-2')
})
