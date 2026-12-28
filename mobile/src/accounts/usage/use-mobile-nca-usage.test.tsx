import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import {
  createFakeRpcClient,
  rpcSuccess
} from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import { createHostQueryPersistence } from '../../query/host-query-persistence'
import type { OrcaQueryStoreBackend } from '../../device-store/query-storage'
import { useMobileNcaUsage } from './use-mobile-nca-usage'
import { ncaUsageKey } from './nca-usage-cache'

vi.mock('../../hooks/use-now', () => ({ useNow: () => 1, useAppActive: () => true }))
vi.mock('../../navigation/route-shown', () => ({ useRouteShown: () => true }))

it('restores only this host and keeps the previous total until a successful replacement or sign-out', async () => {
  const storage = new Map<string, string>()
  const backend: OrcaQueryStoreBackend = {
    hostId: 'a',
    read: async (keys) => ({ status: 'ok', values: keys.map((k) => storage.get(k) ?? null) }),
    write: async (ops) => {
      for (const op of ops) {
        if (op.value === null) {
          storage.delete(op.key)
        } else {
          storage.set(op.key, op.value)
        }
      }
      return { written: true }
    }
  }
  const phone = createFakeRpcClient()
  const reading = (amount: number) => ({
    status: 'ok',
    updatedAt: 123,
    amounts: [{ unit: 'tokens', plan: 'TP', amount }]
  })
  let current: ReturnType<typeof useMobileNcaUsage>
  function Reader({ host }: { host: string }) {
    current = useMobileNcaUsage(host, phone, true)
    return null
  }
  let app: ReactTestRenderer
  const screen = (cache: QueryClient, host: string) => (
    <QueryClientProvider client={cache}>
      <Reader host={host} />
    </QueryClientProvider>
  )
  const first = new QueryClient()
  const store = createHostQueryPersistence(first, backend)
  await act(async () => {
    app = create(screen(first, 'a'))
  })
  await act(async () => {
    phone.requests[0].resolve(rpcSuccess('1', { ncaUsage: reading(17) }))
  })
  await store.flush()
  await act(async () => app.unmount())
  store.stop()
  first.clear()
  expect(storage.size).toBe(1)
  const cache = new QueryClient()
  const next = createHostQueryPersistence(cache, backend)
  await next.restore([ncaUsageKey('a')])
  await act(async () => {
    app = create(screen(cache, 'a'))
  })
  expect(current!.snapshot).toEqual(reading(17))
  expect(phone.requests).toHaveLength(1)
  const update = current!.refresh()
  expect(current!.snapshot).toEqual(reading(17))
  await act(async () => {
    phone.requests[1].reject(new Error('offline'))
    await update
  })
  expect(cache.getQueryData(ncaUsageKey('a').queryKey)).toEqual(reading(17))
  await act(async () => {
    app.update(screen(cache, 'b'))
  })
  expect(current!.snapshot).toBeNull()
  await act(async () => {
    app.update(screen(cache, 'a'))
  })
  expect(current!.snapshot).toEqual(reading(17))
  const signOut = current!.refresh()
  const signedOut = { status: 'signed-out', updatedAt: 456, amounts: [] }
  await act(async () => {
    phone.requests.at(-1)?.resolve(rpcSuccess('2', { ncaUsage: signedOut }))
    await signOut
  })
  expect(cache.getQueryData(ncaUsageKey('a').queryKey)).toEqual(signedOut)
  await act(async () => app.unmount())
  next.stop()
  cache.clear()
})
