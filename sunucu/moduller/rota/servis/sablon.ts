import { kisitIhlali } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz } from '#cekirdek/hata.ts';
import type { Sablon, SablonAdimDegeri, SablonCevabi, SablonlarCevabi } from '#paylasilan/sozlesme/rota.ts';
import * as s from '../sorgular.ts';
import { sablonDegerleriniEsle } from '../kurallar.ts';
import { kaynakBaglami, kaynakOzetiAl, operasyonTipleri, sablonSatirDegeri, type SecilmisKaynak } from './ortak.ts';

/* ---------------- şablonlar (#698) ---------------- */

const SABLON_ADI_KULLANILIYOR = 'Bu adla bir şablon var.';

async function sablonlariKur(db: Db, satirlar: readonly s.SablonSatiri[], degerli: boolean): Promise<Sablon[]> {
  const adimlar = await s.sablonAdimlari(db, satirlar.map((x) => x.id));
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, { id: t.id, kod: t.kod, ad: t.ad, aktif: t.aktif }]));
  return satirlar.map((x) => ({
    ...x,
    oneriSozcukleri: [...x.oneriSozcukleri],
    adimlar: adimlar.filter((a) => a.sablonId === x.id).map((a) => ({
      sira: a.sira, ad: a.ad, operasyonTipi: tipler.get(a.operasyonTipiId) ?? { id: a.operasyonTipiId, kod: '?', ad: 'Bilinmeyen tip', aktif: false },
      ...(degerli ? { deger: sablonSatirDegeri(a) } : {}),
    })),
  }));
}

// Yeni kart sihirbazı şablonları rota okuma yetkisi olmadan da okur: ona istasyon, süre ve firma dönmez (`degerli` false).
export async function sablonListesi(db: Db, degerli: boolean): Promise<SablonlarCevabi> {
  return { sablonlar: await sablonlariKur(db, await s.sablonlar(db), degerli) };
}

async function sablonGetir(db: Db, id: number): Promise<SablonCevabi> {
  const satir = (await s.sablonlar(db)).find((x) => x.id === id);
  if (!satir) throw bulunamadi('Şablon bulunamadı.');
  return { sablon: (await sablonlariKur(db, [satir], true))[0]! };
}

// Pasif tipe yeni adım yazılmaz; şablonda zaten olan pasif tipli adım korunabilir (rota adımıyla aynı kural).
async function sablonAdimlariDenetle(db: Db, adimlar: readonly { operasyonTipiId: number }[], eskiTipler: ReadonlySet<number>): Promise<void> {
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  for (const [i, a] of adimlar.entries()) {
    const tip = tipler.get(a.operasyonTipiId);
    if (!tip) throw dogrulama('Operasyon tipi bulunamadı.', `adimlar.${i}.operasyonTipiId`);
    if (!tip.aktif && !eskiTipler.has(a.operasyonTipiId)) throw dogrulama('Bu operasyon tipi kullanıma kapalı.', `adimlar.${i}.operasyonTipiId`);
  }
}

const AZAMI_ROTA_ADIM_ADI = 80;
type AdimGirdisi = { operasyonTipiId: number; ad: string; oncekiSira?: number | null | undefined; deger?: SablonAdimDegeri | null | undefined };

