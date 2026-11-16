import type { Identity } from '../../auth/live/types.ts'
import { hasPermission } from '../../auth/live/session.ts'
import type { ServiceRequestOptions } from '../../../lib/api/client.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import { copyJsonValue, runBrowserExclusive } from '../../../lib/browser/data.ts'
import { isUuid } from '../../records/service.ts'
import { DemoWorkflowError, type DemoStorage } from '../workflow/store.ts'
import { actorSnapshot } from '../workflow/audit.ts'
import { todayDate, validDate } from '../workflow/model.ts'
import type { DemoActor } from '../workflow/types.ts'

export const contactMethods = ['call', 'email', 'message', 'meeting'] as const
export const interactionOutcomes = ['interested', 'follow-up', 'no-answer', 'not-interested'] as const
export type InteractionValues = { at: string; method: string; response: string; outcome: string; notes: string; nextDate: string }
export type Interaction = InteractionValues & { id: string; prospectId: string; createdAt: string; by: DemoActor }
export type ConversionAttempt = { prospectId: string; bookingId: string; state: 'attempted' | 'created' | 'linked'; customerId: string | null; at: string; by: DemoActor }
export type CustomerLink = { prospectId: string; bookingId: string; customerId: string; at: string; by: DemoActor }
export type JourneyData = { version: 1; organizationId: string; interactions: Interaction[]; attempts: ConversionAttempt[]; links: CustomerLink[] }
export const journeyKey = (org: string) => 'analytical-crm:demo-prospects:v1:' + encodeURIComponent(org)
export const canReadJourney = (identity: Identity | null) => !!identity && hasPermission(identity, 'leads', 'read')
export function validateInteraction(values: InteractionValues, now = new Date()) {
  const errors: Partial<Record<keyof InteractionValues, string>> = {}
  if (!validDate(values.at.slice(0, 10)) || !Number.isFinite(Date.parse(values.at))) errors.at = 'Choose a valid interaction date and time.'
  else if (Date.parse(values.at) > now.getTime()) errors.at = 'An interaction cannot be recorded in the future.'
  if (!contactMethods.some((method) => method === values.method)) errors.method = 'Choose a contact method.'
  if (!interactionOutcomes.some((outcome) => outcome === values.outcome)) errors.outcome = 'Choose an outcome.'
  if (!values.response.trim() || values.response.length > 500) errors.response = 'Enter a response, up to 500 characters.'
  if (values.notes.length > 2000) errors.notes = 'Use 2,000 characters or fewer.'
  if (values.nextDate && (!validDate(values.nextDate) || values.nextDate < todayDate(new Date(values.at)))) errors.nextDate = 'Choose a follow-up date on or after the interaction.'
  return errors
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, limit = 128): value is string => typeof value === 'string' && !!value.trim() && value.length <= limit
const stamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))
const actor = (value: unknown) => object(value) && text(value.id) && (value.name === null || text(value.name, 150)) && ['ceo', 'sales', 'accounts', 'operations', 'admin'].includes(String(value.role))
function invalid(): never { throw new DemoWorkflowError('Saved prospect-demo history is unavailable or incompatible. It has not been replaced.') }
export function decodeJourney(raw: string | null, organizationId: string): JourneyData {
  if (raw === null) return { version: 1, organizationId, interactions: [], attempts: [], links: [] }
  let value: unknown
  try { value = JSON.parse(raw) } catch { return invalid() }
  if (!object(value) || value.version !== 1 || value.organizationId !== organizationId || !Array.isArray(value.interactions) || !Array.isArray(value.attempts) || !Array.isArray(value.links) || [value.interactions, value.attempts, value.links].some((rows) => rows.length > 10000)) return invalid()
  const ids = new Set<string>()
  for (const item of value.interactions) {
    if (!object(item) || !text(item.id) || ids.has(item.id) || !isUuid(String(item.prospectId)) || !stamp(item.createdAt) || !actor(item.by) || !['at', 'method', 'response', 'outcome', 'notes', 'nextDate'].every((field) => typeof item[field] === 'string')) return invalid()
    if (Object.keys(validateInteraction(item as InteractionValues, new Date('9999-12-31T23:59:59Z'))).length) return invalid()
    ids.add(item.id)
  }
  const prospects = new Set<string>(), bookings = new Set<string>()
  for (const item of value.attempts) {
    if (!object(item) || !isUuid(String(item.prospectId)) || prospects.has(String(item.prospectId)) || !text(item.bookingId) || !stamp(item.at) || !actor(item.by) || !['attempted', 'created', 'linked'].includes(String(item.state)) || !(item.customerId === null || isUuid(String(item.customerId))) || (item.state !== 'attempted' && item.customerId === null)) return invalid()
    prospects.add(String(item.prospectId))
  }
  for (const item of value.links) {
    if (!object(item) || !isUuid(String(item.prospectId)) || !isUuid(String(item.customerId)) || !text(item.bookingId) || bookings.has(item.bookingId) || !stamp(item.at) || !actor(item.by)) return invalid()
    bookings.add(item.bookingId)
  }
  return value as JourneyData
}

