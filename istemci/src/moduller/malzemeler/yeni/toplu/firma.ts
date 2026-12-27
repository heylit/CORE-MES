import { useQueries } from '@tanstack/react-query';
import type { Firma, KatalogKarti } from '../tipler.ts';
import { firmaAra, MALZEMELER_YENI } from '../veri.ts';

export type FirmaEslesmesi =
  | { durum: 'araniyor' }
  | { durum: 'bakilamadi' }
  | { durum: 'bulundu'; firma: Firma }
  | { durum: 'yok'; adaylar: readonly Firma[] };

const sadeAd = (m: string): string => m.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');

export function firmaEsle(metin: string, liste: readonly Firma[]): FirmaEslesmesi {
  const ayni = liste.filter((f) => sadeAd(f.ad) === sadeAd(metin) || (f.kod !== null && sadeAd(f.kod) === sadeAd(metin)));
  // Aynı adda iki firma varsa hangisi olduğu bilinmez; tahmin edilmez.
  return ayni.length === 1 ? { durum: 'bulundu', firma: ayni[0]! } : { durum: 'yok', adaylar: liste };
}

// Tabloda yazılan her ayrı tedarikçi adı bir kez aranır.
export function useFirmaEslesmeleri(metinler: readonly string[]): ReadonlyMap<string, FirmaEslesmesi> {
  const adlar = [...new Set(metinler.map((m) => m.trim()).filter((m) => m !== ''))].sort();
  const sonuclar = useQueries({ queries: adlar.map((m) => ({ queryKey: [...MALZEMELER_YENI, 'firma-ara', m], staleTime: 300_000, queryFn: () => firmaAra(m) })) });
  return new Map(adlar.map((m, i): [string, FirmaEslesmesi] => {
    const q = sonuclar[i]!;
    return [m, q.data ? firmaEsle(m, q.data) : { durum: q.isError ? 'bakilamadi' : 'araniyor' }];
  }));
}

// Yazmaya başlamadan görünen öneriler: kartlarda firması bağlı tedarikçiler.
export function kartlardakiTedarikciler(kartlar: readonly KatalogKarti[]): string[] {
  return [...new Set(kartlar.flatMap((k) => (k.kayit.com.tedId && k.kayit.com.ted ? [k.kayit.com.ted] : [])))].sort((a, b) => a.localeCompare(b, 'tr'));
}
