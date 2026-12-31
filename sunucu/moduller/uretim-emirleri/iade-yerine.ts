import type { Db } from '#cekirdek/db.ts';
import { cakisma, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { EmirDurumu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { siparisAyrintisi, siparisKilitliAyrinti } from '../siparisler/disari.ts';
import { siparisinProjeleri } from '../projeler/disari.ts';
import { yerineAdetleri } from './iade-yerine-kurallar.ts';
import { ACMA_ISLEMLERI, kapanistaAcikMi } from './siparis-acilisi-kurallar.ts';
import { acilisKararlari, kaleminEmriniAc, uretilebilirMi } from './siparis-acilisi.ts';
import { EMIR_ACMA_YETKISI } from './siparis-adedi.ts';
import * as s from './sorgular.ts';
import { grupla } from './kurallar.ts';

// 5818: müşteriden dönen parçanın yerine açılan emir. Siparişin üretimi sayılmasın diye kaleme bağlanmaz, işaretlidir; ürünü depoya girer,
// yenisi siparişin satırından sevk edilir.
export interface IadeYerineUretimi {
  satirId: number; emirId: number; emirNo: string; durum: EmirDurumu; acilma: string;
  // Emrin, partilerinin ve telafilerinin bitmiş işlerinden gelen ve açık işlerinden gelecek adet.
  biten: number; acik: number;
  // Bitmemiş işler ve istenen adetleri; boşsa üretim bitmiştir.
  acikIsler: { emirId: number; adet: number }[];
}
export async function iadeYerineUretimleri(db: Db, satirIdleri: readonly number[]): Promise<IadeYerineUretimi[]> {
  const gruplar = grupla(await s.iadeYerineEmirleri(db, satirIdleri), (e) => e.kokId);
  return [...gruplar].flatMap(([kokId, isler]) => {
    const kok = isler.find((e) => e.id === kokId)!;
    if (kok.durum === 'iptal') return [];
    return [{
      satirId: kok.satirId, emirId: kok.id, emirNo: kok.emirNo, durum: kok.durum, acilma: kok.acilma, ...yerineAdetleri(isler),
      acikIsler: isler.filter(kapanistaAcikMi).map((e) => ({ emirId: e.id, adet: e.adet })),
    }];
  }).sort((a, b) => a.emirId - b.emirId);
}

// Verilen işlerden müşteriden dönenin yerine açılanlar ve siparişteki kalemleri.
export const iadeYerineKalemleri = async (db: Db, emirIdleri: readonly number[]): Promise<Map<number, number>> =>
  new Map((await s.iadeYerineIsleri(db, emirIdleri)).map((x) => [x.emirId, x.satirId]));

export const IADE_YERINE_PROJESIZ = 'Siparişin açık projesi yok; üretim emri buradan açılamaz. Kararı kutusuz kaydedip emri Üretim Emirleri\'nden açın.';
export const IADE_YERINE_URETILMEZ = 'Kart üretilebilir değil; üretim emri buradan açılamaz.';
export const iadeYerineEmriAcabilir = (kullanici: Kullanici): boolean => ACMA_ISLEMLERI.emir.some((i) => islemVarMi(kullanici, i));

export async function iadeYerineKilidi(db: Db, siparisId: number): Promise<void> {
  const idler = new Set([siparisId, ...(await siparisinProjeleri(db, siparisId)).flatMap((p) => p.siparisIdleri)]);
  for (const id of [...idler].sort((a, b) => a - b)) await siparisKilitliAyrinti(db, id);
}

async function kalemi(db: Db, siparisId: number, satirId: number) {
  const sp = await siparisAyrintisi(db, siparisId);
  const kalem = sp.satirlar.find((k) => k.id === satirId)!;
  const projeId = kalem.proje?.id ?? sp.proje?.id ?? null;
  const proje = (await siparisinProjeleri(db, siparisId)).find((p) => p.durum === 'aktif' && (projeId === null || p.id === projeId));
  return { kalem, projeId: proje?.id ?? null };
}
export async function iadeYerineEngeli(db: Db, siparisId: number, satirId: number): Promise<string | null> {
  const { kalem, projeId } = await kalemi(db, siparisId, satirId);
  return !(await uretilebilirMi(db, kalem.malzemeNo)) ? IADE_YERINE_URETILMEZ : projeId === null ? IADE_YERINE_PROJESIZ : null;
}

// Siparişten açılan emirle aynı yol: yürürlükteki rota ve alt parça kuralı, rota yoksa rota bekler. Emir açılamazsa çağıranın kararı da yazılmaz.
export async function iadeYerineEmriAc(db: Db, kullanici: Kullanici, g: { siparisId: number; satirId: number; adet: number }): Promise<{ emirNo: string; uyarilar: string[] }> {
  if (!iadeYerineEmriAcabilir(kullanici)) throw yetkiYok(EMIR_ACMA_YETKISI);
  const engel = await iadeYerineEngeli(db, g.siparisId, g.satirId);
  if (engel !== null) throw cakisma(engel);
  const { kalem, projeId } = await kalemi(db, g.siparisId, g.satirId);
  const istek = { kalemSira: kalem.sira, malzemeNo: kalem.malzemeNo, emirTuru: 'seri' as const, adet: g.adet, rotaId: null };
  const { sonuclar } = await acilisKararlari(db, [istek], { kilitle: true });
  const uyarilar: string[] = [];
  const { uretimEmriId } = await kaleminEmriniAc(db, kullanici, { ...istek, kalemId: g.satirId, partiId: null, projeId, iadeYerine: true }, sonuclar[0]!, kalem.sira, uyarilar);
  return { emirNo: (await s.ustEmirBul(db, uretimEmriId))!.emirNo, uyarilar };
}
