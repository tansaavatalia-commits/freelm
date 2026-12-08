import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Button, Card, Field, haptic, Row, Screen, T, brand, useColors } from '@/components/ui';
import { AiError, analyzeItem, type AiResult } from '@/lib/ai';
import { itemFromAi } from '@/lib/build-item';
import { pickPhotos, takePhoto, toBase64 } from '@/lib/photos';
import { newId, useStore } from '@/lib/store';
import type { Item } from '@/lib/types';
import { nowMs } from '@/lib/time';
import { showAlert } from '@/lib/alert';

export default function SellScreen() {
  const c = useColors();
  const { settings, saveItem } = useStore();
  const [photos, setPhotos] = useState<string[]>([]);
  const [hints, setHints] = useState('');
  const [cost, setCost] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const add = async (fn: () => Promise<string[]>) => {
    try {
      const uris = await fn();
      if (uris.length) setPhotos((p) => [...p, ...uris]);
    } catch (e) {
      showAlert('Foto', e instanceof Error ? e.message : String(e));
    }
  };

  const makeCover = (i: number) => {
    haptic();
    setPhotos((p) => [p[i], ...p.filter((_, j) => j !== i)]);
  };

  const remove = (i: number) => setPhotos((p) => p.filter((_, j) => j !== i));

  const create = async (useAi: boolean) => {
    const now = nowMs();
    const base: Item = {
      id: newId(),
      createdAt: now,
      updatedAt: now,
      photos,
      title: '',
      description: '',
      category: '',
      brand: '',
      size: '',
      color: '',
      material: '',
      condition: 'buone',
      keywords: [],
      cost: parseFloat(cost.replace(',', '.')) || 0,
      price: 0,
      parcel: 'medio',
      status: 'bozza',
      listings: {},
      notes: hints,
    };
    let ai: AiResult | null = null;
    if (useAi) {
      try {
        setBusy('Preparo le foto…');
        const b64 = await toBase64(photos.slice(0, 4));
        const out = await analyzeItem(b64, settings.platforms, settings.providers, hints, {
          onAttempt: (name) => setBusy(`Analizzo con ${name}…`),
          lang: settings.listingLanguage,
        });
        ai = out.result;
        haptic('success');
      } catch (e) {
        setBusy(null);
        haptic('warning');
        const msg = e instanceof AiError || e instanceof Error ? e.message : String(e);
        showAlert('AI non disponibile', `${msg}\n\nPuoi completare l'annuncio a mano.`, [
          { text: 'Annulla', style: 'cancel' },
          { text: 'Impostazioni', onPress: () => router.push('/settings') },
          { text: 'Compila a mano', onPress: () => create(false) },
        ]);
        return;
      }
    }
    const item = itemFromAi(base, ai, settings);
    saveItem(item);
    setBusy(null);
    setPhotos([]);
    setHints('');
    setCost('');
    router.push({ pathname: '/item/[id]', params: { id: item.id } });
  };

  return (
    <Screen>
      <T kind="title">Vendi un articolo</T>
      <T kind="muted">Scatta le foto: l'AI riconosce l'articolo, scrive gli annunci per ogni piattaforma e ti suggerisce il prezzo.</T>

      <Row>
        <Button title="Scatta foto" icon="📸" onPress={() => add(takePhoto)} style={{ flex: 1 }} />
        <Button title="Galleria" icon="🖼️" variant="secondary" onPress={() => add(() => pickPhotos(photos.length))} style={{ flex: 1 }} />
      </Row>

      {photos.length > 0 ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <T kind="h2">{photos.length} foto</T>
            <T kind="small">Tocca per copertina · tieni premuto per togliere</T>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {photos.map((uri, i) => (
              <Pressable key={uri} onPress={() => makeCover(i)} onLongPress={() => remove(i)}>
                <Image source={{ uri }} style={{ width: 96, height: 96, borderRadius: 14, borderWidth: i === 0 ? 3 : 0, borderColor: brand.primary }} contentFit="cover" />
                {i === 0 && (
                  <View style={{ position: 'absolute', bottom: 6, left: 6, backgroundColor: brand.primary, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Copertina</Text>
                  </View>
                )}
              </Pressable>
            ))}
          </View>
          <T kind="small">Consiglio: fronte, retro, etichetta con marca e taglia, eventuali difetti da vicino. L'AI legge le prime 4 foto.</T>
        </Card>
      ) : (
        <Card style={{ alignItems: 'center', paddingVertical: 36, borderStyle: 'dashed', borderWidth: 2, borderColor: c.border }}>
          <Text style={{ fontSize: 52 }}>📦</Text>
          <T kind="h2">Inizia dalle foto</T>
          <T kind="muted" style={{ textAlign: 'center' }}>Luce naturale e sfondo neutro fanno vendere di più.</T>
        </Card>
      )}

      <Card>
        <Field label="Quanto l'hai pagato? (€, facoltativo)" keyboardType="decimal-pad" value={cost} onChangeText={setCost} placeholder="es. 5" />
        <Field
          label="Cosa sai già? (facoltativo)"
          value={hints}
          onChangeText={setHints}
          placeholder="es. taglia M, usato due volte, piccola macchia sulla manica"
          multiline
          style={{ minHeight: 70 }}
        />
      </Card>

      <Button
        title={busy ?? 'Crea annunci con AI'}
        icon={busy ? undefined : '✨'}
        loading={!!busy}
        disabled={!photos.length}
        onPress={() => create(true)}
        style={{ paddingVertical: 18 }}
      />
      <Button title="Compila a mano" variant="ghost" disabled={!photos.length || !!busy} onPress={() => create(false)} />
    </Screen>
  );
}
