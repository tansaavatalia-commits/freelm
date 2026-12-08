import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

const MAX_PHOTOS = 20;

/** Copy picked photos into the app's own folder so they survive cache cleanup. */
async function persist(uris: string[]): Promise<string[]> {
  if (Platform.OS === 'web') {
    // blob: URLs die on reload: keep small JPEG data URLs in browser storage instead.
    const out: string[] = [];
    for (const uri of uris) {
      const ref = await ImageManipulator.manipulate(uri).resize({ width: 1000 }).renderAsync();
      const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
      out.push(saved.base64 ? `data:image/jpeg;base64,${saved.base64}` : saved.uri);
    }
    return out;
  }
  const { Directory, File, Paths } = await import('expo-file-system');
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true });
  const out: string[] = [];
  for (const uri of uris) {
    // Normalise to a reasonably sized JPEG (HEIC from the camera is not accepted everywhere).
    const ref = await ImageManipulator.manipulate(uri).resize({ width: 1600 }).renderAsync();
    const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    const dest = new File(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`);
    new File(saved.uri).moveSync(dest);
    out.push(dest.uri);
  }
  return out;
}

export async function takePhoto(): Promise<string[]> {
  const perm = Platform.OS === 'web' ? { granted: true } : await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) throw new Error('Serve il permesso della fotocamera (Impostazioni iPhone → Rivendo).');
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  if (res.canceled) return [];
  return persist(res.assets.map((a) => a.uri));
}

export async function pickPhotos(already: number): Promise<string[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: Math.max(1, MAX_PHOTOS - already),
    orderedSelection: true,
    quality: 0.9,
  });
  if (res.canceled) return [];
  return persist(res.assets.map((a) => a.uri));
}

/** Small base64 JPEGs: for the AI (≤ 4 photos) and for uploading into marketplace forms. */
export async function toBase64(uris: string[], width = 1024, compress = 0.7): Promise<string[]> {
  const out: string[] = [];
  for (const uri of uris) {
    const ref = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync();
    const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    if (saved.base64) out.push(saved.base64);
  }
  return out;
}

/** Save the item's photos to the camera roll — handy for the marketplaces' native apps. */
export async function saveToCameraRoll(uris: string[]): Promise<void> {
  if (Platform.OS === 'web') {
    // Safari: the share sheet offers "Salva immagini" and every marketplace app.
    const files = await Promise.all(
      uris.map(async (uri, i) => new File([await (await fetch(uri)).blob()], `foto${i + 1}.jpg`, { type: 'image/jpeg' })),
    );
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (!nav.share || (nav.canShare && !nav.canShare({ files }))) throw new Error('Questo browser non può condividere le foto: tienile premute per salvarle.');
    await nav.share({ files });
    return;
  }
  const { Asset, requestPermissionsAsync } = await import('expo-media-library');
  const perm = await requestPermissionsAsync(true);
  if (!perm.granted) throw new Error('Serve il permesso per salvare nella libreria foto.');
  for (const uri of uris) await Asset.create(uri);
}

export async function deletePhotos(uris: string[]): Promise<void> {
  if (Platform.OS === 'web') return;
  const { File } = await import('expo-file-system');
  for (const uri of uris) {
    try {
      const f = new File(uri);
      if (f.exists) f.delete();
    } catch {
      // already gone
    }
  }
}
