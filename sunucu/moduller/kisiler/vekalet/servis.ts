import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import {
  VEKALET_ADAY_ISLEMLERI, VEKALET_ISLEMLERI, type Vekalet, type VekaletAdayIslemi, type VekaletEkleCevabi, type VekaletEkleGovdesi, type VekaletIptalGovdesi,
  type VekaletlerCevabi, type VekaletSecenekleriCevabi,
} from '#paylasilan/sozlesme/kisiler.ts';
import { islemleriBirlestir } from '../kurallar.ts';
import { kisiAdlariniBul, kisiIslemSatirlari } from '../sorgular.ts';
import { kullaniciYukle } from '../servis.ts';
import {
  ILETILER, ROL_YONETICISI, VEKALET_ISLEMI, VEKALET_YONETICISI, VEKIL_OKUMA_ISLEMI, devredebildikleri, gorurMu, iptalYetkisiVar, islemReddi, kendiIslemleri,
  tanimYetkisiReddi, tarihReddi, vekaletDurumu,
} from './kurallar.ts';
import * as s from './sorgular.ts';

const bugunu = (): string => tesisGunu(Date.now());
// Herkes adına tanımlayabildiği onaylar: rol yöneticisi her devredilebilir onayı, satın alma yöneticisi yalnız satın alma onayını.
function herkesAdinaOnaylar(k: Pick<Kullanici, 'islemler'>): readonly string[] {
  if (k.islemler.includes(ROL_YONETICISI)) return VEKALET_ISLEMLERI;
  return k.islemler.includes(VEKALET_YONETICISI) ? [VEKALET_ISLEMI] : [];
}
const vekilOkumasi = (islem: string): string | undefined => VEKIL_OKUMA_ISLEMI[islem as VekaletAdayIslemi];

function vekaletCikisi(v: s.VekaletSatiri, bugun: string, iptalYetkisi: boolean): Vekalet {
  const durum = vekaletDurumu({ baslangic: v.baslangic, bitis: v.bitis, iptal: v.iptalZamani !== null }, bugun);
  return {
    id: v.id, veren: { id: v.verenId, ad: v.verenAdi }, vekil: { id: v.vekilId, ad: v.vekilAdi }, islem: v.islem as VekaletAdayIslemi,
    baslangic: v.baslangic, bitis: v.bitis, aciklama: v.aciklama, durum, tanimlayanAdi: v.tanimlayanAdi, olusturma: v.olusturma,
    iptal: v.iptalZamani === null ? null : { kisiAdi: v.iptalEdenAdi ?? '', zaman: v.iptalZamani, not: v.iptalNotu },
    surum: v.surum, iptalEdebilir: (durum === 'planli' || durum === 'etkin') && iptalYetkisi,
  };
}

// KIS-V4/V6: rol yöneticisi bütün vekaletleri, satın alma yöneticisi satın alma satırlarını görür ve iptal eder; öteki kişi yalnız
// verdiği ve aldığını görür, verdiğini iptal eder.
export async function vekaletler(db: Db, k: Kullanici, bugun: string = bugunu()): Promise<VekaletlerCevabi> {
  const herkes = herkesAdinaOnaylar(k);
  const satirlar = (await s.vekaletleriListele(db, herkes.length > 0 ? null : k.id)).filter((v) => gorurMu(k, v));
  return {
    vekaletler: satirlar.map((v) => vekaletCikisi(v, bugun, iptalYetkisiVar(k, v))),
    yeniVerebilir: herkes.length > 0 || devredebildikleri(kendiIslemleri(k)).length > 0,
    herkesAdina: herkes.length > 0,
    benId: k.id,
  };
}

// Yeni vekalet penceresi: veren yanında kendi (vekaletle gelmeyen) devredilebilir onayları; yöneticiye herkes adına verebildiği
// onayları kendisi taşıyan herkes, onaycıya yalnız kendisi (devredecek onayı yoksa boş). Vekil, en az bir devredilebilir onayın okuma işlemini kendisi taşıyan
// etkin kullanıcıdır; onay başına uygunluk eklemede denetlenir.
export async function vekaletSecenekleri(db: Db, k: Kullanici): Promise<VekaletSecenekleriCevabi> {
  const kisiler = (await kisiIslemSatirlari(db)).map((x) => ({ id: x.id, islemler: islemleriBirlestir(x.butun_islemler, x.islemler) as readonly string[] }));
  const herkes = herkesAdinaOnaylar(k);
  const verenler = (herkes.length > 0
    ? kisiler.map((x) => ({ id: x.id, islemler: devredebildikleri(x.islemler, herkes) }))
    : [{ id: k.id, islemler: devredebildikleri(kendiIslemleri(k)) }]).filter((x) => x.islemler.length > 0);
  // Yalnız bu kişinin verdirebileceği onayların vekilleri: seçilince 400 dönecek kişi listede durmaz.
  const verilebilir = VEKALET_ISLEMLERI.filter((i) => verenler.some((x) => x.islemler.includes(i)));
  const vekiller = kisiler.map((x) => ({ id: x.id, islemler: verilebilir.filter((i) => { const o = vekilOkumasi(i); return o !== undefined && x.islemler.includes(o); }) }))
    .filter((x) => x.islemler.length > 0);
  const adlar = new Map((await kisiAdlariniBul(db, [...new Set([...verenler.map((x) => x.id), ...vekiller.map((x) => x.id)])])).map((x) => [x.id, x.ad]));
  const ad = (id: number): string => adlar.get(id) ?? `Kişi #${id}`;
  const sirala = <T extends { ad: string }>(l: T[]): T[] => l.sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  return {
    verenler: sirala(verenler.map((x) => ({ id: x.id, ad: ad(x.id), islemler: x.islemler }))),
    vekiller: sirala(vekiller.map((x) => ({ id: x.id, ad: ad(x.id), islemler: x.islemler }))),
  };
}

