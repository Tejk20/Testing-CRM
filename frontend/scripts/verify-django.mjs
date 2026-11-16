// Optional real-contract check: imports the untouched local backend, using only an in-memory database.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApiClient } from '../src/lib/api/client.ts'
import { decodeDjangoError } from '../src/lib/api/django.ts'
import { createDjangoAuthService } from '../src/features/auth/live/service.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { createRecordsService, decodeRecord } from '../src/features/records/service.ts'
import { recordValues } from '../src/features/records/fields.ts'

const backend = fileURLToPath(new URL('../../backend/', import.meta.url))
const dependencies = fileURLToPath(new URL('../node_modules/.cache/django-contract-env/', import.meta.url))
const pythonPath = [backend, ...(existsSync(dependencies) ? [dependencies] : []), process.env.PYTHONPATH].filter(Boolean).join(process.platform === 'win32' ? ';' : ':')
// Explicit opt-in, disposable users for checking peer review in a browser. Never used by the app.
const accountsQa = process.argv.includes('--accounts-qa') && process.argv.includes('--serve')
const qa = accountsQa ? { password: randomUUID() + '-Aa9!', sales: randomUUID() + '@example.test', accounts: randomUUID() + '@example.test', ceo: randomUUID() + '@example.test', otherCeo: randomUUID() + '@example.test' } : null
const python = [
  'import json, django',
  'from django.conf import settings',
  "settings.DATABASES = {'default': {'ENGINE': 'django.db.backends.sqlite3', 'NAME': ':memory:'}}",
  "settings.SECRET_KEY = 'isolated-frontend-contract-check-key-no-production-use'",
  "settings.CORS_ALLOWED_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173']",
  'django.setup()',
  'from django.core.management import call_command',
  "call_command('migrate', verbosity=0, interactive=False)",
  ...(accountsQa ? [
    'import os',
    'from datetime import timedelta',
    'from django.utils import timezone',
    'from apps.accounts.models import User',
    'from apps.organizations.models import Organization, Membership',
    'from apps.licensing.models import Plan, License',
    "qa_org = Organization.objects.create(name='Accounts review QA', slug='isolated-accounts-qa')",
    "qa_plan = Plan.objects.create(code='isolated-accounts-qa', name='Isolated QA', modules=['crm'])",
    "License.objects.create(organization=qa_org, plan=qa_plan, starts_on=timezone.localdate(), valid_until=timezone.localdate() + timedelta(days=1))",
    "for role in ['sales', 'accounts', 'ceo']:",
    "    user = User.objects.create_user(email=os.environ['CRM_QA_' + role.upper()], password=os.environ['CRM_QA_PASSWORD'], full_name='QA ' + role.title())",
    '    Membership.objects.create(organization=qa_org, user=user, role=role)',
    "other_org = Organization.objects.create(name='Isolated other CEO workspace', slug='isolated-other-ceo-qa')",
    "License.objects.create(organization=other_org, plan=qa_plan, starts_on=timezone.localdate(), valid_until=timezone.localdate() + timedelta(days=1))",
    "other_ceo = User.objects.create_user(email=os.environ['CRM_QA_OTHER_CEO'], password=os.environ['CRM_QA_PASSWORD'], full_name='QA Other CEO')",
    "Membership.objects.create(organization=other_org, user=other_ceo, role='ceo')",
  ] : []),
  'from django.core.wsgi import get_wsgi_application',
  'from wsgiref.simple_server import make_server',
  "server = make_server('127.0.0.1', 0, get_wsgi_application())",
  "print(json.dumps({'port': server.server_port}), flush=True)",
  'server.serve_forever()',
].join('\n')
const server = spawn(process.env.CRM_PYTHON ?? 'python', ['-B', '-c', python], {
  cwd: backend, windowsHide: true, env: { ...process.env, PYTHONPATH: pythonPath,
    ...(qa ? { CRM_QA_PASSWORD: qa.password, CRM_QA_SALES: qa.sales, CRM_QA_ACCOUNTS: qa.accounts, CRM_QA_CEO: qa.ceo, CRM_QA_OTHER_CEO: qa.otherCeo } : {}),
    PYTHONDONTWRITEBYTECODE: '1', DJANGO_SETTINGS_MODULE: 'config.settings.test' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let diagnostics = ''
server.stderr.on('data', (chunk) => { diagnostics = (diagnostics + chunk).slice(-6000) })
const stop = () => server.kill()
process.once('SIGINT', () => { stop(); process.exit(130) })
process.once('SIGTERM', () => { stop(); process.exit(143) })
try {
  const port = await new Promise((resolve, reject) => {
    let output = ''
    const timeout = setTimeout(() => { stop(); reject(new Error('Django startup timed out. ' + diagnostics)) }, 60000)
    server.once('error', (error) => { clearTimeout(timeout); reject(error) })
    server.once('exit', (code) => { clearTimeout(timeout); reject(new Error('Django exited (' + code + '). ' + diagnostics)) })
    server.stdout.on('data', (chunk) => {
      output += chunk
      const line = output.split('\n').find((value) => value.startsWith('{"port":'))
      if (line) { clearTimeout(timeout); resolve(JSON.parse(line).port) }
    })
  })
  const origin = 'http://127.0.0.1:' + port
  const client = createApiClient({ baseUrl: origin, decodeError: decodeDjangoError })
  const auth = createDjangoAuthService(client)
  const password = randomUUID() + '-Aa9!'
  const email = randomUUID() + '@example.test'
  const session = createDjangoSession(auth, client)
  const registered = await session.register({ organization_name: 'Isolated frontend contract check', full_name: 'Contract check', email, password })
  assert.equal(registered.connected, true)
  const org = session.getSnapshot().identity.organization.id
  session.signOut()
  await assert.rejects(session.signIn({ email, password: 'incorrect-synthetic-input' }), { status: 401 })
  await session.signIn({ email, password })
  assert.equal(session.getSnapshot().identity.organization.id, org)
  const customers = createRecordsService(session.client, 'customers')
  const customer = await customers.create({ ...recordValues('customers'), name: 'HTTP contract customer' })
  assert.equal((await customers.list(1, '')).count, 1)
  assert.equal((await customers.update(customer.id, { name: 'Updated HTTP customer' })).name, 'Updated HTTP customer')
  const leads = createRecordsService(session.client, 'leads')
  const lead = await leads.create({ ...recordValues('leads'), name: 'HTTP contract lead', estimated_value: '123.45' })
  decodeRecord('leads', lead)
  await leads.update(lead.id, { status: 'qualified' })
  assert.equal((await leads.list(1, 'qualified')).count, 1)
  assert.equal((await leads.list(1, 'new')).count, 0)
  const second = createDjangoSession(auth, client)
  await second.register({ organization_name: 'Isolated other tenant', full_name: 'Other owner', email: randomUUID() + '@example.test', password })
  assert.equal((await createRecordsService(second.client, 'customers').list(1, '')).count, 0)
  await assert.rejects(createRecordsService(second.client, 'customers').update(customer.id, { name: 'Cross-tenant attempt' }), { status: 404 })
  const login = await auth.login({ email, password })
  assert.equal(login.requires_org_selection, false)
  const rotated = await auth.refresh(login.tokens.refresh)
  assert.ok(rotated.refresh)
  assert.equal((await auth.me(rotated.access)).organization.id, org)
  await assert.rejects(auth.refresh(login.tokens.refresh), { status: 401 })
  await assert.rejects(auth.register({ organization_name: 'Rejected password', full_name: 'Check', email: randomUUID() + '@example.test', password: '12345678' }), { status: 400, code: 'VALIDATION_ERROR' })
  console.log('Passed real Django HTTP contracts: registration, login, /me, refresh rotation, customer/lead list/create/edit, lead status filter and tenant isolation.')
  if (process.argv.includes('--serve')) {
    console.log('Isolated browser-check backend: ' + origin + ' (database disappears when stopped)')
    if (qa) console.log('Disposable Accounts browser-check users: ' + JSON.stringify(qa))
    await new Promise(() => {})
  }
} finally {
  stop()
}
