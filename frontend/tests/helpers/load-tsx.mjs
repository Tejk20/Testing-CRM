import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { transformWithOxc } from 'vite'

// Compile existing TSX in memory with Vite's installed transformer; no extra test library/files are generated.
const compiled = new Map()
async function moduleUrl(url) {
  if (compiled.has(url.href)) return compiled.get(url.href)
  const operation = (async () => {
    const source = await readFile(url, 'utf8')
    let { code } = await transformWithOxc(source, fileURLToPath(url), { jsx: { runtime: 'automatic', development: false } })
    const specifiers = [...new Set([...code.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]))]
    for (const specifier of specifiers) {
      const local = specifier.startsWith('@/') ? new URL('../../src/' + specifier.slice(2), import.meta.url) : specifier.startsWith('.') ? new URL(specifier, url) : null
      const resolved = local ? local.pathname.endsWith('.tsx') ? await moduleUrl(local) : local.href : import.meta.resolve(specifier)
      code = code.replaceAll('"' + specifier + '"', JSON.stringify(resolved)).replaceAll("'" + specifier + "'", JSON.stringify(resolved))
    }
    return 'data:text/javascript;base64,' + Buffer.from(code + '\n//# sourceURL=' + url.href).toString('base64')
  })()
  compiled.set(url.href, operation)
  return operation
}
export async function loadTsx(url) { return import(await moduleUrl(url)) }