// KIS-V2/V4/V5/V7: veren seçilen her onayı kendisi taşır; vekil her onayın okuma işlemini taşıyan etkin kullanıcıdır; aynı çift
// arasında aynı onay için çakışan vekalet olmaz. Seçilen her onay bir satırdır; biri reddedilirse hiçbiri yazılmaz (tek transaction).
export async function vekaletEkle(db: Db, k: Kullanici, g: VekaletEkleGovdesi, bugun: string = bugunu()): Promise<VekaletEkleCevabi> {
  const islemHatasi = islemReddi(g.islemler);
  if (islemHatasi !== null) throw dogrulama(islemHatasi, 'islemler');
  const yetki = tanimYetkisiReddi(k, g.verenKisiId, g.islemler);
  if (yetki !== null) throw yetkiYok(yetki);
  const tarih = tarihReddi(g, bugun);
  if (tarih !== null) throw dogrulama(tarih.ileti, tarih.alan);
  const veren = await kullaniciYukle(db, g.verenKisiId);
  if (veren === null || !g.islemler.every((i) => kendiIslemleri(veren).includes(i))) throw dogrulama(ILETILER.verenUygunDegil, 'verenKisiId');
  const vekil = await kullaniciYukle(db, g.vekilKisiId);
  const vekilKendi = vekil === null ? [] : kendiIslemleri(vekil);
  if (!g.islemler.every((i) => { const o = vekilOkumasi(i); return o !== undefined && vekilKendi.includes(o); })) {
    throw dogrulama(ILETILER.vekilUygunDegil, 'vekilKisiId');
  }
  await islemKilidiAl(db, 'kisi-vekaleti', g.verenKisiId);
  const sirali = VEKALET_ADAY_ISLEMLERI.filter((i) => g.islemler.includes(i));
  for (const islem of sirali) {
    if (await s.cakisanVarMi(db, g.verenKisiId, g.vekilKisiId, islem, g.baslangic, g.bitis)) throw cakisma(ILETILER.cakisan);
  }
  const vekaletler: Vekalet[] = [];
  for (const islem of sirali) {
    const id = await s.vekaletEkle(db, {
      verenId: g.verenKisiId, vekilId: g.vekilKisiId, islem, baslangic: g.baslangic, bitis: g.bitis, aciklama: g.aciklama, tanimlayanId: k.id,
    });
    const v = await s.vekaletOku(db, id);
    if (v) vekaletler.push(vekaletCikisi(v, bugun, true));
  }
  return { vekaletler };
}

// KIS-V6: veren, rol yöneticisi ya da satın alma satırında satın alma yöneticisi; yalnız planlı ya da etkin vekalet; sürümle.
// Satır silinmez, iptal alanları yazılır.
export async function vekaletIptal(db: Db, k: Kullanici, id: number, g: VekaletIptalGovdesi, bugun: string = bugunu()): Promise<Vekalet> {
  const v = await s.vekaletOku(db, id);
  if (v === null) throw bulunamadi(ILETILER.vekaletYok);
  if (!iptalYetkisiVar(k, v)) throw yetkiYok(ILETILER.iptalYetkisi);
  const durum = vekaletDurumu({ baslangic: v.baslangic, bitis: v.bitis, iptal: v.iptalZamani !== null }, bugun);
  if (durum === 'bitti' || durum === 'iptal') throw cakisma(ILETILER.iptalEdilemez);
  await surumluGuncelle({ guncelle: () => s.vekaletIptalEt(db, id, g.surum, k.id, g.not), varMi: () => s.vekaletVarMi(db, id), bulunamadiIletisi: ILETILER.vekaletYok });
  return vekaletCikisi((await s.vekaletOku(db, id))!, bugun, true);
}