export function createJourneyStore(config: { organizationId: string; storage: DemoStorage; getIdentity: () => Identity | null; now?: () => Date }) {
  const key = journeyKey(config.organizationId), now = config.now ?? (() => new Date())
  let snapshot: { data: JourneyData | null; error: string | null } = { data: null, error: null }
  let queue: Promise<unknown> = Promise.resolve()
  const listeners = new Set<() => void>()
  const publish = (data: JourneyData | null, error: string | null = null) => { snapshot = { data: data ? copyJsonValue(data) : null, error }; listeners.forEach((listener) => listener()) }
  const read = () => { try { return decodeJourney(config.storage.getItem(key), config.organizationId) } catch (cause) { throw cause instanceof DemoWorkflowError ? cause : new DemoWorkflowError('Browser history storage is unavailable. Nothing was overwritten.') } }
  const reload = () => { try { publish(read()) } catch (cause) { publish(null, (cause as Error).message) } }
  function transact<Result>(change: (data: JourneyData, identity: Identity) => Result, options: ServiceRequestOptions = {}) {
    const operation = () => {
      throwIfAborted(options.signal)
      const identity = config.getIdentity()
      if (!identity || identity.organization.id !== config.organizationId || !canReadJourney(identity) || !hasPermission(identity, 'leads', 'update')) throw new DemoWorkflowError('Your session cannot update prospect-demo history in this organization.')
      const data = read(), result = change(data, identity), serialized = JSON.stringify(data)
      decodeJourney(serialized, config.organizationId); throwIfAborted(options.signal)
      try { config.storage.setItem(key, serialized) } catch { throw new DemoWorkflowError('Prospect-demo history could not be saved. No new local change was applied.') }
      publish(data); return copyJsonValue(result)
    }
    const next = queue.then(() => runBrowserExclusive(key, async () => operation())); queue = next.catch(() => {}); return next
  }
  reload()
  return {
    key, reload, getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    addInteraction(prospectId: string, values: InteractionValues, id: string, options?: ServiceRequestOptions) {
      return transact((data, identity) => {
        if (!isUuid(prospectId) || !text(id)) throw new DemoWorkflowError('A valid prospect and interaction identifier are required.')
        const errors = validateInteraction(values, now())
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        const fields = { at: new Date(values.at).toISOString(), method: values.method, response: values.response.trim(), outcome: values.outcome, notes: values.notes.trim(), nextDate: values.nextDate }
        const existing = data.interactions.find((item) => item.id === id)
        if (existing) { if (existing.prospectId !== prospectId || Object.keys(fields).some((field) => existing[field as keyof InteractionValues] !== fields[field as keyof InteractionValues])) throw new DemoWorkflowError('This interaction submission was already used.'); return existing }
        const item = { id, prospectId, ...fields, createdAt: now().toISOString(), by: actorSnapshot(identity) }; data.interactions.push(item); return item
      }, options)
    },
    beginCreation(prospectId: string, bookingId: string, options?: ServiceRequestOptions) {
      return transact((data, identity) => {
        if (!isUuid(prospectId) || !text(bookingId)) throw new DemoWorkflowError('A valid prospect and booking are required.')
        if (data.attempts.some((item) => item.prospectId === prospectId)) throw new DemoWorkflowError('Customer creation was already attempted. Check existing customers or resume linking; do not create it again.')
        const attempt: ConversionAttempt = { prospectId, bookingId, state: 'attempted', customerId: null, at: now().toISOString(), by: actorSnapshot(identity) }; data.attempts.push(attempt); return attempt
      }, options)
    },
    rememberCustomer(prospectId: string, customerId: string, options?: ServiceRequestOptions) {
      return transact((data) => {
        const attempt = data.attempts.find((item) => item.prospectId === prospectId)
        if (!attempt || !isUuid(customerId) || (attempt.customerId && attempt.customerId !== customerId)) throw new DemoWorkflowError('The customer-creation recovery state changed. Inspect existing records before continuing.')
        attempt.customerId = customerId; if (attempt.state !== 'linked') attempt.state = 'created'; return attempt
      }, options)
    },
    finishLink(prospectId: string, bookingId: string, customerId: string, options?: ServiceRequestOptions) {
      return transact((data, identity) => {
        if (!isUuid(prospectId) || !isUuid(customerId) || !text(bookingId)) throw new DemoWorkflowError('Valid relationship identifiers are required.')
        const previous = data.links.find((item) => item.bookingId === bookingId)
        if (previous) { if (previous.prospectId !== prospectId || previous.customerId !== customerId) throw new DemoWorkflowError('An existing relationship cannot be overwritten.'); return previous }
        const item = { prospectId, bookingId, customerId, at: now().toISOString(), by: actorSnapshot(identity) }; data.links.push(item)
        const attempt = data.attempts.find((entry) => entry.prospectId === prospectId)
        if (attempt && (!attempt.customerId || attempt.customerId === customerId)) { attempt.state = 'linked'; attempt.customerId = customerId }
        return item
      }, options)
    },
  }
}
export function prospectInteractions(data: JourneyData, prospectId: string) { return data.interactions.filter((item) => item.prospectId === prospectId).reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || Date.parse(b.createdAt) - Date.parse(a.createdAt)) }
export function followUpTotals(data: JourneyData | null, identity: Identity | null, today = todayDate()) {
  if (!data || !identity || !canReadJourney(identity) || data.organizationId !== identity.organization.id) return null
  const latest = new Map<string, Interaction>()
  for (const item of data.interactions) {
    const previous = latest.get(item.prospectId)
    if (!previous || Date.parse(item.at) > Date.parse(previous.at)
      || (Date.parse(item.at) === Date.parse(previous.at) && Date.parse(item.createdAt) >= Date.parse(previous.createdAt))) latest.set(item.prospectId, item)
  }
  const rows = [...latest.values()]
  return { due: rows.filter((item) => item.nextDate === today).length, overdue: rows.filter((item) => item.nextDate && item.nextDate < today).length }
}
