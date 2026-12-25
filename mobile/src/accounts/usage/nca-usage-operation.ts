import * as z from 'zod'
import type { NcaUsageSnapshot } from '../../../../src/shared/agent-usage/nca-usage'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

const plan = z.enum(['AP', 'TP'])
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const amount = z.discriminatedUnion('unit', [
  z.object({
    plan,
    unit: z.literal('quota'),
    amount: z.number().finite().nonnegative(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    period: z.string().regex(/^[a-z_0-9-]{0,32}$/)
  }),
  z.object({
    plan,
    unit: z.literal('tokens'),
    amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    start: day.optional(),
    end: day.optional()
  })
])

// Discard unexpected fields at the transport boundary. A failed read must not surface old amounts.
export const ncaUsageReply = z.object({
  ncaUsage: z
    .object({
      status: z.enum(['ok', 'signed-out', 'unavailable']),
      updatedAt: z.number().int().nonnegative().max(8_640_000_000_000_000),
      amounts: z.array(amount).max(64)
    })
    .refine((value) =>
      value.status === 'ok' ? value.amounts.length > 0 : value.amounts.length === 0
    )
    .nullable()
})

const usageOperation = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'accounts.nca-usage',
    method: 'accounts.ncaUsage',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('usage', ncaUsageReply)
  })
)

export async function readMobileNcaUsage(
  client: RpcClient,
  signal?: AbortSignal
): Promise<NcaUsageSnapshot | null> {
  const result = await usageOperation.request(
    client,
    {},
    {
      timeoutMs: 20_000,
      failWhenDisconnected: true,
      signal
    }
  )
  if (signal?.aborted) {
    return null
  }
  if (!result.ok && isMobileMethodUnavailableError(result.error.code, result.error.message)) {
    return null
  }
  return usageOperation.interpret(result).ncaUsage
}
