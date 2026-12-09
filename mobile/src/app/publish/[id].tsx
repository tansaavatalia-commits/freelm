import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Row, T, brand, haptic, useColors } from '@/components/ui';
import { buildAutofillScript, type FieldKind } from '@/lib/autofill';
import { CONDITION_LABELS, LISTING_WORDS, markPublished, markRemoved } from '@/lib/listing';
import { saveToCameraRoll, toBase64 } from '@/lib/photos';
import { PLATFORMS, platformSite } from '@/lib/platforms';
import { useStore } from '@/lib/store';
import { showAlert } from '@/lib/alert';
import type { PlatformId } from '@/lib/types';
import { nowMs } from '@/lib/time';

type Mode = 'publish' | 'remove' | 'login';

const FIELD_LABELS: Record<FieldKind | 'photos', string> = {
  photos: 'Foto',
  title: 'Titolo',
  description: 'Descrizione',
  price: 'Prezzo',
  brand: 'Marca',
  size: 'Taglia',
  color: 'Colore',
};

// react-native-webview has no web implementation.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const WebView = Platform.OS === 'web' ? null : require('react-native-webview').WebView;

export default function PublishScreen() {
  const params = useLocalSearchParams<{ id: string; platform?: PlatformId; mode?: Mode }>();
  const mode: Mode = params.mode ?? 'publish';
  const { getItem, saveItem, settings } = useStore();
  const item = getItem(params.id);
  const insets = useSafeAreaInsets();
  const c = useColors();

  // Platforms to go through, computed once when the screen opens.
  const queue = useMemo<PlatformId[]>(() => {
    if (params.platform) return [params.platform];
    if (!item) return [];
    if (mode === 'remove') return (Object.keys(item.listings) as PlatformId[]).filter((p) => item.listings[p]?.needsRemoval);
    return settings.platforms.filter((p) => item.listings[p] && !item.listings[p]!.published);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [index, setIndex] = useState(0);
  const platform = queue[index];
  const info = platform ? PLATFORMS[platform] : null;
  const listing = item && platform ? item.listings[platform] : undefined;
  const site = platform ? platformSite(platform, settings) : null;

  const [photos64, setPhotos64] = useState<string[] | null>(mode === 'publish' ? null : []);
  const [status, setStatus] = useState<{ filled: string[]; missing: string[]; finished: boolean } | null>(null);
  const [showInfo, setShowInfo] = useState(Platform.OS === 'web');
  const [loading, setLoading] = useState(true);
  /** Auto-publish progress for the current platform. */
  const [auto, setAuto] = useState<'idle' | 'submitting' | 'published' | 'needs-user'>('idle');
  const autoSubmit = mode === 'publish' && settings.autoPublish && !!WebView;
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webRef = useRef<{ injectJavaScript(js: string): void } | null>(null);

  useEffect(() => {
    if (mode !== 'publish' || !item) return;
    toBase64(item.photos.slice(0, 20), 1200, 0.8).then(setPhotos64).catch(() => setPhotos64([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const script = useMemo(() => {
    if (mode !== 'publish' || !item || !platform || !listing || !photos64) return null;
    return buildAutofillScript(platform, {
      title: listing.title,
      description: listing.description,
      price: listing.price,
      brand: item.brand,
      size: item.size,
      color: item.color,
      photos: photos64,
    }, {
      autoSubmit,
      // Tap the site's own words (its UI language), whatever the listing language.
      choices: [LISTING_WORDS[site?.siteLang ?? 'es'].conditions[item.condition], item.size],
    });
  }, [mode, item, platform, listing, photos64, autoSubmit, site?.siteLang]);

  useEffect(() => () => { if (advanceTimer.current) clearTimeout(advanceTimer.current); }, []);

  const inject = () => {
    if (script && webRef.current) {
      setStatus(null);
      webRef.current.injectJavaScript(script);
    }
  };

  // Photos may finish converting after the page loaded.
  useEffect(() => {
    if (script && !loading) inject();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script]);

  if (!platform || !info || !site || (mode !== 'login' && !item)) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16, backgroundColor: c.bg }}>
        <Text style={{ fontSize: 48 }}>✅</Text>
        <T kind="h2">{mode === 'remove' ? 'Niente da rimuovere' : 'Tutto pubblicato'}</T>
        <Button title="Chiudi" onPress={() => router.back()} />
      </View>
    );
  }

  const url = mode === 'publish' ? site.sellUrl : mode === 'login' ? site.loginUrl : site.homeUrl;

  const goTo = (i: number) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
    setAuto('idle');
    if (i < queue.length) {
      setIndex(i);
      setStatus(null);
      setLoading(true);
    } else {
      router.back();
    }
  };

  const next = () => {
    haptic('success');
    if (item && mode === 'publish') saveItem(markPublished(item, platform, nowMs()));
    if (item && mode === 'remove') saveItem(markRemoved(item, platform, nowMs()));
    goTo(index + 1);
  };

  const onAutoMessage = (msg: { type: string; reason?: string }) => {
    if (msg.type === 'needs-user' && msg.reason === 'no-form') return; // e.g. a login page: wait for the next load
    if (msg.type === 'submit') setAuto('submitting');
    if (msg.type === 'needs-user') { setAuto('needs-user'); haptic('warning'); }
    if (msg.type === 'published' && auto !== 'published') {
      setAuto('published');
      haptic('success');
      if (item) saveItem(markPublished(item, platform, nowMs()));
      // A human-looking pause before the next site.
      advanceTimer.current = setTimeout(() => goTo(index + 1), 2500 + Math.round(Math.random() * 2500));
    }
  };

  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    haptic('success');
  };

  const details: [string, string][] = item
    ? ([
        ['Categoria', item.category],
        ['Marca', item.brand],
        ['Taglia', item.size],
        ['Condizioni', CONDITION_LABELS[item.condition]],
        ['Colore', item.color],
        ['Materiale', item.material],
        ['Pacco', item.parcel],
      ] as [string, string][]).filter(([, v]) => v)
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {/* Header */}
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, paddingBottom: 8, backgroundColor: c.card, gap: 8, borderBottomWidth: 1, borderColor: c.border }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Text style={{ fontSize: 16, color: brand.primary, fontWeight: '600' }}>Chiudi</Text>
          </Pressable>
          <Row gap={8}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: info.color }} />
            <T kind="h2">{info.name}</T>
            {queue.length > 1 && <T kind="small">{index + 1}/{queue.length}</T>}
          </Row>
          <Pressable onPress={() => setShowInfo((s) => !s)} hitSlop={12} disabled={!item}>
            <Text style={{ fontSize: 16, color: item ? brand.primary : c.muted, fontWeight: '600' }}>{showInfo ? 'Nascondi' : 'Dettagli'}</Text>
          </Pressable>
        </Row>

        {mode === 'publish' && WebView && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {!photos64 ? (
              <T kind="small">Preparo le foto…</T>
            ) : !status ? (
              <T kind="small">{loading ? 'Carico la pagina…' : 'Compilo il modulo…'} Se ti chiede di accedere, fallo una volta sola.</T>
            ) : (
              [...status.filled.map((f) => ['✓', f] as const), ...status.missing.map((f) => [status.finished ? '✗' : '…', f] as const)].map(([mark, f]) => (
                <View key={f} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: mark === '✓' ? brand.success + '22' : c.input }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: mark === '✓' ? brand.success : c.muted }}>
                    {mark} {FIELD_LABELS[f as FieldKind] ?? f}
                  </Text>
                </View>
              ))
            )}
          </ScrollView>
        )}
        {autoSubmit && auto !== 'idle' && (
          <View style={{ borderRadius: 8, padding: 8, backgroundColor: auto === 'needs-user' ? brand.warning + '22' : brand.success + '22' }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: auto === 'needs-user' ? brand.warning : brand.success }}>
              {auto === 'submitting' && 'Premo "Pubblica"…'}
              {auto === 'published' && (index + 1 < queue.length ? `Pubblicato su ${info.name} ✓ Passo a ${PLATFORMS[queue[index + 1]].name}…` : `Pubblicato su ${info.name} ✓`)}
              {auto === 'needs-user' && `${info.name} chiede un dato che non so scegliere (categoria, taglia…): completalo, premi "Pubblica" sul sito e poi conferma qui sotto.`}
            </Text>
          </View>
        )}
        {mode === 'remove' && <T kind="small">Apri il tuo profilo, trova l'annuncio e cancellalo o segnalo come venduto.</T>}
        {mode === 'login' && <T kind="small">Accedi una volta: l'app ricorda l'accesso per le prossime pubblicazioni.</T>}

        {showInfo && item && (
          <View style={{ gap: 6 }}>
            <T kind="small">Tocca per copiare: ti servono per i menu a tendina (categoria, taglia…).</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {details.map(([k, v]) => (
                <Pressable key={k} onPress={() => copy(v)} style={{ backgroundColor: c.input, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
                  <Text style={{ color: c.text, fontSize: 13 }}><Text style={{ color: c.muted }}>{k}: </Text>{v}</Text>
                </Pressable>
              ))}
              {listing && (
                <>
                  <Pressable onPress={() => copy(listing.title)} style={{ backgroundColor: brand.primarySoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
                    <Text style={{ color: brand.primary, fontSize: 13, fontWeight: '700' }}>Copia titolo</Text>
                  </Pressable>
                  <Pressable onPress={() => copy(listing.description)} style={{ backgroundColor: brand.primarySoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
                    <Text style={{ color: brand.primary, fontSize: 13, fontWeight: '700' }}>Copia descrizione</Text>
                  </Pressable>
                  <Pressable onPress={() => copy(String(listing.price))} style={{ backgroundColor: brand.primarySoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
                    <Text style={{ color: brand.primary, fontSize: 13, fontWeight: '700' }}>Copia prezzo €{listing.price}</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}
      </View>

      {/* Browser */}
      <View style={{ flex: 1 }}>
        {WebView ? (
          <WebView
            key={platform}
            ref={webRef}
            source={{ uri: url }}
            applicationNameForUserAgent="Version/18.0 Mobile/15E148 Safari/604.1"
            sharedCookiesEnabled
            javaScriptEnabled
            domStorageEnabled
            allowsBackForwardNavigationGestures
            setSupportMultipleWindows={false}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => {
              setLoading(false);
              // Never re-run on the page shown after publishing, nor while the user finishes by hand.
              if (mode === 'publish' && auto === 'idle') inject();
            }}
            onMessage={(e: { nativeEvent: { data: string } }) => {
              try {
                const msg = JSON.parse(e.nativeEvent.data);
                if (msg.type === 'autofill') setStatus({ filled: msg.filled, missing: msg.missing, finished: msg.finished });
                else onAutoMessage(msg);
              } catch {
                // not ours
              }
            }}
          />
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 }}>
            <T kind="h2" style={{ textAlign: 'center' }}>Pubblica su {info.name} in 3 tocchi</T>
            <T kind="muted" style={{ textAlign: 'center' }}>
              1. Condividi le foto e scegli "Salva immagini" (o direttamente l'app {info.name}).{'\n'}
              2. Apri {info.name} e crea l'annuncio.{'\n'}
              3. Incolla titolo, descrizione e prezzo con i pulsanti "Copia" qui sopra.
            </T>
            {item && mode === 'publish' && (
              <Button
                title="Condividi foto"
                icon="🖼️"
                variant="secondary"
                onPress={() => saveToCameraRoll(item.photos).catch((e) => showAlert('Foto', e instanceof Error ? e.message : String(e)))}
              />
            )}
            <Button title={`Apri ${info.name}`} onPress={() => Linking.openURL(url)} />
            <T kind="small" style={{ textAlign: 'center' }}>La compilazione automatica dei moduli è disponibile nell'app in Expo Go.</T>
          </View>
        )}
        {loading && WebView && (
          <View pointerEvents="none" style={{ position: 'absolute', top: 12, alignSelf: 'center' }}>
            <ActivityIndicator />
          </View>
        )}
      </View>

      {/* Footer */}
      <View style={{ padding: 12, paddingBottom: insets.bottom + 8, backgroundColor: c.card, borderTopWidth: 1, borderColor: c.border, gap: 8 }}>
        {mode === 'publish' && (
          <T kind="small" style={{ textAlign: 'center' }}>
            {!WebView
              ? "Quando l'annuncio è online, conferma qui sotto."
              : autoSubmit
                ? 'Pubblicazione automatica attiva: non serve toccare nulla, a meno che il sito non chieda un dato.'
                : 'Controlla categoria e taglia, poi premi "Pubblica" sul sito. Infine conferma qui sotto.'}
          </T>
        )}
        <Row>
          {mode === 'publish' && WebView && <Button title="Ricompila" variant="secondary" onPress={inject} disabled={!script} style={{ flex: 1 }} />}
          {mode === 'login' ? (
            <Button title="Fatto" onPress={() => router.back()} style={{ flex: 2 }} />
          ) : (
            <Button
              title={mode === 'publish' ? (index + 1 < queue.length ? 'Pubblicato ✓ Avanti' : 'Pubblicato ✓') : index + 1 < queue.length ? 'Rimosso ✓ Avanti' : 'Rimosso ✓'}
              color={mode === 'remove' ? brand.danger : brand.success}
              onPress={next}
              style={{ flex: 2 }}
            />
          )}
        </Row>
        {queue.length > 1 && index + 1 < queue.length && (
          <Button title={`Salta ${info.name}`} variant="ghost" onPress={() => goTo(index + 1)} style={{ paddingVertical: 6 }} />
        )}
      </View>
    </View>
  );
}
