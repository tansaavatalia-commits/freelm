import { router } from 'expo-router';
import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Linking, Platform, Switch, View } from 'react-native';

import { Button, Card, Chip, Field, Row, Screen, T, brand, haptic } from '@/components/ui';
import { describeStatus, normalizeBaseUrl, PROVIDER_INFO, providerHeaders, providerReady, providerUrl } from '@/lib/ai';
import { PLATFORM_IDS, PLATFORMS, VINTED_COUNTRIES } from '@/lib/platforms';
import { useStore } from '@/lib/store';
import type { AiProviderConfig, ListingLang, PlatformId, VintedCountry } from '@/lib/types';
import { showAlert } from '@/lib/alert';

const LANGS: { id: ListingLang; label: string }[] = [
  { id: 'es', label: 'Spagnolo' },
  { id: 'ca', label: 'Catalano' },
  { id: 'en', label: 'Inglese' },
  { id: 'it', label: 'Italiano' },
  { id: 'hr', label: 'Croato' },
];

async function testProvider(p: AiProviderConfig): Promise<string> {
  const info = PROVIDER_INFO[p.id];
  const url = providerUrl(p);
  if (!url) return "Disponibile nell'app pubblicata";
  const res = await fetch(url, {
    method: 'POST',
    headers: providerHeaders(p),
    body: JSON.stringify({ model: p.model || info.defaultModel, messages: [{ role: 'user', content: 'Rispondi solo: ok' }], max_tokens: 5 }),
  });
  if (res.ok) return 'Funziona ✓';
  return describeStatus(res.status, await res.text());
}

