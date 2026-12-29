/// <reference types="jest" />

/**
 * API tests of the limits that guard the API itself, against the built app.
 * Needs `pnpm docker:deps`, `pnpm db:migrate` and `pnpm build`.
 */

import { spawnSync } from 'child_process'
import { type AddressInfo, connect, createServer, type Server, type Socket } from 'net'
import { join } from 'path'

import { config } from 'dotenv'

import { type App, newEmail, post, signUpBody, startApp } from './helpers'

config({ quiet: true })

describe('Production settings', () => {
  it('refuses to start with the default password of the API reference', () => {
    const { status, stderr, stdout } = spawnSync('node', [join(__dirname, '../dist/main.js')], {
      env: { ...process.env, NODE_ENV: 'production', API_ADMIN_PASSWORD: 'password' },
      encoding: 'utf8',
      timeout: 20_000,
    })

    expect(status).not.toBe(0)
    expect(`${stdout}${stderr}`).toContain('Set your own API_ADMIN_PASSWORD')
  })
})

describe('Rate limit behind a proxy', () => {
  let app: App

  beforeAll(async () => {
    app = await startApp({ DISABLE_RATE_LIMITING: 'false', CLIENT_IP_HEADER: 'x-real-ip' })
  })

  afterAll(() => app.stop())

  const remaining = async (client: string): Promise<number> => {
    const response = await fetch(`${app.url}/health/http`, {
      headers: { 'X-Real-IP': client },
    })

    return Number(response.headers.get('ratelimit-remaining'))
  }

  it('counts each client behind the proxy on its own', async () => {
    const first = await remaining('203.0.113.1')

    expect(await remaining('203.0.113.1')).toBe(first - 1)
    expect(await remaining('203.0.113.2')).toBe(first)
  })
})

describe('Size of a request body', () => {
  const large = JSON.stringify({ padding: 'x'.repeat(200_000) })
  let app: App

  beforeAll(async () => {
    app = await startApp()
  })

  afterAll(() => app.stop())

  const status = async (path: string): Promise<number> =>
    (
      await fetch(`${app.url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: large,
      })
    ).status

  it('is small everywhere but the import of a statement', async () => {
    expect(await status('/api/v1/auth/sign-in')).toBe(413)
    // Read, then refused for the missing token
    expect(await status('/api/v1/imports')).toBe(401)
  })
})

describe('Redis going away', () => {
  const sockets = new Set<Socket>()
  const target = new URL(process.env.REDIS_URL!)
  let proxy: Server
  let port: number
  let app: App

  const listen = (at: number): Promise<void> =>
    new Promise((resolve) => {
      proxy = createServer((client) => {
        const redis = connect(Number(target.port || 6379), target.hostname)
        for (const socket of [client, redis]) {
          sockets.add(socket)
          socket.on('error', () => socket.destroy())
        }
        client.pipe(redis).pipe(client)
      })
      proxy.listen(at, resolve)
    })

  const cut = (): void => {
    proxy.close()
    sockets.forEach((socket) => socket.destroy())
    sockets.clear()
  }

  beforeAll(async () => {
    await listen(0)
    port = (proxy.address() as AddressInfo).port
    app = await startApp({ REDIS_URL: `redis://localhost:${port}${target.pathname}` })
  })

  afterAll(() => {
    app.stop()
    cut()
  })

  it('is reconnected to after a long outage', async () => {
    cut()
    // Longer than the three attempts after which the client used to give up
    await new Promise((resolve) => setTimeout(resolve, 9_000))
    await listen(port)
    await new Promise((resolve) => setTimeout(resolve, 3_000))

    const { status } = await post(app, 'sign-up', signUpBody(newEmail('redis')))

    expect(status).toBe(201)
    expect(
      (await post(app, 'sign-in', { email: newEmail('redis'), password: 'Wr0ngPassword' })).status,
    ).toBe(401)
  }, 30_000)
})
