import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { getManagedAccountPrimaryLabel } from '../../../../src/shared/agent-accounts/managed-account-display-names'
import { getProviderDisplayName } from '../../../../src/shared/agent-usage/display/usage-provider-windows'
import { formatPrepaidBalanceEntry } from '../../../../src/shared/agent-usage/display/prepaid-balance-format'
import type { NcaUsageSnapshot } from '../../../../src/shared/agent-usage/nca-usage'
import { formatNcaValue } from '../../accounts/usage/NcaUsageSection'
import { formatUsageBarValue, usageBarFill } from '../../accounts/usage/UsageBar'
import { useUsagePercentageDisplay } from '../../accounts/usage/usage-percentage-display-preference'
import { resolveUsageWindowRows } from '../../accounts/usage/usage-window-rows'
import { useMobileNcaUsage } from '../../accounts/usage/use-mobile-nca-usage'
import { MobileAgentIcon } from '../../components/icons/MobileAgentIcon'
import { hostPickerOptions } from '../../host-catalog/selection/use-connected-host-picker'
import { useHostDisplay } from '../../host-descriptors/use-host-display'
import { useMobileTranslation, useMobileUiLocale } from '../../i18n/use-mobile-translation'
import { pressedStyle, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { MobileHomeStats } from '../MobileHomeStats'
import { homeListStylesSheet } from '../home-list-styles'
import type { MobileHomeData } from '../use-mobile-home-data'
import { useHomeTabHost } from './home-tab-host'
import { MobileHomeTabComputerLine, useHomeTabComputer } from './MobileHomeTabComputer'
import { selectHomeUsageSections, type HomeUsageCard } from './home-usage-cards'

export function useFeedUsage(data: MobileHomeData, active: boolean) {
  const t = useMobileTranslation()
  const { host, pick } = useHomeTabHost('usage', {
    hosts: data.sortedHosts,
    preferred: data.connectedHosts,
    catalog: data.hostCatalog,
    catalogLoaded: data.hostCatalogLoaded,
    catalogAuthoritative: data.hostCatalogAuthoritative
  })
  const title = useHostDisplay(host).title
  const { computer, picker } = useHomeTabComputer({
    label: title,
    state: host ? (data.hostStates[host.id] ?? 'disconnected') : null,
    pickerTitle: t('home.usage.showUsageFor', 'Show usage for'),
    options: hostPickerOptions(t, [...data.sortedHosts]),
    selected: host?.id ?? '',
    onPick: pick,
    chooseLabel: t('home.tabs.chooseComputer', '{{desktop}}, choose another computer', {
      desktop: title
    })
  })
  const client = data.allClients.find((entry) => entry.hostId === host?.id)?.client ?? null
  const { snapshot: nca, refresh } = useMobileNcaUsage(host?.id, client, active)
  const accounts = host ? data.accountsByHost[host.id] : undefined
  const cards = accounts
    ? selectHomeUsageSections(accounts)
        .flatMap((section) => section.cards)
        .filter(
          (card) =>
            card.provider !== 'nca' &&
            (card.metered || card.limits?.usageMetadata?.unsupportedUsage === true)
        )
    : []
  return { host, computer, picker, nca, refresh, cards, now: data.agentList.now }
}

export function FeedUsage({
  usage,
  stats,
  onOpen
}: {
  usage: ReturnType<typeof useFeedUsage>
  stats: MobileHomeData['stats']
  onOpen: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(sheet)
  const list = useThemedStyles(homeListStylesSheet)
  const [expandedFor, setExpandedFor] = useState<string>()
  const { host, nca, cards, computer, picker } = usage
  const expanded = !!host && expandedFor === host.id
  if (!stats && !host) {
    return null
  }
  return (
    <>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          {t('home.tabs.usage', 'Usage')}
        </Text>
        <View style={styles.host}>
          {host ? <MobileHomeTabComputerLine computer={computer} /> : null}
        </View>
        {cards.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpandedFor(expanded ? undefined : host?.id)}
            style={({ pressed }) => [styles.action, pressed && pressedStyle]}
          >
            <Text style={styles.link}>
              {expanded
                ? t('home.feed.collapseUsage', 'Show less')
                : t('home.feed.allUsage', 'View all')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View style={list.group}>
        {stats ? <MobileHomeStats stats={stats} first compact /> : null}
        {nca ? <NcaLine nca={nca} nowMs={usage.now} onOpen={onOpen} /> : null}
        {(expanded ? cards : cards.slice(0, 1)).map((card) => (
          <AgentLine
            key={card.provider + ':' + card.key}
            card={card}
            now={usage.now}
            onOpen={onOpen}
          />
        ))}
      </View>
      {picker}
    </>
  )
}

function NcaLine({
  nca,
  nowMs,
  onOpen
}: {
  nca: NcaUsageSnapshot
  nowMs: number
  onOpen: () => void
}) {
  const styles = useThemedStyles(sheet)
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  const time = new Date(nca.updatedAt)
  const now = new Date(nowMs)
  const updated =
    time.toDateString() === now.toDateString()
      ? time.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
      : time.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [styles.line, styles.ncaLine, pressed && pressedStyle]}
    >
      <MobileAgentIcon agentId="nca" size={18} />
      <View style={styles.identity}>
        <Text style={styles.name}>{t('accounts.nca.used', 'NCA · Used')}</Text>
        {nca.status === 'ok' ? <Text style={styles.sub}>{updated}</Text> : null}
      </View>
      {nca.status === 'ok' ? (
        <View style={styles.amounts}>
          {nca.amounts.map((v, index) => (
            <View key={v.plan + index} style={styles.amount}>
              <Text style={styles.sub}>{v.plan}</Text>
              <Text style={[styles.value, styles.ncaValue]} numberOfLines={1} adjustsFontSizeToFit>
                {formatNcaValue(v, locale, t)}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.note}>
          {nca.status === 'signed-out'
            ? t('accounts.nca.signIn', 'Sign in to NCA on this computer')
            : t('accounts.nca.unavailable', 'Usage unavailable')}
        </Text>
      )}
    </Pressable>
  )
}

function AgentLine({
  card,
  now,
  onOpen
}: {
  card: HomeUsageCard
  now: number
  onOpen: () => void
}) {
  const styles = useThemedStyles(sheet)
  const t = useMobileTranslation()
  const display = useUsagePercentageDisplay()
  const colors = useMobileColors()
  const windows = resolveUsageWindowRows(card.limits, t, { now })
  const account = card.email
    ? getManagedAccountPrimaryLabel({ email: card.email, displayName: card.displayName })
    : card.subtitle
  const balance = card.limits?.prepaidBalance?.entries
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [styles.line, pressed && pressedStyle]}
    >
      <MobileAgentIcon agentId={card.provider} size={18} />
      <View style={styles.identity}>
        <Text style={styles.name} numberOfLines={1}>
          {getProviderDisplayName(card.provider)}
        </Text>
        {account ? (
          <Text style={styles.sub} numberOfLines={1} ellipsizeMode="middle">
            {account}
          </Text>
        ) : null}
      </View>
      {windows.length ? (
        <View style={styles.amounts}>
          {windows.slice(0, 2).map(({ key, label, window }) => {
            const { shown, color } = usageBarFill(
              window?.usedPercent ?? null,
              !window,
              display,
              colors
            )
            return (
              <View style={[styles.amount, windows.length === 1 && styles.single]} key={key}>
                <Text style={[styles.sub, { flexShrink: 1 }]} numberOfLines={1}>
                  {label}
                </Text>
                <Text style={[styles.value, { color }]}>
                  {formatUsageBarValue(shown, display, t)}
                </Text>
              </View>
            )
          })}
        </View>
      ) : (
        <Text style={styles.note}>
          {balance?.map(formatPrepaidBalanceEntry).join(' · ') || '—'}
        </Text>
      )}
    </Pressable>
  )
}

const sheet = themedStyleSheet((colors) => ({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  title: { ...type.rowTitle, fontWeight: '600', color: colors.textPrimary },
  host: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 5
  },
  action: { minHeight: 44, justifyContent: 'center' },
  link: { ...type.footnote, color: colors.accentBlue, fontWeight: '500' },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 46,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator
  },
  ncaLine: { minHeight: 60, paddingVertical: spacing.sm },
  ncaValue: { fontSize: 15, lineHeight: 21, marginTop: spacing.xxs },
  single: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.md
  },
  identity: { width: '30%', minWidth: 0 },
  name: { ...type.footnote, color: colors.textPrimary, fontWeight: '600' },
  sub: { ...type.meta, color: colors.textSecondary },
  amounts: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    flexWrap: 'wrap'
  },
  amount: { width: '47%', alignItems: 'flex-end' },
  value: {
    ...type.footnote,
    color: colors.textPrimary,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  note: { ...type.footnote, color: colors.textSecondary, flex: 1, textAlign: 'right' }
}))