export default function SettingsScreen() {
  const { settings, updateSettings, sync, syncNow, linkDevice } = useStore();
  const [testing, setTesting] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [code, setCode] = useState('');
  const [linking, setLinking] = useState(false);
  const [cloudDraft, setCloudDraft] = useState(settings.cloudUrl);
  const needsCloudUrl = Platform.OS !== 'web' && !process.env.EXPO_PUBLIC_RIVENDO_URL;
  const saveCloudUrl = () => {
    const url = normalizeBaseUrl(cloudDraft);
    if (!url) return showAlert('Indirizzo non valido', 'Incolla il link della versione web, per esempio https://rivendo.tuonome.workers.dev');
    setCloudDraft(url);
    updateSettings({ cloudUrl: url });
    haptic('success');
  };

  const link = async () => {
    setLinking(true);
    try {
      await linkDevice(code);
      setCode('');
      showAlert('Collegato ✓', 'Questo dispositivo ora usa lo stesso negozio: articoli e foto si uniscono.');
    } catch (e) {
      showAlert('Codice non valido', e instanceof Error ? e.message : String(e));
    } finally {
      setLinking(false);
    }
  };
  const syncLabel =
    sync.status === 'off' ? (needsCloudUrl ? 'Inserisci qui sotto il link della versione web per attivarlo.' : "Disponibile nell'app pubblicata")
    : sync.status === 'syncing' ? 'Sincronizzo…'
    : sync.status === 'error' ? `Non riuscito: ${sync.error ?? ''}`.slice(0, 120)
    : sync.last ? `Salvato ✓ alle ${new Date(sync.last).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`
    : 'Pronto';

  const setProvider = (id: AiProviderConfig['id'], patch: Partial<AiProviderConfig>) =>
    updateSettings({ providers: settings.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  const move = (index: number, dir: -1 | 1) => {
    const next = settings.providers.slice();
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    updateSettings({ providers: next });
    haptic();
  };

  const togglePlatform = (id: PlatformId) => {
    const on = settings.platforms.includes(id);
    if (on && settings.platforms.length === 1) return;
    updateSettings({ platforms: on ? settings.platforms.filter((p) => p !== id) : PLATFORM_IDS.filter((p) => p === id || settings.platforms.includes(p)) });
  };

  return (
    <Screen>
      <T kind="title">Impostazioni</T>

      <Card>
        <T kind="h2">🔑 AI gratuita</T>
        <T kind="muted">
          L'AI integrata funziona subito, senza chiavi. Se vuoi analisi ancora migliori aggiungi una chiave gratuita di Gemini (2 minuti, nessuna carta). Se un servizio è al limite, l'app passa da sola al successivo, nell'ordine qui sotto. Le chiavi restano sul telefono.
        </T>
      </Card>

      {settings.providers.map((p, i) => {
        const info = PROVIDER_INFO[p.id];
        return (
          <Card key={p.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T kind="h2">{i + 1}. {info.name}</T>
              <Row gap={4}>
                <Button title="↑" variant="ghost" onPress={() => move(i, -1)} style={{ paddingVertical: 4, paddingHorizontal: 10 }} />
                <Button title="↓" variant="ghost" onPress={() => move(i, 1)} style={{ paddingVertical: 4, paddingHorizontal: 10 }} />
                <Switch value={p.enabled} onValueChange={(enabled) => setProvider(p.id, { enabled })} trackColor={{ true: brand.primary }} />
              </Row>
            </Row>
            {info.keyless ? (
              <T kind="small">Nessuna chiave necessaria: gira sul tuo account Cloudflare, nel piano gratuito.</T>
            ) : (
            <>
            <Field label="Chiave API" value={p.apiKey} onChangeText={(apiKey) => setProvider(p.id, { apiKey })} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="incolla qui la chiave" />
            <Field label="Modello" value={p.model} onChangeText={(model) => setProvider(p.id, { model })} autoCapitalize="none" autoCorrect={false} placeholder={info.defaultModel} />
            </>
            )}
            <Row>
              {!info.keyless && <Button title="Ottieni chiave gratis" variant="secondary" onPress={() => Linking.openURL(info.signup)} style={{ flex: 1 }} />}
              <Button
                title="Prova"
                loading={testing === p.id}
                disabled={!providerReady({ ...p, enabled: true })}
                onPress={async () => {
                  setTesting(p.id);
                  try {
                    showAlert(info.name, await testProvider(p));
                  } catch (e) {
                    showAlert(info.name, e instanceof Error ? e.message : String(e));
                  } finally {
                    setTesting(null);
                  }
                }}
                style={{ flex: 1 }}
              />
            </Row>
          </Card>
        );
      })}

      <Card>
        <T kind="h2">🛍️ Dove vendi</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          {PLATFORM_IDS.map((id) => (
            <Chip key={id} label={PLATFORMS[id].name} color={PLATFORMS[id].color} active={settings.platforms.includes(id)} onPress={() => togglePlatform(id)} />
          ))}
        </Row>
        {settings.platforms.map((id) => (
          <T key={id} kind="small">• {PLATFORMS[id].name}: {PLATFORMS[id].bestFor}</T>
        ))}
        {settings.platforms.includes('vinted') && (
          <>
            <T kind="small">Il tuo account Vinted è sul sito di:</T>
            <Row gap={8} style={{ flexWrap: 'wrap' }}>
              {(Object.keys(VINTED_COUNTRIES) as VintedCountry[]).map((vc) => (
                <Chip key={vc} label={`${VINTED_COUNTRIES[vc].label} (${VINTED_COUNTRIES[vc].host.replace('www.', '')})`} active={settings.vintedCountry === vc} onPress={() => updateSettings({ vintedCountry: vc })} />
              ))}
            </Row>
          </>
        )}
        <T kind="small">Accedi una volta per piattaforma: l'app ricorda l'accesso.</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {settings.platforms.map((id) => (
            <Button key={id} title={`Accedi a ${PLATFORMS[id].name}`} variant="secondary" onPress={() => router.push({ pathname: '/publish/[id]', params: { id: '-', platform: id, mode: 'login' } })} style={{ paddingVertical: 10 }} />
          ))}
        </View>
      </Card>

      <Card>
        <T kind="h2">🌍 Lingua degli annunci</T>
        <T kind="small">L'app resta in italiano; titoli e descrizioni vengono scritti in questa lingua.</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          {LANGS.map((l) => (
            <Chip key={l.id} label={l.label} active={settings.listingLanguage === l.id} onPress={() => updateSettings({ listingLanguage: l.id })} />
          ))}
        </Row>
      </Card>

      {Platform.OS !== 'web' && (
      <Card>
        <T kind="h2">🤖 Pubblicazione</T>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <T>Pubblica in automatico</T>
            <T kind="small">L'app compila il modulo, preme lei "Pubblica" e passa alla piattaforma successiva. Se un sito chiede qualcosa che non sa compilare, si ferma e ti lascia finire.</T>
          </View>
          <Switch value={settings.autoPublish} onValueChange={(autoPublish) => updateSettings({ autoPublish })} trackColor={{ true: brand.primary }} />
        </Row>
      </Card>
      )}

      <Card>
        <T kind="h2">☁️ Backup e sincronizzazione</T>
        <T kind="small">Articoli, foto e impostazioni vengono salvati da soli nel cloud gratuito di Rivendo. Le chiavi AI restano solo sul dispositivo.</T>
        <T>{syncLabel}</T>
        {needsCloudUrl && (
          <>
            <Field label="Link della versione web di Rivendo" placeholder="https://rivendo.tuonome.workers.dev" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={cloudDraft} onChangeText={setCloudDraft} />
            <T kind="small">Attiva su questo iPhone backup, prezzi di mercato, AI integrata e agenti nel cloud. Poi, per vedere qui gli articoli già creati sul sito, inserisci sotto il codice del negozio che trovi nelle Impostazioni del sito.</T>
            <Button title="Salva link" variant="secondary" disabled={!cloudDraft.trim() || normalizeBaseUrl(cloudDraft) === settings.cloudUrl} onPress={saveCloudUrl} />
          </>
        )}
        {sync.key && (
          <>
            <T kind="small">Codice del tuo negozio (serve per aprirlo su un altro iPhone o sul computer — chi lo ha vede i tuoi articoli, non condividerlo):</T>
            <T style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 16 }}>{showKey ? sync.key : '••••-••••-••••-••••-••••-' + sync.key.slice(-4)}</T>
            <Row gap={8}>
              <Button title={showKey ? 'Nascondi' : 'Mostra'} variant="secondary" onPress={() => setShowKey(!showKey)} style={{ flex: 1 }} />
              <Button title="Copia" variant="secondary" onPress={async () => { await Clipboard.setStringAsync(sync.key!); haptic(); }} style={{ flex: 1 }} />
              <Button title="Sincronizza" variant="secondary" onPress={() => syncNow()} style={{ flex: 1 }} />
            </Row>
            <Field label="Collega a un negozio esistente" placeholder="ABCD-EFGH-JKMN-PQRS-TVWX-YZ12" autoCapitalize="characters" value={code} onChangeText={setCode} />
            <Button title={linking ? 'Collego…' : 'Collega questo dispositivo'} disabled={linking || code.trim().length < 20} onPress={link} />
          </>
        )}
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <T>Agenti attivi nel cloud</T>
            <T kind="small">Ogni mattina il team controlla prezzi di mercato e articoli fermi anche ad app chiusa, e ti lascia le proposte da approvare.</T>
          </View>
          <Switch value={settings.cloudAutopilot} onValueChange={(cloudAutopilot) => updateSettings({ cloudAutopilot })} trackColor={{ true: brand.primary }} />
        </Row>
      </Card>

      <Card>
        <T kind="h2">🧠 Autonomia degli agenti</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <Chip label="Chiedi sempre" active={settings.agentAutonomy === 'ask'} onPress={() => updateSettings({ agentAutonomy: 'ask' })} />
          <Chip label="Intelligente" active={settings.agentAutonomy === 'smart'} onPress={() => updateSettings({ agentAutonomy: 'smart' })} />
        </Row>
        <T kind="small">{settings.agentAutonomy === 'smart'
          ? 'Gli agenti applicano da soli le modifiche piccole e sicure (ritocchi di prezzo fino al 15%, testi degli annunci). Vendite, rimozioni e grandi ribassi li chiedono sempre.'
          : 'Ogni modifica degli agenti aspetta il tuo sì.'}</T>
      </Card>

      <Card>
        <T kind="h2">💶 Prezzi</T>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <T>Compensa le commissioni</T>
            <T kind="small">Su Todocoleccion e Depop alza un po' il prezzo per incassare lo stesso netto.</T>
          </View>
          <Switch value={settings.feeMarkup} onValueChange={(feeMarkup) => updateSettings({ feeMarkup })} trackColor={{ true: brand.primary }} />
        </Row>
        <Field
          label="Proponi un ribasso dopo (giorni)"
          keyboardType="number-pad"
          value={String(settings.staleDays)}
          onChangeText={(v) => updateSettings({ staleDays: Math.max(1, parseInt(v, 10) || 30) })}
        />
      </Card>

      <Card>
        <T kind="h2">✍️ Firma degli annunci</T>
        <Field label="Aggiunta in fondo a ogni descrizione" value={settings.signature} onChangeText={(signature) => updateSettings({ signature })} multiline style={{ minHeight: 80 }} />
      </Card>

      <T kind="small" style={{ textAlign: 'center' }}>
        Rivendo · nessun abbonamento. Le chiavi AI restano su questo iPhone.
      </T>
    </Screen>
  );
}
