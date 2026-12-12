import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import type { Vekalet, VekaletEkleGovdesi, VekaletIptalGovdesi, VekaletlerCevabi, VekaletSecenekleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { islemleriBirlestir } from '../kurallar.ts';
import { kisiAdlariniBul, kisiIslemSatirlari } from '../sorgular.ts';
import { kullaniciYukle } from '../servis.ts';
import { ILETILER, VEKALET_ISLEMI, VEKALET_YONETICISI, VEKIL_ISLEMI, kendiIslemleri, tanimYetkisiReddi, tarihReddi, vekaletDurumu } from './kurallar.ts';
import * as s from './sorgular.ts';

const bugunu = (): string => tesisGunu(Date.now());
const yoneticiMi = (k: Pick<Kullanici, 'islemler'>): boolean => k.islemler.includes(VEKALET_YONETICISI);
const iptalYetkilisi = (k: Kullanici, v: s.VekaletSatiri): boolean => yoneticiMi(k) || v.verenId === k.id;

function vekaletCikisi(v: s.VekaletSatiri, bugun: string, iptalYetkisi: boolean): Vekalet {
  const durum = vekaletDurumu({ baslangic: v.baslangic, bitis: v.bitis, iptal: v.iptalZamani !== null }, bugun);
  return {
    id: v.id, veren: { id: v.verenId, ad: v.verenAdi }, vekil: { id: v.vekilId, ad: v.vekilAdi }, baslangic: v.baslangic, bitis: v.bitis,
    aciklama: v.aciklama, durum, tanimlayanAdi: v.tanimlayanAdi, olusturma: v.olusturma,
    iptal: v.iptalZamani === null ? null : { kisiAdi: v.iptalEdenAdi ?? '', zaman: v.iptalZamani, not: v.iptalNotu },
    surum: v.surum, iptalEdebilir: (durum === 'planli' || durum === 'etkin') && iptalYetkisi,
  };
}

// KIS-V4/V6: yönetici bütün vekaletleri görür ve iptal eder; öteki kişi yalnız verdiği ve aldığını görür, verdiğini iptal eder.
export async function vekaletler(db: Db, k: Kullanici, bugun: string = bugunu()): Promise<VekaletlerCevabi> {
  const yonetici = yoneticiMi(k);
  const satirlar = await s.vekaletleriListele(db, yonetici ? null : k.id);
  return {
    vekaletler: satirlar.map((v) => vekaletCikisi(v, bugun, iptalYetkilisi(k, v))),
    yeniVerebilir: yonetici || kendiIslemleri(k).includes(VEKALET_ISLEMI),
    herkesAdina: yonetici,
    benId: k.id,
  };
}

// Yeni vekalet penceresi: yöneticiye onay işlemini kendisi taşıyan herkes, onaycıya yalnız kendisi; vekil talep açabilen etkin kullanıcı.
export async function vekaletSecenekleri(db: Db, k: Kullanici): Promise<VekaletSecenekleriCevabi> {
  const islemler = (await kisiIslemSatirlari(db)).map((x) => ({ id: x.id, islemler: islemleriBirlestir(x.butun_islemler, x.islemler) as readonly string[] }));
  const verenIdleri = yoneticiMi(k) ? islemler.filter((x) => x.islemler.includes(VEKALET_ISLEMI)).map((x) => x.id) : [k.id];
  const vekilIdleri = islemler.filter((x) => x.islemler.includes(VEKIL_ISLEMI)).map((x) => x.id);
  const adlar = new Map((await kisiAdlariniBul(db, [...new Set([...verenIdleri, ...vekilIdleri])])).map((x) => [x.id, x.ad]));
  const ozet = (ids: number[]) => ids.map((id) => ({ id, ad: adlar.get(id) ?? `Kişi #${id}` })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  return { verenler: ozet(verenIdleri), vekiller: ozet(vekilIdleri) };
}

// KIS-V2/V4/V5: veren onay işlemini kendisi taşır; vekil talep açabilen etkin kullanıcıdır; aynı çift arasında çakışan vekalet olmaz.
export async function vekaletEkle(db: Db, k: Kullanici, g: VekaletEkleGovdesi, bugun: string = bugunu()): Promise<Vekalet> {
  const yetki = tanimYetkisiReddi(k, g.verenKisiId);
  if (yetki !== null) throw yetkiYok(yetki);
  const tarih = tarihReddi(g, bugun);
  if (tarih !== null) throw dogrulama(tarih.ileti, tarih.alan);
  const veren = await kullaniciYukle(db, g.verenKisiId);
  if (veren === null || !kendiIslemleri(veren).includes(VEKALET_ISLEMI)) throw dogrulama(ILETILER.verenUygunDegil, 'verenKisiId');
  const vekil = await kullaniciYukle(db, g.vekilKisiId);
  if (vekil === null || !kendiIslemleri(vekil).includes(VEKIL_ISLEMI)) throw dogrulama(ILETILER.vekilUygunDegil, 'vekilKisiId');
  await islemKilidiAl(db, 'kisi-vekaleti', g.verenKisiId);
  if (await s.cakisanVarMi(db, g.verenKisiId, g.vekilKisiId, g.baslangic, g.bitis)) throw cakisma(ILETILER.cakisan);
  const id = await s.vekaletEkle(db, { verenId: g.verenKisiId, vekilId: g.vekilKisiId, baslangic: g.baslangic, bitis: g.bitis, aciklama: g.aciklama, tanimlayanId: k.id });
  return vekaletCikisi((await s.vekaletOku(db, id))!, bugun, true);
}

// KIS-V6: veren ya da yönetici; yalnız planlı ya da etkin vekalet; sürümle. Satır silinmez, iptal alanları yazılır.
export async function vekaletIptal(db: Db, k: Kullanici, id: number, g: VekaletIptalGovdesi, bugun: string = bugunu()): Promise<Vekalet> {
  const v = await s.vekaletOku(db, id);
  if (v === null) throw bulunamadi(ILETILER.vekaletYok);
  if (!iptalYetkilisi(k, v)) throw yetkiYok(ILETILER.iptalYetkisi);
  const durum = vekaletDurumu({ baslangic: v.baslangic, bitis: v.bitis, iptal: v.iptalZamani !== null }, bugun);
  if (durum === 'bitti' || durum === 'iptal') throw cakisma(ILETILER.iptalEdilemez);
  await surumluGuncelle({ guncelle: () => s.vekaletIptalEt(db, id, g.surum, k.id, g.not), varMi: () => s.vekaletVarMi(db, id), bulunamadiIletisi: ILETILER.vekaletYok });
  return vekaletCikisi((await s.vekaletOku(db, id))!, bugun, true);
}
