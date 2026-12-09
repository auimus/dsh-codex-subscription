import * as sessionSdk from '@deepseek-ai/dsh-session'

// Older cohorts expose Session in dsh-session. Alpha.4 splits types, native
// sessions and backing data into separate packages.
const legacySession = sessionSdk.Session
const storeSdk = legacySession ? undefined : await import('@deepseek-ai/dsh-session-store')
const dataSdk = legacySession ? undefined : await import('@deepseek-ai/dsh-session-data')
const dataBySession = new WeakMap()

function createFromData(id, header, seed, inheritedEventCount) {
  const data = new dataSdk.ArraySessionData(sessionSdk.checkSessionLog(id, header, seed, inheritedEventCount, 'snapshot'))
  const session = storeSdk.Session.fromData(data, { mode: 'create' })
  dataBySession.set(session, data)
  return session
}

export function createNativeSession(id) {
  return legacySession ? legacySession.create(id) : createFromData(sessionSdk.SessionId(id))
}

export function forkNativeSession(parent, id) {
  const data = dataBySession.get(parent)
  const childId = sessionSdk.SessionId(id)
  const at = data.snapshotEvents().at(-1).seq
  const { header, options } = dataSdk.buildForkCreation(data, childId, { at })
  return createFromData(childId, header, options.seed, options.inheritedEventCount)
}
