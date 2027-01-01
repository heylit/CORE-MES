// 5818: müşteri iadesinin siparişteki yeri. İadenin kalemi, geldiği sevkten bulunur; sevki bilinmeyen iade hiçbir siparişte görünmez.
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { sevkIzleri, satisSatirlariniKilitle } from '../../sevkiyat/disari.ts';
import { iadeDuzeltildi, iadeGeriGonderildi, iadeKabulEdildi, type SiparisIadesi } from '../../siparisler/disari.ts';
import { siparisSatirlarininEmirTakvimleri } from '../../uretim-emirleri/disari.ts';
import { sevkinKalemi } from '../musteri-iadesi-kurallar.ts';
import * as sorgular from '../sorgular.ts';

async function sipariseBagla(db: Db, l: readonly sorgular.SevkliIadeHam[]): Promise<SiparisIadesi[]> {
  if (l.length === 0) return [];
  const izler = await sevkIzleri(db, l.map((x) => ({ anahtar: x.malKabulSatiriId, ...sevkinKalemi(x.sevkAciklamasi), uretimEmriId: x.uretimEmriId })));
  const emirli = [...izler.values()].flatMap((z) => (z.satisSatirId === null || z.emirId === null ? [] : [z.satisSatirId]));
  const takvimler = new Map((emirli.length === 0 ? [] : await siparisSatirlarininEmirTakvimleri(db, emirli)).map((e) => [e.emirId, e.takvimId]));
  return l.flatMap((x) => {
    const iz = izler.get(x.malKabulSatiriId);
    if (iz === undefined || iz.satisSatirId === null) return [];
    return [{
      malKabulSatiriId: x.malKabulSatiriId, malKabulId: x.malKabulId, malKabulNo: x.malKabulNo, an: x.an, ilkAn: x.ilkAn, lotNo: x.lotNo, neden: x.neden, aciklama: x.aciklama,
      satirId: iz.satisSatirId, takvimId: iz.emirId === null ? iz.satisTakvimId : takvimler.get(iz.emirId) ?? null, miktar: Number(x.miktar), geriGonderilen: Number(x.geriGonderilen),
    }];
  });
}
export const siparisIadeleri = async (db: Db, malzemeNolari: readonly number[]): Promise<SiparisIadesi[]> => sipariseBagla(db, await sorgular.kartlarinSevkliIadeleri(db, malzemeNolari));

// Karar satış satırını kilitler: iade belgesi yazılırken ya da düzeltilirken verilen karar bekler, kaybolmaz. Depo çıkışı da satış satırından başlar.
// eskiIadeler: düzeltilen belgeninkiler; yeni belgede olmayan kalem de kilitlenir.
export async function iadeKalemleriniKilitle(db: Db, sevkHareketIdler: readonly number[], eskiIadeler: readonly SiparisIadesi[] = []): Promise<void> {
  const sevkler = await sorgular.sevkCikislariBul(db, sevkHareketIdler);
  const izler = await sevkIzleri(db, sevkler.map((x) => ({ anahtar: x.hareketId, ...sevkinKalemi(x.aciklama), uretimEmriId: x.uretimEmriId ?? x.partiEmirId })));
  await satisSatirlariniKilitle(db, [...eskiIadeler.map((x) => x.satirId), ...[...izler.values()].flatMap((z) => (z.satisSatirId === null ? [] : [z.satisSatirId]))]);
}

export async function iadeKabuluBildir(db: Db, k: Kullanici, satirIdler: readonly number[]): Promise<void> {
  await iadeKabulEdildi(db, k, await satirlarinIadeleri(db, satirIdler));
}
// Düzeltilen belgenin iadesi artık geçerli sayılmaz: eski satırlar düzeltmeden önce okunur.
export const satirlarinIadeleri = async (db: Db, satirIdler: readonly number[]): Promise<SiparisIadesi[]> => sipariseBagla(db, await sorgular.satirlarinSevkliIadeleri(db, satirIdler));
export async function iadeDuzeltmesiniTasi(db: Db, k: Kullanici, eski: readonly SiparisIadesi[], yeniSatirIdler: readonly number[]): Promise<void> {
  await iadeDuzeltildi(db, k, eski, await satirlarinIadeleri(db, yeniSatirIdler));
}
// Kalitenin "müşteriye geri gönder" kararı: satış satırı stok bakiyesinden önce kilitlenir, çıkış yazılınca siparişe haber verilir.
export async function musteriyeGeriGonder<T>(db: Db, kisiId: number, satirId: number, cikis: () => Promise<T>): Promise<T> {
  const once = await satirlarinIadeleri(db, [satirId]);
  await satisSatirlariniKilitle(db, once.map((x) => x.satirId));
  const sonuc = await cikis();
  if (once.length > 0) await iadeGeriGonderildi(db, { id: kisiId }, once, await satirlarinIadeleri(db, [satirId]));
  return sonuc;
}
