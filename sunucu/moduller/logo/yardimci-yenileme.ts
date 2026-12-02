import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { logoYardimciYenilemesi, type LogoYardimciYenilemesi } from '#paylasilan/sozlesme/logo.ts';

// 4148: yardımcıyı yenileyen adım (araclar/logo-yardimci-acilis.ts ve paket sonrası) sonucunu güncelleme klasörüne yazar; sunucu
// bu dosyayı okuyup Logo yönetimi ve Bağlantı izleme ekranına verir. Bilgi işlemin sunucu günlüğüne bakması gerekmez.
export const YENILEME_KAYDI = 'logo-yardimci-yenileme.json';
// Kayıt, ekrandaki alanlara ek olarak yenilemeyi deneyen paketin yardımcı kaynak özetini taşır: aynı paketin başarısız denemesi
// aynı gün yinelenmez (gün başına bir deneme), başka paket hemen dener.
export const yenilemeKaydiSemasi = logoYardimciYenilemesi.extend({ ozet: logoYardimciYenilemesi.shape.surum });
export type YenilemeKaydi = ReturnType<typeof yenilemeKaydiSemasi.parse>;

export function yenilemeKaydiYolu(env: Readonly<Record<string, string | undefined>>): string | null {
  const dizin = env['TMIV2_GUNCELLEME_DIZINI']?.trim() ?? '';
  return dizin === '' || !isAbsolute(dizin) ? null : join(dizin, YENILEME_KAYDI);
}

// Dosya yoksa, okunamıyorsa ya da biçimi bozuksa null: ekran "kayıt yok" der, sunucu bozulmaz.
export async function yenilemeKaydiOku(env: Readonly<Record<string, string | undefined>> = process.env): Promise<LogoYardimciYenilemesi | null> {
  const yol = yenilemeKaydiYolu(env);
  if (yol === null) return null;
  const metin = await readFile(yol, 'utf8').catch(() => null);
  if (metin === null) return null;
  let ham: unknown;
  try { ham = JSON.parse(metin); } catch { return null; }
  const k = yenilemeKaydiSemasi.safeParse(ham);
  return k.success ? { zaman: k.data.zaman, sonuc: k.data.sonuc, ileti: k.data.ileti, surum: k.data.surum } : null;
}
