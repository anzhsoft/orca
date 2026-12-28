import { hostQueryKey } from '../../query/host-query-key'
import { ncaUsageReply } from './nca-usage-operation'

// Only the normalized totals enter the paired computer's device store.
export const ncaUsageKey = (hostId: string) => ({
  queryKey: hostQueryKey(hostId, 'accounts.ncaUsage', { exec: 'local' }, {}),
  persist: { version: 1, dataSchema: ncaUsageReply.shape.ncaUsage }
})

export const NCA_FRESH_MS = 120_000
