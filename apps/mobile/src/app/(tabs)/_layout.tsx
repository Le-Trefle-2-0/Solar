import { NativeTabs } from 'expo-router/native-tabs';

import { MiniCallBar } from '@/components/mini-call-bar';
import { solarTint } from '@/constants/colors';
import { useWide } from '@/lib/layout';
import { useSession } from '@/lib/session';
import { badgeOf, useSharedChannels } from '@/lib/shared-channels';
import { useCall } from '@/lib/voice/call';

// The system's own tab bar (Liquid Glass on iOS 26, Material 3 on Android): it follows the
// platform's updates by itself. Each tab keeps its own stack of screens. During a call, its
// accessory holds the call's bar, across every tab. On a large screen (iPad, tablet, Chromebook),
// more of the website's spaces for those allowed: the history of the écoutes and the statistics.
// On iPad the tab bar can turn into the system's sidebar, as in Music or TV: the system shows it
// in landscape, and the button at its top shows or hides it.
export default function TabsLayout() {
  const { call } = useCall();
  const { can } = useSession();
  const wide = useWide();
  // Unread messages and mentions of me: a dot, or the number of mentions, as on the website's menu
  const shared = useSharedChannels();
  const discussions = badgeOf(shared.unreadCount > 0, shared.mentionCount);
  const permanence = badgeOf(!!shared.permanence?.unread, shared.permanence?.mentions ?? 0);
  return (
    <NativeTabs sidebarAdaptable tintColor={solarTint}>
      {call && (
        <NativeTabs.BottomAccessory>
          <MiniCallBar />
        </NativeTabs.BottomAccessory>
      )}
      <NativeTabs.Trigger name="(ecoutes)">
        <NativeTabs.Trigger.Icon sf={{ default: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill' }} md="forum" />
        <NativeTabs.Trigger.Label>Écoutes</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(permanence)">
        <NativeTabs.Trigger.Icon sf={{ default: 'person.3', selected: 'person.3.fill' }} md="groups" />
        <NativeTabs.Trigger.Label>Permanence</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Badge hidden={!permanence.show}>{permanence.text}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(discussion)">
        <NativeTabs.Trigger.Icon sf={{ default: 'text.bubble', selected: 'text.bubble.fill' }} md="chat" />
        <NativeTabs.Trigger.Label>Discussions</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Badge hidden={!discussions.show}>{discussions.text}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(planning)">
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        <NativeTabs.Trigger.Label>Planning</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(historique)" hidden={!wide || !can('management.ticket_history')}>
        <NativeTabs.Trigger.Icon sf="clock.arrow.circlepath" md="history" />
        <NativeTabs.Trigger.Label>Historique</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(statistiques)" hidden={!wide || !can('management.view_stats')}>
        <NativeTabs.Trigger.Icon sf={{ default: 'chart.bar', selected: 'chart.bar.fill' }} md="bar_chart" />
        <NativeTabs.Trigger.Label>Statistiques</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(parametres)">
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
        <NativeTabs.Trigger.Label>Paramètres</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
