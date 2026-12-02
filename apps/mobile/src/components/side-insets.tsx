import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';

import { AvailableWidth } from '@/lib/layout';

/**
 * A tab's screen beside the iPad's sidebar. The system lays the screen out to the sidebar's right;
 * this measures the width it gets, so that Écoutes, Planning and Historique choose one column or
 * two from the room really left (not the window's), and pads by the screen's own side safe area
 * should something cover a side. The screens below keep the window's top and bottom insets.
 */
export function SideInsets({ children }: { children: ReactNode }) {
  const outer = useSafeAreaInsets();
  const [width, setWidth] = useState<number | null>(null);
  return (
    <SafeAreaView edges={{ left: true, right: true }} style={{ flex: 1 }}>
      <View style={{ flex: 1 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        <SafeAreaInsetsContext.Provider value={{ ...outer, left: 0, right: 0 }}>
          <AvailableWidth.Provider value={width}>{children}</AvailableWidth.Provider>
        </SafeAreaInsetsContext.Provider>
      </View>
    </SafeAreaView>
  );
}
