import { createHash, randomUUID } from 'node:crypto'

const VERSION = 1
const DEFAULT_LABEL = 'Account 1'
const clone = (value) => (value === void 0 ? void 0 : structuredClone(value))
const EMAIL_MAX_LENGTH = 254
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
/** Keep only a bounded, display-safe email address from a trusted OAuth result. */
export function normalizeAccountEmail(value) {
  if (typeof value !== 'string') return void 0
  const email = value.trim()
  return email.length > 0 && email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email) ? email : void 0
}
function decodeJwtPayload(access) {
  if (typeof access !== 'string') return void 0
  const encoded = access.split('.')[1]
  if (typeof encoded !== 'string' || encoded.length === 0) return void 0
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return
  }
}
function emailFromAccessToken(access) {
  const payload = decodeJwtPayload(access)
  return normalizeAccountEmail(payload?.['https://api.openai.com/profile']?.email ?? payload?.email)
}
function accountClaims(credential) {
  const access = decodeJwtPayload(credential?.access)
  const id = decodeJwtPayload(credential?.idToken)
  return {
    access,
    id,
    auth: {
      ...id?.['https://api.openai.com/auth'],
      ...access?.['https://api.openai.com/auth'],
    },
  }
}
function accountPlanType(credential) {
  const value = accountClaims(credential).auth.chatgpt_plan_type ?? credential?.planType
  return typeof value === 'string' && /^[a-z0-9_-]{1,32}$/iu.test(value) ? value.toLowerCase() : void 0
}
function preserveLocalClaims(previous, next) {
  return previous.idToken && !next.idToken && previous.accountId === next.accountId
    ? {
        ...next,
        idToken: previous.idToken,
      }
    : next
}
/** Opaque local deduplication key: a user may belong to several subscription workspaces. */
export function oauthAccountIdentity(credential) {
  if (!credential) return void 0
  const { access, id, auth } = accountClaims(credential)
  const workspace = credential.accountId ?? auth.chatgpt_account_id
  if (typeof workspace !== 'string' || workspace.length === 0) return void 0
  const user = auth.chatgpt_user_id ?? auth.user_id ?? access?.sub ?? id?.sub ?? credential.email ?? ''
  return createHash('sha256')
    .update(JSON.stringify([workspace, user, accountPlanType(credential) ?? '']))
    .digest('hex')
}
/** Normalize the one non-secret account attribute that may cross the UI boundary. */
export function sanitizeOAuthCredential(value) {
  const credential = assertOAuthCredential(value)
  const planType = accountPlanType(credential)
  if (planType === void 0) delete credential.planType
  else credential.planType = planType
  const email = emailFromAccessToken(credential.access) ?? normalizeAccountEmail(credential.email)
  if (email === void 0) {
    delete credential.email
    return credential
  }
  return {
    ...credential,
    email,
  }
}
function assertOAuthCredential(value) {
  if (
    value === null ||
    typeof value !== 'object' ||
    value.type !== 'oauth' ||
    typeof value.access !== 'string' ||
    value.access.length === 0 ||
    typeof value.refresh !== 'string' ||
    value.refresh.length === 0 ||
    typeof value.expires !== 'number' ||
    !Number.isFinite(value.expires)
  )
    throw new Error('Codex account vault received a malformed OAuth credential')
  return clone(value)
}
function parseOAuthCredential(value) {
  try {
    return assertOAuthCredential(JSON.parse(value))
  } catch (error) {
    if (error?.message === 'Codex account vault received a malformed OAuth credential') throw error
    throw new Error('Codex account vault contains malformed OAuth JSON', { cause: error })
  }
}
function normalizeLabel(value) {
  if (typeof value !== 'string') throw new Error('Codex account label must be text')
  const label = value.trim().replace(/\s+/gu, ' ')
  if (label.length === 0 || label.length > 48) throw new Error('Codex account label must contain 1 to 48 characters')
  return label
}
function assertVaultRecord(record) {
  if (
    record?.kind !== 'grant' ||
    record.payload?.version !== VERSION ||
    typeof record.payload.activeId !== 'string' ||
    !Array.isArray(record.payload.accounts) ||
    record.payload.accounts.length === 0
  )
    throw new Error('Codex account vault contains a malformed grant record')
  const ids = /* @__PURE__ */ new Set()
  const accounts = record.payload.accounts.map((account) => {
    if (
      account === null ||
      typeof account !== 'object' ||
      typeof account.id !== 'string' ||
      account.id.length === 0 ||
      ids.has(account.id)
    )
      throw new Error('Codex account vault contains a malformed account id')
    ids.add(account.id)
    return {
      id: account.id,
      label: normalizeLabel(account.label),
      credential: sanitizeOAuthCredential(account.credential),
      ...(account.localCodex === true ? { localCodex: true } : {}),
    }
  })
  if (!ids.has(record.payload.activeId)) throw new Error('Codex account vault active account is missing')
  const legacyAccountId = record.payload.legacyAccountId
  if (legacyAccountId !== void 0 && !ids.has(legacyAccountId))
    throw new Error('Codex account vault legacy account is missing')
  return {
    version: VERSION,
    activeId: record.payload.activeId,
    ...(legacyAccountId === void 0 ? {} : { legacyAccountId }),
    accounts,
  }
}
const grant = (payload) => ({
  kind: 'grant',
  payload,
})
export class PendingOAuthCredentialStore {
  #credential
  async read(providerId) {
    if (providerId !== 'openai-codex') throw new Error('Pending Codex login received an unknown provider')
    return clone(this.#credential)
  }
  async list() {
    return this.#credential === void 0
      ? []
      : [
          {
            providerId: 'openai-codex',
            type: 'oauth',
          },
        ]
  }
  async modify(providerId, update) {
    if (providerId !== 'openai-codex') throw new Error('Pending Codex login received an unknown provider')
    const next = await update(clone(this.#credential))
    if (next !== void 0) this.#credential = sanitizeOAuthCredential(next)
    return clone(this.#credential)
  }
  async delete(providerId) {
    if (providerId !== 'openai-codex') throw new Error('Pending Codex login received an unknown provider')
    this.#credential = void 0
  }
  credential() {
    return clone(this.#credential)
  }
}
/**
 * Multi-account owner state stored in DSH's atomic plugin credential record.
 * The old single-account reference remains as a rollback source and is kept in
 * sync whenever that imported account rotates its refresh token.
 */
export class DshOAuthAccountVault {
  #tail = Promise.resolve()
  constructor(credentials, options) {
    if (
      credentials === void 0 ||
      credentials === null ||
      typeof credentials.readRecord !== 'function' ||
      typeof credentials.modifyRecord !== 'function'
    )
      throw new Error('Codex multi-account requires DSH credential records')
    this.credentials = credentials
    this.key = options.key
    this.legacyRef = options.legacyRef
    this.legacyRefs = Object.freeze([...(options.legacyRefs ?? [])])
    this.createId = options.createId ?? randomUUID
    this.onLegacySyncFailure = options.onLegacySyncFailure ?? (() => {})
    this.localAuth = options.localAuth
    this.localStateKey = `${this.key}-local-codex`
  }
  #enqueue(operation) {
    const current = this.#tail.catch(() => void 0).then(operation)
    this.#tail = current.catch(() => void 0)
    return current
  }
  async #legacyCredential() {
    for (const ref of [this.legacyRef, ...this.legacyRefs]) {
      const hit = await this.credentials.resolve(ref)
      if (hit?.value === void 0 || hit.value === '') continue
      return {
        ref,
        credential: parseOAuthCredential(hit.value),
      }
    }
  }
  async #savedPayload() {
    const existing = await this.credentials.readRecord(this.key)
    if (existing !== void 0) return assertVaultRecord(existing)
    const legacy = await this.#legacyCredential()
    if (legacy === void 0) return void 0
    const id = this.createId()
    return assertVaultRecord(
      await this.credentials.modifyRecord(this.key, (current) => {
        if (current !== void 0) return Promise.resolve(current)
        return Promise.resolve(
          grant({
            version: VERSION,
            activeId: id,
            legacyAccountId: id,
            accounts: [
              {
                id,
                label: DEFAULT_LABEL,
                credential: legacy.credential,
              },
            ],
          }),
        )
      }),
    )
  }
  async #ensurePayload() {
    const payload = await this.#savedPayload()
    if (this.localAuth === void 0) return payload
    const state = (await this.credentials.readRecord(this.localStateKey))?.payload
    if (state?.disabled === true) return payload
    const raw = await this.localAuth.read()
    if (raw === void 0) return payload
    const credential = sanitizeOAuthCredential(raw)
    const identity = oauthAccountIdentity(credential)
    if (identity === void 0 || state?.ignored?.includes(identity)) return payload
    const existing = payload?.accounts.find((account) => oauthAccountIdentity(account.credential) === identity)
    if (existing?.localCodex && JSON.stringify(existing.credential) === JSON.stringify(credential)) return payload
    const id = existing?.id ?? this.createId()
    return assertVaultRecord(
      await this.credentials.modifyRecord(this.key, (current) => {
        const saved = current === void 0 ? void 0 : assertVaultRecord(current)
        const match = saved?.accounts.find((account) => oauthAccountIdentity(account.credential) === identity)
        const account = match
          ? {
              ...match,
              credential,
              localCodex: true,
            }
          : {
              id,
              label: `Codex ${credential.planType ?? 'local'}`,
              credential,
              localCodex: true,
            }
        return Promise.resolve(
          grant({
            ...(saved ?? {
              version: VERSION,
              activeId: id,
              accounts: [],
            }),
            accounts: match
              ? saved.accounts.map((value) => (value.id === match.id ? account : value))
              : [...(saved?.accounts ?? []), account],
          }),
        )
      }),
    )
  }
  importLocal() {
    return this.#enqueue(async () => {
      const credential = await this.localAuth?.read()
      if (credential === void 0) throw new Error('Codex local sign-in is unavailable')
      const identity = oauthAccountIdentity(credential)
      await this.credentials.modifyRecord(this.localStateKey, (state) =>
        Promise.resolve(
          grant({
            disabled: false,
            ignored: (state?.payload?.ignored ?? []).filter((value) => value !== identity),
          }),
        ),
      )
      await this.#ensurePayload()
    })
  }
  async #modifyPayload(update) {
    await this.#ensurePayload()
    let previousLegacy
    const payload = assertVaultRecord(
      await this.credentials.modifyRecord(this.key, async (current) => {
        if (current === void 0) throw new Error('Codex account vault is not signed in')
        const payload = assertVaultRecord(current)
        previousLegacy = payload.accounts.find((account) => account.id === payload.legacyAccountId)?.credential
        const next = await update(clone(payload))
        return grant(next)
      }),
    )
    const legacy = payload.accounts.find((account) => account.id === payload.legacyAccountId)?.credential
    try {
      if (legacy === void 0) {
        if (previousLegacy !== void 0) await this.credentials.unset(this.legacyRef)
      } else if (JSON.stringify(legacy) !== JSON.stringify(previousLegacy))
        await this.credentials.set(this.legacyRef, JSON.stringify(legacy))
    } catch {
      this.onLegacySyncFailure()
    }
    return payload
  }
  list() {
    return this.#enqueue(async () => {
      const payload = await this.#ensurePayload()
      if (payload === void 0) return []
      return payload.accounts.map((account) => ({
        id: account.id,
        label: account.label,
        active: account.id === payload.activeId,
        expiresAt: account.credential.expires,
        ...(account.credential.email === void 0 ? {} : { email: account.credential.email }),
        ...(account.credential.planType === void 0 ? {} : { planType: account.credential.planType }),
      }))
    })
  }
  readActive() {
    return this.#enqueue(async () => {
      const payload = await this.#ensurePayload()
      return clone(payload?.accounts.find((account) => account.id === payload.activeId)?.credential)
    })
  }
  /** One account's credential, whether or not it is the active one. */
  readAccount(id) {
    return this.#enqueue(async () => {
      const payload = await this.#ensurePayload()
      return clone(payload?.accounts.find((account) => account.id === id)?.credential)
    })
  }
  /** Update one account's credential (a token refresh) without changing which account is active. */
  modifyAccount(id, update) {
    return this.#enqueue(async () => {
      let result
      await this.#modifyPayload(async (current) => {
        const index = current.accounts.findIndex((account) => account.id === id)
        if (index < 0) throw new Error('Unknown Codex account')
        const previous = clone(current.accounts[index].credential)
        const next = await update(previous)
        if (next === void 0) {
          result = previous
          return current
        }
        const candidate = preserveLocalClaims(previous, next)
        const localCodex =
          current.accounts[index].localCodex === true &&
          oauthAccountIdentity(previous) === oauthAccountIdentity(candidate)
        const credential = sanitizeOAuthCredential(
          localCodex && this.localAuth ? await this.localAuth.persistRefresh(previous, candidate) : candidate,
        )
        if (credential.email === void 0 && previous.email !== void 0) credential.email = previous.email
        const accounts = [...current.accounts]
        accounts[index] = {
          ...accounts[index],
          credential,
          ...(current.accounts[index].localCodex ? { localCodex } : {}),
        }
        result = clone(credential)
        return {
          ...current,
          accounts,
        }
      })
      return result
    })
  }
  activeId() {
    return this.#enqueue(async () => (await this.#ensurePayload())?.activeId)
  }
  add(label, credential) {
    return this.#enqueue(async () => {
      const normalizedLabel = normalizeLabel(label)
      const validated = sanitizeOAuthCredential(credential)
      await this.#ensurePayload()
      const id = this.createId()
      const account = (
        await this.#modifyPayload((current) => ({
          ...current,
          activeId: id,
          accounts: [
            ...current.accounts,
            {
              id,
              label: normalizedLabel,
              credential: validated,
            },
          ],
        }))
      ).accounts.find((candidate) => candidate.id === id)
      return {
        id,
        label: account.label,
        active: true,
        expiresAt: account.credential.expires,
        ...(account.credential.email === void 0 ? {} : { email: account.credential.email }),
      }
    })
  }
  select(id) {
    return this.#enqueue(async () => {
      await this.#modifyPayload((current) => {
        if (!current.accounts.some((account) => account.id === id)) throw new Error('Unknown Codex account')
        return {
          ...current,
          activeId: id,
        }
      })
    })
  }
  modifyActive(update) {
    return this.#enqueue(async () => {
      if ((await this.#ensurePayload()) === void 0) {
        const initial = await update(void 0)
        if (initial === void 0) return void 0
        const credential = sanitizeOAuthCredential(initial)
        await this.credentials.set(this.legacyRef, JSON.stringify(credential))
        await this.#ensurePayload()
        return clone(credential)
      }
      let result
      await this.#modifyPayload(async (current) => {
        const index = current.accounts.findIndex((account) => account.id === current.activeId)
        const previous = clone(current.accounts[index].credential)
        const next = await update(previous)
        if (next === void 0) {
          result = previous
          return current
        }
        const candidate = preserveLocalClaims(previous, next)
        const localCodex =
          current.accounts[index].localCodex === true &&
          oauthAccountIdentity(previous) === oauthAccountIdentity(candidate)
        const credential = sanitizeOAuthCredential(
          localCodex && this.localAuth ? await this.localAuth.persistRefresh(previous, candidate) : candidate,
        )
        if (credential.email === void 0 && previous.email !== void 0) credential.email = previous.email
        const accounts = [...current.accounts]
        accounts[index] = {
          ...accounts[index],
          credential,
          ...(current.accounts[index].localCodex ? { localCodex } : {}),
        }
        result = clone(credential)
        return {
          ...current,
          accounts,
        }
      })
      return result
    })
  }
  deleteAll() {
    return this.#enqueue(async () => {
      if (this.localAuth !== void 0)
        await this.credentials.modifyRecord(this.localStateKey, () => Promise.resolve(grant({ disabled: true })))
      await this.credentials.deleteRecord(this.key)
      await this.credentials.unset(this.legacyRef)
      for (const ref of this.legacyRefs) await this.credentials.unset(ref)
    })
  }
  remove(id) {
    return this.#enqueue(async () => {
      const payload = await this.#ensurePayload()
      const account = payload?.accounts.find((value) => value.id === id)
      if (account?.localCodex && payload.accounts.length > 1) {
        const identity = oauthAccountIdentity(account.credential)
        await this.credentials.modifyRecord(this.localStateKey, (state) =>
          Promise.resolve(
            grant({
              ...state?.payload,
              ignored: [.../* @__PURE__ */ new Set([...(state?.payload?.ignored ?? []), identity])],
            }),
          ),
        )
      }
      await this.#modifyPayload((current) => {
        if (!current.accounts.some((account) => account.id === id)) throw new Error('Unknown Codex account')
        if (current.accounts.length === 1) throw new Error('Cannot remove the last account; sign out instead')
        const accounts = current.accounts.filter((account) => account.id !== id)
        const { legacyAccountId, ...rest } = current
        return {
          ...rest,
          activeId: current.activeId === id ? accounts[0].id : current.activeId,
          ...(legacyAccountId === void 0 || legacyAccountId === id ? {} : { legacyAccountId }),
          accounts,
        }
      })
    })
  }
}
