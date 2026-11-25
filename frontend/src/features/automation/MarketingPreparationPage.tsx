import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { ActionCenter } from './ActionCenter.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { createMarketingService } from './marketingService.ts'
import type { DemoReport, MarketingConfiguration, MarketingOverview, RulePreview } from './marketingService.ts'

const button = 'min-h-10 rounded-md border border-line px-3 text-sm disabled:opacity-50'
const field = 'w-full rounded-md border border-line bg-paper p-2 text-ink'
const providers: Record<string, string> = { ga4: 'Google Analytics 4', search_console: 'Google Search Console', clarity: 'Microsoft Clarity', bing_ai: 'Bing AI visibility' }

export function MarketingPreparationPage() {
  const { identity } = useLiveSession()
  return <MarketingPreparation key={identity?.user.id + ':' + identity?.organization.id} />
}

function MarketingPreparation() {
  const { session } = useLiveSession()
  const api = useMemo(() => createMarketingService(session.client), [session])
  const [data, setData] = useState<MarketingOverview | null>(null)
  const [config, setConfig] = useState<MarketingConfiguration>({ website_url: '', ga4_property_id: '', search_console_property: '', version: 0 })
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState<DemoReport | null>(null), [preview, setPreview] = useState<RulePreview | null>(null)
  const [start, setStart] = useState(''), [end, setEnd] = useState('')
  const [upload, setUpload] = useState<File | null>(null), [eventName, setEventName] = useState('generate_lead')
  const alive = useRef(true), locked = useRef(false)
  const load = useCallback(async (signal?: AbortSignal) => {
    const overview = await api.overview(signal)
    if (alive.current && !signal?.aborted) { setData(overview); setConfig(overview.configuration) }
  }, [api])
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    void load(controller.signal).catch((cause: unknown) => { if (!controller.signal.aborted) setError(djangoErrorMessage(cause)) })
    return () => { alive.current = false; controller.abort() }
  }, [load])
  async function action(work: () => Promise<void>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError(''); setNotice('')
    try { await work() } catch (cause) { if (alive.current) setError(djangoErrorMessage(cause)) }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }
  return <PageFrame title="Marketing performance preparation" description="Prepare website analytics and SEO reporting during development. This module is separate from the existing CRM workflows." width="full" showStageNote={false}>
    <div className="space-y-6">
      <ActionCenter collapsible section="marketing" />
      <div role="note" className="rounded border border-gold/40 bg-gold/10 p-4 text-sm"><strong>Predeployment · live analytics not connected.</strong> No tracking code has been installed. Website traffic, search rankings and AI citations are unavailable until their sources are configured and authorized. Gmail authorization does not grant analytics access.</div>
      {error && <p role="alert" className="rounded border border-red-400 p-3 text-sm">{error}</p>}{notice && <p role="status" className="rounded border p-3 text-sm">{notice}</p>}
      {!data && !error && <p>Loading preparation workspace…</p>}
      {data && <>
        <SectionCard disclosure={{ initiallyOpen: true }} title="Connection preparation" description="Saving identifiers does not connect an account, verify a website or send an external request.">
          <div className="grid gap-3 sm:grid-cols-2">{data.connections.map((connection) => <div className="rounded border border-line p-3 text-sm" key={connection.provider}><strong>{providers[connection.provider]}</strong><p>Not connected · authorization/setup after deployment</p></div>)}</div>
          {data.can_manage ? <form className="mt-5 space-y-3" onSubmit={(event) => { event.preventDefault(); void action(async () => { const result = await api.configure(config); await load(); if (alive.current) { setNotice(result.message); setDemo(null); setPreview(null) } }) }}>
            <label className="block text-sm">Public website origin<input className={field} type="url" required placeholder="https://your-company.example" value={config.website_url} disabled={busy} onChange={(event) => setConfig({ ...config, website_url: event.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">GA4 property ID (optional)<input className={field} inputMode="numeric" placeholder="Numeric property ID, not G-…" value={config.ga4_property_id} disabled={busy} onChange={(event) => setConfig({ ...config, ga4_property_id: event.target.value })} /></label>
              <label className="text-sm">Search Console property (optional)<input className={field} placeholder="sc-domain:your-company.example" value={config.search_console_property} disabled={busy} onChange={(event) => setConfig({ ...config, search_console_property: event.target.value })} /></label></div>
            <p className="text-xs text-muted">Enter the public marketing website, not private CRM inbox or administration pages. Never enter API keys, client secrets or tokens here.</p>
            <button className={button} disabled={busy}>Save setup only</button>
          </form> : <p className="mt-4 text-sm">Read-only access. Website: {data.configuration.website_url || 'not configured'}. CEO/Admin manage setup and audit imports.</p>}
        </SectionCard>
        <SectionCard disclosure={{}} title="Website traffic preview" description="Real traffic remains unavailable. Load the synthetic demo explicitly to inspect the reporting layout.">
          <div className="flex flex-wrap items-end gap-3"><label className="text-sm">From<input className={field} type="date" value={start} disabled={busy} onChange={(event) => { setStart(event.target.value); setDemo(null) }} /></label><label className="text-sm">To<input className={field} type="date" value={end} disabled={busy} onChange={(event) => { setEnd(event.target.value); setDemo(null) }} /></label>
            <button type="button" className={button} disabled={busy} onClick={() => { void action(async () => { const result = await api.demo(start, end); if (alive.current) setDemo(result) }) }}>Load synthetic demo</button>{demo && <button type="button" className={button} onClick={() => setDemo(null)}>Hide demo</button>}</div>
          {demo ? <div className="mt-4 space-y-4 rounded border border-gold/40 p-4"><p className="font-semibold">{demo.message}</p><dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[['Active users', 'active_users'], ['Sessions', 'sessions'], ['Enquiries', 'enquiries'], ['Organic clicks', 'organic_clicks'], ['Search impressions', 'impressions'], ['Enquiry rate (%)', 'enquiry_rate_percent']].map(([label, key]) => <div className="rounded border border-line p-3" key={key}><dt className="text-xs text-muted">{label} · DEMO</dt><dd className="mt-1 text-xl font-semibold">{demo.totals[key!]}</dd></div>)}</dl>
            <HorizontalBarChart label="Synthetic daily active users — not real website traffic" data={demo.daily.map((row) => ({ id: row.date, label: row.date, value: row.active_users }))} formatValue={(value) => String(value ?? '—')} chronological unitLabel="synthetic active users" valueLabel="Demo values" />
          </div> : <p className="mt-4 text-sm text-muted">Live visitors, conversion figures, competitor rankings and AI visibility: not connected. Missing data is not shown as zero traffic.</p>}
        </SectionCard>
        <SectionCard disclosure={{}} title="Technical SEO audit import" description="Import a Screaming Frog internal CSV export (UTF-8, at most 1 MiB and 500 URL rows). No crawler runs from the CRM.">
          {data.can_manage && <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (upload) void action(async () => { const result = await api.importAudit(upload); await load(); if (alive.current) { setPreview(null); setNotice(result.duplicate ? 'This CSV was already imported; no duplicate audit was created.' : 'Audit imported. These are uploaded findings, not live traffic or a verified website ranking.') } }) }}>
            <label className="block text-sm">Screaming Frog CSV<input className="mt-2 block w-full text-sm" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => setUpload(event.target.files?.[0] ?? null)} /></label><button className={button} disabled={busy || !upload || !data.configuration.website_url}>Import audit</button>
            <p className="text-xs text-muted">Required columns: Address, Status Code, Content Type. Optional checks use Title 1, Meta Description 1 and H1-1. Only the configured hostname is included; stored URLs omit query strings.</p>
          </form>}
          {data.latest_audit ? <div className="mt-4 space-y-3"><p className="text-sm font-semibold">Uploaded audit · {data.latest_audit.urls_scanned} unique URLs · {new Date(data.latest_audit.created_at).toLocaleString()}</p>
            <dl className="flex flex-wrap gap-4 text-sm">{Object.entries(data.latest_audit.counts).map(([key, value]) => <div key={key}><dt>{key.replaceAll('_', ' ')}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
            {data.latest_audit.missing_check_columns.length > 0 && <p className="text-sm">Checks skipped because columns were absent: {data.latest_audit.missing_check_columns.join(', ')}.</p>}
            <ul className="max-h-72 space-y-2 overflow-auto text-sm">{data.latest_audit.findings.map((item, index) => <li className="break-words rounded border border-line p-2" key={index}>{item.issue.replaceAll('_', ' ')} · {item.url} · HTTP {item.status_code}</li>)}</ul>{data.latest_audit.findings_truncated && <p className="text-xs">Showing the first 200 findings; counts include all imported findings.</p>}
          </div> : <p className="mt-4 text-sm text-muted">No audit imported for the configured website.</p>}
        </SectionCard>
        <SectionCard disclosure={{}} title="Tracking event definitions" description="Prepared event contracts only. No production tracking, session recording or event collection is active.">
          <ul className="space-y-3 text-sm">{data.events.map((event) => <li key={event.name}><strong>{event.name}</strong> — {event.purpose}<p className="text-xs text-muted">Allowed system fields: {event.properties.join(', ')}</p></li>)}</ul>
          <div className="mt-4 flex flex-wrap gap-3"><label className="text-sm">Validate a synthetic event<select className={field} value={eventName} onChange={(event) => setEventName(event.target.value)}>{data.events.map((event) => <option key={event.name}>{event.name}</option>)}</select></label>
            <button type="button" className={button} disabled={busy} onClick={() => { void action(async () => { const result = await api.validateEvent(eventName, { channel: 'email', page_path: '/offers' }); if (alive.current) setNotice(result.message) }) }}>Validate sample without sending</button></div>
        </SectionCard>
        <SectionCard disclosure={{}} title="Automation rule dry run" description="Preview proposed work only. Existing task automations remain unchanged; these rules do not create tasks, notifications or emails.">
          <ul className="space-y-3 text-sm">{data.rules.map((rule) => <li key={rule.key}><strong>{rule.label}</strong><p>{rule.condition}</p><p className="text-xs text-muted">Source: {rule.source} · Proposed owner: {rule.department} · Dry run only</p></li>)}</ul>
          <button type="button" className={button + ' mt-4'} disabled={busy} onClick={() => { void action(async () => { const value = await api.preview(); if (alive.current) setPreview(value) }) }}>Preview rules without executing</button>
          {preview && <div className="mt-4 space-y-2 rounded border border-gold/40 p-3 text-sm"><strong>Dry run only · zero tasks, notifications and emails created</strong>{preview.evaluations.map((result) => <p key={result.rule}>{result.rule.replaceAll('_', ' ')} · Source: {result.source.replaceAll('_', ' ')} · {result.action}</p>)}</div>}
        </SectionCard>
        <SectionCard disclosure={{}} title="After-deployment checklist" description="Configuration preparation is complete when identifiers are saved; live integration still requires these steps.">
          <ol className="list-decimal space-y-2 pl-5 text-sm"><li>Deploy the public website and configure appropriate consent and tracking.</li><li>Verify ownership in Search Console and create the GA4 property/data stream.</li><li>Implement and authorize separate read-only analytics connectors; store their credentials securely.</li><li>Enable scheduled reporting, validate attribution and collect real data before activating rules.</li></ol>
          <ul className="mt-4 space-y-2 text-xs text-muted">{data.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
        </SectionCard>
      </>}
    </div>
  </PageFrame>
}
