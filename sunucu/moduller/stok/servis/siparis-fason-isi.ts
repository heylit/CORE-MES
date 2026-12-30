import type { Db } from '#cekirdek/db.ts';
import type { AcikSiparisSatiri } from '#paylasilan/sozlesme/stok.ts';
import { fasonGidisCikislari } from '../../sevkiyat/disari.ts';
import { adimKokleri, birlesmeHedefleri, bolunmeAileleri, emirAdimlari, fasondaAdet, fasonHareketleriGetir, fasonOzeti, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';

// adimlar: sayıların toplandığı iş emirleri; önce siparişin kendi adımı.
export type SiparisFasonIsi = NonNullable<AcikSiparisSatiri['fasonIsi']> & { adimlar: number[] };

// Fason siparişinin işi ve sayıları; kapanmış ve iptal edilmiş emrin işi de gelir, olmayan iş emri haritada yoktur. Bölünen işte sipariş üst
// işin adımında kalır, parça partinin adımından gider; kardeşine katılan partide sipariş kapanan emirde kalır, parça katıldığı emirden gider.
// Sayı, adımın işini sürdüren adımların toplamıdır. gonderilen yazılmış gidiştir, cikacak onun depodan henüz çıkmayanı: firmaya giden
// ikisinin farkıdır. Sorgu sayısı iş sayısıyla artmaz.
export async function siparisFasonIsleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, SiparisFasonIsi>> {
  const isler = await isEmriOzetleri(db, isEmriIdleri);
  if (isler.size === 0) return new Map();
  const kendi = [...isler.values()].map((x) => x.uretimEmriId);
  const emirler = [...new Set([...kendi, ...(await bolunmeAileleri(db, [...new Set(kendi)], true)).map((u) => u.id)])];
  const katilan = new Map((await birlesmeHedefleri(db, emirler)).map((x) => [x.id, x]));
  const suren = (emirId: number): { id: number; no: string } | null => {
    let son: { id: number; no: string } | null = null;
    for (let x = katilan.get(emirId), n = 0; x !== undefined && n < katilan.size; x = katilan.get(x.hedefId), n += 1) son = { id: x.hedefId, no: x.hedefNo };
    return son;
  };
  const adimlar = (await emirAdimlari(db, emirler)).filter((a) => a.fason);
  const surdurenler = new Map<number, number[]>();
  for (const k of await adimKokleri(db, [...new Set([...adimlar.map((a) => a.isEmriId), ...isler.keys()])])) surdurenler.set(k.kokIsEmriId, [...(surdurenler.get(k.kokIsEmriId) ?? []), k.isEmriId]);
  const hareketler = await fasonHareketleriGetir(db, [...new Set([...isler.keys(), ...adimlar.map((a) => a.isEmriId), ...[...surdurenler.values()].flat()])]);
  const cikacaklar = new Map<number, number>();
  for (const c of await fasonGidisCikislari(db, emirler)) cikacaklar.set(c.isEmriId, (cikacaklar.get(c.isEmriId) ?? 0) + c.depoda);
  return new Map([...isler].map(([id, is]) => {
    const t = { gonderilen: 0, cikacak: 0, donen: 0, hurda: 0, firmada: 0 };
    const hedef = suren(is.uretimEmriId);
    const kokler = [id, ...(hedef === null ? [] : adimlar.filter((a) => a.uretimEmriId === hedef.id && a.opNo === is.opNo).map((a) => a.isEmriId))];
    const toplanan = [...new Set(kokler.flatMap((k) => [k, ...(surdurenler.get(k) ?? [])]))];
    for (const adim of toplanan) {
      const o = fasonOzeti(hareketler.filter((h) => h.isEmriId === adim));
      const cikacak = cikacaklar.get(adim) ?? 0;
      t.gonderilen += o.gonderilen;
      t.cikacak += cikacak;
      t.donen += o.donenSaglam;
      t.hurda += o.donenHurda;
      t.firmada += fasondaAdet({ gonderilen: o.gonderilen, donen: o.donenSaglam, hurda: o.donenHurda }, cikacak);
    }
    return [id, { emirNo: hedef?.no ?? is.emirNo, opNo: is.opNo, adim: is.ad, ...t, adimlar: toplanan }] as const;
  }));
}
