import type { Db } from '#cekirdek/db.ts';
import type { HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { ustleriyleStoktanOnceKilitle } from '../../uretim-emirleri/disari.ts';
import { type GeriDonen, type GeriDonenNotu, kararliLotaDondu, netDonenler } from '../geri-donen-kurallar.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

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
