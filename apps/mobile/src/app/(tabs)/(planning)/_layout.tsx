import { TabStack } from '@/components/tab-stack';

// The tab opens on its main screen, not on a permanence's page
export const unstable_settings = { initialRouteName: 'planning' };

export default function PlanningLayout() {
  return <TabStack screen="planning" title="Planning" />;
}
