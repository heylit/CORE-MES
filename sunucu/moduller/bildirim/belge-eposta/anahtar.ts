// Belge e-postası hesap parolalarının şifreleme anahtarı (4425): 32 bayt, base64, yalnız ortamda. Yoksa ya da geçersizse özellik kapalıdır;
// değer hiçbir iletide yazılmaz.
const BICIM = /^[A-Za-z0-9+/]{43}=$/;
export type HesapAnahtari = { durum: 'tamam'; anahtar: Buffer } | { durum: 'yok' | 'gecersiz' };
export function hesapAnahtariOku(env: Readonly<Record<string, string | undefined>> = process.env): HesapAnahtari {
  const ham = env['TMIV2_POSTA_HESAP_ANAHTARI']?.trim() ?? '';
  if (ham === '') return { durum: 'yok' };
  if (!BICIM.test(ham)) return { durum: 'gecersiz' };
  const anahtar = Buffer.from(ham, 'base64');
  return anahtar.length === 32 ? { durum: 'tamam', anahtar } : { durum: 'gecersiz' };
}
