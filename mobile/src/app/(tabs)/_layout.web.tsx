import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { Pressable, Text, View } from 'react-native';

import { brand, useColors } from '@/components/ui';

function TabButton({ children, isFocused, ref: _ref, ...props }: TabTriggerSlotProps) {
  const c = useColors();
  return (
    <Pressable {...props} style={{ flex: 1, alignItems: 'center', paddingVertical: 12 }}>
      <Text style={{ color: isFocused ? brand.primary : c.muted, fontWeight: '700' }}>{children}</Text>
    </Pressable>
  );
}

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <View style={{ flexDirection: 'row', backgroundColor: c.card, borderTopWidth: 1, borderColor: c.border }}>
          <TabTrigger name="index" href="/" asChild><TabButton>📊 Home</TabButton></TabTrigger>
          <TabTrigger name="sell" href="/sell" asChild><TabButton>📸 Vendi</TabButton></TabTrigger>
          <TabTrigger name="inventory" href="/inventory" asChild><TabButton>🏷️ Articoli</TabButton></TabTrigger>
          <TabTrigger name="agents" href="/agents" asChild><TabButton>🤖 Agenti</TabButton></TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild><TabButton>⚙️ Impost.</TabButton></TabTrigger>
        </View>
      </TabList>
    </Tabs>
  );
}
