import type { Db } from '#cekirdek/db.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { OnayButcesiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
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

// Onaylı yıl bütçesi yoksa hiçbir alım denetlenmez.
export const butceDenetimiVar = async (db: Db): Promise<boolean> => (await alimButceleri(db)).surumler.size > 0;
// Değişiklikten önceki tutar, yazmadan önce okunur; denetim yoksa null döner.
export async function oncekiTaahhut(db: Db, talepId: string): Promise<TaahhutSatiri[] | null> {
  return !await butceDenetimiVar(db) ? null : taahhut(db, talepId, false, await s.bugun(db));
}

// Yazdıktan sonra çağrılır: alımın kendi tutarı kullanımda bir kez sayılır, ret bütün yazıyı geri alır. `varsay`: onay kaydı henüz yazılmadı.
export async function alimSiniri(db: Db, talepId: string, once: readonly TaahhutSatiri[], g: { varsay: boolean }): Promise<AlimSiniri | null> {
  const bugun = await s.bugun(db), { surumler: ilkSurumler } = await alimButceleri(db);
  const sonra = await taahhut(db, talepId, g.varsay, bugun);
  if (artisSatirlari(yillara(once, ilkSurumler, bugun), yillara(sonra, ilkSurumler, bugun)).length === 0) return null;
  await alimiButceKilitle(db);
  // Kilidi beklerken bütçe onaylanmış ya da geri alınmış olabilir.
  const { surumler, hucreler } = await alimButceleri(db);
  const artislar = artisSatirlari(yillara(once, surumler, bugun), yillara(sonra, surumler, bugun));
  if (artislar.length === 0) return null;
  const yillar = [...new Set(artislar.map((x) => x.yil))];
  const kullanim = [...await alimKullanimi(db, yillar, surumler, bugun), ...yillara(await onayliTaahhutler(db, g.varsay ? talepId : null, bugun), surumler, bugun)];
  const satirlar = butceSiniri(artislar, hucreler, kullanim);
  return { satirlar, asanlar: satirlar.filter((x) => x.durum === 'asiyor' || x.durum === 'hesaplanamadi'), surumler };
}

const tl = (k: number | null): string | null => (k === null ? null : (k / 100).toFixed(2));
async function yerleriKur(db: Db): Promise<(x: ButceSinirSatiri) => { birim: string; kalem: string }> {
  const birimler = new Map((await departmanListesi(db)).map((d) => [d.no, d.ad]));
  return (x) => ({
    birim: x.birimNo === null ? 'Şirket geneli' : birimler.get(x.birimNo) ?? `Departman ${x.birimNo}`,
    kalem: x.kalem === null ? 'kalemi seçilmemiş' : GIDER_KALEMI_ADI[x.kalem].split(' (')[0]!,
  });
}

// Onay bekleyen kararların, bugün onaylansalar bütçedeki yeri. Kilit almaz: karar anında sunucu yeniden hesaplar.
export async function bekleyenButceleri(db: Db): Promise<OnayButcesiCevabi['talepler']> {
  const bugun = await s.bugun(db), { surumler, hucreler } = await alimButceleri(db);
  if (surumler.size === 0) return [];
  const onayli = await onayliTaahhutler(db, null, bugun), onaylilar = new Set(onayli.map((x) => x.talepId));
  const bekleyenler = new Map<string, TaahhutSatiri[]>();
  for (const x of await onayliTaahhutler(db, 'hepsi', bugun)) if (!onaylilar.has(x.talepId)) bekleyenler.set(x.talepId, [...bekleyenler.get(x.talepId) ?? [], x]);
  const artislar = [...bekleyenler].map(([talepId, l]) => ({ talepId, sonra: yillara(l, surumler, bugun) })).map((x) => ({ ...x, artis: artisSatirlari([], x.sonra) })).filter((x) => x.artis.length > 0);
  if (artislar.length === 0) return [];
  const yillar = [...new Set(artislar.flatMap((x) => x.artis.map((a) => a.yil)))];
  const kullanim = [...await alimKullanimi(db, yillar, surumler, bugun), ...yillara(onayli, surumler, bugun)], yer = await yerleriKur(db);
  return artislar.map((x) => ({
    talepId: x.talepId,
    satirlar: butceSiniri(x.artis, hucreler, [...kullanim, ...x.sonra]).map((r) => ({
      yil: r.yil, ...yer(r), birimYazili: r.birimYazili, durum: r.durum, butce: tl(r.butce), kalan: tl(r.kalan), buAlim: tl(r.artis), kursuz: r.kursuz,
    })),
  }));
}

// Fiyat görmeyen de okuyabilir: tutar yazılmaz.
export async function asimMetni(db: Db, asanlar: readonly ButceSinirSatiri[]): Promise<string> {
  const ad = await yerleriKur(db), yer = (x: ButceSinirSatiri): string => { const y = ad(x); return `${y.birim}, ${y.kalem} (${x.yil})`; };
  const kursuz = asanlar.every((x) => x.durum === 'hesaplanamadi');
  return `${kursuz ? 'Kuru bilinmediği için bütçeye sığdığı hesaplanamıyor' : 'Bütçe aşımı'}: ${asanlar.map(yer).join('; ')}. Bu alımı yalnız bütçe onay yetkisi olan (Genel Müdür) onaylar.`;
}
export const asimReddi = async (db: Db, asanlar: readonly ButceSinirSatiri[]) => yetkiYok(await asimMetni(db, asanlar));

export type ButceIslemi = 'onay' | 'siparis' | 'degisiklik' | 'iptal_donusu' | 'kayit';
export async function dayanakYaz(db: Db, sinir: AlimSiniri, g: { talepId: string; kisiId: number; vekaletId: number | null; islem: ButceIslemi }): Promise<void> {
  for (const x of sinir.satirlar) await s.onayButcesiEkle(db, { ...g, ...x, butceSurumNo: sinir.surumler.get(x.yil)!, butce: tl(x.butce), kalan: tl(x.kalan), artis: tl(x.artis) });
}
