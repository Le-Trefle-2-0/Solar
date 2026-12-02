import { TabStack } from '@/components/tab-stack';

export const unstable_settings = { initialRouteName: 'statistiques' };

export default function StatistiquesLayout() {
  return <TabStack screen="statistiques" title="Statistiques" />;
}
