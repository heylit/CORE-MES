import type { Db } from '#cekirdek/db.ts';
import type { HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { type GeriDonen, type GeriDonenNotu, kararliLotaDondu, netDonenler } from '../geri-donen-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { DonenPay } from './hatali-pay.ts';

// 5488: elle geri alınan çıkışın malzemesi çıktığı günkü kalitesiyle döner. Lot arada uygunsuzluğa alındıysa dönen miktarın da o uygunsuzluğa
// katılması gerekir. Uygunsuzluk Kalite Merkezi'nindir; stok onu ithal edemez, bağı sunucu/kablolama kurar.

// Dönen: lot başına söylenecek metin; söyleyecek bir şey yoksa lot haritada yoktur.
export type GeriDonenAyirici = (db: Db, kisiId: number, donenler: readonly GeriDonen[]) => Promise<ReadonlyMap<number, GeriDonenNotu>>;
let ayirici: GeriDonenAyirici | null = null;
export function geriDonenAyiriciKaydet(a: GeriDonenAyirici | null): void { ayirici = a; }

type Hareket = sorgular.HareketHam;
const lotlaCikisMi = (h: Hareket): h is Hareket & { partiId: number } => h.kaynakKonumId !== null && h.hedefKonumId === null && h.partiId !== null;

// Uygunsuzluğun kaydıyla aynı sıra: emirler, lot, satırlar. Lotun hepsi çıkmışsa kilitlenecek satırı yoktur; iki işlem yalnız lotun kilidinde
// buluşur. hareketler: geri alınacak olanlar; kendi kilitleri bundan sonra alınır.
export async function geriDonenLotuKilitle(db: Db, hareketler: readonly (Hareket | null)[]): Promise<void> {
  const cikislar = hareketler.filter((h) => h !== null).filter(lotlaCikisMi);
  if (cikislar.length === 0) return;
  const partiler = cikislar.map((h) => h.partiId);
  await ustleriyleStoktanOnceKilitle(db, [...new Set([...await sorgular.partilerinKararEmirleri(db, partiler), ...cikislar.flatMap((h) => h.uretimEmriId ?? [])])]);
  await sorgular.uygunsuzlukLotuKilidi(db, partiler);
}

// cevap: yazılmış geri alma (düzeltmede doğrusu da). Kalite değişikliği ayrı harekettir, geri almanın aynası bozulmaz. eskiler: geri alınan çıkışlar.
export async function geriDoneniAyir(db: Db, kisiId: number, eskiler: readonly (Hareket | null)[], cevap: HareketCevabi): Promise<HareketCevabi> {
  const cikislar = eskiler.filter((h) => h !== null).filter(lotlaCikisMi);
  if (cikislar.length === 0) return cevap;
  const yazilan: Hareket[] = [];
  for (const id of cevap.hareketIdler) { const h = await sorgular.hareketBul(db, id); if (h !== null) yazilan.push(h); }
  const partiler = [...new Set(cikislar.map((h) => h.partiId))], birimler = await malzemeOzetleri(db, [...new Set(cikislar.map((h) => h.malzemeId))]);
  const lotlar = partiler.map((partiId) => {
    const [ilk] = cikislar.filter((h) => h.partiId === partiId).sort((a, b) => Date.parse(a.zaman) - Date.parse(b.zaman));
    return { partiId, lotNo: ilk!.lotNo ?? '', birim: birimler.get(ilk!.malzemeId)?.birim ?? '', cikisZamani: ilk!.zaman };
  });
  const satirlar = (await sorgular.partilerinSatirlari(db, partiler)).map((s) => ({ ...s, miktar: binde(s.miktar), yolda: binde(s.yolda) }));
  const donenler = netDonenler(yazilan.map((h) => ({ ...h, miktar: binde(h.miktar) })), satirlar, lotlar);
  if (donenler.length === 0) return cevap;
  const soylenen = ayirici === null ? new Map<number, GeriDonenNotu>() : await ayirici(db, kisiId, donenler);
  const notlar = partiler.flatMap((p): GeriDonenNotu[] => {
    const not = soylenen.get(p), kararli = not === undefined ? kararliLotaDondu(donenler.filter((d) => d.partiId === p), satirlar) : null;
    return not !== undefined ? [not] : kararli === null ? [] : [{ metin: kararli, serbest: true }];
  });
  return notlar.length === 0 ? cevap : { ...cevap, uyari: notlar.map((n) => n.metin).join(' '), ...(notlar.some((n) => n.serbest) ? { uyariKalir: true as const } : {}) };
}

// 5504: ayrılmış hatalı parça kararla ya da kaydı geri alınınca lotuna döner; ayrıyken açılan uygunsuzluk onu almamıştır. Kararın sayımından ve rework
// lotu payını almadan önce çağrılır; çağıran, dönüşten önce lotun kilidini alır. ayrildi: hatalı lotunun açıldığı zaman.
export const donenPayinLotunuKilitle = async (db: Db, lotIdler: readonly number[], lotsuzlar: readonly number[] = []): Promise<void> => {
  const partiler: number[] = [...lotsuzlar];
  for (const id of lotIdler) partiler.push(...(await sorgular.lotPartileri(db, id)).map((p) => p.partiId));
  await sorgular.uygunsuzlukLotuKilidi(db, partiler);
};
// katildi: dönenin hepsi uygunsuzluğa girdi; ilerleyecek serbest parça yok.
interface DonenPayinNotu { uyari: string | null; katildi: boolean }
export async function donenPayiAyir(db: Db, kisiId: number, g: { lotNo: string; uretimEmriId: number; ayrildi: string; kararli: boolean; sartliKabul?: boolean }, donen: readonly DonenPay[]): Promise<DonenPayinNotu> {
  const yok = { uyari: null, katildi: false };
  if (ayirici === null || donen.length === 0) return yok;
  const birimler = await malzemeOzetleri(db, [...new Set(donen.map((d) => d.malzemeId))]), satirlar = await sorgular.partilerinSatirlari(db, [...new Set(donen.map((d) => d.partiId))]);
  const donenler = donen.flatMap((d): GeriDonen[] => {
    const satir = satirlar.find((s) => s.partiId === d.partiId && s.konumId === d.konumId && s.statuId === d.statuId && s.kalite === d.kalite);
    const eldeki = satir === undefined ? 0n : binde(satir.miktar) - binde(satir.yolda), miktar = eldeki < d.miktar ? eldeki : d.miktar;
    if (miktar <= 0n || (d.kalite !== 'serbest' && d.kalite !== 'sartli')) return [];
    return [{ partiId: d.partiId, lotNo: g.lotNo, birim: birimler.get(d.malzemeId)?.birim ?? '', cikisZamani: g.ayrildi, konumId: d.konumId, statuId: d.statuId, kalite: d.kalite, miktar, uretimEmriId: g.uretimEmriId, ...(g.kararli ? { kararli: true as const } : {}), ...(g.sartliKabul === true ? { sartliKabul: true as const } : {}) }];
  });
  if (donenler.length === 0) return yok;
  const notlar = [...(await ayirici(db, kisiId, donenler)).values()];
  return { uyari: notlar.map((n) => n.metin).join(' ') || null, katildi: notlar.length > 0 && notlar.every((n) => !n.serbest) };
}
