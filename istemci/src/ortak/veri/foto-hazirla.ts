import { DosyaHatasi } from './dosya-aktarimi.ts';

// Kayda eklenen fotoğrafın sınırı; sunucu türü ve boyutu içerikten ayrıca denetler.
export const FOTO_AZAMI_BAYT = 10 * 1024 * 1024;
export const FOTO_TURLERI = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const FOTO_KABUL = FOTO_TURLERI.join(',');
// Telefon fotoğrafı büyük çözünürlüklüdür; uzun kenar bununla sınırlanır, kanıt için yeter ve 10 MB'ı aşmaz.
const AZAMI_KENAR = 4000;
const HAZIRLANAMADI = 'Bu tarayıcı fotoğrafı hazırlayamadı.';

const turMu = (t: string): t is (typeof FOTO_TURLERI)[number] => (FOTO_TURLERI as readonly string[]).includes(t);
// Windows HEIC dosyasına tür yazmaz; adından tanınır.
export const heicMi = (d: { type: string; name: string }): boolean => /^image\/hei[cf]/.test(d.type) || (d.type === '' && /\.hei[cf]$/i.test(d.name));

// Resim tuvale yeniden çizilir ve küçültülür; yön resme uygulanır. JPEG saydamlık taşımadığı için zemini beyazdır.
export async function resmiCiz(resimDosyasi: Blob, azamiKenar: number, tur: (typeof FOTO_TURLERI)[number], nitelik: number): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') throw new DosyaHatasi(HAZIRLANAMADI);
  const resim = await createImageBitmap(resimDosyasi, { imageOrientation: 'from-image' });
  const oran = Math.min(1, azamiKenar / Math.max(resim.width, resim.height));
  const tuval = document.createElement('canvas');
  tuval.width = Math.max(1, Math.round(resim.width * oran));
  tuval.height = Math.max(1, Math.round(resim.height * oran));
  const ciz = tuval.getContext('2d');
  if (ciz === null) throw new DosyaHatasi(HAZIRLANAMADI);
  if (tur === 'image/jpeg') {
    ciz.fillStyle = 'white';
    ciz.fillRect(0, 0, tuval.width, tuval.height);
  }
  ciz.drawImage(resim, 0, 0, tuval.width, tuval.height);
  resim.close();
  const blob = await new Promise<Blob | null>((cozum) => { tuval.toBlob(cozum, tur, nitelik); });
  if (blob === null) throw new DosyaHatasi(HAZIRLANAMADI);
  return blob;
}

// Yeniden çizilen fotoğrafa konum dahil EXIF bilgisi geçmez (3249-2 a, Risk K4). HEIC açılabiliyorsa JPEG'e çevrilir.
export async function fotografHazirla(dosya: File): Promise<{ veri: Uint8Array; ad: string }> {
  const heic = heicMi(dosya);
  if (!heic && !turMu(dosya.type)) throw new DosyaHatasi('Yalnız PNG, JPEG ya da WEBP resim eklenir.');
  const blob = await resmiCiz(dosya, AZAMI_KENAR, turMu(dosya.type) ? dosya.type : 'image/jpeg', 0.9).catch((h: unknown) => {
    if (h instanceof DosyaHatasi) throw h;
    throw new DosyaHatasi(heic ? 'Bu tarayıcı HEIC fotoğrafı açamıyor. Resmi JPEG olarak kaydedip yeniden seçin.' : 'Resim açılamadı; dosya bozuk olabilir.');
  });
  if (blob.size > FOTO_AZAMI_BAYT) throw new DosyaHatasi("Dosya 10 MB'tan büyük. Daha küçük bir resim seçin.");
  const ad = heic ? dosya.name.replace(/\.hei[cf]$/i, '.jpg') : dosya.name;
  return { veri: new Uint8Array(await blob.arrayBuffer()), ad: ad.slice(-120) || 'fotograf' };
}
