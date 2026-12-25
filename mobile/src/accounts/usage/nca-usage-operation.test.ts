import { expect, it } from 'vitest'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import { ncaUsageReply, readMobileNcaUsage } from './nca-usage-operation'

const quota = { plan: 'AP', unit: 'quota', amount: 0, currency: 'USD', period: 'subscribe_window' }
const tokens = { plan: 'TP', unit: 'tokens', amount: 123, start: '2026-12-01', end: '2026-12-25' }
const reading = { status: 'ok', updatedAt: 1234, amounts: [quota, tokens] }

it('reads only used amounts for this connection, including zero and the token fallback', async () => {
  const client = createFakeRpcClient()
  const result = readMobileNcaUsage(client)
  const request = client.requests[0]
  expect(request.method).toBe('accounts.ncaUsage')
  expect(request.args[1]).toEqual({})
  expect(request.args[2]).toMatchObject({ failWhenDisconnected: true })
  request.resolve({
    id: '1',
    ok: true,
    result: {
      ncaUsage: { ...reading, account: 'unused', amounts: [{ ...quota, remaining: 20 }, tokens] }
    }
  })
  await expect(result).resolves.toEqual(reading)
})

it.each(['method_not_found', 'forbidden'])('hides unsupported hosts (%s)', async (code) => {
  const client = createFakeRpcClient()
  const result = readMobileNcaUsage(client)
  client.requests[0].resolve({ id: '1', ok: false, error: { code, message: 'unavailable' } })
  await expect(result).resolves.toBeNull()
})

it('ignores a late reading after switching hosts', async () => {
  const client = createFakeRpcClient()
  const abort = new AbortController()
  const result = readMobileNcaUsage(client, abort.signal)
  abort.abort()
  client.requests[0].resolve({ id: '1', ok: true, result: { ncaUsage: reading } })
  await expect(result).resolves.toBeNull()
})

it('disallows stale or invalid amounts, and permits a missing installation', () => {
  expect(ncaUsageReply.safeParse({ ncaUsage: null }).success).toBe(true)
  for (const status of ['signed-out', 'unavailable']) {
    expect(ncaUsageReply.safeParse({ ncaUsage: { ...reading, status } }).success).toBe(false)
    expect(ncaUsageReply.safeParse({ ncaUsage: { ...reading, status, amounts: [] } }).success).toBe(
      true
    )
  }
  for (const amounts of [[], [{ ...quota, currency: '?' }], [{ ...tokens, amount: -1 }]]) {
    expect(ncaUsageReply.safeParse({ ncaUsage: { ...reading, amounts } }).success).toBe(false)
  }
})
