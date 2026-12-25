import { useCallback, useContext, useMemo } from 'react'
import type { AgentSessionAccountUsage } from '../../../../../src/shared/agent-session/lifecycle/accounts/agent-session-account-usage'
import { AGENT_SESSION_PHONE_ACCOUNT_USAGE_RUNTIME_CAPABILITY } from '../../../../../src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import {
  WorkspaceServerContext,
  useRouteRelaysCapability
} from '../../../worktree/execution-hosts/workspace-server-context'
import type { MobileStructuredAgentSessionArgs } from '../agent-session/mobile-structured-agent-session-contract'
import { callAgentSession } from '../agent-session/mobile-structured-agent-session-rpc'

// The host gives Codex 40 s to answer.
const ACCOUNT_USAGE_TIMEOUT_MS = 45_000

export type MobileStructuredAccountUsage =
  | { kind?: 'session'; read: () => Promise<AgentSessionAccountUsage> }
  | { kind: 'nca'; client: RpcClient; hostId: string; sessionId: string }

/** A chat account belongs to the session. NCA instead reports the paired computer's active account. */
export function useMobileStructuredAccountUsage(
  session: Pick<
    MobileStructuredAgentSessionArgs,
    | 'client'
    | 'sessionId'
    | 'hostSupport'
    | 'enabled'
    | 'connected'
    | 'hostId'
    | 'pairedHostClient'
    | 'worktreeId'
  >,
  reported: boolean,
  agent: string | null
): MobileStructuredAccountUsage | null {
  const { client, sessionId, hostId, worktreeId } = session
  const server = useContext(WorkspaceServerContext)
  const directNca =
    agent === 'nca' &&
    session.enabled &&
    session.connected &&
    server === undefined &&
    client !== null &&
    client === session.pairedHostClient &&
    !client.requestRoute?.({}).intermediary &&
    !!worktreeId &&
    !worktreeId.startsWith('shared:')
  const relayed = useRouteRelaysCapability(AGENT_SESSION_PHONE_ACCOUNT_USAGE_RUNTIME_CAPABILITY)
  const offered =
    session.enabled &&
    reported &&
    relayed &&
    session.hostSupport?.phoneAccountUsage === true &&
    !!client &&
    !!sessionId
  const read = useCallback(async (): Promise<AgentSessionAccountUsage> => {
    if (!client || !sessionId) {
      return { status: 'failed' }
    }
    return await callAgentSession<AgentSessionAccountUsage>(
      client,
      'agentSession.accountUsage',
      { sessionId },
      ACCOUNT_USAGE_TIMEOUT_MS
    ).catch((): AgentSessionAccountUsage => ({ status: 'failed' }))
  }, [client, sessionId])
  return useMemo<MobileStructuredAccountUsage | null>(() => {
    if (agent === 'nca') {
      return directNca && client && hostId && sessionId
        ? { kind: 'nca', client, hostId, sessionId }
        : null
    }
    return offered ? { read } : null
  }, [agent, directNca, client, hostId, sessionId, offered, read])
}
