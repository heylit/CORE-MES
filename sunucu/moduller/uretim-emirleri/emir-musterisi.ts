import type { Db } from '#cekirdek/db.ts';
import { projeKodFirmalari } from '../projeler/disari.ts';
import { siparisSatiriOzetleri } from '../siparisler/disari.ts';
import { malzemeOzetleri, musterininKartlari } from '../malzemeler/disari.ts';
import { girdiMusteriMaliUyarisi, sahibininIsiMi } from './kurallar.ts';
import { adimGirdileriTopluGetir, emirMusteriBaglari } from './sorgular.ts';

// İşin müşterisi değişince ona ayrılmış müşteri malı başkasının işinde kalabilir. Ayırmayı stok bilir ve bu modülü ithal eder; koruma kablolamada kaydedilir.
export type MusteriDegisimiKorumasi = <T>(db: Db, is: () => Promise<T>) => Promise<T>;
let koruma: MusteriDegisimiKorumasi | null = null;
export function musteriDegisimiKorumasiKaydet(k: MusteriDegisimiKorumasi | null): void { koruma = k; }
export async function musteriDegisimiKorumali<T>(db: Db, is: () => Promise<T>): Promise<T> {
  if (koruma === null) throw new Error('İşin müşterisini değiştirmek için stok koruması kayıtlı değil (kablolama).');
  return koruma(db, is);
}

// Emir başına işin gittiği müşteriler. Siparişi ve projesi olmayan stok işinde ve müşterisi yazılmamış projede liste boştur; dallı işte birden
// çok müşteri olabilir. Müşterinin malı yalnız tek müşterisi olan ve o müşteriye giden işte kullanılır. Yetki denetlemez.
export async function emirlerinMusterileri(db: Db, emirIdleri: readonly number[]): Promise<Map<number, number[]>> {
  const idler = [...new Set(emirIdleri)];
  const sonuc = new Map<number, Set<number>>(idler.map((id) => [id, new Set()]));
  const baglar = await emirMusteriBaglari(db, idler);
  if (baglar.length > 0) {
    const satirlar = await siparisSatiriOzetleri(db, [...new Set(baglar.flatMap((b) => (b.siparisSatiriId === null ? [] : [b.siparisSatiriId])))]);
    const projeIdler = [...new Set(baglar.flatMap((b) => (b.projeId === null ? [] : [b.projeId])))];
    const projeler = await projeKodFirmalari(db, projeIdler);
    for (const b of baglar) {
      const firma = b.siparisSatiriId !== null ? satirlar.get(b.siparisSatiriId)?.firmaId : projeler.get(b.projeId!)?.firmaId;
      if (firma !== undefined && firma !== null) sonuc.get(b.emirId)?.add(firma);
    }
  }
  return new Map([...sonuc].map(([id, l]) => [id, [...l].sort((a, b) => a - b)]));
}

// Emrin karşıladığı siparişlerin müşterideki numaraları (yazılmamış olan girmez); yetki denetlemez.
export async function emirlerinMusteriSiparisNolari(db: Db, emirIdleri: readonly number[]): Promise<Map<number, string[]>> {
  const baglar = (await emirMusteriBaglari(db, [...new Set(emirIdleri)])).filter((b) => b.siparisSatiriId !== null);
  const satirlar = await siparisSatiriOzetleri(db, baglar.map((b) => b.siparisSatiriId!));
  const sonuc = new Map<number, string[]>();
  for (const b of baglar) {
    const no = satirlar.get(b.siparisSatiriId!)?.musteriSiparisNo;
    if (no) sonuc.set(b.emirId, [...new Set([...(sonuc.get(b.emirId) ?? []), no])]);
  }
  return sonuc;
}

// Açılan emrin girdilerinde başka müşterinin malı: emir açılır, malın bu işe verilemeyeceği baştan söylenir.
export async function girdiSahibiUyarisi(db: Db, uretimEmriId: number, isEmriIdleri: readonly number[]): Promise<string[]> {
  const girdiler = isEmriIdleri.length === 0 ? [] : await adimGirdileriTopluGetir(db, isEmriIdleri);
  const sahipler = await musterininKartlari(db, [...new Set(girdiler.map((g) => g.malzemeNo))]);
  if (sahipler.size === 0) return [];
  const musteriler = (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  const ters = [...sahipler].filter(([, sahip]) => !sahibininIsiMi(sahip, musteriler)).map(([no]) => no);
  if (ters.length === 0) return [];
  const kartlar = await malzemeOzetleri(db, ters);
  return [girdiMusteriMaliUyarisi(ters.map((no) => kartlar.get(no)?.kod ?? String(no)), musteriler.length)];
}
