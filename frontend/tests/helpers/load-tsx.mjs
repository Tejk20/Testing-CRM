import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { transformWithOxc } from 'vite'

// Compile existing TSX in memory with Vite's installed transformer; no extra test library/files are generated.
const compiled = new Map()
async function moduleUrl(url) {
  if (compiled.has(url.href)) return compiled.get(url.href)
  const operation = (async () => {
    let source = await readFile(url, 'utf8')
    // Node SSR has no Vite env; use the same unset configuration defaults for presentation tests.
    if (url.pathname.endsWith('/config/env.ts')) source = source.replaceAll('import.meta.env.', 'import.meta.env?.')
    let { code } = await transformWithOxc(source, fileURLToPath(url), { jsx: { runtime: 'automatic', development: false } })
    const specifiers = [...new Set([...code.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]))]
    for (const specifier of specifiers) {
      const local = specifier.startsWith('@/') ? new URL('../../src/' + specifier.slice(2), import.meta.url) : specifier.startsWith('.') ? new URL(specifier, url) : null
      const compileLocal = local && (local.pathname.endsWith('.tsx') || ['/config/env.ts', '/config/api.ts', '/hooks/useDocumentTitle.ts'].some((path) => local.pathname.endsWith(path)))
      const resolved = local ? compileLocal ? await moduleUrl(local) : local.href : import.meta.resolve(specifier)
      code = code.replaceAll('"' + specifier + '"', JSON.stringify(resolved)).replaceAll("'" + specifier + "'", JSON.stringify(resolved))
    }
    return 'data:text/javascript;base64,' + Buffer.from(code + '\n//# sourceURL=' + url.href).toString('base64')
  })()
  compiled.set(url.href, operation)
  return operation
}
export async function loadTsx(url) { return import(await moduleUrl(url)) }
