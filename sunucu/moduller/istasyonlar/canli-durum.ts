import type { Db } from '#cekirdek/db.ts';
import type { MakineCanliDurumu, PanoOzetiCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { makineCanliDurumu, type MakineIsi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Üretim emirleri ve tezgâh modülleri bu modülü ithal eder; ters yöndeki okumalar kablolamadan gelir.
export type MakineIsiOkuyucusu = (db: Db, makineIdleri: readonly number[]) => Promise<ReadonlyMap<number, MakineIsi>>;
export type MakineSinyaliOkuyucusu = (db: Db, simdi: Date) => Promise<readonly number[]>;
let isOkuyucusu: MakineIsiOkuyucusu | null = null;
let sinyalOkuyucusu: MakineSinyaliOkuyucusu | null = null;
export const makineIsiOkuyucusuKaydet = (o: MakineIsiOkuyucusu | null): void => { isOkuyucusu = o; };
export const makineSinyaliOkuyucusuKaydet = (o: MakineSinyaliOkuyucusu | null): void => { sinyalOkuyucusu = o; };

// Tezgâh bağlantısının ya da SmartES'in şu an çalışıyor okuduğu makineler; eskimiş okumayı kaynağın kendi kuralı ayıklar.
export async function sinyalliMakineler(db: Db, simdi: Date): Promise<ReadonlySet<number>> {
  if (sinyalOkuyucusu === null) throw new Error('Makinenin sinyal okuyucusu bağlı değil (kablolama).');
  return new Set(await sinyalOkuyucusu(db, simdi));
}

// Aktif makine başına tek satır; açıklama yalnız elle girilen arıza ve bakımındır.
export async function makineCanliDurumlari(db: Db, simdi: Date = new Date()): Promise<MakineCanliDurumu[]> {
  if (isOkuyucusu === null || sinyalOkuyucusu === null) throw new Error('Makinenin iş ya da sinyal okuyucusu bağlı değil (kablolama).');
  const makineler = (await sorgular.makineleriListele(db, { pasiflerDahil: false, istasyonId: null })).map((m) => m.id);
  const elle = new Map((await sorgular.makineDurumlari(db)).map((d) => [d.makineId, d]));
  const isler = await isOkuyucusu(db, makineler);
  const sinyal = await sinyalliMakineler(db, simdi);
  return makineler.map((makineId) => {
    const girilen = elle.get(makineId);
    const durum = makineCanliDurumu({ elle: girilen?.durum ?? null, is: isler.get(makineId) ?? null, sinyal: sinyal.has(makineId) });
    return { makineId, durum, aciklama: durum === 'ariza' || durum === 'bakim' ? girilen?.aciklama ?? null : null };
  });
}

export async function makineSayilari(db: Db): Promise<PanoOzetiCevabi['makine']> {
  const liste = await makineCanliDurumlari(db);
  const say = (d: MakineCanliDurumu['durum']): number => liste.filter((m) => m.durum === d).length;
  return { toplam: liste.length, calisiyor: say('calisiyor'), duruyor: say('duruyor'), bos: say('bos'), ariza: say('ariza'), bakim: say('bakim') };
}
