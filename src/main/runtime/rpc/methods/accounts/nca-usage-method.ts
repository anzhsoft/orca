import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { NCA_MACOS_CLI } from '../../../../../shared/agent-launch/catalog/nca'
import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { NcaUsageSnapshot } from '../../../../../shared/agent-usage/nca-usage'
import { NcaUsageParams } from '../../../../../shared/rpc-contract/accounts/accounts-params'
import { isHostOwnPhone } from '../../callers/host-own-phone'
import { isPersonRpcCaller } from '../../callers/rpc-caller-identity'
import { defineMethod, notShared, type RpcContext } from '../../core'

type NcaUsageCaller = Pick<
  RpcContext,
  'caller' | 'callerScope' | 'clientKind' | 'pairedDeviceId' | 'pairedDeviceParentId' | 'plugin'
>

export function canReadNcaUsage(ctx: NcaUsageCaller): boolean {
  return (
    isHostOwnPhone(ctx) &&
    ctx.callerScope?.kind === 'mobile' &&
    !ctx.callerScope.delegated &&
    ctx.caller?.kind === 'paired-device' &&
    !!ctx.pairedDeviceId &&
    ctx.caller.deviceId === ctx.pairedDeviceId &&
    isPersonRpcCaller(ctx)
  )
}

export const NCA_USAGE_METHOD = defineMethod({
  name: 'accounts.ncaUsage',
  ...notShared('workspace'),
  params: NcaUsageParams,
  handler: async (_, ctx): Promise<{ ncaUsage: NcaUsageSnapshot | null }> => {
    if (!canReadNcaUsage(ctx)) {
      throw Object.assign(
        new Error('Only a phone paired directly to this host can read NCA usage.'),
        {
          code: 'forbidden'
        }
      )
    }
    if (
      process.platform !== 'darwin' ||
      !isTuiAgentEnabled('nca', ctx.runtime.requireStore().getSettings().disabledTuiAgents)
    ) {
      return { ncaUsage: null }
    }
    try {
      await access(NCA_MACOS_CLI, constants.X_OK)
    } catch {
      return { ncaUsage: null }
    }
    const { readNcaAccountUsage } = await import('../../../../nca/nca-account-usage')
    return { ncaUsage: await readNcaAccountUsage() }
  }
})
