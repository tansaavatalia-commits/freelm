import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';

import { Badge, Button, Card, Chip, Field, haptic, Row, Screen, T, brand, useColors } from '@/components/ui';
import { AiError, analyzeItem } from '@/lib/ai';
import { itemFromAi } from '@/lib/build-item';
import {
  buildListing, CONDITION_LABELS, formatEur, markRemoved, markSold, netProceeds, platformPrice,
} from '@/lib/listing';
import { saveToCameraRoll, toBase64 } from '@/lib/photos';
import { PLATFORMS } from '@/lib/platforms';
import type { MarketStats } from '@/lib/market';
import { useStore } from '@/lib/store';
import { fetchMarket } from '@/lib/sync';
import type { Condition, Item, PlatformId } from '@/lib/types';
import { nowMs } from '@/lib/time';
import { showAlert } from '@/lib/alert';

const num = (s: string) => parseFloat(s.replace(',', '.')) || 0;

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getItem, saveItem, deleteItem, settings } = useStore();
  const item = getItem(id);
  const c = useColors();
  const [open, setOpen] = useState<PlatformId | null>(null);
  const [selling, setSelling] = useState(false);
  const [soldOn, setSoldOn] = useState<PlatformId | null>(null);
  const [soldPrice, setSoldPrice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [market, setMarket] = useState<MarketStats | null>(null);
  const [marketBusy, setMarketBusy] = useState(false);

  if (!item) {
    return (
      <Screen padTop={false}>
        <T kind="muted">Articolo non trovato.</T>
      </Screen>
    );
  }

  const update = (patch: Partial<Item>) => saveItem({ ...item, ...patch, updatedAt: nowMs() });

  /** Rebuild every platform text from the base fields (keeps published state). */
  const regenerate = () => {
    const listings: Item['listings'] = {};
    for (const pid of settings.platforms) {
      const prev = item.listings[pid];
      listings[pid] = { ...buildListing(item, pid, settings), needsRemoval: prev?.needsRemoval, removedAt: prev?.removedAt };
    }
    update({ listings });
    haptic('success');
  };

  const reanalyze = async () => {
    try {
      setBusy('Analizzo…');
      const b64 = await toBase64(item.photos.slice(0, 4));
      const { result } = await analyzeItem(b64, settings.platforms, settings.providers, item.notes, {
        onAttempt: (n) => setBusy(`Analizzo con ${n}…`),
        lang: settings.listingLanguage,
      });
      const next = itemFromAi(item, result, settings);
      for (const pid of Object.keys(item.listings) as PlatformId[]) {
        const prev = item.listings[pid];
        if (prev && next.listings[pid]) next.listings[pid] = { ...next.listings[pid]!, published: prev.published, publishedAt: prev.publishedAt };
      }
      saveItem({ ...next, cost: item.cost, updatedAt: nowMs() });
      haptic('success');
    } catch (e) {
      showAlert('AI', e instanceof AiError || e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const checkMarket = async () => {
    const words = `${item.brand && !item.title.toLowerCase().includes(item.brand.toLowerCase()) ? item.brand + ' ' : ''}${item.title}`
      .split(/\s+/).filter(Boolean).slice(0, 7).join(' ');
    setMarketBusy(true);
    try {
      setMarket(await fetchMarket(words));
    } catch (e) {
      showAlert('Prezzi di mercato', e instanceof Error ? e.message : String(e));
    } finally {
      setMarketBusy(false);
    }
  };

  const confirmSold = () => {
    if (!soldOn) return;
    const price = num(soldPrice) || item.listings[soldOn]?.price || item.price;
    const next = markSold(item, soldOn, price, nowMs());
    saveItem(next);
    setSelling(false);
    haptic('success');
    const toRemove = (Object.keys(next.listings) as PlatformId[]).filter((p) => next.listings[p]?.needsRemoval);
    if (toRemove.length) {
      showAlert(
        'Venduto! 🎉',
        `Ora toglilo da: ${toRemove.map((p) => PLATFORMS[p].name).join(', ')}, così non lo vendi due volte.`,
        [
          { text: 'Dopo', style: 'cancel' },
          { text: 'Rimuovi ora', onPress: () => router.push({ pathname: '/publish/[id]', params: { id: item.id, mode: 'remove' } }) },
        ],
      );
    }
  };

  const published = (Object.keys(item.listings) as PlatformId[]).filter((p) => item.listings[p]?.published);
  const toPublish = settings.platforms.filter((p) => item.listings[p] && !item.listings[p]!.published);

  return (
    <Screen padTop={false}>
      <Stack.Screen options={{ title: item.title || 'Articolo' }} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {item.photos.map((uri) => (
          <Image key={uri} source={{ uri }} style={{ width: 150, height: 190, borderRadius: 16 }} contentFit="cover" />
        ))}
      </ScrollView>

      <Row style={{ flexWrap: 'wrap' }}>
        <Badge
          label={item.status === 'venduto' ? `Venduto su ${PLATFORMS[item.soldOn!].name}` : item.status === 'in_vendita' ? `In vendita su ${published.length}` : 'Bozza'}
          color={item.status === 'venduto' ? brand.success : item.status === 'in_vendita' ? brand.primary : brand.warning}
        />
        {item.cost > 0 && <Badge label={`Pagato ${formatEur(item.cost)}`} color={c.muted} />}
      </Row>

      {item.notes ? (
        <Card style={{ backgroundColor: brand.warning + '18', borderColor: brand.warning + '55' }}>
          <T kind="small" style={{ color: brand.warning, fontWeight: '700' }}>NOTE</T>
          <T>{item.notes}</T>
        </Card>
      ) : null}

      {item.status !== 'venduto' && (
        <>
          <Button
            title={toPublish.length ? `Pubblica su ${toPublish.length} piattaform${toPublish.length === 1 ? 'a' : 'e'}` : 'Pubblicato ovunque ✓'}
            icon="🚀"
            disabled={!toPublish.length}
            onPress={() => router.push({ pathname: '/publish/[id]', params: { id: item.id } })}
            style={{ paddingVertical: 18 }}
          />
          <Button title="Venduto!" icon="💰" color={brand.success} onPress={() => { setSelling((s) => !s); setSoldOn(published[0] ?? settings.platforms[0]); }} />
        </>
      )}

      {selling && (
        <Card>
          <T kind="h2">Dove l'hai venduto?</T>
          <Row style={{ flexWrap: 'wrap' }} gap={8}>
            {settings.platforms.map((p) => (
              <Chip key={p} label={PLATFORMS[p].name} active={soldOn === p} color={PLATFORMS[p].color} onPress={() => setSoldOn(p)} />
            ))}
          </Row>
          <Field
            label="Prezzo di vendita (€)"
            keyboardType="decimal-pad"
            value={soldPrice}
            onChangeText={setSoldPrice}
            placeholder={String(soldOn ? item.listings[soldOn]?.price ?? item.price : item.price)}
          />
          {soldOn && (
            <T kind="small">
              Ti restano circa {formatEur(netProceeds(num(soldPrice) || item.listings[soldOn]?.price || item.price, soldOn))} · profitto{' '}
              {formatEur(netProceeds(num(soldPrice) || item.listings[soldOn]?.price || item.price, soldOn) - item.cost)}
            </T>
          )}
          <Button title="Conferma vendita" color={brand.success} onPress={confirmSold} />
        </Card>
      )}

      {/* Removal checklist after a sale */}
      {(Object.keys(item.listings) as PlatformId[]).some((p) => item.listings[p]?.needsRemoval) && (
        <Card style={{ borderColor: brand.danger, borderWidth: 1.5 }}>
          <T kind="h2">⚠️ Da togliere</T>
          {(Object.keys(item.listings) as PlatformId[])
            .filter((p) => item.listings[p]?.needsRemoval)
            .map((p) => (
              <Row key={p} style={{ justifyContent: 'space-between' }}>
                <T>{PLATFORMS[p].name}</T>
                <Row gap={6}>
                  <Button title="Apri" variant="secondary" onPress={() => router.push({ pathname: '/publish/[id]', params: { id: item.id, mode: 'remove', platform: p } })} style={{ paddingVertical: 8 }} />
                  <Button title="Rimosso ✓" onPress={() => saveItem(markRemoved(item, p, nowMs()))} style={{ paddingVertical: 8 }} />
                </Row>
              </Row>
            ))}
        </Card>
      )}

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T kind="h2">Dettagli</T>
          <Button title={busy ?? 'Rianalizza'} icon={busy ? undefined : '✨'} variant="secondary" loading={!!busy} onPress={reanalyze} style={{ paddingVertical: 8 }} />
        </Row>
        <Field label="Titolo" value={item.title} onChangeText={(title) => update({ title })} />
        <Field label="Descrizione" value={item.description} onChangeText={(description) => update({ description })} multiline />
        <Row>
          <View style={{ flex: 1 }}><Field label="Marca" value={item.brand} onChangeText={(brand) => update({ brand })} /></View>
          <View style={{ flex: 1 }}><Field label="Taglia" value={item.size} onChangeText={(size) => update({ size })} /></View>
        </Row>
        <Row>
          <View style={{ flex: 1 }}><Field label="Colore" value={item.color} onChangeText={(color) => update({ color })} /></View>
          <View style={{ flex: 1 }}><Field label="Materiale" value={item.material} onChangeText={(material) => update({ material })} /></View>
        </Row>
        <Field label="Categoria" value={item.category} onChangeText={(category) => update({ category })} />
        <T kind="label">Condizioni</T>
        <Row style={{ flexWrap: 'wrap' }} gap={8}>
          {(Object.keys(CONDITION_LABELS) as Condition[]).map((k) => (
            <Chip key={k} label={CONDITION_LABELS[k]} active={item.condition === k} onPress={() => update({ condition: k })} />
          ))}
        </Row>
        <T kind="label">Pacco</T>
        <Row gap={8}>
          {(['piccolo', 'medio', 'grande'] as const).map((k) => (
            <Chip key={k} label={k[0].toUpperCase() + k.slice(1)} active={item.parcel === k} onPress={() => update({ parcel: k })} />
          ))}
        </Row>
      </Card>

      <Card>
        <T kind="h2">Prezzo</T>
        <Row>
          <View style={{ flex: 1 }}>
            <Field label="Prezzo base (€)" keyboardType="decimal-pad" value={item.price ? String(item.price) : ''} onChangeText={(v) => update({ price: num(v) })} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Pagato (€)" keyboardType="decimal-pad" value={item.cost ? String(item.cost) : ''} onChangeText={(v) => update({ cost: num(v) })} />
          </View>
        </Row>
        {item.priceMin != null && item.priceMax != null && (
          <T kind="small">Stima AI per l'usato: {formatEur(item.priceMin)} – {formatEur(item.priceMax)}</T>
        )}
        {settings.platforms.map((p) => {
          const price = platformPrice(item.price, p, settings.feeMarkup);
          return (
            <Row key={p} style={{ justifyContent: 'space-between' }}>
              <T kind="muted">{PLATFORMS[p].name}</T>
              <T kind="muted">
                {formatEur(price)} → incassi {formatEur(netProceeds(price, p))}
                {item.cost > 0 ? ` · +${formatEur(netProceeds(price, p) - item.cost)}` : ''}
              </T>
            </Row>
          );
        })}
        <Button title="Aggiorna annunci con questi dati" icon="🔄" variant="secondary" onPress={regenerate} />
      </Card>

      <Card>
        <T kind="h2">📊 Prezzi di mercato</T>
        {!market ? (
          <T kind="small">Guarda a quanto si vendono oggi articoli simili su Wallapop.</T>
        ) : market.count === 0 ? (
          <T kind="muted">Nessun annuncio simile trovato per "{market.query}".</T>
        ) : (
          <>
            <T kind="small">{market.count} annunci simili per "{market.query}"</T>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>Prezzo tipico</T><T kind="h2">{formatEur(market.median ?? 0)}</T>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <T kind="muted">La metà centrale</T><T kind="muted">{formatEur(market.p25 ?? 0)} – {formatEur(market.p75 ?? 0)}</T>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <T kind="muted">Consigliato per vendere presto</T><T kind="muted">{formatEur(market.suggested ?? 0)}</T>
            </Row>
            {market.examples.slice(0, 3).map((e, i) => (
              <T key={i} kind="small" numberOfLines={1}>· {formatEur(e.price)} — {e.title}</T>
            ))}
            {market.suggested != null && (item.priceMin && market.suggested < item.priceMin ? (
              <T kind="small">Il consigliato è sotto il tuo minimo ({formatEur(item.priceMin)}): non lo applico.</T>
            ) : market.suggested !== item.price && (
              <Button title={`Usa ${formatEur(market.suggested)}`} color={brand.success} onPress={() => { update({ price: market.suggested! }); haptic('success'); }} />
            ))}
          </>
        )}
        <Button title={marketBusy ? 'Cerco…' : market ? 'Aggiorna' : 'Controlla il mercato'} icon="🔎" variant="secondary" loading={marketBusy} onPress={checkMarket} />
      </Card>

      <T kind="label" style={{ marginTop: 6 }}>Annunci per piattaforma</T>
      {settings.platforms.map((p) => {
        const l = item.listings[p];
        const info = PLATFORMS[p];
        if (!l) return null;
        const isOpen = open === p;
        const setListing = (patch: Partial<typeof l>) => update({ listings: { ...item.listings, [p]: { ...l, ...patch } } });
        return (
          <Card key={p} onPress={isOpen ? undefined : () => setOpen(p)}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={8}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: info.color }} />
                <T kind="h2">{info.name}</T>
              </Row>
              <Row gap={6}>
                {l.needsRemoval ? <Badge label="Da togliere" color={brand.danger} /> : l.published ? <Badge label="Pubblicato" color={brand.success} /> : <Badge label="Da pubblicare" color={c.muted} />}
                <T kind="h2">{formatEur(l.price)}</T>
              </Row>
            </Row>
            {!isOpen ? (
              <T kind="muted" numberOfLines={1}>{l.title || l.description}</T>
            ) : (
              <>
                {info.titleMax > 0 && (
                  <Field label={`Titolo (${l.title.length}/${info.titleMax})`} value={l.title} maxLength={info.titleMax} onChangeText={(title) => setListing({ title })} />
                )}
                <Field label={`Descrizione (${l.description.length}/${info.descriptionMax})`} value={l.description} maxLength={info.descriptionMax} onChangeText={(description) => setListing({ description })} multiline />
                <Field label="Prezzo (€)" keyboardType="decimal-pad" value={String(l.price)} onChangeText={(v) => setListing({ price: num(v) })} />
                <Row style={{ flexWrap: 'wrap' }} gap={8}>
                  <Button title="Pubblica qui" icon="🚀" onPress={() => router.push({ pathname: '/publish/[id]', params: { id: item.id, platform: p } })} style={{ flexGrow: 1 }} />
                  <Button
                    title="Copia testo"
                    variant="secondary"
                    onPress={async () => {
                      await Clipboard.setStringAsync(info.titleMax ? `${l.title}\n\n${l.description}` : l.description);
                      haptic('success');
                    }}
                    style={{ flexGrow: 1 }}
                  />
                  <Button title={l.published ? 'Segna non pubblicato' : 'Segna pubblicato'} variant="ghost" onPress={() => setListing({ published: !l.published, publishedAt: l.published ? undefined : nowMs() })} />
                  <Button title="Chiudi" variant="ghost" onPress={() => setOpen(null)} />
                </Row>
              </>
            )}
          </Card>
        );
      })}

      <Row style={{ flexWrap: 'wrap' }}>
        <Button
          title={Platform.OS === 'web' ? 'Condividi / salva foto' : 'Salva foto in Libreria'}
          icon="💾"
          variant="secondary"
          onPress={async () => {
            try {
              await saveToCameraRoll(item.photos);
              haptic('success');
              if (Platform.OS !== 'web') showAlert('Fatto', 'Foto salvate nella Libreria: puoi usarle anche nelle app ufficiali.');
            } catch (e) {
              showAlert('Foto', e instanceof Error ? e.message : String(e));
            }
          }}
          style={{ flexGrow: 1 }}
        />
        {item.status === 'venduto' && (
          <Button title="Rimetti in vendita" variant="secondary" onPress={() => update({ status: 'in_vendita', soldAt: undefined, soldOn: undefined, soldPrice: undefined })} style={{ flexGrow: 1 }} />
        )}
      </Row>
      <Button
        title="Elimina articolo"
        variant="ghost"
        onPress={() =>
          showAlert('Eliminare?', 'Articolo e foto verranno cancellati da questo telefono.', [
            { text: 'Annulla', style: 'cancel' },
            { text: 'Elimina', style: 'destructive', onPress: () => { deleteItem(item.id); router.back(); } },
          ])
        }
      />
      <Text style={{ color: c.muted, textAlign: 'center', fontSize: 12 }}>Creato il {new Date(item.createdAt).toLocaleDateString('it-IT')}</Text>
    </Screen>
  );
}
