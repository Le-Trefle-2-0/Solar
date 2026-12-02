import { TabStack } from '@/components/tab-stack';

// The tab opens on its main screen, whatever other screens the folder holds (Notifications, Sons)
export const unstable_settings = { initialRouteName: 'parametres' };

export default function ParametresLayout() {
  return <TabStack screen="parametres" title="Paramètres" />;
}
