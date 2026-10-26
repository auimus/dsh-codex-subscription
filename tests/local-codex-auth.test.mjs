import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalCodexAuthSource, localCodexCredential } from '../src/local-codex-auth.js'

const jwt = payload => `header.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`
const auth = (workspace, revision = 1) => ({
  auth_mode: 'chatgpt',
  custom: { keep: true },
  tokens: {
    access_token: jwt({ exp: 2_000_000_000 + revision, 'https://api.openai.com/auth': { chatgpt_account_id: workspace, chatgpt_user_id: 'test-user', chatgpt_plan_type: 'plus' } }),
    refresh_token: `fake-refresh-${revision}`,
    id_token: jwt({ email: 'test@example.test' }),
    account_id: workspace,
    retained_token_field: 'keep',
  },
})

test('local Codex import rejects API keys, incomplete tokens and mismatched workspaces', () => {
  assert.equal(localCodexCredential({ auth_mode: 'apikey', OPENAI_API_KEY: 'fake-key' }), undefined)
  assert.equal(localCodexCredential({ OPENAI_API_KEY: 'fake-key', tokens: auth('one').tokens }), undefined)
  assert.equal(localCodexCredential({ tokens: { access_token: 'broken' } }), undefined)
  const mismatch = auth('one'); mismatch.tokens.account_id = 'two'
  assert.equal(localCodexCredential(mismatch), undefined)
  assert.equal(localCodexCredential(auth('one')).accountId, 'one')
})

test('an expired access token remains importable so its refresh token can renew it', () => {
  const value = auth('one')
  value.tokens.access_token = jwt({ exp: 1, 'https://api.openai.com/auth': { chatgpt_account_id: 'one' } })
  assert.equal(localCodexCredential(value).expires, 1000)
})

test('the source re-reads CODEX_HOME and auth.json instead of caching a login', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-local-auth-'))
  const env = { CODEX_HOME: join(home, 'first') }
  const source = createLocalCodexAuthSource({ env, home })
  assert.equal(await source.read(), undefined)
  await mkdir(env.CODEX_HOME)
  await writeFile(join(env.CODEX_HOME, 'auth.json'), '\uFEFF' + JSON.stringify(auth('one')))
  assert.equal((await source.read()).accountId, 'one')
  env.CODEX_HOME = join(home, 'second')
  await mkdir(env.CODEX_HOME)
  await writeFile(join(env.CODEX_HOME, 'auth.json'), JSON.stringify(auth('two')))
  assert.equal((await source.read()).accountId, 'two')
  await writeFile(join(env.CODEX_HOME, 'auth.json'), '{malformed')
  assert.equal(await source.read(), undefined)
})

test('refresh preserves Codex fields and does not overwrite a newer rotation or workspace switch', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dsh-local-refresh-'))
  const filename = join(home, 'auth.json')
  const source = createLocalCodexAuthSource({ env: { CODEX_HOME: home }, home })
  await writeFile(filename, JSON.stringify(auth('one')))
  const previous = await source.read()
  const next = localCodexCredential(auth('one', 2))
  assert.deepEqual(await source.persistRefresh(previous, next), next)
  let saved = JSON.parse(await readFile(filename, 'utf8'))
  assert.equal(saved.tokens.refresh_token, 'fake-refresh-2')
  assert.equal(saved.tokens.retained_token_field, 'keep')
  assert.deepEqual(saved.custom, { keep: true })
  await writeFile(filename, JSON.stringify(auth('one', 3)))
  const rotated = await source.persistRefresh(previous, next)
  assert.equal(rotated.refresh, 'fake-refresh-3')
  await writeFile(filename, JSON.stringify(auth('two', 4)))
  await source.persistRefresh(next, localCodexCredential(auth('one', 5)))
  saved = JSON.parse(await readFile(filename, 'utf8'))
  assert.equal(saved.tokens.account_id, 'two')
  assert.equal(saved.tokens.refresh_token, 'fake-refresh-4')
})
