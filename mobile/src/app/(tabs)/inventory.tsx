import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Share, View } from 'react-native';

import { Badge, Button, Card, Chip, Empty, Field, Row, Screen, T, brand } from '@/components/ui';
import { formatEur, toCsv } from '@/lib/listing';
import { PLATFORMS } from '@/lib/platforms';
import { useStore } from '@/lib/store';
import type { ItemStatus, PlatformId } from '@/lib/types';

const FILTERS: { key: ItemStatus | 'tutti'; label: string }[] = [
  { key: 'tutti', label: 'Tutti' },
  { key: 'bozza', label: 'Bozze' },
  { key: 'in_vendita', label: 'In vendita' },
  { key: 'venduto', label: 'Venduti' },
];

export default function InventoryScreen() {
  const { items } = useStore();
  const [filter, setFilter] = useState<ItemStatus | 'tutti'>('tutti');
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return items.filter(
      (i) =>
        (filter === 'tutti' || i.status === filter) &&
        (!query || `${i.title} ${i.brand} ${i.category} ${i.size}`.toLowerCase().includes(query)),
    );
  }, [items, filter, q]);

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between' }}>
        <T kind="title">Articoli</T>
        {items.length > 0 && (
          <Button title="Esporta" variant="secondary" onPress={() => Share.share({ message: toCsv(items), title: 'rivendo-inventario.csv' })} style={{ paddingVertical: 8 }} />
        )}
      </Row>
      <Field label="Cerca" value={q} onChangeText={setQ} placeholder="marca, taglia, titolo…" clearButtonMode="while-editing" />
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        {FILTERS.map((f) => (
          <Chip key={f.key} label={`${f.label} (${f.key === 'tutti' ? items.length : items.filter((i) => i.status === f.key).length})`} active={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </Row>

      {list.length === 0 ? (
        <Empty icon="🏷️" title="Nessun articolo" text={items.length ? 'Nessun risultato con questi filtri.' : 'Gli articoli che crei appaiono qui.'} />
      ) : (
        list.map((i) => {
          const live = (Object.keys(i.listings) as PlatformId[]).filter((p) => i.listings[p]?.published);
          const removal = (Object.keys(i.listings) as PlatformId[]).some((p) => i.listings[p]?.needsRemoval);
          return (
            <Card key={i.id} onPress={() => router.push({ pathname: '/item/[id]', params: { id: i.id } })} style={{ flexDirection: 'row', gap: 12, padding: 10 }}>
              <Image source={{ uri: i.photos[0] }} style={{ width: 76, height: 76, borderRadius: 12 }} contentFit="cover" />
              <View style={{ flex: 1, gap: 4, justifyContent: 'center' }}>
                <T numberOfLines={1} style={{ fontWeight: '700' }}>{i.title || 'Senza titolo'}</T>
                <T kind="small" numberOfLines={1}>{[i.brand, i.size].filter(Boolean).join(' · ') || i.category}</T>
                <Row gap={6}>
                  {i.status === 'venduto' ? (
                    <Badge label={`Venduto ${formatEur(i.soldPrice ?? 0)}`} color={brand.success} />
                  ) : i.status === 'bozza' ? (
                    <Badge label="Bozza" color={brand.warning} />
                  ) : (
                    live.map((p) => <View key={p} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: PLATFORMS[p].color }} />)
                  )}
                  {removal && <Badge label="Da togliere" color={brand.danger} />}
                </Row>
              </View>
              <T kind="h2" style={{ alignSelf: 'center' }}>{formatEur(i.status === 'venduto' ? i.soldPrice ?? i.price : i.price)}</T>
            </Card>
          );
        })
      )}
    </Screen>
  );
}
