import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { NcaUsageSnapshot } from '../../../../src/shared/agent-usage/nca-usage'
import { useAppActive, useNow } from '../../hooks/use-now'
import { useRouteShown } from '../../navigation/route-shown'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { readMobileNcaUsage } from './nca-usage-operation'

type Reading = {
  hostId: string
  client: RpcClient
  connection: string
  snapshot: NcaUsageSnapshot | null
}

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
  const tick = useNow(120_000, enabled)
  const [reading, setReading] = useState<Reading>()
  const pending = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    if (!client || !hostId || !connection) {
      return
    }
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    const result = await readMobileNcaUsage(client, request.signal).catch(() => undefined)
    if (request.signal.aborted || connection !== connectionKey(client)) {
      return
    }
    const unavailable: NcaUsageSnapshot = {
      status: 'unavailable',
      updatedAt: Date.now(),
      amounts: []
    }
    setReading((previous) => {
      const wasAvailable =
        previous?.client === client &&
        previous.hostId === hostId &&
        previous.connection === connection &&
        previous.snapshot
      const snapshot = result === undefined ? (wasAvailable ? unavailable : null) : result
      return { hostId, client, connection, snapshot }
    })
  }, [hostId, client, connection])
  useEffect(() => {
    if (enabled) {
      void refresh()
    } else {
      setReading(undefined)
    }
    return () => pending.current?.abort()
  }, [enabled, refresh, tick])
  const current =
    enabled &&
    reading &&
    reading.hostId === hostId &&
    reading.client === client &&
    reading.connection === connection
  return { snapshot: current ? reading.snapshot : null, refresh, loaded: Boolean(current) }
}
