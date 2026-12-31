// Yapılmış sevkin izi (4892): stok çıkışının açıklamasındaki kalem ya da işten müşteri, irsaliye ve sipariş. Bırakış noktasının firması
// siparişin müşterisinden farklı olabilir (teslim adresi); ikisi de sevkin müşterisi sayılır.
import type { Db } from '#cekirdek/db.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import * as sorgu from './sorgular.ts';
import { emirSiparisleri } from './urun-musterisi.ts';

export interface SevkIziIstegi { anahtar: number; kalemId: number | null; isId: number | null; uretimEmriId: number | null }
// satisTakvimId yalnız sipariş kaleminde bilinir; emirle giden sevkin teslim satırı emrindir (emirId).
export interface SevkIzi { firmaIdler: number[]; belgeNo: string | null; siparisNo: string | null; satisSatirId: number | null; satisTakvimId: number | null; emirId: number | null }
// Kalemi ve işi olmayan istek (kişi eliyle yazılmış sevk) haritada yoktur: müşterisi kayıtta bilinmez.
export async function sevkIzleri(db: Db, istekler: readonly SevkIziIstegi[]): Promise<Map<number, SevkIzi>> {
  const kalemIdler = [...new Set(istekler.flatMap((x) => (x.kalemId === null ? [] : [x.kalemId])))];
  const isIdler = [...new Set(istekler.flatMap((x) => (x.kalemId !== null || x.isId === null ? [] : [x.isId])))];
  const kalemler = new Map((kalemIdler.length === 0 ? [] : await sorgu.sevkKalemiIzleri(db, kalemIdler)).map((x) => [x.kalemId, x]));
  const isler = new Map((isIdler.length === 0 ? [] : await sorgu.sevkIsiIzleri(db, isIdler)).map((x) => [x.isId, x]));
  const bulunan = istekler.flatMap((x) => {
    const iz = x.kalemId !== null ? kalemler.get(x.kalemId) : x.isId !== null ? isler.get(x.isId) : undefined;
    return iz === undefined ? [] : [{ anahtar: x.anahtar, iz, emirId: iz.uretimEmriId ?? x.uretimEmriId }];
  });
  const emirSiparisi = await emirSiparisleri(db, bulunan.flatMap((x) => (x.iz.satisSatirId === null && x.emirId !== null ? [x.emirId] : [])));
  const satirlar = await siparisSatiriOzetleri(db, bulunan.flatMap((x) => (x.iz.satisSatirId === null ? [] : [x.iz.satisSatirId])));
  return new Map(bulunan.map(({ anahtar, iz, emirId }) => {
    const siparis = iz.satisSatirId !== null ? satirlar.get(iz.satisSatirId) : emirId === null ? undefined : emirSiparisi.get(emirId);
    const firmaIdler = [iz.kalemFirmaId, siparis?.firmaId ?? null, iz.noktaFirmaId].filter((f): f is number => f !== null);
    return [anahtar, {
      firmaIdler: [...new Set(firmaIdler)], belgeNo: iz.belgeNo, siparisNo: siparis?.siparisNo ?? null,
      satisSatirId: iz.satisSatirId ?? (emirId === null ? null : emirSiparisi.get(emirId)?.satirId ?? null), satisTakvimId: iz.satisTakvimId, emirId: iz.satisSatirId === null ? emirId : null,
    }];
  }));
}
