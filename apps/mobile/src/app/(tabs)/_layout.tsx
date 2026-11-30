import { NativeTabs } from 'expo-router/native-tabs';

import { MiniCallBar } from '@/components/mini-call-bar';
import { useCall } from '@/lib/voice/call';

// The system's own tab bar (Liquid Glass on iOS 26, Material 3 on Android): it follows the
// platform's updates by itself. Each tab keeps its own stack of screens. During a call, its
// accessory holds the call's bar, across every tab.
export default function TabsLayout() {
  const { call } = useCall();
  return (
    <NativeTabs>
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
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(planning)">
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        <NativeTabs.Trigger.Label>Planning</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(parametres)">
        <NativeTabs.Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} md="settings" />
        <NativeTabs.Trigger.Label>Paramètres</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