// Gelen adımlar yazılacak hâline çevrilir. Yeni seçilen istasyon, makine ve firma var ve kullanımda olmalı; şablonda kayıtlı olan, sonradan
// kapansa da kalır. Makine varsa yalnız makine saklanır: istasyon makinenin o günkü istasyonudur.
async function yazilacakAdimlar(db: Db, adimlar: readonly AdimGirdisi[], kayitli: readonly s.SablonAdimSatiri[]): Promise<s.SablonAdimYazimi[]> {
  const eskiAdlar = new Set(kayitli.map((x) => x.ad));
  const uzun = adimlar.findIndex((a) => a.ad.length > AZAMI_ROTA_ADIM_ADI && !eskiAdlar.has(a.ad));
  if (uzun >= 0) throw dogrulama(`Adım adı en çok ${String(AZAMI_ROTA_ADIM_ADI)} karakter olabilir.`, `adimlar.${uzun}.ad`);
  const eslesen = sablonDegerleriniEsle(adimlar, kayitli.map((x) => ({ sira: x.sira, operasyonTipiId: x.operasyonTipiId, deger: sablonSatirDegeri(x) })));
  if ('hata' in eslesen) throw eslesen.hata.alan === null ? cakisma(eslesen.hata.ileti) : dogrulama(eslesen.hata.ileti, eslesen.hata.alan);
  const eskiKaynak = new Set(kayitli.flatMap((x) => [`istasyon-${x.istasyonId}`, `makine-${x.makineId}`, `fason-${x.fasonFirmaId}`]));
  const kb = eslesen.degerler.some((d) => d !== null) ? await kaynakBaglami(db) : null;
  const sonuc: s.SablonAdimYazimi[] = [];
  for (const [i, a] of adimlar.entries()) {
    let deger = eslesen.degerler[i] ?? null;
    if (deger !== null && kb !== null) {
      const { istasyonId, makineId, fasonFirmaId } = deger;
      const secilen: [SecilmisKaynak['tur'], number | null][] = [['makine', makineId], ['istasyon', istasyonId], ['fason', fasonFirmaId]];
      for (const [tur, id] of secilen) {
        if (id === null) continue;
        const o = await kaynakOzetiAl(db, kb, { tur, id });
        if (!o.aktif && !eskiKaynak.has(`${tur}-${id}`)) {
          throw dogrulama(tur === 'fason' ? `${o.ad}: fason firma bulunamadı, kullanımda değil ya da fason işaretli değil.` : `${o.ad}: istasyon ya da makine bulunamadı ya da kullanımda değil.`, `adimlar.${i}.deger`);
        }
        if (tur === 'makine' && istasyonId !== null && o.istasyon?.id !== istasyonId) throw dogrulama(`${o.ad} bu istasyonda değil.`, `adimlar.${i}.deger`);
      }
      if (makineId !== null) deger = { ...deger, istasyonId: null };
    }
    sonuc.push({ operasyonTipiId: a.operasyonTipiId, ad: a.ad, deger });
  }
  return sonuc;
}

async function adiKoru<T>(is: () => Promise<T>): Promise<T> {
  try {
    return await is();
  } catch (hata) {
    if (kisitIhlali(hata)?.iz.kisit === 'rota_sablonu_ad_tekil') throw cakisma(SABLON_ADI_KULLANILIYOR);
    throw hata;
  }
}

interface SablonGirdisi {
  ad: string; aciklama?: string | null | undefined; oneriSozcukleri?: string[] | undefined; adimlar: AdimGirdisi[];
}

// Sözcükler büyük harfe çevrilip tekilleştirilir: "mil" ile "MİL" aynı sözcüktür (karşılaştırma istemcide harf farkını gözetmez).
const sozcukler = (l: readonly string[]): string[] => [...new Set(l.map((x) => x.trim().toLocaleUpperCase('tr')).filter((x) => x !== ''))];

const bilgi = (g: SablonGirdisi, eski: s.SablonSatiri | null): s.SablonBilgisi => ({
  ad: g.ad,
  aciklama: g.aciklama === undefined ? eski?.aciklama ?? null : g.aciklama,
  oneriSozcukleri: g.oneriSozcukleri === undefined ? eski?.oneriSozcukleri ?? [] : sozcukler(g.oneriSozcukleri),
});

export async function sablonEkle(db: Db, g: SablonGirdisi): Promise<SablonCevabi> {
  await sablonAdimlariDenetle(db, g.adimlar, new Set());
  const adimlar = await yazilacakAdimlar(db, g.adimlar, []);
  const id = await adiKoru(() => s.sablonEkle(db, bilgi(g, null)));
  await s.sablonAdimlariniYaz(db, id, adimlar);
  // İlk şablon kendiliğinden varsayılandır: "Standart rotadan başla" boşa düşmesin.
  if ((await s.varsayilanSablonId(db)) === null) await s.varsayilanYap(db, id);
  return sablonGetir(db, id);
}

