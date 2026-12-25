import { expect, it } from 'vitest'
import { denyRpcMethodForCaller } from '../../callers/rpc-caller-scope'
import { MOBILE_RPC_METHOD_ROUTES } from '../../server/runtime-rpc-mobile-method-routing'
import { canReadNcaUsage, NCA_USAGE_METHOD } from './nca-usage-method'

const phone = {
  clientKind: 'mobile',
  pairedDeviceId: 'phone',
  caller: { kind: 'paired-device', deviceId: 'phone' },
  callerScope: { kind: 'mobile' }
} as const

it('only accepts the directly paired phone and never takes a host path or device from input', () => {
  const { name, params, permission, share } = NCA_USAGE_METHOD
  expect(MOBILE_RPC_METHOD_ROUTES.get(name)).toBe('paired-desktop')
  expect(denyRpcMethodForCaller(phone.callerScope, name, permission, share)).toBeNull()
  expect(params.safeParse({}).success).toBe(true)
  expect(params.safeParse({ path: '/tmp/other' }).success).toBe(false)
  expect(params.safeParse({ pairedDeviceId: 'phone' }).success).toBe(false)
  expect(canReadNcaUsage(phone)).toBe(true)
  for (const change of [
    { clientKind: 'runtime' },
    { caller: undefined },
    { caller: { kind: 'local-cli' } },
    { caller: { kind: 'desktop' } },
    { caller: { ...phone.caller, agent: true } },
    { pairedDeviceId: undefined },
    { pairedDeviceId: 'other' },
    { pairedDeviceParentId: 'desktop' },
    { callerScope: undefined },
    { callerScope: { kind: 'mobile', delegated: true } },
    { callerScope: { kind: 'owner' } },
    { callerScope: { kind: 'bot-share', accountId: 'user', botId: 'bot' } },
    { plugin: { key: 'extension', name: 'extension' } }
  ] as const) {
    expect(canReadNcaUsage({ ...phone, ...change })).toBe(false)
  }
  for (const workspaceTier of [true, undefined] as const) {
    expect(
      denyRpcMethodForCaller(
        { kind: 'bot-share', accountId: 'user', botId: 'bot', workspaceTier },
        name,
        permission,
        share
      )
    ).not.toBeNull()
  }
})
