import { View } from 'react-native'
import type { NcaUsageSnapshot, NcaUsedAmount } from '../../../../src/shared/agent-usage/nca-usage'
import { MobileAgentIcon } from '../../components/icons/MobileAgentIcon'
import { ListGroup, ListRow, SectionHeader } from '../../components/list/ListGroup'
import type { Translate } from '../../i18n/mobile-i18n'
import { useMobileTranslation, useMobileUiLocale } from '../../i18n/use-mobile-translation'

function period(value: NcaUsedAmount, t: Translate): string {
  if (value.unit === 'tokens') {
    return value.start && value.end
      ? `${value.start} – ${value.end}`
      : t('accounts.nca.tokensUsed', 'Tokens used')
  }
  switch (value.period) {
    case 'subscribe_window':
      return t('accounts.nca.subscription', 'Subscription period')
    case 'day':
      return t('accounts.nca.today', 'Today')
    case 'week':
      return t('accounts.nca.week', 'This week')
    case 'month':
      return t('accounts.nca.month', 'This month')
    default:
      return t('accounts.nca.period', 'Current period')
  }
}

export function formatNcaValue(v: NcaUsedAmount, locale: string, t: Translate): string {
  return v.unit === 'quota'
    ? v.amount.toLocaleString(locale, {
        style: 'currency',
        currency: v.currency,
        currencyDisplay: 'code',
        minimumFractionDigits: 2,
        maximumFractionDigits: v.amount > 0 && v.amount < 0.01 ? 8 : 2
      })
    : t('accounts.nca.tokenAmount', '{{amount}} tokens', {
        amount: v.amount.toLocaleString(locale)
      })
}

function rows(values: NcaUsedAmount[], locale: string, t: Translate) {
  const occurrences = new Map<string, number>()
  return values.map((v) => {
    const title =
      v.plan === 'AP'
        ? t('accounts.nca.agentPlan', 'AP · Agent Plan')
        : t('accounts.nca.teamPlan', 'TP · Team Plan')
    const window = period(v, t)
    const id = v.unit === 'tokens' ? `${v.plan}-tokens` : `${v.plan}-${v.currency}-${v.period}`
    const n = occurrences.get(id) ?? 0
    occurrences.set(id, n + 1)
    const value = formatNcaValue(v, locale, t)
    return (
      <ListRow
        key={`${id}-${n}`}
        title={title}
        subtitle={window}
        value={value}
        accessibilityLabel={[title, window, value].join(', ')}
      />
    )
  })
}

export function NcaUsageSection({
  snapshot,
  first = false
}: {
  snapshot: NcaUsageSnapshot
  first?: boolean
}) {
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  const title = t('accounts.nca.used', 'NCA · Used')
  const time =
    snapshot.status === 'ok'
      ? new Date(snapshot.updatedAt).toLocaleTimeString(locale, {
          hour: '2-digit',
          minute: '2-digit'
        })
      : undefined
  return (
    <View>
      <SectionHeader
        title={title}
        first={first}
        icon={<MobileAgentIcon agentId="nca" size={16} />}
        trailing={time}
        accessibilityLabel={time ? `${title}, ${time}` : title}
      />
      <ListGroup>
        {snapshot.status === 'ok' ? (
          rows(snapshot.amounts, locale, t)
        ) : (
          <ListRow
            title={
              snapshot.status === 'signed-out'
                ? t('accounts.nca.signIn', 'Sign in to NCA on this computer')
                : t('accounts.nca.unavailable', 'Usage unavailable')
            }
          />
        )}
      </ListGroup>
    </View>
  )
}