export async function sablonKaydet(db: Db, id: number, g: SablonGirdisi & { surum: number }): Promise<SablonCevabi> {
  const mevcut = await s.sablonKilitle(db, id);
  if (!mevcut) throw bulunamadi('Şablon bulunamadı.');
  if (mevcut.surum !== g.surum) throw eskiSurum();
  const kayitli = await s.sablonAdimlari(db, [id]);
  await sablonAdimlariDenetle(db, g.adimlar, new Set(kayitli.map((a) => a.operasyonTipiId)));
  const adimlar = await yazilacakAdimlar(db, g.adimlar, kayitli);
  if (!(await adiKoru(() => s.sablonBilgisiYaz(db, id, bilgi(g, mevcut), g.surum)))) throw eskiSurum();
  await s.sablonAdimlariniYaz(db, id, adimlar);
  return sablonGetir(db, id);
}

export async function sablonuVarsayilanYap(db: Db, id: number, surum: number): Promise<SablonCevabi> {
  const mevcut = await s.sablonKilitle(db, id);
  if (!mevcut) throw bulunamadi('Şablon bulunamadı.');
  if (mevcut.surum !== surum) throw eskiSurum();
  if (!mevcut.aktif) throw gecersiz(KULLANIMDA_DEGIL);
  await s.varsayilanYap(db, id);
  return sablonGetir(db, id);
}

const VARSAYILAN_SILINMEZ = 'Varsayılan şablon silinmez; önce başka bir şablonu varsayılan yapın.';
const VARSAYILAN_KALDIRILMAZ = 'Varsayılan şablon kullanımdan kaldırılmaz; önce başka bir şablonu varsayılan yapın.';
export const KULLANIMDA_DEGIL = 'Bu şablon kullanımdan kaldırılmış.';
export const KULLANILMIS_SABLON = 'Bu şablondan rota açıldı; silinmez, kullanımdan kaldırılabilir.';

// Varsayılan şablon silinmez: önce başka bir şablon varsayılan yapılır. Kullanılmış şablon da silinmez (3273 a, Risk K1): veritabanı
// bağı (ON DELETE NO ACTION) aynı kuralı tutar; kullanım denetimi kilit altındadır, şablondan taslak açmayla yarışmaz.
export async function sablonuSil(db: Db, id: number, surum: number): Promise<void> {
  const mevcut = await s.sablonKilitle(db, id);
  if (!mevcut) throw bulunamadi('Şablon bulunamadı.');
  if (mevcut.surum !== surum) throw eskiSurum();
  if (mevcut.varsayilan) throw gecersiz(VARSAYILAN_SILINMEZ);
  if (mevcut.kullanim.revizyon > 0) throw cakisma(KULLANILMIS_SABLON);
  try {
    await s.sablonSil(db, id);
  } catch (hata) {
    if (kisitIhlali(hata)?.iz.kisit === 'rota_revizyonu_kaynak_sablon_bagi') throw cakisma(KULLANILMIS_SABLON);
    throw hata;
  }
}

// Kullanımdan kalkan şablon seçicide görünmez ve ondan taslak açılmaz; açılmış rotalar etkilenmez. Geri alınabilir.
export async function sablonDurumuYaz(db: Db, id: number, g: { aktif: boolean; surum: number }): Promise<SablonCevabi> {
  const mevcut = await s.sablonKilitle(db, id);
  if (!mevcut) throw bulunamadi('Şablon bulunamadı.');
  if (mevcut.surum !== g.surum) throw eskiSurum();
  if (!g.aktif && mevcut.varsayilan) throw gecersiz(VARSAYILAN_KALDIRILMAZ);
  if (mevcut.aktif !== g.aktif && !(await s.sablonAktifYaz(db, id, g.aktif, g.surum))) throw eskiSurum();
  return sablonGetir(db, id);
}
