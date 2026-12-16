import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..')

interface DataManifest {
  buildId: string
  index: { file: string; sha256: string }
}

function readBuildManifest(): DataManifest {
  const p = path.join(here, 'public', 'data', 'manifest.json')
  try {
    return JSON.parse(fs.readFileSync(p, 'utf-8')) as DataManifest
  } catch {
    return { buildId: 'dev', index: { file: 'data/index.json', sha256: 'dev' } }
  }
}

/** 调用 Python 脚本，不因退出码非零抛错，把标准输出和标准错误合并返回。 */
function runPythonResult(args: string[]): { ok: boolean; output: string } {
  const r = spawnSync('python', args, {
    cwd: repoRoot,
    encoding: 'utf-8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    windowsHide: true,
  })
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || (r.error ? String(r.error.message) : '')
  return { ok: r.status === 0, output }
}

/** 本地审核页接口：只在 vite 开发服务器中启用。 */
function reviewApiPlugin(): Plugin {
  return {
    name: 'local-review-api',
    configureServer(server) {
      const charsDir = path.join(repoRoot, 'data', 'chars')

      const loadEntries = () => {
        const entries: Record<string, unknown>[] = []
        if (!fs.existsSync(charsDir)) return entries
        for (const name of fs.readdirSync(charsDir)) {
          if (!name.endsWith('.json')) continue
          try {
            entries.push(JSON.parse(fs.readFileSync(path.join(charsDir, name), 'utf-8')))
          } catch {
            /* 忽略损坏文件，校验脚本会报告 */
          }
        }
        return entries
      }

      const loadReports = () => {
        const p = path.join(repoRoot, 'reports', 'validation.json')
        try {
          return JSON.parse(fs.readFileSync(p, 'utf-8')) as { issues: { char?: string }[] }
        } catch {
          return { issues: [] }
        }
      }

      server.middlewares.use('/api/review/list', (_req, res) => {
        const entries = loadEntries() as Record<string, unknown>[]
        const report = loadReports()
        const issuesByChar = new Map<string, unknown[]>()
        for (const issue of report.issues) {
          const ch = issue.char
          if (!ch) continue
          const list = issuesByChar.get(ch) ?? []
          list.push(issue)
          issuesByChar.set(ch, list)
        }
        const reviewable = entries
          .filter((e) => {
            const readings = (e.readings ?? []) as { meanings?: unknown[]; words?: unknown[]; sentences?: unknown[] }[]
            const placeholder = e.status === 'draft' && String(e.notes ?? '').startsWith('占位初稿') && readings.every((r) => !r.meanings?.length && !r.words?.length && !r.sentences?.length)
            return !placeholder
          })
          .map((e) => ({ entry: e, issues: issuesByChar.get(String(e.char)) ?? [] }))
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ ok: true, items: reviewable }))
      })

      server.middlewares.use('/api/review/action', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end(JSON.stringify({ ok: false, error: '只支持提交操作' }))
          return
        }
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => chunks.push(c))
        req.on('end', () => {
          const send = (status: number, body: Record<string, unknown>) => {
            res.statusCode = status
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify(body))
          }
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, string>
            const action = payload.action
            const ch = payload.char ?? ''
            if (!ch || Array.from(ch).length !== 1) return send(400, { ok: false, error: '汉字无效' })

            if (action === 'save') {
              const file = path.join(charsDir, `${ch.codePointAt(0)!.toString(16).padStart(4, '0')}.json`)
              if (!fs.existsSync(file)) return send(404, { ok: false, error: '找不到单字文件' })
              const current = JSON.parse(fs.readFileSync(file, 'utf-8')) as { status?: string; char?: string }
              if (current.status !== 'draft') return send(409, { ok: false, error: '只有草案可以直接保存；已审或已发布条目请先重新打开。' })
              let next: { char?: string }
              try {
                next = JSON.parse(payload.entry ?? '')
              } catch {
                return send(400, { ok: false, error: 'JSON 格式有误，无法解析。' })
              }
              if (next.char !== ch) return send(400, { ok: false, error: '保存内容中的汉字与当前条目不匹配。' })
              fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf-8')
              const validated = runPythonResult(['scripts/validate.py'])
              return send(200, {
                ok: true,
                output: validated.output,
                warning: validated.ok ? '' : '校验未通过，请根据上面的提示继续修改草案。',
              })
            }

            const pyArgs = ['scripts/review.py', '--char', ch]
            if (action === 'approve') {
              pyArgs.push('--approve', '--status', payload.status === 'published' ? 'published' : 'checked', '--reviewer', payload.reviewer || '')
              if (payload.date) pyArgs.push('--date', payload.date)
            } else if (action === 'reject') {
              pyArgs.push('--reject', '--reason', payload.reason || '', '--reviewer', payload.reviewer || '')
              if (payload.date) pyArgs.push('--date', payload.date)
            } else if (action === 'reopen') {
              pyArgs.push('--reopen')
              if (payload.date) pyArgs.push('--date', payload.date)
            } else {
              return send(400, { ok: false, error: '未知操作' })
            }
            const result = runPythonResult(pyArgs)
            if (!result.ok) {
              return send(400, { ok: false, error: result.output || '操作失败' })
            }
            runPythonResult(['scripts/validate.py'])
            return send(200, { ok: true, output: result.output })
          } catch (err) {
            return send(500, { ok: false, error: '审核操作失败：' + String((err as Error).message || err) })
          }
        })
      })
    },
  }
}

const dataManifest = readBuildManifest()

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    reviewApiPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['licenses/ARPHICPL.TXT'],
      manifest: {
        name: '汉字小字典',
        short_name: '汉字字典',
        description: '免费、纯中文、手机优先的常用汉字字典：查字、听音、看笔顺、读例句。',
        lang: 'zh-CN',
        dir: 'ltr',
        theme_color: '#0f6b66',
        background_color: '#fbf7ef',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        globIgnores: ['**/data/**', '**/audio/**', '**/strokes/**', '**/licenses/**'],
        additionalManifestEntries: [
          { url: 'data/manifest.json', revision: dataManifest.buildId },
          { url: dataManifest.index.file.replace(/^\/+/, ''), revision: dataManifest.index.sha256 || dataManifest.buildId },
          { url: 'data/radicals.json', revision: dataManifest.buildId },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/api\//, /\/data\//, /\/audio\//, /\/strokes\//],
        runtimeCaching: [
          {
            urlPattern: /\/data\/chars\/[^/]+\.json$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'hz-chars',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 500, maxAgeSeconds: 60 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /\/strokes\/[^/]+\.json$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hz-strokes',
              expiration: { maxEntries: 700, maxAgeSeconds: 60 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/audio\/[^/]+\.mp3$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'hz-audio',
              expiration: { maxEntries: 1200, maxAgeSeconds: 60 * 24 * 3600, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/data\/words\/[^/]+\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'hz-words',
              expiration: { maxEntries: 300, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: /\/data\/shards\/[^/]+\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'hz-shards',
              expiration: { maxEntries: 400, maxAgeSeconds: 30 * 24 * 3600 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  server: { port: 5173 },
  preview: { port: 4173 },
  build: { target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 900 },
})
