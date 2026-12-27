import type { Db } from '#cekirdek/db.ts';
import { emirlerinSevkKalemleri } from '../../sevkiyat/disari.ts';
import { uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { sevkAciklamasi, sevkAdediBinde, sevkeUygunLotlar } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri, depoCikisAciklamasi, RED_EKI } from './dis-akis.ts';
import { paylariYaz } from './fason-korumasi.ts';

export interface SevkLotuIstegi { kalemId: number; isId: number | null; uretimEmriId: number; adet: string | null }
type Sevk = SevkLotuIstegi & { cikti: boolean };
// Koli etiketinin lotu: sevkin geri alınmamış hareketlerinde (depo çıkışı; eski düzende yola çıkış ve teslim) geçen lotlar. Stoktan henüz
// çıkmamış sevkte emrin sevke uygun lotları. Emrin bütün lotları verilmez: parçalı sevkte önceki sevkin lotu bu kolide değildir.
// Çıkışı yazılmış ama stoktan parça almamış sevkin ve lotu olmayan kalemin listesi boştur. Salt okur, satır kilitlemez.
export async function sevkKalemlerininLotlari(db: Db, kalemler: readonly SevkLotuIstegi[]): Promise<Map<number, string[]>> {
  if (kalemler.length === 0) return new Map();
  const emirIdler = [...new Set(kalemler.map((k) => k.uretimEmriId))];
  const emirler = await uretimEmriOzetleri(db, emirIdler);
  // Emrin öteki sevkleri de okunur: çıkmamış olanlar aynı stoğu bekler.
  const sevkler = new Map<number, Sevk>(kalemler.map((k) => [k.kalemId, { ...k, cikti: false }]));
  for (const k of await emirlerinSevkKalemleri(db, emirIdler)) sevkler.set(k.kalemId, k);

  const aranan = [...sevkler.values()].flatMap((k) => {
    const emirNo = emirler.get(k.uretimEmriId)?.emirNo;
    if (emirNo === undefined) return [];
    const aciklamalar = [depoCikisAciklamasi(k.kalemId, emirNo), ...(k.isId === null ? [] : [sevkAciklamasi(k.isId, emirNo, 'yola'), sevkAciklamasi(k.isId, emirNo, 'teslim')])];
    return aciklamalar.map((aciklama) => ({ kalemId: k.kalemId, uretimEmriId: k.uretimEmriId, aciklama }));
  });
  const hareketler = await sorgular.sevkHareketiLotlari(db, aranan.map((a) => a.uretimEmriId), aranan.map((a) => a.aciklama), RED_EKI);
  const kalemi = new Map(aranan.map((a) => [`${String(a.uretimEmriId)} ${a.aciklama}`, a.kalemId]));
  const cikan = new Map<number, Set<string>>();
  for (const h of hareketler) {
    const kalemId = kalemi.get(`${String(h.uretimEmriId)} ${h.aciklama}`)!;
    cikan.set(kalemId, (cikan.get(kalemId) ?? new Set()).add(h.lotNo));
  }

  const bekleyenler = [...sevkler.values()].filter((k) => !k.cikti && !cikan.has(k.kalemId));
  const uygun = await emirlerinUygunLotlari(db, bekleyenler, emirler);
  return new Map(kalemler.map((k) => [k.kalemId, cikan.has(k.kalemId) ? [...cikan.get(k.kalemId)!] : sevkler.get(k.kalemId)!.cikti ? [] : uygun.get(k.uretimEmriId) ?? []]));
}

async function emirlerinUygunLotlari(db: Db, bekleyenler: readonly Sevk[], emirler: Awaited<ReturnType<typeof uretimEmriOzetleri>>): Promise<Map<number, string[]>> {
  const urunler = [...new Set(bekleyenler.map((k) => k.uretimEmriId))].flatMap((id) => { const no = emirler.get(id)?.malzemeNo ?? null; return no === null ? [] : [{ uretimEmriId: id, malzemeId: no }]; });
  if (urunler.length === 0) return new Map();
  const bakiyeler = await sorgular.emirlerinSevkBakiyeleri(db, urunler);
  const ncr = await acikNcrPartileri(db, bakiyeler);
  const sonuc = new Map<number, string[]>();
  for (const { uretimEmriId, malzemeId } of urunler) {
    const satirlar = bakiyeler.filter((b) => b.uretimEmriId === uretimEmriId);
    // Fasona ayrılan pay müşteriye çıkmaz. Yalnız lot seçimini değiştirebileceği yerde, tek lotlu olmayan emirde okunur.
    const payli = new Set(satirlar.map((b) => b.lotNo)).size > 1 ? await paylariYaz(db, malzemeId, satirlar) : satirlar;
    const adetler = bekleyenler.filter((k) => k.uretimEmriId === uretimEmriId).map((k) => (k.adet === null ? null : sevkAdediBinde(k.adet)));
    sonuc.set(uretimEmriId, sevkeUygunLotlar(payli, adetler.includes(null) ? null : adetler.reduce((t: bigint, a) => t + a!, 0n), ncr));
  }
  return sonuc;
}
