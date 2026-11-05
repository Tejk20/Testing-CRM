import assert from 'node:assert/strict'
import test from 'node:test'
import { validateLogin, validatePasswordReset, validateRegistration } from '../src/features/auth/validation.ts'
import { demoAuthService } from '../src/features/auth/services/demoAuthService.ts'
import { validateOrganization } from '../src/features/onboarding/validation.ts'
import { demoOrganizationService } from '../src/features/onboarding/services/demoOrganizationService.ts'
import { demoWorkspace } from '../src/config/workspace.ts'
import { previewErrorMessage } from '../src/lib/forms/validation.ts'
import { ApiError } from '../src/lib/api/errors.ts'

// Synthetic form inputs only. There are no accepted account credentials in the application.
const registration = { fullName: 'Sample Person', email: 'sample@example.test', password: 'sample-input-only', confirmPassword: 'sample-input-only' }
const organization = { organizationName: 'Example Organization', companyName: 'Example Company', currency: 'INR', timeZone: 'Asia/Kolkata' }

test('login validation requires email syntax and a nonempty password without verifying identity', () => {
  assert.deepEqual(Object.keys(validateLogin({ email: '', password: '' })).sort(), ['email', 'password'])
  assert.ok(validateLogin({ email: 'invalid', password: 'sample' }).email)
  assert.deepEqual(validateLogin({ email: '  sample@example.test  ', password: 'sample' }), {})
})

test('registration checks name, demo password length and confirmation', () => {
  assert.deepEqual(validateRegistration(registration), {})
  assert.ok(validateRegistration({ ...registration, fullName: '  ' }).fullName)
  assert.ok(validateRegistration({ ...registration, password: 'short', confirmPassword: 'short' }).password)
  assert.ok(validateRegistration({ ...registration, confirmPassword: 'different-sample' }).confirmPassword)
  assert.ok(validateRegistration({ ...registration, confirmPassword: '' }).confirmPassword)
  assert.ok(validateRegistration({ ...registration, fullName: 'A'.repeat(81) }).fullName)
  assert.deepEqual(validateRegistration({ ...registration, password: ' leading sample ', confirmPassword: ' leading sample ' }), {})
})

test('recovery validates the input address without looking up an account', () => {
  assert.ok(validatePasswordReset({ email: '' }).email)
  assert.ok(validatePasswordReset({ email: 'sample@' }).email)
  assert.deepEqual(validatePasswordReset({ email: 'sample@example.test' }), {})
})

test('auth services return preview receipts, never authenticated users or credentials', async () => {
  const receipts = [
    await demoAuthService.previewLogin(registration),
    await demoAuthService.previewRegistration(registration),
    await demoAuthService.previewPasswordReset({ email: registration.email }),
  ]
  assert.deepEqual(receipts.map((receipt) => receipt.action), ['login', 'registration', 'password-reset'])
  for (const receipt of receipts) {
    assert.equal(receipt.kind, 'demo-preview')
    assert.equal(receipt.authenticated, false)
    for (const key of ['session', 'token', 'user', 'email', 'password']) assert.equal(key in receipt, false)
    assert.equal(JSON.stringify(receipt).includes(registration.password), false)
    assert.equal(JSON.stringify(receipt).includes(registration.email), false)
  }
  assert.match(receipts[1].message, /No account was created/)
  assert.match(receipts[2].message, /No email was sent/)
})

test('demo authentication does not inspect or compare credentials', async () => {
  const unreadableInput = new Proxy({}, { get() { throw new Error('Credentials must not be inspected by the preview service') } })
  assert.equal((await demoAuthService.previewLogin(unreadableInput)).authenticated, false)
  assert.equal((await demoAuthService.previewRegistration(unreadableInput)).authenticated, false)
})

test('auth previews honor cancellation before and during completion', async () => {
  const cancelled = new AbortController()
  cancelled.abort()
  await assert.rejects(demoAuthService.previewLogin(registration, { signal: cancelled.signal }), { name: 'AbortError' })
  for (const operation of [demoAuthService.previewLogin, demoAuthService.previewRegistration, demoAuthService.previewPasswordReset]) {
    const controller = new AbortController()
    const pending = operation(registration, { signal: controller.signal })
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
  }
})

test('organization validation covers names and the presented preference options', () => {
  assert.deepEqual(validateOrganization(organization), {})
  const errors = validateOrganization({ organizationName: '', companyName: ' ', currency: 'invalid', timeZone: 'invalid' })
  assert.deepEqual(Object.keys(errors).sort(), ['companyName', 'currency', 'organizationName', 'timeZone'])
  assert.ok(validateOrganization({ ...organization, companyName: 'A'.repeat(121) }).companyName)
})

test('organization previews create isolated drafts without server identities or memberships', async () => {
  const input = Object.freeze({ ...organization, organizationName: '  Example Organization  ', companyName: '  Example Company  ' })
  const first = await demoOrganizationService.previewOrganization(input)
  assert.equal(first.kind, 'organization-draft')
  assert.equal(first.persisted, false)
  assert.equal(first.draft.organizationName, 'Example Organization')
  assert.equal(first.draft.company.name, 'Example Company')
  assert.equal('workspaceId' in first.draft, false)
  assert.equal('membership' in first, false)
  first.draft.company.name = 'Changed local draft'
  const second = await demoOrganizationService.previewOrganization(input)
  assert.equal(second.draft.company.name, 'Example Company')
})

test('workspace previews expose only the existing SunRaj demo and do not mutate its scope', async () => {
  const first = await demoOrganizationService.listWorkspaces()
  assert.equal(first.length, 1)
  assert.equal(first[0].kind, 'demo')
  assert.deepEqual(first[0].scope, demoWorkspace.scope)
  first[0].scope.companyId = 'changed'
  assert.deepEqual((await demoOrganizationService.listWorkspaces())[0].scope, demoWorkspace.scope)
})

test('organization preview operations also honor cancellation', async () => {
  const controller = new AbortController()
  const pending = demoOrganizationService.previewOrganization(organization, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(demoOrganizationService.listWorkspaces({ signal: controller.signal }), { name: 'AbortError' })
})

test('form-level error text hides untrusted exceptions and reuses known transport recovery text', () => {
  assert.equal(previewErrorMessage(new Error('private diagnostic')).includes('private'), false)
  assert.match(previewErrorMessage(new ApiError('timeout', 'private diagnostic')), /timed out/)
})
