import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adetMiktari, planaSayilirMi, type SahipsizStatuluStok, type StatuluStok } from './kurallar.ts';

// 4967 RT-1: statülü stok (statü rotanın bir adımının çıktısıdır) ile emirlere göre süreçteki malzeme. Miktarlar binde tam sayıdır.
export type Bilinmeyen = 'alt-parca' | 'dal';
export interface SurecKaynagi {
  statuler: readonly { id: number; ad: string; adim: { malzemeNo: number; opNo: number } | null }[];
  // null: çağıranın emir okuma yetkisi yok.
  surec: {
    satirlar: readonly { malzemeNo: number; opNo: number; miktar: number; emirler: readonly { id: number; no: string; miktar: number; tasinan: { malzemeNo: number; miktar: string } }[] }[];
    bilinmeyen: ReadonlyMap<string, Bilinmeyen>;
  } | null;
}
export interface KarsilastirmaSatiri {
  anahtar: string; malzemeId: number; urunId: number | null; opNo: number | null; statuler: string[];
  depoda: bigint | null; emirlere: bigint | null; fark: bigint | null; sahipsiz: bigint | null; kararBekleyen: bigint | null;
  neden: StatuluKarsilastirmaCevabi['satirlar'][number]['neden'];
  emirler: { id: number; no: string; miktar: bigint }[]; kaynakEmirId: number | null; sonHareket: string | null;
}
const sayidanBinde = (n: number): bigint => BigInt(Math.round(n * 1000));

export function karsilastirmaHesapla(d: {
  stoklar: readonly StatuluStok[]; sahipsizler: readonly SahipsizStatuluStok[]; izler: readonly { malzemeId: number; statuId: number; sonHareket: string; kaynakEmirId: number | null }[];
  kaynak: SurecKaynagi;
}): KarsilastirmaSatiri[] {
  const { statuler, surec } = d.kaynak;
  const statu = new Map(statuler.map((s) => [s.id, s]));
  const satirlar = new Map<string, KarsilastirmaSatiri>();
  // Rota adımı bilinen statü ürün ve OP satırındadır; bilinmeyen statü malzemesiyle kendi satırıdır, emir tarafıyla eşlenmez.
  const satir = (statuId: number, malzemeId: number): KarsilastirmaSatiri => {
    const s = statu.get(statuId), adim = s?.adim ?? null;
    const anahtar = adim === null ? `s${String(statuId)}|${String(malzemeId)}` : `${String(adim.malzemeNo)}|${String(adim.opNo)}`;
    const x = satirlar.get(anahtar) ?? {
      anahtar, malzemeId, urunId: adim?.malzemeNo ?? null, opNo: adim?.opNo ?? null, statuler: [], depoda: 0n, emirlere: null, fark: null, sahipsiz: 0n, kararBekleyen: 0n,
      neden: adim === null ? 'rotada-yok' as const : null, emirler: [], kaynakEmirId: null, sonHareket: null,
    };
    const ad = s?.ad ?? `Statü ${String(statuId)}`;
    if (!x.statuler.includes(ad)) x.statuler.push(ad);
    satirlar.set(anahtar, x);
    return x;
  };
  for (const s of d.stoklar) {
    if (s.kaliteDurumu === 'red') continue;
    const x = satir(s.statuId, s.malzemeId);
    x.depoda = (x.depoda ?? 0n) + s.miktar;
    if (s.kaliteDurumu === 'karar_bekliyor') x.kararBekleyen = (x.kararBekleyen ?? 0n) + s.miktar;
  }
  for (const s of d.sahipsizler) {
    if (!planaSayilirMi(s.kaliteDurumu)) continue;
    const x = satir(s.statuId, s.malzemeId);
    x.sahipsiz = (x.sahipsiz ?? 0n) + s.sahipsiz;
  }
  const stoklu = new Set(d.stoklar.filter((s) => s.kaliteDurumu !== 'red').map((s) => `${String(s.malzemeId)}:${String(s.statuId)}`));
  for (const h of d.izler) {
    if (!stoklu.has(`${String(h.malzemeId)}:${String(h.statuId)}`)) continue;
    const x = satir(h.statuId, h.malzemeId);
    if (x.sonHareket !== null && x.sonHareket >= h.sonHareket) continue;
    x.sonHareket = h.sonHareket;
    x.kaynakEmirId = surec === null ? null : h.kaynakEmirId;
  }
  if (surec !== null) {
    for (const x of satirlar.values()) if (x.urunId !== null) x.emirlere = 0n;
    for (const s of surec.satirlar) {
      const anahtar = `${String(s.malzemeNo)}|${String(s.opNo)}`;
      const adlar = statuler.filter((t) => t.adim?.malzemeNo === s.malzemeNo && t.adim.opNo === s.opNo).map((t) => t.ad);
      // Statüsü açılmış ama stoğu olmayan adımda depo sıfırdır; statüsü olmayan adımın deposu tutulmaz.
      const depo = adlar.length > 0 ? 0n : null;
      const x = satirlar.get(anahtar) ?? {
        anahtar, malzemeId: s.emirler[0]?.tasinan.malzemeNo ?? s.malzemeNo, urunId: s.malzemeNo, opNo: s.opNo, statuler: [...new Set(adlar)], depoda: depo, emirlere: 0n, fark: null, sahipsiz: depo, kararBekleyen: depo,
        neden: null, emirler: [], kaynakEmirId: null, sonHareket: null,
      };
      // Depo malzemenin biriminde tutulur: adet, emrin reçetesindeki bir adetlik miktarla o birime çevrilir.
      x.emirler = s.emirler.map((e) => ({ id: e.id, no: e.no, miktar: adetMiktari(sayidanBinde(e.miktar), e.tasinan.miktar) }));
      x.emirlere = x.emirler.reduce((t, e) => t + e.miktar, 0n);
      satirlar.set(anahtar, x);
      // Emirlerden biri aynı adımda başka malzeme taşıyorsa (reçete değişmiş) miktarlar toplanamaz.
      if (s.emirler.some((e) => e.tasinan.malzemeNo !== x.malzemeId)) { x.emirlere = null; x.neden = 'baska-malzeme'; x.emirler = []; }
    }
    // Bir bölümü hesaplanamayan satırda toplam eksik kalırdı: miktar bilinmez, bilinen emirler yine listelenir.
    for (const [anahtar, neden] of surec.bilinmeyen) {
      const x = satirlar.get(anahtar);
      if (x !== undefined) { x.emirlere = null; x.neden = neden; }
    }
  }
  return [...satirlar.values()]
    .map((x) => ({ ...x, fark: x.depoda === null || x.emirlere === null ? null : x.depoda - x.emirlere }))
    .sort((a, b) => (a.urunId ?? Infinity) - (b.urunId ?? Infinity) || (a.opNo ?? Infinity) - (b.opNo ?? Infinity) || a.anahtar.localeCompare(b.anahtar));
}
