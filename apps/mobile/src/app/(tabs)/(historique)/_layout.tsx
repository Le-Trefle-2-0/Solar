import { TabStack } from '@/components/tab-stack';

export const unstable_settings = { initialRouteName: 'historique' };

export default function HistoriqueLayout() {
  return <TabStack screen="historique" title="Historique" />;
}
