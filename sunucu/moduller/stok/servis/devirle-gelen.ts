import type { Db } from '#cekirdek/db.ts';
import { emirAdimlari, emirlerinMalzemeIhtiyaci, isEmriOperasyonKimlikleri, lotlarinSaglami, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { beklenenHaller, gecilenler } from './beklenen-hal.ts';
import { cikanParcaBirimleri } from './lot-adedi.ts';
import { lotlarinSoyu } from './lot-soyu.ts';

const grupla = <T, K>(l: readonly T[], anahtar: (x: T) => K): Map<K, T[]> => {
  const m = new Map<K, T[]>();
  for (const x of l) { const k = anahtar(x), g = m.get(k); if (g === undefined) m.set(k, [x]); else g.push(x); }
  return m;
};

// Stok binde bire yuvarlanır; tam sayıya bu kadar yakın adet tamdır.
const adedi = (miktar: number, birim: number): number => { const n = miktar / birim, tam = Math.round(n); return Math.abs(tam * birim - miktar) <= 0.005 ? tam : n; };

// 5663: başka işten verilen parça, geçtiği operasyonların malzemesini de getirmiştir; hareketi eski işte kaldığı için yeni işin verileninde görünmez.
// getirilen: parçanın geçtiği operasyonların yeni işteki ihtiyacı, verilen adet kadar. gorunmeyen: onun parçayla birlikte taşınan stoktan fazlası;
// tasinan ise getirilenin kalanıdır ve yeni işin işlenmiş hâldeki ayrılanından zaten okunur. Birleşmeyi geçmiş parçada taşınan ürünün kendisidir, ham maddenin tamamı görünmez.
export interface DevirleGelen { eskiEmirId: number; yeniEmirId: number; getirilen: { malzemeId: number; opNo: number; miktar: bigint }[]; gorunmeyen: { malzemeId: number; miktar: bigint }[]; tasinan: { malzemeId: number; miktar: bigint }[] }
// İş partilere dağıtılınca lot onlarla bölünür; ihtiyaç da partilere geçer. Verilenin hangi işte ne oranda durduğu.
function tutanlar(d: sorgular.IsDeviriHam, bolunenler: readonly { kok: number; ust: number; alt: number; ustEmirId: number; emirId: number; miktar: string }[]): Map<number, number> {
  const isler = new Map([[d.yeniEmirId, 1]]);
  const toplam = Number(d.soyMiktari ?? 0);
  if (!(toplam > 0)) return isler;
  for (const b of bolunenler) {
    if (b.kok !== d.yeniLotId || b.emirId === b.ustEmirId) continue;
    const gecen = Math.min(isler.get(b.ustEmirId) ?? 0, Number(b.miktar) / toplam);
    isler.set(b.ustEmirId, (isler.get(b.ustEmirId) ?? 0) - gecen);
    isler.set(b.emirId, (isler.get(b.emirId) ?? 0) + gecen);
  }
  return new Map([...isler].filter(([, oran]) => oran > 1e-9));
}
export async function devirleGelenler(db: Db, emirler: readonly number[]): Promise<DevirleGelen[]> {
  const satirlar = await sorgular.isDevirleri(db, emirler);
  if (satirlar.length === 0) return [];
  const devirler = grupla(satirlar, (x) => x.devir);
  const lotluDevirler = [...new Set(satirlar.flatMap((x) => x.yeniLotId ?? []))];
  const bolunenler = lotluDevirler.length === 0 ? [] : await sorgular.baskaIseBolunenler(db, lotluDevirler);
  const yeniler = [...new Set([...satirlar.map((x) => x.yeniEmirId), ...bolunenler.map((x) => x.emirId)])], taraflar = [...new Set([...yeniler, ...satirlar.map((x) => x.eskiEmirId)])];
  const [haller, ozetler, ihtiyaclar, tumAdimlar] = [await beklenenHaller(db, yeniler), await uretimEmriOzetleri(db, taraflar), await emirlerinMalzemeIhtiyaci(db, taraflar), await emirAdimlari(db, yeniler)];
  const birimler = await cikanParcaBirimleri(db, [...new Set(satirlar.map((x) => x.eskiEmirId))]);
  const adimlar = grupla(tumAdimlar, (a) => a.uretimEmriId);
  const { ustler, idler, emirler: lotEmirleri } = await lotlarinSoyu(db, [...new Set(satirlar.flatMap((x) => x.lotId ?? []))]);
  const sayilan = idler.length === 0 ? [] : await lotlarinSaglami(db, lotEmirleri, idler);
  const operasyonlar = sayilan.length === 0 ? new Map<number, number | null>() : await isEmriOperasyonKimlikleri(db, [...tumAdimlar.map((a) => a.isEmriId), ...sayilan.map((x) => x.isEmriId)]);
  const soyu = (id: number, gorulen = new Set<number>()): Set<number> => {
    if (!gorulen.has(id)) { gorulen.add(id); for (const u of ustler.get(id) ?? []) soyu(u, gorulen); }
    return gorulen;
  };
  const sonuc: DevirleGelen[] = [];
  for (const l of devirler.values()) for (const [yeniEmirId, oran] of tutanlar(l[0]!, bolunenler)) {
    const { eskiEmirId, lotId, statuId } = l[0]!;
    const is = ozetler.get(yeniEmirId), eski = ozetler.get(eskiEmirId);
    const opNo = statuId === null ? null : haller.get(yeniEmirId)?.get(statuId) ?? null;
    if (is === undefined || opNo === null || is.adet <= 0) continue;
    // Hâli eski işin rotasında bulunmayan parçada birim işin bütün ihtiyacıdır: adet az çıkar, malzeme eksik istenmez.
    const birimi = (malzemeId: number): number => {
      if (malzemeId === eski?.malzemeNo) return 1;
      const brut = (ihtiyaclar.get(eskiEmirId) ?? []).filter((m) => m.malzemeNo === malzemeId).reduce((t, m) => t + Number(m.brut), 0);
      return eski === undefined || eski.adet <= 0 ? 0 : brut / eski.adet;
    };
    // Birden çok girdili parçada her girdinin satırı aynı parçadır; adet yalnız birinden okunur.
    const parca = l.flatMap((x) => (birimler.get(eskiEmirId) ?? []).filter((b) => b.malzemeId === x.malzemeId && b.statuId === x.statuId).map((b) => ({ miktar: Number(x.miktar), birim: b.adetBasina })))[0]
      ?? { miktar: Number(l[0]!.miktar), birim: birimi(l[0]!.malzemeId) };
    const karsiligi = parca.birim > 0 ? adedi(parca.miktar, parca.birim) : 0;
    // Kart adedi hurdayla düşmez: gelen parça, taşınan stoğun karşılığı kadardır.
    const adet = oran * Math.min(l[0]!.adet ?? karsiligi, karsiligi);
    if (!(adet > 0)) continue;
    const isAdimlari = adimlar.get(yeniEmirId) ?? [], gecilen = new Set(gecilenler(isAdimlari, opNo));
    const lotlar = lotId === null ? new Set<number>() : soyu(lotId);
    const oteki = new Map(isAdimlari.map((a) => {
      const op = operasyonlar.get(a.isEmriId) ?? null;
      return [a.opNo, op === null ? 0 : sayilan.reduce((t, x) => t + (lotlar.has(x.refakatPartisiId) && operasyonlar.get(x.isEmriId) === op ? x.saglam : 0), 0)];
    }));
    const getirilen = (ihtiyaclar.get(yeniEmirId) ?? []).flatMap((m) => {
      const n = gecilen.has(m.opNo) ? adet : Math.min(adet, oran * (oteki.get(m.opNo) ?? 0));
      const miktar = BigInt(Math.floor(Number(m.brut) * 1000 * n / is.adet + 1e-6));
      return miktar > 0n ? [{ malzemeId: m.malzemeNo, opNo: m.opNo, miktar }] : [];
    });
    const paylar = [...grupla(getirilen, (x) => x.malzemeId)].map(([malzemeId, g]) => {
      const toplam = g.reduce((t, x) => t + x.miktar, 0n), stokla = l.filter((x) => x.malzemeId === malzemeId).reduce((t, x) => t + BigInt(Math.round(oran * Number(binde(x.miktar)))), 0n);
      return { malzemeId, tasinan: stokla < toplam ? stokla : toplam, gorunmeyen: stokla < toplam ? toplam - stokla : 0n };
    });
    sonuc.push({
      eskiEmirId, yeniEmirId, getirilen, tasinan: paylar.map((x) => ({ malzemeId: x.malzemeId, miktar: x.tasinan })),
      gorunmeyen: paylar.filter((x) => x.gorunmeyen > 0n).map((x) => ({ malzemeId: x.malzemeId, miktar: x.gorunmeyen })),
    });
  }
  return sonuc;
}
