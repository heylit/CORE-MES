import type { Db } from '#cekirdek/db.ts';
import { cakisma, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DenetimPlani, DenetimPlanlariCevabi } from '#paylasilan/sozlesme/denetim-plani.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { denetimPlanKayitlari } from '../ic-denetimler/servis.ts';
import { departmanlar } from '../sorular/kaynaklar.ts';
import { denetlenmeyenBolumler, gorunenYillar, gunMetni, onayEngeli, planFarki, planOzeti, planYili, yilinPlani } from './kurallar.ts';
import type { OnayDurumu, PlanDenetimi, PlanSatiri } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { PlanOnayi } from './sorgular.ts';

const YOK = 'Bilinmeyen kişi';

function plan(yil: number, denetimler: readonly PlanDenetimi[], hepsi: readonly PlanOnayi[], adlar: ReadonlyMap<number, string>, bugun: string): DenetimPlani {
  const adBul = (id: number): string => adlar.get(id) ?? YOK;
  const nolar = new Map(denetimler.map((d) => [d.denetimId, d.no]));
  const noBul = (id: number): string => nolar.get(id) ?? '';
  const goster = (s: PlanSatiri): DenetimPlani['satirlar'][number] =>
    ({ denetimId: s.denetimId, no: noBul(s.denetimId), bolum: s.bolum, liste: s.liste, denetci: { id: s.denetciId, ad: adBul(s.denetciId) }, planTarihi: s.planTarihi });
  const satirlar = yilinPlani(denetimler, yil);
  const onaylar = hepsi.filter((o) => o.yil === yil);
  const fark = onaylar[0] === undefined ? [] : planFarki(onaylar[0].satirlar, satirlar, noBul, adBul);
  return {
    yil, ozet: planOzeti(satirlar), satirlar: satirlar.map(goster), fark,
    onaylar: onaylar.map((o) => ({ sira: o.sira, kisi: { id: o.onaylayanId, ad: adBul(o.onaylayanId) }, zaman: o.zaman, satirlar: o.satirlar.map(goster) })),
    engel: onayEngeli({ yil, adet: satirlar.length, onayli: onaylar.length > 0, fark: fark.length }, bugun),
  };
}
const adlariOku = (db: Db, denetimler: readonly PlanDenetimi[], onaylar: readonly PlanOnayi[]): Promise<Map<number, string>> =>
  kisiAdlari(db, [...new Set([...denetimler.map((d) => d.denetciId), ...onaylar.flatMap((o) => [o.onaylayanId, ...o.satirlar.map((s) => s.denetciId)])])]);

export async function denetimPlanlari(db: Db, bugun = tesisGunu(new Date())): Promise<DenetimPlanlariCevabi> {
  const denetimler = await denetimPlanKayitlari(db);
  const onaylar = await sorgular.planOnaylari(db, null);
  const adlar = await adlariOku(db, denetimler, onaylar);
  return { bugun, planlar: gorunenYillar(denetimler, onaylar.map((o) => o.yil), bugun).map((yil) => plan(yil, denetimler, onaylar, adlar, bugun)) };
}

// Özet, kopya ve fark kilitten sonraki tek okumadan çıkar: araya eklenen denetim onaylanmış sayılmaz, "eklendi" görünür.
export async function planOnayla(db: Db, kullanici: Kullanici, yil: number, ozet: string, bugun = tesisGunu(new Date())): Promise<DenetimPlanlariCevabi> {
  await sorgular.planYiliniKilitle(db, yil);
  const onaylar = await sorgular.planOnaylari(db, yil);
  const denetimler = await denetimPlanKayitlari(db);
  const p = plan(yil, denetimler, onaylar, await adlariOku(db, denetimler, onaylar), bugun);
  if (p.ozet !== ozet) throw cakisma('Plan siz bakarken değişti; yeni hâline bakıp yeniden onaylayın.', { neden: 'plan-degisti' });
  const son = p.onaylar[0];
  if (son !== undefined && p.fark.length === 0) {
    throw cakisma(`${son.kisi.ad} bu planı ${gunMetni(tesisGunu(new Date(son.zaman)))} tarihinde onayladı; sonrasında değişen bir şey yok.`, { neden: 'plan-onayli' });
  }
  if (p.engel !== null) throw gecersiz(p.engel);
  await sorgular.planOnayiEkle(db, yil, (son?.sira ?? 0) + 1, kullanici.id, yilinPlani(denetimler, yil));
  return denetimPlanlari(db, bugun);
}

export interface PlanEksikleri { onay: OnayDurumu; bolumler: ReturnType<typeof denetlenmeyenBolumler> }
// Eksikler sayfası bu yılın onayına ve bölümlerin son denetimine buradan bakar.
export async function planEksikleri(db: Db, bugun: string): Promise<PlanEksikleri> {
  const denetimler = await denetimPlanKayitlari(db);
  const yil = planYili(bugun);
  const satirlar = yilinPlani(denetimler, yil);
  const son = (await sorgular.planOnaylari(db, yil))[0];
  return {
    onay: {
      yil, adet: satirlar.length, basladi: satirlar.some((d) => d.durum !== 'planli'), onayli: son !== undefined,
      fark: son === undefined ? 0 : planFarki(son.satirlar, satirlar, String, String).length,
    },
    bolumler: denetlenmeyenBolumler(await departmanlar(db), denetimler, bugun),
  };
}
