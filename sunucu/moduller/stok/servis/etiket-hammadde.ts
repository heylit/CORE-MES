// 5702: etikette yazan ham madde lotları (kural etiket-hammadde-kurallar.ts). Kaynaklar birlikte okunur: parçanın durduğu lot ve kartının alış
// lotu, işin çektiği, düştüğü ve işe verilip dönmemiş lotlar. Yalnız parçanın kendi ham maddesi sayılır, ikinci malzeme sayılmaz.
import type { Db } from '#cekirdek/db.ts';
import { emirlerinHammaddeleri, parcaninEmirleriAyri } from '../../uretim-emirleri/disari.ts';
import { uretimdeKalanlar, URETIM_YERLERI, type EtiketHammaddesi, type HammaddeLotu } from '../etiket-hammadde-kurallar.ts';
import * as sorgular from '../sorgular.ts';

export interface EtiketParcasi { malzemeId: number; statuId: number | null; partiId: number | null; uretimEmriId: number | null }
const tekil = (l: readonly (number | null)[]): number[] => [...new Set(l.filter((x) => x !== null))];

// Sonuç istenen sıradadır. Yetki denetlemez.
export async function etiketHammaddeleri(db: Db, parcalar: readonly EtiketParcasi[]): Promise<EtiketHammaddesi[]> {
  if (parcalar.length === 0) return [];
  const partiler = new Map((await sorgular.etiketPartileri(db, tekil(parcalar.map((p) => p.partiId)))).map((p) => [p.partiId, p]));
  const isler = parcalar.map((p) => p.uretimEmriId ?? (p.partiId === null ? null : partiler.get(p.partiId)?.uretimEmriId ?? null));
  const emirler = tekil(isler);
  const urunler = await emirlerinHammaddeleri(db, emirler);
  const aranan = parcalar.map((p, i) => {
    const urun = urunler.find((u) => u.uretimEmriId === isler[i] && u.urunNo === p.malzemeId);
    // İşlenmemiş malzeme yalnız kendi lotudur: işe önce verilmiş başka lotla karışmaz.
    return { ...p, uretimEmriId: isler[i] ?? null, isten: urun !== undefined || p.statuId !== null, urun: urun !== undefined, altParcali: urun?.altParcali === true, hammaddeler: urun?.hammaddeler ?? [p.malzemeId] };
  });
  const malzemeler = tekil(aranan.flatMap((p) => p.hammaddeler));
  const aile = await parcaninEmirleriAyri(db, emirler);
  const ailedekiler = tekil(aile.map((a) => a.id));
  const cekilen = await sorgular.emirlerinCektigiLotlar(db, ailedekiler, malzemeler);
  const dusulen = await sorgular.emirlerinSarfLotlari(db, ailedekiler);
  const verisler = await sorgular.verilenLotlarinHareketleri(db, ailedekiler, malzemeler, URETIM_YERLERI);
  const verilenMalzeme = new Map(verisler.flatMap((v) => [[v.partiId, v.malzemeId], [v.hedefPartiId, v.malzemeId]]));
  const verilen = uretimdeKalanlar(verisler);
  const asillar = new Map<number, sorgular.AsilLot[]>();
  for (const a of await sorgular.partilerinAsilLotlari(db, tekil([...parcalar, ...cekilen, ...dusulen, ...verilen].map((x) => x.partiId)))) asillar.set(a.sorulan, [...asillar.get(a.sorulan) ?? [], a]);
  return aranan.map((p) => {
    const isi = { uretimEmriId: p.uretimEmriId, urun: p.urun };
    if (p.altParcali) return { ...isi, lotlar: [], lotsuz: false, altParcali: true, isiBilinmiyor: false };
    const bizim = new Set(p.isten ? aile.filter((a) => a.sorulan === p.uretimEmriId).map((a) => a.id) : []);
    const isin = [...cekilen, ...dusulen].filter((x) => bizim.has(x.emirId) && p.hammaddeler.includes(x.malzemeId));
    const kalan = new Map<number, bigint>();
    for (const v of verilen) if (bizim.has(v.emirId) && p.hammaddeler.includes(verilenMalzeme.get(v.partiId)!)) kalan.set(v.partiId, (kalan.get(v.partiId) ?? 0n) + v.miktar);
    // Ürünün kendi partisi ham madde lotu değildir; yalnız kartından ham maddeye inilir.
    const kendisi = p.partiId !== null && p.hammaddeler.includes(p.malzemeId) ? [p.partiId] : [];
    const kaynaklar = tekil([...kendisi, ...isin.map((x) => x.partiId), ...[...kalan].filter(([, m]) => m > 0n).map(([id]) => id)]);
    const inen = (id: number) => (asillar.get(id) ?? []).filter((a) => p.hammaddeler.includes(a.malzemeId));
    const lotlar = new Map([...kaynaklar, ...tekil([p.partiId])].flatMap(inen).map((a) => [a.partiId, a]));
    return {
      ...isi, lotlar: [...lotlar.values()].sort((a, b) => a.partiId - b.partiId).map(({ sorulan: _s, uretildi: _u, ...l }): HammaddeLotu => l),
      lotsuz: isin.some((x) => x.partiId === null) || kaynaklar.some((id) => inen(id).length === 0) || (!p.isten && p.partiId === null),
      altParcali: [...lotlar.values()].some((a) => a.uretildi),
      isiBilinmiyor: p.statuId !== null && p.uretimEmriId === null,
    };
  });
}
