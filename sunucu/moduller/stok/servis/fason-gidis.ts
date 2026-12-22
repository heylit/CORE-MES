import type { Db } from '#cekirdek/db.ts';
import { malzemeAdlari } from '../../malzemeler/disari.ts';
import { firmaAdlari } from '../../musteri-tedarikci/disari.ts';
import { fasonIsEmriSiparisleri } from '../../satin-alma/disari.ts';
import { fasonGidisDurumlari, type FasonGidisDurumu } from '../../sevkiyat/disari.ts';
import type { FasonGidisGirdisi, FasonSiparisi } from '../kurallar.ts';

// 4699: adımların verilmiş fason siparişleri (no, firma, adet). Kayıtlı firmanın adı karttan, kayıtsızınki tekliften.
export async function fasonAdimSiparisleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, FasonSiparisi[]>> {
  const l = await fasonIsEmriSiparisleri(db, isEmriIdleri);
  const adlar = await firmaAdlari(db, l.flatMap((s) => (s.firmaId === null ? [] : [s.firmaId])));
  const sonuc = new Map<number, FasonSiparisi[]>();
  for (const s of l) {
    const satir = { no: s.siparisNo, firma: (s.firmaId === null ? undefined : adlar.get(s.firmaId)) ?? s.tedarikciAdi, miktar: s.miktar, birim: s.birim };
    sonuc.set(s.isEmriId, [...sonuc.get(s.isEmriId) ?? [], satir]);
  }
  return sonuc;
}
// 4699: açık fason adımlarının gidişi, siparişi ve firmasıyla (Depo işleri ve Üretim emri işleri aynı okumadan).
export type FasonGidisi = FasonGidisDurumu & FasonGidisGirdisi;
export async function fasonGidisleri(db: Db): Promise<FasonGidisi[]> {
  const l = await fasonGidisDurumlari(db);
  if (l.length === 0) return [];
  const siparisler = await fasonAdimSiparisleri(db, l.map((d) => d.isEmriId));
  const firmalar = await firmaAdlari(db, l.flatMap((d) => (d.firmaId === null ? [] : [d.firmaId])));
  const malzemeler = await malzemeAdlari(db, [...new Set(l.flatMap((d) => (d.malzemeNo === null ? [] : [d.malzemeNo])))]);
  return l.map((d) => ({
    ...d, siparisler: siparisler.get(d.isEmriId) ?? [], firmaAd: d.firmaId === null ? null : firmalar.get(d.firmaId) ?? null,
    malzemeAd: d.malzemeNo === null ? null : malzemeler.get(d.malzemeNo) ?? null,
  }));
}
