import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { restoreStoredHostQueries } from '../../query/host-query-persistence'
import { NCA_FRESH_MS, ncaUsageKey } from './nca-usage-cache'
import { useAppActive, useNow } from '../../hooks/use-now'
import { useRouteShown } from '../../navigation/route-shown'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { readMobileNcaUsage } from './nca-usage-operation'

function connectionKey(client: RpcClient | null): string | null {
  return client?.getState() === 'connected'
    ? `${client.getGeneration?.() ?? 0}/${client.getLastConnectedAt() ?? 0}`
    : null
}

// A reconnect or path migration can keep the same logical client.
function useConnectionKey(client: RpcClient | null) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const stopState = client?.onStateChange(notify)
      const stopPath = client?.onConnectionPathChange?.(notify)
      return () => {
        stopState?.()
        stopPath?.()
      }
    },
    [client]
  )
  const read = useCallback(() => connectionKey(client), [client])
  return useSyncExternalStore(subscribe, read, read)
}

export function useMobileNcaUsage(
  hostId: string | undefined,
  client: RpcClient | null,
  active: boolean
) {
  const shown = useRouteShown()
  const foreground = useAppActive()
  const connection = useConnectionKey(active && shown && foreground ? client : null)
  const enabled = !!connection && !!hostId
  const queryClient = useQueryClient()
  const key = useMemo(() => ncaUsageKey(hostId ?? ''), [hostId])
  // We own freshness here. Host-wide reconnect invalidation must not force a quota poll.
  const { data, refetch, isError } = useQuery({
    queryKey: key.queryKey,
    enabled: false,
    retry: false,
    gcTime: Infinity,
    meta: { persist: key.persist },
    queryFn: async ({ signal }) => {
      if (!client || !connection) {
        throw new Error('Not connected')
      }
      const result = await readMobileNcaUsage(client, signal)
      if (signal.aborted || connection !== connectionKey(client)) {
        throw new Error('Connection changed')
      }
      if (result?.status === 'unavailable' && queryClient.getQueryData(key.queryKey)) {
        throw new Error('Usage temporarily unavailable')
      }
      // A sign-out or a host without NCA must replace the previous account's amounts.
      return result
    }
  })
  const refresh = useCallback(async () => {
    if (enabled) {
      await refetch({ cancelRefetch: false })
    }
  }, [enabled, refetch])
  const tick = useNow(30_000, enabled)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let current = true
    void restoreStoredHostQueries(queryClient, [key]).then(() => {
      if (!current) {
        return
      }
      const state = queryClient.getQueryState(key.queryKey)
      const last = Math.max(state?.dataUpdatedAt ?? 0, state?.errorUpdatedAt ?? 0)
      const age = Date.now() - last
      if (!last || age < 0 || age >= NCA_FRESH_MS) {
        void refresh()
      }
    })
    return () => {
      current = false
    }
  }, [queryClient, key, enabled, connection, refresh, tick])
  return {
    snapshot: hostId ? (data ?? null) : null,
    refresh,
    loaded: data !== undefined || isError
  }
}
