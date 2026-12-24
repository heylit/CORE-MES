import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketi } from '#paylasilan/sozlesme/denetim.ts';

export type EtiketAnahtarTuru = 'sayi' | 'uuid' | 'metin';
export type KayitEtiketiOkuyucusu = (db: Db, degerler: readonly (number | string)[]) => Promise<Map<number | string, KayitEtiketi>>;

interface Okuyucu { tur: EtiketAnahtarTuru; oku: KayitEtiketiOkuyucusu }
const okuyucular = new Map<string, Okuyucu>();

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EN_BUYUK_INT = 2147483647;

// Defterdeki anahtar tetikle yazılır; türü tutmayan değer sorguya gitmez (tek bozuk satır listenin tamamını düşürmesin).
function uyar(tur: EtiketAnahtarTuru, deger: unknown): deger is number | string {
  if (tur === 'sayi') return typeof deger === 'number' && Number.isInteger(deger) && deger > 0 && deger <= EN_BUYUK_INT;
  return typeof deger === 'string' && (tur === 'metin' || UUID.test(deger));
}

// Denetim modülü hiçbir iş modülünü tanımaz: tablo ve alanın karşılığını sahibi modül verir, bağı kablolama kurar.
// `yerler` "tablo.alan" biçimindedir; aynı alanı iki okuyucu üstlenemez.
export function kayitEtiketiKaydet(yerler: readonly string[], tur: EtiketAnahtarTuru, oku: KayitEtiketiOkuyucusu): void {
  const okuyucu = { tur, oku };
  for (const yer of yerler) {
    if (okuyucular.has(yer)) throw new Error(`Kayıt etiketi iki kez bağlandı: ${yer}`);
    okuyucular.set(yer, okuyucu);
  }
}

export interface EtiketsizSatir { tablo: string; anahtar: Readonly<Record<string, unknown>> }

// Satır başına, anahtar alanı -> etiket. Okuyucu başına sayfadaki bütün değerler tek çağrıyla okunur.
export async function kayitEtiketleri(db: Db, satirlar: readonly EtiketsizSatir[]): Promise<Record<string, KayitEtiketi>[]> {
  const istenen = new Map<Okuyucu, Set<number | string>>();
  const alanlar = satirlar.map(({ tablo, anahtar }) => Object.entries(anahtar).flatMap(([alan, deger]) => {
    const okuyucu = okuyucular.get(`${tablo}.${alan}`);
    if (okuyucu === undefined || !uyar(okuyucu.tur, deger)) return [];
    istenen.set(okuyucu, (istenen.get(okuyucu) ?? new Set()).add(deger));
    return [{ alan, deger, okuyucu }];
  }));
  const bulunan = new Map<Okuyucu, Map<number | string, KayitEtiketi>>();
  for (const [okuyucu, degerler] of istenen) bulunan.set(okuyucu, await okuyucu.oku(db, [...degerler]));
  return alanlar.map((satir) => Object.fromEntries(satir.flatMap(({ alan, deger, okuyucu }) => {
    const etiket = bulunan.get(okuyucu)?.get(deger);
    return etiket === undefined ? [] : [[alan, etiket]];
  })));
}
