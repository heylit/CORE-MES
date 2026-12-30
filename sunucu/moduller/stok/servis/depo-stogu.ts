// Stoktan karşılamanın depodaki stoğu: raf, kabul ve zemindeki kullanılabilir miktar, açık ayırma isteklerinin tuttuğu düşülmüş. Müşterinin
// partisi olan kartta miktar soran müşteriye göre okunur (5459): onun partisi ve bizimki; ötekilerin partisi görünmez.
import type { Db } from '#cekirdek/db.ts';
import { siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { emirlerinMusterileri } from '../../uretim-emirleri/disari.ts';
import { musteriPaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

interface Tutulan { musteri: number | null; miktar: number }
// Açık ayırma isteklerinin tuttuğu stok (malzeme başına, stok biriminde) ve ayrılmış artıklar.
export interface Ayrilan { stok: Map<number, sorgular.AcikAyirmaKaynagi[]>; artik: Set<number> }
export async function ayrilanOku(db: Db): Promise<Ayrilan> {
  const a: Ayrilan = { stok: new Map(), artik: new Set() };
  for (const k of await sorgular.acikAyirmaKaynaklari(db)) {
    if (k.artikId !== null) a.artik.add(k.artikId);
    else if (k.stokMiktari !== null) a.stok.set(k.malzemeNo, [...(a.stok.get(k.malzemeNo) ?? []), k]);
  }
  return a;
}
// musteri: undefined hepsini okur (kimin için bakıldığı belli olmayan arama); null bizim iş.
export interface DepoStogu {
  musterili: boolean;
  oku: (malzemeId: number, musteri: number | null | undefined) => { bos: number; konumlar: string[]; ilkGiris: string } | null;
  ayir: (malzemeId: number, musteri: number, miktar: number) => void;
  artiklari: <T extends { partiId: number | null }>(l: readonly T[], musteri: number | null | undefined) => Promise<T[]>;
}
const ONBINDE = 10_000;
const tama = (x: number): bigint => BigInt(Math.round(x * ONBINDE));
export async function depoStogu(db: Db, malzemeIdler: readonly number[], ayrilan: Ayrilan): Promise<DepoStogu> {
  const satirlar = new Map<number, sorgular.KullanilabilirStokHam[]>();
  for (const x of malzemeIdler.length === 0 ? [] : await sorgular.kullanilabilirStoklar(db, malzemeIdler)) satirlar.set(x.malzemeId, [...(satirlar.get(x.malzemeId) ?? []), x]);
  const sahipliler = new Set([...satirlar].filter(([, l]) => l.some((x) => x.sahipFirmaId !== null)).map(([no]) => no));
  const kaynaklar = [...sahipliler].flatMap((no) => ayrilan.stok.get(no) ?? []);
  const musteriler = kaynaklar.length === 0 ? new Map<number, readonly number[]>() : await emirlerinMusterileri(db, [...new Set(kaynaklar.flatMap((k) => k.uretimEmriId ?? []))]);
  const siparisler = await siparisSatiriOzetleri(db, kaynaklar.flatMap((k) => k.siparisSatiriId ?? []));
  const isteyeni = (k: sorgular.AcikAyirmaKaynagi): number | null => {
    if (k.siparisSatiriId !== null) return siparisler.get(k.siparisSatiriId)?.firmaId ?? null;
    const l = k.uretimEmriId === null ? [] : musteriler.get(k.uretimEmriId) ?? [];
    return l.length === 1 ? l[0]! : null;
  };
  const tutulan = new Map<number, Tutulan[]>(malzemeIdler.map((no) => [no, (ayrilan.stok.get(no) ?? []).map((k) => ({ musteri: isteyeni(k), miktar: k.stokMiktari ?? 0 }))]));
  return {
    musterili: sahipliler.size > 0,
    oku: (no, musteri) => {
      const l = (satirlar.get(no) ?? []).filter((x) => musteri === undefined || x.sahipFirmaId === null || x.sahipFirmaId === musteri);
      if (l.length === 0) return null;
      const ayrilanlar = tutulan.get(no) ?? [];
      const yer = { konumlar: [...new Set(l.flatMap((x) => x.konumlar))].sort(), ilkGiris: l.map((x) => x.ilkGiris).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) };
      if (musteri === undefined || !sahipliler.has(no)) return { ...yer, bos: ayrilanlar.reduce((t, a) => t - a.miktar, l.reduce((t, x) => t + Number(x.miktar), 0)) };
      const hepsi = satirlar.get(no)!;
      const p = musteriPaylari({
        toplam: hepsi.reduce((t, x) => t + tama(Number(x.miktar)), 0n), sahipli: new Map(hepsi.flatMap((x) => (x.sahipFirmaId === null ? [] : [[x.sahipFirmaId, tama(Number(x.miktar))] as const]))),
        ayrilanlar: ayrilanlar.map((a) => ({ musteri: a.musteri, miktar: tama(a.miktar) })),
      }, musteri);
      return { ...yer, bos: Number(p.kendi + p.bizden) / ONBINDE };
    },
    ayir: (no, musteri, miktar) => { tutulan.set(no, [...(tutulan.get(no) ?? []), { musteri, miktar }]); },
    artiklari: async (l, musteri) => {
      if (musteri === undefined || sahipliler.size === 0) return [...l];
      const sahipler = await sorgular.partiSahipleri(db, l.flatMap((x) => x.partiId ?? []));
      return l.filter((x) => { const s = x.partiId === null ? undefined : sahipler.get(x.partiId); return s === undefined || s === musteri; });
    },
  };
}
