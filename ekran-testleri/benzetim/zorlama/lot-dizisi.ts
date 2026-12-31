import type { Baglam, Istek, Islem } from './islemler.ts';
import { ISLEMLER, adimIstegi } from './islemler.ts';
import { LOT_ISLEMLERI } from './lot-islemleri.ts';
import { tohumunIslemleri, ureticiAc } from './uretici.ts';
import type { Adim, Uretici } from './uretici.ts';

// Üretim fabrikasından başlayan, "Üretim lotu akışı" açık yürüyen diziler (5506).
// Bilinen iki açık (5384, 5479) kapanana dek çekilmez: parçası gelmeden sayılan hurda her dizide aynı ihlali verir ve lotun kendi hatasını örterdi.
// Ayar kapalı koşan üretim dizilerinde açık kalır.
const KAPALI: ReadonlySet<string> = new Set(['hurda-erken']);
// Ayar açık fabrikada tohumdan çekilen her deneme (dizi, kesinti, iki yol) listesini buradan alır; kayıtlı dizi bütün işlemleri kullanır.
export const acikTohumununIslemleri = (tohum: number): readonly Islem[] => tohumunIslemleri(tohum).filter((x) => !KAPALI.has(x.ad));
export const lotDizisiIslemleri = (): readonly Islem[] => [...LOT_ISLEMLERI, ...ISLEMLER.filter((x) => !KAPALI.has(x.ad))];
// Dört diziden birinde ağırlık bölünen koldadır: kol, dizi bitmeden bütün operasyonlarını tamamlayabilsin ve üst iş ondan sonra sürsün.
export const kolDizisiMi = (tohum: number): boolean => tohum % 4 === 1;
const KOL_KATLARI: Readonly<Record<string, number>> = { 'kolu-yurut': 10, 'birlesme-plani-kaldir': 10 };
export const lotTohumununIslemleri = (tohum: number): readonly Islem[] =>
  [...LOT_ISLEMLERI, ...acikTohumununIslemleri(tohum)].map((x) => (kolDizisiMi(tohum) ? { ...x, agirlik: x.agirlik * (KOL_KATLARI[x.ad] ?? 1) } : x));

const adim = (islem: string, ...secim: number[]): Adim => ({ islem, secim: [secim[0] ?? 0, secim[1] ?? 0, 0, 0] });
// Emre veriş biçimi (`VERIS_ORANLARI` sırası): tek lotla tamamı, iki lot, yarısı, hiç. Sonuncusu istasyondaki malzemeyle eski akışta yürür.
const VERISLER: readonly (readonly number[])[] = [[0], [1, 2], [3], []];
const EMIR_SAYISI = 3;
const verisler = (tohum: number): Adim[] => Array.from({ length: EMIR_SAYISI }, (_, k) => (VERISLER[(tohum + k) % VERISLER.length] ?? []).flatMap((oran) => [adim('depodan-ver', k, oran), adim('teslim-al')])).flat();

// Verilen işlerden ikisi hemen sayılır: makineyi tutan iş duraklatılır, iş başlatılır, sayılır. Yoksa dizi, lotu doğan işe hiç dokunmadan bitebiliyordu.
const YURUT: readonly Adim[] = [0, 1].flatMap((k) => [2, 1, 3].map((n) => adim('lotla-yurut', k, n)));

// Dört diziden birinde ayar, işler sürerken açılır: eski akışta başlamış iş ile lotlu iş yan yana yürür.
export const ortadaAcilirMi = (tohum: number): boolean => Math.floor(tohum / 3) % 4 === 3;
export const acilisAdimi = (tohum: number): number => (ortadaAcilirMi(tohum) ? 4 + (tohum % 3) * 8 : 0);

const LISTE = lotDizisiIslemleri();
export function lotUreticisi(tohum: number): Uretici {
  const rastgele = ureticiAc(tohum, lotTohumununIslemleri(tohum));
  const kurulum = [adim('lot-akisini-ac'), ...verisler(tohum), ...YURUT];
  const acilis = acilisAdimi(tohum);
  let sira = 0;
  return {
    sonraki(b: Baglam) {
      while (sira >= acilis && kurulum.length > 0) {
        const a = kurulum.shift() as Adim;
        const istek: Istek | null = adimIstegi(b, a, LISTE);
        if (istek !== null) { sira += 1; return { adim: a, istek }; }
      }
      sira += 1;
      return rastgele.sonraki(b);
    },
  };
}
