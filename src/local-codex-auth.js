import { readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { normalizeAccountEmail, oauthAccountIdentity } from './account-vault.js'

const AUTH_CLAIM = 'https://api.openai.com/auth'
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
function decodeCodexJwt(token) {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return void 0
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
  } catch {
    return
  }
}
/** Translate only a selected ChatGPT workspace. API keys are not subscription logins. */
export function localCodexCredential(auth) {
  if (auth?.auth_mode !== void 0 && auth.auth_mode !== 'chatgpt') return void 0
  if (auth?.auth_mode === void 0 && nonempty(auth?.OPENAI_API_KEY)) return void 0
  const tokens = auth?.tokens
  if (!nonempty(tokens?.access_token) || !nonempty(tokens?.refresh_token)) return void 0
  const access = decodeCodexJwt(tokens.access_token)
  const id = decodeCodexJwt(tokens.id_token)
  const claimedAccount = access?.[AUTH_CLAIM]?.chatgpt_account_id
  const accountId = tokens.account_id ?? claimedAccount ?? id?.[AUTH_CLAIM]?.chatgpt_account_id
  if (!nonempty(accountId) || (claimedAccount && claimedAccount !== accountId)) return void 0
  const expires = access?.exp * 1e3
  if (!Number.isFinite(expires) || expires <= 0) return void 0
  const email = normalizeAccountEmail(
    access?.['https://api.openai.com/profile']?.email ?? id?.email ?? id?.['https://api.openai.com/profile']?.email,
  )
  return {
    type: 'oauth',
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires,
    accountId,
    ...(email === void 0 ? {} : { email }),
    ...(nonempty(tokens.id_token) ? { idToken: tokens.id_token } : {}),
  }
}
/** File-backed Codex login, resolved on each read so switching/refreshing is visible immediately. */
export function createLocalCodexAuthSource({ env = process.env, home = homedir() } = {}) {
  const file = () => join(resolve(env.CODEX_HOME?.trim() || join(home, '.codex')), 'auth.json')
  const snapshot = async () => {
    const path = await realpath(file())
    const info = await stat(path)
    if (!info.isFile() || info.size > 1024 * 1024) throw new Error('Invalid local Codex auth file')
    const raw = await readFile(path, 'utf8')
    const auth = JSON.parse(raw.replace(/^\uFEFF/u, ''))
    return {
      path,
      info,
      raw,
      auth,
      credential: localCodexCredential(auth),
    }
  }
  return {
    async read() {
      try {
        return (await snapshot()).credential
      } catch {
        return
      }
    },
    async persistRefresh(previous, next) {
      if (oauthAccountIdentity(previous) !== oauthAccountIdentity(next)) return next
      if (previous.access === next.access && previous.refresh === next.refresh) return next
      let temporary
      try {
        const current = await snapshot()
        if (oauthAccountIdentity(current.credential) !== oauthAccountIdentity(previous)) return next
        if (current.credential.access !== previous.access || current.credential.refresh !== previous.refresh)
          return current.credential
        const auth = {
          ...current.auth,
          tokens: {
            ...current.auth.tokens,
            access_token: next.access,
            refresh_token: next.refresh,
            account_id: next.accountId,
          },
          last_refresh: /* @__PURE__ */ new Date().toISOString(),
        }
        temporary = `${current.path}.${randomUUID()}.tmp`
        await writeFile(temporary, `${JSON.stringify(auth, null, 2)}\n`, {
          flag: 'wx',
          mode: current.info.mode & 511,
        })
        const latest = await snapshot()
        if (latest.path !== current.path || latest.raw !== current.raw)
          return oauthAccountIdentity(latest.credential) === oauthAccountIdentity(previous) ? latest.credential : next
        await rename(temporary, current.path)
        return next
      } catch (error) {
        if (error?.code === 'ENOENT') return next
        throw new Error('Codex local credential refresh could not be saved')
      } finally {
        if (temporary !== void 0) await unlink(temporary).catch(() => {})
      }
    },
  }
}
