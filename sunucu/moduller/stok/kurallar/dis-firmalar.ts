// Türkiye haritasında dışarıda işi olan firmalar.
import type { DisFirmaIsi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { emirlereBol } from './depo-isleri.ts';
import { binde, bindenMetin } from './ortak.ts';

// ---- 4707: Türkiye haritasında dışarıda işi olan firmalar ----

export interface DisStok { firmaId: number; yer: 'yolda' | 'fason'; malzemeId: number; miktar: string; uretimEmriId: number | null; netler: readonly { uretimEmriId: number; net: string }[] }
export interface DisAdim { uretimEmriId: number; firmaId: number | null; opNo: number; adim: string | null; gonderilen: number | null; donen: number | null; hurda: number | null; termin: string | null; gecikme: number | null }
export interface DisGidis { uretimEmriId: number; firmaId: number | null; malzemeNo: number | null; opNo: number; gidecek: number }
export type DisIs = Omit<DisFirmaIsi, 'malzeme' | 'birim' | 'emirNo'> & { malzemeId: number | null };

// Firma başına iş satırları. Miktar yalnız bakiyedir: tedarikçi partisindeki parça emirlerin netine bölünür, artan emirsiz yazılır,
// firmanın toplamı stoktaki toplamla aynı kalır. Adım ve termin üretimden yalnız etiket olarak eklenir.
export function disFirmaIsleri(g: {
  stok: readonly DisStok[]; adimlar: readonly DisAdim[]; gidisler: readonly DisGidis[];
  sevkGunu: (uretimEmriId: number, firmaId: number) => string | null; tedarikci: (firmaId: number) => boolean;
}): Map<number, DisIs[]> {
  const miktarlar = new Map<string, { firmaId: number; yer: 'yolda' | 'fason'; malzemeId: number; uretimEmriId: number | null; miktar: bigint }>();
  for (const s of g.stok) {
    const m = binde(s.miktar);
    const paylar = s.uretimEmriId === null
      ? emirlereBol(m, s.netler.map((n) => ({ uretimEmriId: n.uretimEmriId, net: binde(n.net) }))) : [{ uretimEmriId: s.uretimEmriId, miktar: m }];
    for (const p of paylar) {
      const anahtar = `${s.firmaId}:${s.yer}:${s.malzemeId}:${String(p.uretimEmriId)}`;
      const onceki = miktarlar.get(anahtar);
      miktarlar.set(anahtar, { firmaId: s.firmaId, yer: s.yer, malzemeId: s.malzemeId, uretimEmriId: p.uretimEmriId, miktar: (onceki?.miktar ?? 0n) + p.miktar });
    }
  }
  const sonuc = new Map<number, DisIs[]>();
  const ekle = (firmaId: number, is: DisIs): void => { sonuc.set(firmaId, [...sonuc.get(firmaId) ?? [], is]); };
  for (const m of miktarlar.values()) {
    const acik = g.adimlar.filter((a) => a.firmaId === m.firmaId && a.uretimEmriId === m.uretimEmriId && (a.gonderilen ?? 0) > (a.donen ?? 0) + (a.hurda ?? 0));
    const fason = m.yer === 'fason' || acik.length > 0 || g.tedarikci(m.firmaId);
    const tek = acik.length === 1 ? acik[0]! : null;
    ekle(m.firmaId, {
      yer: m.yer === 'fason' ? 'firmada' : 'yolda', tur: fason ? 'fason' : 'sevkiyat', malzemeId: m.malzemeId, miktar: bindenMetin(m.miktar),
      uretimEmriId: m.uretimEmriId, opNo: tek?.opNo ?? null, adim: tek?.adim ?? null,
      tarih: fason ? acik.flatMap((a) => (a.termin === null ? [] : [a.termin])).sort()[0] ?? null : m.uretimEmriId === null ? null : g.sevkGunu(m.uretimEmriId, m.firmaId),
      gecikme: Math.max(0, ...acik.map((a) => a.gecikme ?? 0)) || null,
    });
  }
  // Gidecek parça henüz bizdedir: bakiyeye katılmaz, dönüş günü ve gecikmesi yoktur.
  for (const d of g.gidisler) {
    if (d.firmaId === null || d.gidecek <= 0) continue;
    ekle(d.firmaId, {
      yer: 'gidecek', tur: 'fason', malzemeId: d.malzemeNo, miktar: String(d.gidecek), uretimEmriId: d.uretimEmriId, opNo: d.opNo,
      adim: g.adimlar.find((a) => a.uretimEmriId === d.uretimEmriId && a.opNo === d.opNo)?.adim ?? null, tarih: null, gecikme: null,
    });
  }
  return sonuc;
}

// 4852: işlenmiş parçanın adımın istasyonunda hâlâ duranı.
export const yerindeKalan = (islenen: bigint, ileriGiden: bigint): bigint => (islenen > ileriGiden ? islenen - ileriGiden : 0n);
// Adımın daha işleyebileceği girdi: raftakinden hatalı ve işlenmiş duran düşülür; önceki adım aynı yerdeyse ondan geçenle sınırlıdır.
export function kullanilabilirGirdi(g: { istasyonda: bigint; hatali: bigint; islenmis: bigint; enCok: bigint | null }): bigint {
  const kalan = g.istasyonda - g.hatali - g.islenmis;
  const sinirli = g.enCok !== null && g.enCok < kalan ? g.enCok : kalan;
  return sinirli > 0n ? sinirli : 0n;
}

// 4826: red kararlı parçanın hâlâ rafta duran miktarı, kayıt başına. Elle çıkan parça, o an red kararı verilmiş ve emri tutan en eski
// kayıttan düşer; bir çıkış bir kez düşer, geri dönen en son düşülene geri verilir. Emri bilinmeyen çıkış
// hiçbir kayda yazılmaz: fazla istemek, olmayan malzemeyi var göstermekten güvenlidir.
export interface RedKaydi { kayitId: number; miktar: bigint; zaman: string; emirler: readonly number[] }
export function raftaKalanRedler(kayitlar: readonly RedKaydi[], cikanlar: readonly { emirId: number | null; miktar: bigint; zaman: string }[]): Map<number, bigint> {
  const sirali = [...kayitlar].sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman) || a.kayitId - b.kayitId);
  const kalan = new Map(sirali.map((k) => [k.kayitId, k.miktar]));
  for (const c of cikanlar) {
    if (c.emirId === null) continue;
    const uygun = sirali.filter((k) => Date.parse(k.zaman) <= Date.parse(c.zaman) && k.emirler.includes(c.emirId!));
    let m = c.miktar < 0n ? -c.miktar : c.miktar;
    for (const k of c.miktar < 0n ? uygun.reverse() : uygun) {
      const simdi = kalan.get(k.kayitId)!;
      const yer = c.miktar < 0n ? k.miktar - simdi : simdi;
      const al = yer < m ? yer : m;
      kalan.set(k.kayitId, c.miktar < 0n ? simdi + al : simdi - al);
      m -= al;
    }
  }
  return kalan;
}
