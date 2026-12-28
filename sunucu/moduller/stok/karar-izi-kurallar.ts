// Eski ilk parça kararlarının izi (5327): karar bir dönem yalnız malzeme ve hâl ile aranıyordu, aynı parçadan iki iş bekliyorken öteki işin
// parçasına yazılabiliyordu. Toplam ve defter doğru kaldığından iz yalnız iş ve yer başına net ile görünür. Yalnız gösterilir.
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde } from './kurallar.ts';

type Yer = { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null };
export type IzKarari = Yer & { uretimEmriId: number; hedef: KaliteDurumu; zaman: string };
export type IzNeti = Yer & { uretimEmriId: number; net: string };
export type IzSatiri = Yer & { kaliteDurumu: KaliteDurumu; miktar: string };
export type IzDuzeltmesi = Yer & { kaliteDurumu: KaliteDurumu; zaman: string; miktar: string };
export interface KararIzi extends Yer { tur: 'karisan' | 'bekleyen'; uretimEmriId: number; hedef: KaliteDurumu; zaman: string; sahipler: number[]; miktar: bigint; yerde: bigint }

export function kararIzleri(kararlar: readonly IzKarari[], netler: readonly IzNeti[], satirlar: readonly IzSatiri[], bekleyenSayim: ReadonlySet<number>, duzeltmeler: readonly IzDuzeltmesi[] = []): KararIzi[] {
  const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
  // Hareket çoktur; her karar bütün listeleri taramasın diye satırlar yer (ve hâl) başına bir kez kümelenir.
  const hal = (y: Yer): string => `${String(y.malzemeId)}/${String(y.statuId)}`;
  const yeri = (y: Yer): string => `${hal(y)}/${String(y.konumId)}/${String(y.partiId)}`;
  const kume = <T extends Yer>(l: readonly T[], anahtar: (t: T) => string): Map<string, T[]> => {
    const m = new Map<string, T[]>();
    for (const t of l) { const a = anahtar(t), eski = m.get(a); if (eski) eski.push(t); else m.set(a, [t]); }
    return m;
  };
  const [netYeri, satirYeri, duzeltmeYeri] = [kume(netler, yeri), kume(satirlar, yeri), kume(duzeltmeler, yeri)];
  const isinKarari = kume(kararlar, (k) => `${hal(k)}/${String(k.uretimEmriId)}`);
  const kararlari = (y: Yer, emir: number): IzKarari[] => isinKarari.get(`${hal(y)}/${String(emir)}`) ?? [];
  const duran = (y: Yer, kalite: KaliteDurumu): bigint => (satirYeri.get(yeri(y)) ?? []).reduce((t, s) => t + (s.kaliteDurumu === kalite ? binde(s.miktar) : 0n), 0n);
  const netten = (y: Yer, emir: number): bigint => (netYeri.get(yeri(y)) ?? []).reduce((t, n) => t + (n.uretimEmriId === emir ? binde(n.net) : 0n), 0n);
  const karari = (y: Yer, emir: number): Set<KaliteDurumu> => new Set(kararlari(y, emir).map((k) => k.hedef));
  const duzeltilen = (k: IzKarari): bigint => (duzeltmeYeri.get(yeri(k)) ?? []).reduce((t, d) => t + (d.kaliteDurumu === k.hedef && d.zaman > k.zaman ? binde(d.miktar) : 0n), 0n);
  // Kararı verilen işin parçasını başka iş kendi adıyla taşıyabilir (üst iş ile kol): götürenin o yerdeki eksisi kendi kararından değilse vardığı
  // yerdeki payı emanettir, karar doğru parçaya yazılmıştır.
  const halNeti = kume(netler, hal);
  const kararYeri = new Set(kararlar.map((k) => `${yeri(k)}/${String(k.uretimEmriId)}`));
  const emaneti = (k: IzKarari, goturen: number): bigint => (halNeti.get(hal(k)) ?? []).reduce((t, n) => {
    if (n.uretimEmriId !== goturen || binde(n.net) >= 0n || yeri(n) === yeri(k) || kararYeri.has(`${yeri(n)}/${String(goturen)}`)) return t;
    const kalan = netten(n, k.uretimEmriId);
    return kalan > 0n ? t + enAz(kalan, -binde(n.net)) : t;
  }, 0n);
  const karisan = kararlar.flatMap((k): KararIzi[] => {
    const fazla = -netten(k, k.uretimEmriId);
    if (fazla <= 0n) return [];
    const eksilen = (netYeri.get(yeri(k)) ?? []).filter((n) => n.uretimEmriId !== k.uretimEmriId && binde(n.net) > 0n)
      .map((n) => ({ uretimEmriId: n.uretimEmriId, pay: binde(n.net) - emaneti(k, n.uretimEmriId) })).filter((n) => n.pay > 0n);
    // Yerde duran, sahiplerinin payını karşılıyorsa karar kimsenin parçasına yazılmamıştır; elle düzeltilen de listeden düşer.
    const eksik = eksilen.reduce((t, n) => t + n.pay, 0n) - duran(k, 'karar_bekliyor') - duzeltilen(k);
    // Sahibi de aynı kararı almışsa parçanın kalitesi doğrudur.
    const sahipler = eksilen.map((n) => n.uretimEmriId).filter((id) => bekleyenSayim.has(id) || karari(k, id).size !== 1 || !karari(k, id).has(k.hedef));
    const miktar = enAz(fazla, eksik), yerde = enAz(miktar, duran(k, k.hedef));
    if (eksik <= 0n || sahipler.length === 0 || (k.hedef === 'red' && yerde === 0n)) return [];
    return [{ malzemeId: k.malzemeId, statuId: k.statuId, konumId: k.konumId, partiId: k.partiId, tur: 'karisan', uretimEmriId: k.uretimEmriId, hedef: k.hedef, zaman: k.zaman, sahipler, miktar, yerde }];
  });
  const bekleyen = netler.flatMap((n): KararIzi[] => {
    const son = kararlari(n, n.uretimEmriId)[0];
    const kalan = enAz(binde(n.net), duran(n, 'karar_bekliyor'));
    if (son === undefined || kalan <= 0n || bekleyenSayim.has(n.uretimEmriId)) return [];
    return [{ malzemeId: n.malzemeId, statuId: n.statuId, konumId: n.konumId, partiId: n.partiId, tur: 'bekleyen', uretimEmriId: n.uretimEmriId, hedef: son.hedef, zaman: son.zaman, sahipler: [], miktar: kalan, yerde: kalan }];
  });
  return [...karisan, ...bekleyen];
}
