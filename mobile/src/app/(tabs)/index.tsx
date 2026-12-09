import { providerReady } from '@/lib/ai';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { Badge, Button, Card, Empty, Row, Screen, Stat, T, brand, useColors } from '@/components/ui';
import { buildListing, computeStats, formatEur, pendingRemovals, staleItems } from '@/lib/listing';
import { PLATFORMS } from '@/lib/platforms';
import { useStore } from '@/lib/store';
import type { Item, PlatformId } from '@/lib/types';
import { nowMs } from '@/lib/time';

export default function HomeScreen() {
  const { items, settings, saveItem } = useStore();
  const c = useColors();
  const [now, setNow] = useState(nowMs);
  useFocusEffect(useCallback(() => setNow(nowMs()), []));
  const stats = useMemo(() => computeStats(items, now), [items, now]);
  const removals = useMemo(() => pendingRemovals(items), [items]);
  const stale = useMemo(() => staleItems(items, settings.staleDays, now).slice(0, 5), [items, settings.staleDays, now]);
  const drafts = items.filter((i) => i.status === 'bozza');
  const maxMonthly = Math.max(1, ...stats.monthly.map((m) => Math.abs(m.profit)));

  const applyDrop = (item: Item, price: number) => {
    const next: Item = { ...item, price, updatedAt: nowMs() };
    const listings: Item['listings'] = {};
    for (const [pid, l] of Object.entries(item.listings) as [PlatformId, NonNullable<Item['listings'][PlatformId]>][]) {
      listings[pid] = { ...l, price: buildListing(next, pid, settings).price };
    }
    saveItem({ ...next, listings, repricedAt: nowMs() });
  };

  if (!items.length) {
    return (
      <Screen>
        <T kind="hero">Rivendo</T>
        <Empty
          icon="📸"
          title="Il tuo primo articolo"
          text="Scatta qualche foto: l'AI scrive gli annunci in spagnolo per Wallapop, Vinted, Milanuncios, Facebook, Depop e Todocoleccion, e te li compila sui siti."
          action={<Button title="Inizia a vendere" icon="✨" onPress={() => router.push('/sell')} />}
        />
        {!settings.providers.some(providerReady) && (
          <Card onPress={() => router.push('/settings')}>
            <T kind="h2">🔑 Collega l'AI gratuita</T>
            <T kind="muted">Serve una chiave gratuita (Google Gemini consigliata, 2 minuti). Nessun abbonamento.</T>
          </Card>
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <T kind="hero">Rivendo</T>

      {removals.length > 0 && (
        <Card style={{ borderColor: brand.danger, borderWidth: 1.5 }} onPress={() => router.push({ pathname: '/item/[id]', params: { id: removals[0].item.id } })}>
          <T kind="h2">⚠️ {removals.length} annunci da togliere</T>
          <T kind="muted">Articoli già venduti ancora online altrove: rimuovili per evitare doppie vendite.</T>
          {removals.slice(0, 4).map(({ item, platform }) => (
            <Row key={item.id + platform} style={{ justifyContent: 'space-between' }}>
              <T numberOfLines={1} style={{ flex: 1 }}>{item.title}</T>
              <Badge label={PLATFORMS[platform].name} color={PLATFORMS[platform].color} />
            </Row>
          ))}
        </Card>
      )}

      <Card style={{ backgroundColor: brand.primary, borderColor: brand.primary }}>
        <T kind="label" style={{ color: '#ffffffaa' }}>Profitto questo mese</T>
        <T kind="hero" style={{ color: '#fff' }}>{formatEur(stats.monthProfit)}</T>
        <T style={{ color: '#ffffffcc' }}>Incassato {formatEur(stats.monthRevenue)} · totale {formatEur(stats.profit)}</T>
        <Row style={{ alignItems: 'flex-end', height: 70, marginTop: 6 }} gap={8}>
          {stats.monthly.map((m) => (
            <View key={m.label} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
              <View style={{ width: '100%', height: Math.max(3, (Math.abs(m.profit) / maxMonthly) * 50), borderRadius: 6, backgroundColor: m.profit < 0 ? '#FDA29B' : '#ffffffdd' }} />
              <T kind="small" style={{ color: '#ffffffaa' }}>{m.label}</T>
            </View>
          ))}
        </Row>
      </Card>

      <Row>
        <Stat label="Venduti" value={String(stats.soldCount)} />
        <Stat label="ROI" value={`${Math.round(stats.roi)}%`} tone={stats.roi > 0 ? 'good' : stats.roi < 0 ? 'bad' : undefined} />
        <Stat label="Giorni medi" value={stats.avgDaysToSell == null ? '–' : String(stats.avgDaysToSell)} />
      </Row>
      <Row>
        <Stat label="In magazzino" value={String(stats.stockCount)} />
        <Stat label="Valore in vendita" value={formatEur(stats.stockValue)} />
      </Row>

      {drafts.length > 0 && (
        <Card onPress={() => router.push({ pathname: '/item/[id]', params: { id: drafts[0].id } })}>
          <T kind="h2">📝 {drafts.length === 1 ? '1 bozza' : `${drafts.length} bozze`} da pubblicare</T>
          <Row gap={8}>
            {drafts.slice(0, 5).map((d) => (
              <Image key={d.id} source={{ uri: d.photos[0] }} style={{ width: 52, height: 52, borderRadius: 10 }} />
            ))}
          </Row>
        </Card>
      )}

      {stale.length > 0 && (
        <Card>
          <T kind="h2">🐢 Fermi da troppo tempo</T>
          <T kind="muted">Un piccolo ribasso li rimette in cima alle ricerche.</T>
          {stale.map(({ item, days, suggestedPrice }) => (
            <Row key={item.id} style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T numberOfLines={1}>{item.title}</T>
                <T kind="small">{days} giorni · {formatEur(item.price)}</T>
              </View>
              <Button title={`→ ${formatEur(suggestedPrice)}`} variant="secondary" onPress={() => applyDrop(item, suggestedPrice)} style={{ paddingVertical: 8 }} />
            </Row>
          ))}
          <T kind="small">Dopo il ribasso aggiorna il prezzo anche sulle piattaforme.</T>
        </Card>
      )}

      {Object.keys(stats.byPlatform).length > 0 && (
        <Card>
          <T kind="h2">Dove vendi di più</T>
          {(Object.entries(stats.byPlatform) as [PlatformId, { count: number; revenue: number }][])
            .sort((a, b) => b[1].revenue - a[1].revenue)
            .map(([pid, v]) => (
              <Row key={pid} style={{ justifyContent: 'space-between' }}>
                <Row gap={8}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: PLATFORMS[pid].color }} />
                  <T>{PLATFORMS[pid].name}</T>
                </Row>
                <T kind="muted">{v.count} venduti · {formatEur(v.revenue)}</T>
              </Row>
            ))}
        </Card>
      )}

      <Button title="Vendi un altro articolo" icon="📸" onPress={() => router.push('/sell')} />
      <T kind="small" style={{ textAlign: 'center', color: c.muted }}>Tutti i dati restano solo su questo iPhone.</T>
    </Screen>
  );
}
