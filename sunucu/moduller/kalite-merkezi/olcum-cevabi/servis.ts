import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, yetkiYok } from '#cekirdek/hata.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { KmGorulenAyirma } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import type { KmCevapBekleyenlerCevabi, KmOlcumCevabi, KmOlcumCevabiSonucu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import type { KmIsOlcusu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { isEmriOzetleri, kapanisSonuclari, olcumAyirmasiIcinKilitle, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { olcumuAyir } from '../ayirma/servis.ts';
import { numuneKilitle } from '../sorgular.ts';
import { CEVAP_ILETILERI, cevaplayabilirMi, kapaliEmirReddi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

const LISTE_SINIRI = 200;
const cevaplayan = (k: Kullanici) => ({ id: k.id, onaylayabilir: islemVarMi(k, 'kalite-merkezi.onayla') });

async function kararOplari(db: Db): Promise<sorgular.KararOpu[]> {
  const adimlar = await isEmriOzetleri(db, await sorgular.kararAdimlari(db));
  return [...adimlar].map(([isEmriId, a]) => ({ isEmriId, opNo: a.opNo }));
}

export const cevapBekleyenSayisi = async (db: Db, emirIdler: readonly number[]): Promise<number> => sorgular.bekleyenSayisi(db, emirIdler, await kararOplari(db));

export async function cevapBekleyenler(db: Db, kullanici: Kullanici): Promise<KmCevapBekleyenlerCevabi> {
  const satirlar = await sorgular.bekleyenler(db, LISTE_SINIRI, await kararOplari(db));
  if (satirlar.length === 0) return { olcumler: [] };
  const emirIdleri = [...new Set(satirlar.map((o) => o.uretimEmriId))];
  const emirler = await uretimEmriOzetleri(db, emirIdleri);
  const kapanislar = await kapanisSonuclari(db, emirIdleri);
  const parcalar = await malzemeOzetleri(db, [...new Set([...emirler.values()].flatMap((e) => e.malzemeNo ?? []))]);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((o) => o.kisiId))]);
  const kisi = cevaplayan(kullanici);
  return {
    olcumler: satirlar.map(({ id, kisiId, ...o }) => {
      const emir = emirler.get(o.uretimEmriId);
      const emirKapandi = kapanislar.get(o.uretimEmriId) != null;
      return {
        ...o, olcumId: id, emirNo: emir?.emirNo ?? '', parcaNo: (emir?.malzemeNo == null ? undefined : parcalar.get(emir.malzemeNo))?.kod ?? '', kisi: adlar.get(kisiId) ?? null,
        emirKapandi, cevaplayabilir: emirKapandi ? kisi.onaylayabilir : cevaplayabilirMi({ kaynak: o.kaynak, kisiId }, kisi),
      };
    }),
  };
}

const HESAPSIZ: KmGorulenAyirma = { ayrilacak: 0, kalan: [] };
// Kararla yarışmaz: karar gibi önce numuneyi, sonra emri kilitler ve kararı kilitten sonra okur. Biri kaybeder; karar düşürülmüş ölçümle verilmez.
// "Doğru" denince son uygun ölçümden beri sayılan parça aynı işlemde kalite kararına ayrılır.
export async function olcumuCevapla(
  db: Db, kullanici: Kullanici, olcumId: number, { cevap, gorulen = HESAPSIZ }: { cevap: KmOlcumCevabi; gorulen?: KmGorulenAyirma | undefined }, gunluk: Gunluk,
): Promise<KmOlcumCevabiSonucu> {
  const o = await sorgular.olcumBul(db, olcumId);
  if (o === null) throw bulunamadi(CEVAP_ILETILERI.yok);
  const kisi = cevaplayan(kullanici);
  if (!cevaplayabilirMi(o, kisi)) throw yetkiYok();
  if (o.numuneId !== null) await numuneKilitle(db, o.numuneId);
  await olcumAyirmasiIcinKilitle(db, o.uretimEmriId);
  if ((await kapanisSonuclari(db, [o.uretimEmriId])).get(o.uretimEmriId) != null && kapaliEmirReddi(cevap, kisi.onaylayabilir)) throw cakisma(CEVAP_ILETILERI.emirKapandi);
  const [durum] = await sorgular.cevapDurumlari(db, [olcumId], await kararOplari(db));
  if (durum?.bekliyor !== true || !(await sorgular.cevapEkle(db, { olcumId, cevap, kisiId: kullanici.id }))) throw cakisma(CEVAP_ILETILERI.beklemiyor);
  return { tamam: true, ayrilan: cevap === 'dogru' ? await olcumuAyir(db, kullanici.id, olcumId, gorulen, gunluk) : null };
}

// Karar panelinin ölçüleri: son değerin cevabı ve düşürülmüş değerler. Kararı veren düşürüleni ilkinden itibaren görür.
type SonOlcu = { id: number; kisiId: number; kaynak: 'operator' | 'kalite' | 'cmm' };
export type OlcuCevaplari = (balonId: number, son: SonOlcu | null) => { son: Pick<NonNullable<KmIsOlcusu['son']>, 'olcumId' | 'cevap' | 'cevaplayabilir'> | null; yanlislar: KmIsOlcusu['yanlislar'] };
export async function olcuCevaplari(
  db: Db, kullanici: Kullanici, sonlar: readonly SonOlcu[], kapsam: { numuneId: number } | { uretimEmriId: number; opNo: number },
): Promise<OlcuCevaplari> {
  const kararlar = await kararOplari(db);
  const durumlar = new Map((await sorgular.cevapDurumlari(db, sonlar.map((o) => o.id), kararlar)).map((d) => [d.id, d]));
  const yanlislar = await sorgular.yanlisYazimlar(db, kapsam, kararlar);
  const adlar = await kisiAdlari(db, [...new Set(yanlislar.map((y) => y.kisiId))]);
  const kisi = cevaplayan(kullanici);
  return (balonId, son) => {
    const d = son === null ? undefined : durumlar.get(son.id);
    return {
      son: son === null ? null : {
        olcumId: son.id, cevap: d?.bekliyor === true ? 'bekliyor' : d?.cevap === 'dogru' ? 'dogru' : null,
        cevaplayabilir: d?.bekliyor === true && cevaplayabilirMi(son, kisi),
      },
      yanlislar: yanlislar.filter((y) => y.balonId === balonId).map((y) => ({ deger: y.deger, nitel: y.nitel, kisi: adlar.get(y.kisiId) ?? null, zaman: y.zaman })),
    };
  };
}
