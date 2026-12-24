import type { Db } from '#cekirdek/db.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { GIDER_KALEMI_ADI } from '#paylasilan/finans-motor/donustur.ts';
import { alimButceleri, alimButceYili, alimiButceKilitle, alimKullanimi, type AlimButceleri } from '../finans/disari.ts';
import { departmanListesi } from '../ik/disari.ts';
import { onayliTaahhutler, siparisTaahhudu, type TaahhutSatiri } from './butce-dagilimi.ts';
import { artisSatirlari, butceSiniri, type AlimPayiSatiri, type ButceSinirSatiri } from './butce-kurallar.ts';
import * as s from './sorgular.ts';

// 4947 madde 22, Soru 2 a: bütçeyi aşan alım. Bütün onay yolları buradan geçer.
export const BUTCE_ONAYI: Islem = 'finans.butce-onayla';
export interface AlimSiniri { satirlar: ButceSinirSatiri[]; asanlar: ButceSinirSatiri[]; surumler: AlimButceleri['surumler'] }

const taahhut = async (db: Db, talepId: string, varsay: boolean, bugun: string): Promise<TaahhutSatiri[]> =>
  [...await siparisTaahhudu(db, talepId), ...(await onayliTaahhutler(db, varsay ? talepId : null, bugun)).filter((x) => x.talepId === talepId)];
const yillara = (satirlar: readonly TaahhutSatiri[], surumler: AlimButceleri['surumler'], bugun: string): AlimPayiSatiri[] => satirlar.flatMap(({ tl, ...x }) => {
  const yil = alimButceYili(x, surumler, bugun);
  return yil === null ? [] : [{ yil, birimNo: x.birimNo, birimYazili: x.birimYazili, kalem: x.kalem, paraBirimi: x.paraBirimi, deger: x.deger, kurus: tl }];
});

// Değişiklikten önceki tutar, yazmadan önce okunur. Onaylı yıl bütçesi yoksa hiçbir alım denetlenmez, null döner.
export async function oncekiTaahhut(db: Db, talepId: string): Promise<TaahhutSatiri[] | null> {
  return (await alimButceleri(db)).surumler.size === 0 ? null : taahhut(db, talepId, false, await s.bugun(db));
}

// Yazdıktan sonra çağrılır: alımın kendi tutarı kullanımda bir kez sayılır, ret bütün yazıyı geri alır. `varsay`: onay kaydı henüz
// yazılmadı. `kilitle` yalnız ekranın okuduğu ön bakışta kapalıdır.
export async function alimSiniri(db: Db, talepId: string, once: readonly TaahhutSatiri[], g: { varsay: boolean; kilitle: boolean }): Promise<AlimSiniri | null> {
  const bugun = await s.bugun(db), { surumler: ilkSurumler } = await alimButceleri(db);
  const sonra = await taahhut(db, talepId, g.varsay, bugun);
  if (artisSatirlari(yillara(once, ilkSurumler, bugun), yillara(sonra, ilkSurumler, bugun)).length === 0) return null;
  if (g.kilitle) await alimiButceKilitle(db);
  // Kilidi beklerken bütçe onaylanmış ya da geri alınmış olabilir.
  const { surumler, hucreler } = await alimButceleri(db);
  const artislar = artisSatirlari(yillara(once, surumler, bugun), yillara(sonra, surumler, bugun));
  if (artislar.length === 0) return null;
  const yillar = [...new Set(artislar.map((x) => x.yil))];
  const kullanim = [...await alimKullanimi(db, yillar, surumler, bugun), ...yillara(await onayliTaahhutler(db, g.varsay ? talepId : null, bugun), surumler, bugun)];
  const satirlar = butceSiniri(artislar, hucreler, kullanim);
  return { satirlar, asanlar: satirlar.filter((x) => x.durum === 'asiyor' || x.durum === 'hesaplanamadi'), surumler };
}

// Fiyat görmeyen de okuyabilir: tutar yazılmaz.
export async function asimMetni(db: Db, asanlar: readonly ButceSinirSatiri[]): Promise<string> {
  const birimler = new Map((await departmanListesi(db)).map((d) => [d.no, d.ad]));
  const yer = (x: ButceSinirSatiri): string => `${x.birimNo === null ? 'Şirket geneli' : birimler.get(x.birimNo) ?? `Departman ${x.birimNo}`}, ${x.kalem === null ? 'kalemi seçilmemiş' : GIDER_KALEMI_ADI[x.kalem].split(' (')[0]!} (${x.yil})`;
  const kursuz = asanlar.every((x) => x.durum === 'hesaplanamadi');
  return `${kursuz ? 'Kuru bilinmediği için bütçeye sığdığı hesaplanamıyor' : 'Bütçe aşımı'}: ${asanlar.map(yer).join('; ')}. Bu alımı yalnız bütçe onay yetkisi olan (Genel Müdür) onaylar.`;
}
export const asimReddi = async (db: Db, asanlar: readonly ButceSinirSatiri[]) => yetkiYok(await asimMetni(db, asanlar));

export type ButceIslemi = 'onay' | 'siparis' | 'degisiklik' | 'iptal_donusu' | 'kayit';
export async function dayanakYaz(db: Db, sinir: AlimSiniri, g: { talepId: string; kisiId: number; vekaletId: number | null; islem: ButceIslemi }): Promise<void> {
  const tl = (k: number | null): string | null => (k === null ? null : (k / 100).toFixed(2));
  for (const x of sinir.satirlar) await s.onayButcesiEkle(db, { ...g, ...x, butceSurumNo: sinir.surumler.get(x.yil)!, butce: tl(x.butce), kalan: tl(x.kalan), artis: tl(x.artis) });
}
