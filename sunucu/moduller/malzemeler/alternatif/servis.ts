import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type {
  AlternatifBaglami, AlternatifKarti, AlternatifKuraliKaydetGovdesi, AlternatifListesiCevabi, AlternatifSeti, AlternatifSetiKaydetGovdesi, AlternatifSetiKopyalaCevabi,
  AlternatifSetiKopyalaGovdesi, AlternatifSirasiGovdesi,
  AlternatifTanimlariCevabi, AlternatifZarfi, KabulSiniriKaydetGovdesi, GrupSinirlariCevabi, KartAlternatifleriCevabi, KartZarfiCevabi,
  KullanimYeri, MuadilTuru, OnerilmesinGovdesi, OrtakKartBaglaCevabi, OrtakKartBaglaGovdesi, OrtakKartBagi, OrtakKartKaydetCevabi,
  OrtakKartKaydetGovdesi, OrtakKartlarCevabi, SeciliAlternatif, SeciliAlternatifKaydetGovdesi, SetNiteligiYazimi, SetOnizlemeCevabi, SetUyanKarti,
} from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import {
  GENIS_SET_ESIGI, KOSUL_MUSTERI_EN_COK, SINIR_NITELIKLERI, YAKIN_EN_COK, type AlternatifKartiSecenegi, type AlternatifOnayiEkleGovdesi, type SetKosulu,
} from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { alternatifOzeti } from '#paylasilan/malzeme-alternatif-ozeti.ts';
import { FORM_ADLARI } from '#paylasilan/sozlesme/stok-kontrol-sabitleri.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { operasyonTipleri } from '../../istasyonlar/disari.ts';
import { firmaAdlari, firmaAra, firmaVarMi } from '../../musteri-tedarikci/disari.ts';
import {
  KAPSAM_DOGRULAMA, alternatifListesiKur, alternatifOnceligi, kopyaAralikHatasi, kosulDegerlendir, kosulHatasi, setHatasi, setTuru, setUyumu, setYakinlari, sinirHatasi, uyanSinir, zarfaGirenler, zarfDegerlendir, zarfHesapla,
  type DondurulmusSinir, type KosulBaglami, type KosulSonucu, type SetKarti, type SetNiteligiSatiri, type ZarfKarti,
} from './kurallar.ts';
import { musterininKartlari } from '../servis.ts';
import * as s from './sorgular.ts';

const KAPSAM_ADI = { aile: 'Aile', sinif: 'Sınıf', kalite: 'Kalite' } as const;
// 4089 a: bağlı set yalnız ortak karttan değişir; malzemeye özel değişiklik için önce ayrılır.
export const ORTAK_BAGLI = 'Bu alternatif kartı ortak karta bağlı; ortak kartı değiştirin ya da önce Ayır deyin.';

const KISITLAR = {
  malzeme_alternatif_kurali_kapsam_tek: { ileti: 'Bu kapsam için kural zaten var.', alan: 'kapsam' },
  malzeme_alternatif_kurali_kapali_gerekceli: { ileti: 'Alternatifi kapatırken gerekçe yazın.', alan: 'gerekce' },
  malzeme_alternatif_kurali_pay_butun: { ileti: 'Pay türü ve değeri birlikte girilir.', alan: 'payDeger' },
  malzeme_kalite_muadili_pkey: { ileti: 'Bu muadil zaten var.', alan: 'muadil' },
  malzeme_durum_muadili_pkey: { ileti: 'Bu muadil zaten var.', alan: 'muadil' },
  malzeme_kalite_muadili_kendisi: { ileti: 'Kalite kendisinin muadili olamaz.', alan: 'muadil' },
  malzeme_durum_muadili_kendisi: { ileti: 'Durum kendisinin muadili olamaz.', alan: 'muadil' },
  malzeme_kabul_siniri_tek: { ileti: 'Bu nitelik için sınır zaten var.', alan: 'nitelik' },
  malzeme_kabul_siniri_sira: { ileti: 'Alt sınır üst sınırdan büyük olamaz.', alan: 'alt' },
  malzeme_kabul_siniri_bicim: { ileti: 'Liste niteliğine değer, ölçüye alt ya da üst sınır girilir.', alan: 'nitelik' },
  malzeme_esdeger_bagi_pkey: { ileti: 'Kart başka bir eşdeğer grubunda; önce oradan çıkarın.', alan: 'esdegerNo' },
} as const;

export async function alternatifTanimlari(db: Db): Promise<AlternatifTanimlariCevabi> {
  const [kurallar, kaliteMuadilleri, durumMuadilleri] = [await s.kurallar(db), await s.kaliteMuadilleri(db), await s.durumMuadilleri(db)];
  const adlar = await kisiAdlari(db, [...new Set(kurallar.map((k) => k.guncelleyenKisiId))]);
  return {
    kurallar: kurallar.map(({ guncelleyenKisiId, ...k }) => ({ ...k, guncelleyen: adlar.get(guncelleyenKisiId) ?? null })),
    kaliteMuadilleri, durumMuadilleri,
  };
}

export async function alternatifKuraliKaydet(db: Db, k: Kullanici, g: AlternatifKuraliKaydetGovdesi): Promise<{ tamam: true }> {
  const hata = KAPSAM_DOGRULAMA.kapsamHatasi(g.kapsamTuru, g.kapsam);
  if (hata) throw dogrulama(hata, 'kapsam');
  const payHatasi = KAPSAM_DOGRULAMA.payHatasi(g.payTuru, g.payDeger, g.payEnAzMm);
  if (payHatasi) throw dogrulama(payHatasi, 'payDeger');
  if (g.kapali === true && g.gerekce === null) throw dogrulama('Alternatifi kapatırken gerekçe yazın.', 'gerekce');
  if (g.kapsamTuru === 'kart' && !(await s.zarfKarti(db, Number(g.kapsam)))) throw bulunamadi('Kart bulunamadı.');
  // Yalnız yeni kuralda: kart silinse de var olan kural düzenlenebilir kalır.
  if (g.kapsamTuru !== 'kart' && g.surum === undefined && !(await s.kapsamKatalogdaMi(db, g.kapsamTuru, g.kapsam))) {
    throw dogrulama(`${KAPSAM_ADI[g.kapsamTuru]} katalogdaki hiçbir kartta yok: ${g.kapsam}`, 'kapsam');
  }
  const yazim: s.KuralYazimi = {
    kapsamTuru: g.kapsamTuru, kapsam: g.kapsam, kaliteAcik: g.kaliteAcik, durumAcik: g.durumAcik, sartliAcik: g.sartliAcik,
    boyUzunKesilir: g.boyUzunKesilir, yuzeySerbest: g.yuzeySerbest, payTuru: g.payTuru, payDeger: g.payDeger, payEnAzMm: g.payEnAzMm,
    kapali: g.kapali, gerekce: g.gerekce,
  };
  await kisitKorumali(KISITLAR, async () => {
    if (g.surum === undefined) { await s.kuralEkle(db, yazim, k.id); return; }
    if ((await s.kuralGuncelle(db, yazim, g.surum, k.id)) !== null) return;
    if (await s.kuralVarMi(db, g.kapsamTuru, g.kapsam)) throw eskiSurum();
    throw bulunamadi('Kural bulunamadı.');
  });
  return { tamam: true };
}

export async function alternatifKuraliKaldir(db: Db, id: number, surum: number): Promise<{ tamam: true }> {
  if (await s.kuralSil(db, id, surum)) return { tamam: true };
  throw (await s.kuralGetir(db, id)) ? eskiSurum() : bulunamadi('Kural bulunamadı.');
}

export async function muadilKaydet(db: Db, k: Kullanici, t: 'kalite' | 'durum',
  g: { deger: string; muadil: string; tur: MuadilTuru; notu: string | null; surum?: number | undefined }): Promise<{ tamam: true }> {
  await kisitKorumali(KISITLAR, async () => {
    if (g.surum === undefined) { await s.muadilEkle(db, t, g.deger, g.muadil, g.tur, g.notu, k.id); return; }
    if (await s.muadilGuncelle(db, t, g.deger, g.muadil, g.tur, g.notu, g.surum, k.id)) return;
    throw (await s.muadilVarMi(db, t, g.deger, g.muadil)) ? eskiSurum() : bulunamadi('Muadil bulunamadı.');
  });
  return { tamam: true };
}

export async function muadilKaldir(db: Db, t: 'kalite' | 'durum', deger: string, muadil: string, surum: number): Promise<{ tamam: true }> {
  if (await s.muadilSil(db, t, deger, muadil, surum)) return { tamam: true };
  throw (await s.muadilVarMi(db, t, deger, muadil)) ? eskiSurum() : bulunamadi('Muadil bulunamadı.');
}

const sayiNesnesi = (o: Record<string, unknown> | null): Record<string, number> =>
  Object.fromEntries(Object.entries(o ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0));
const zarfKartina = (r: s.ZarfKartSatiri): ZarfKarti => ({
  no: r.no, aile: r.aile, sinif: r.sinif, kalite: r.kalite, durum: r.durum, yuzey: r.yuzey, form: r.form, olcu: sayiNesnesi(r.olcu),
});

async function zarfOku(db: Db, r: s.ZarfKartSatiri): Promise<AlternatifZarfi | null> {
  if (r.tur !== 'hammadde' || r.kalite === null) return null;
  return zarfHesapla(zarfKartina(r), await s.kurallar(db), await s.kaliteMuadilleri(db), await s.durumMuadilleri(db), await s.siniri(db));
}

export async function kartZarfi(db: Db, no: number): Promise<KartZarfiCevabi> {
  const r = await s.zarfKarti(db, no);
  if (!r) throw bulunamadi('Kart bulunamadı.');
  const zarf = await zarfOku(db, r);
  const kartlar = zarf === null || r.form === null ? [] : zarfaGirenler(zarf, zarfKartina(r), (await s.zarfAdaylari(db, r.form)).map((a) => ({ ...zarfKartina(a), kod: a.kod, ad: a.ad })));
  return {
    kart: { no: r.no, kod: r.kod, ad: r.ad, aile: r.aile, sinif: r.sinif },
    zarf,
    kartlar: kartlar.map((a) => ({ no: a.no, kod: a.kod, ad: a.ad, kalite: a.kalite, durum: a.durum, form: a.form, olcu: { ...a.olcu }, sonuc: a.sonuc, nedenler: a.nedenler })),
  };
}

// Başka modüller için (talep, satın alma, stok kontrol sonraki dilimlerde): kartın zarfı; hammadde dışı ya da olmayan kartta null.
export async function alternatifZarfiOku(db: Db, no: number): Promise<AlternatifZarfi | null> {
  const r = await s.zarfKarti(db, no);
  return r ? zarfOku(db, r) : null;
}

// Aday nitelikleri (kalite, durum, yüzey, form, ölçü) zarfa göre; kart yoksa ya da zarf hesaplanamıyorsa null.
export async function alternatifDegerlendir(db: Db, no: number, aday: Omit<ZarfKarti, 'no' | 'aile' | 'sinif'>) {
  const zarf = await alternatifZarfiOku(db, no);
  if (zarf === null) return null;
  return zarfDegerlendir(zarf, { ...aday, no: 0, aile: null, sinif: null });
}



// 3463, 3572 a: kartın yerine kabul edilen kartlar, K4 önceliğiyle: eşdeğerler önce; Önerilmesin işaretli kart hiç gelmez; tekil
// kartlar ve setler kullanıcının sırasıyla (yalnız kullanım yerinde geçerli olanlar); sonra kabul sınırına girenler (aynı, içinde,
// şartlı). Kart yoksa boş liste. Yetki denetlemez.
export async function kartinAlternatifKartlari(db: Db, no: number, baglam: AlternatifBaglami): Promise<AlternatifKarti[]> {
  const r = await s.zarfKarti(db, no);
  if (!r) return [];
  const g = await alternatifGirdisi(db, r);
  return alternatifOnceligi({ ...g, kullanimYeri: baglam.kullanimYeri });
}

// 3593: kartın kullanım yerinde seçilebilen alternatif kartları ve tek satır özeti (Birebir ve Pay kartın bugünkü değeriyle yazılır).
// 4280 D5: bağlam verilirse her seçenek koşul sonucunu taşır; geçmeyen gelmez. Birden çok bağlamda (çok emirli kalem, Risk e2) hepsinde
// geçen geçer, birinde bile geçmeyen ya da sonucu ayrışan "belirsiz"dir (bağlanırken yeniden denetlenir); tek bağlamda sonuç aynen.
// Emir listesi boş: kullanım yeri bilinmiyor (her koşul belirsiz). Bağlam verilmezse koşul hesaplanmaz. bugun kurum saat dilimindeki gündür.
export async function alternatifKartiSecenekleri(
  db: Db, no: number, kullanimYeri: KullanimYeri, baglam?: AlternatifBaglamlari,
): Promise<AlternatifKartiSecenegi[]> {
  const r = await s.zarfKarti(db, no);
  if (!r || r.tur !== 'hammadde') return [];
  const setler = (await s.setler(db, no)).filter((t) => t.kullanimYerleri.includes(kullanimYeri));
  if (setler.length === 0) return [];
  const ana = (await anaSetKartlari(db, [no])).get(no) ?? null;
  const formAdi = (f: string): string => (FORM_ADLARI as Readonly<Record<string, string>>)[f] ?? f;
  return setler.flatMap((t) => {
    const secenek = { id: t.id, ad: t.ad, tur: t.tur, uyanSayisi: t.uyanSayi, ozet: alternatifOzeti(t.nitelikler, ana === null ? null : ana, formAdi).join(' · ') };
    if (baglam === undefined) return [secenek];
    const kosul = kosulBirlestir(t.kosul, baglam);
    return kosul.sonuc === 'gecmez' && baglam.gecmeyenDahil !== true ? [] : [{ ...secenek, kosul }];
  });
}
// gecmeyenDahil: daha önce işaretlenmiş kartın bugün geçmediğini göstermek için (Risk e4) geçmeyen de sonucuyla gelir.
export interface AlternatifBaglamlari { bugun: string; yerler: readonly Omit<KosulBaglami, 'bugun'>[]; gecmeyenDahil?: boolean }
function kosulBirlestir(k: s.SetKosuluKaydi, b: AlternatifBaglamlari): { sonuc: KosulSonucu; nedenler: string[] } {
  const alan = { kosullar: k.kosullar, onayGerekir: k.onayGerekir, bitis: k.bitis };
  const yerler = b.yerler.length === 0 ? [{ mamulNo: null, firmaId: null, operasyonlar: null }] : b.yerler;
  const l = yerler.map((y) => kosulDegerlendir(alan, { ...y, bugun: b.bugun }));
  if (l.length === 1) return l[0]!;
  if (l.every((x) => x.sonuc === l[0]!.sonuc)) return l[0]!;
  return { sonuc: 'belirsiz', nedenler: [...new Set(['Bağlı emirlerde koşul sonucu farklı', ...l.flatMap((x) => x.nedenler)])] };
}

// 4280 D4: kartın üretimde seçilebilen alternatif kartları. Setten gelen kart setin koşul sonucunu (emrin bağlamıyla), ek işlem notunu,
// miktar sınırını ve müşteri onaylarını (iptaller dahil; kapsamı değişmiş olan işaretli) taşır; set dışı kartta koşul yoktur.
// Hammadde dışı ya da bulunmayan kartta boş liste. Yetki denetlemez; onay kalanını emrin ikameleri bilir (çağıran hesaplar).
export interface UretimAlternatifOnayi {
  id: number; firmaId: number; mamulNo: number | null; onayNo: string; baslangic: string; bitis: string | null; miktarSiniri: number | null;
  iptal: boolean; ozetDegisti: boolean;
}
export interface UretimAlternatifi {
  no: number; kod: string | null; ad: string | null; setId: number | null; setAdi: string | null; nedenler: string[];
  kosul: { sonuc: KosulSonucu; nedenler: string[] } | null; ekIslem: string | null; setMiktarSiniri: number | null; onaylar: UretimAlternatifOnayi[];
}
export async function uretimAlternatifleri(db: Db, anaNo: number, baglam: AlternatifBaglamlari): Promise<UretimAlternatifi[]> {
  const r = await s.zarfKarti(db, anaNo);
  if (!r || r.tur !== 'hammadde') return [];
  const g = await alternatifGirdisi(db, r);
  const setler = new Map(g.setler.map((t) => [t.id, t]));
  return alternatifOnceligi({ ...g, kullanimYeri: 'uretim' }).map((k) => {
    const t = k.setId === null ? undefined : setler.get(k.setId);
    if (t === undefined) return { no: k.no, kod: k.kod, ad: k.ad, setId: null, setAdi: null, nedenler: k.nedenler, kosul: null, ekIslem: null, setMiktarSiniri: null, onaylar: [] };
    const ozet = onayOzeti(t.ad, t.nitelikler, g.ana);
    return {
      no: k.no, kod: k.kod, ad: k.ad, setId: t.id, setAdi: t.ad, nedenler: k.nedenler, kosul: kosulBirlestir(t.kosul, baglam),
      ekIslem: t.kosul.ekIslem, setMiktarSiniri: t.kosul.miktarSiniri,
      onaylar: t.onaylar.map((o) => ({
        id: o.id, firmaId: o.firmaId, mamulNo: o.mamulNo, onayNo: o.onayNo, baslangic: o.baslangic, bitis: o.bitis, miktarSiniri: o.miktarSiniri,
        iptal: o.iptalZamani !== null, ozetDegisti: o.ozet !== ozet,
      })),
    };
  });
}

// 4280 D4 (madde 11): satın almanın kabul ettiği setin koşul sonucu, miktar sınırı ve onayları (kullanım yerinden bağımsız: koşul setin
// kendisinindir). Set yoksa ya da başka kartınsa null. Yetki denetlemez.
export async function setKosulDurumu(db: Db, anaNo: number, setId: number, baglam: AlternatifBaglamlari): Promise<Pick<UretimAlternatifi, 'kosul' | 'setMiktarSiniri' | 'onaylar' | 'ekIslem'> | null> {
  const t = (await s.setler(db, anaNo)).find((x) => x.id === setId);
  if (t === undefined) return null;
  const ana = (await anaSetKartlari(db, [anaNo])).get(anaNo) ?? null;
  const ozet = onayOzeti(t.ad, t.nitelikler, ana);
  return {
    kosul: kosulBirlestir(t.kosul, baglam), setMiktarSiniri: t.kosul.miktarSiniri, ekIslem: t.kosul.ekIslem,
    onaylar: t.onaylar.map((o) => ({
      id: o.id, firmaId: o.firmaId, mamulNo: o.mamulNo, onayNo: o.onayNo, baslangic: o.baslangic, bitis: o.bitis, miktarSiniri: o.miktarSiniri,
      iptal: o.iptalZamani !== null, ozetDegisti: o.ozet !== ozet,
    })),
  };
}

// 3593 (Risk S3, S6): kartın istenen alternatif kartlarının bugünkü sınırı (özet, nitelikler, ana kartın değerleri). Kartın olmayan set ve
// hammadde dışı kart gelmez. Satın alma teklife bunu dondurur. Yetki denetlemez.
export interface AlternatifKartiSiniri extends DondurulmusSinir { setId: number; ad: string; tur: MuadilTuru; ozet: string; nitelikler: s.SetNiteligiKaydi[] }
export async function alternatifKartiSinirlari(db: Db, anaNo: number, setIdleri: readonly number[]): Promise<Map<number, AlternatifKartiSiniri>> {
  if (setIdleri.length === 0) return new Map();
  const ana = (await anaSetKartlari(db, [anaNo])).get(anaNo);
  if (ana === undefined) return new Map();
  const formAdi = (f: string): string => (FORM_ADLARI as Readonly<Record<string, string>>)[f] ?? f;
  return new Map((await s.setler(db, anaNo)).filter((t) => setIdleri.includes(t.id)).map((t) => [t.id, {
    setId: t.id, ad: t.ad, tur: t.tur, ozet: alternatifOzeti(t.nitelikler, ana, formAdi).join(' · '), nitelikler: t.nitelikler, ana,
  }]));
}
// 3593 (Risk S7): ana kartın set niteliklerindeki değerleri (işlem dahil); hammadde dışı kartta null.
export async function anaKartNitelikleri(db: Db, no: number): Promise<SetKarti | null> {
  return (await anaSetKartlari(db, [no])).get(no) ?? null;
}

async function kuraldanGelenler(db: Db, r: s.ZarfKartSatiri, disarida: ReadonlySet<number>) {
  const zarf = await zarfOku(db, r);
  if (zarf === null || r.form === null) return [];
  const adaylar = (await s.zarfAdaylari(db, r.form)).filter((a) => !disarida.has(a.no)).map((a) => ({ ...zarfKartina(a), kod: a.kod, ad: a.ad }));
  return zarfaGirenler(zarf, zarfKartina(r), adaylar).flatMap((a) => (a.sonuc === 'disi' ? [] : [{
    no: a.no, kod: a.kod, ad: a.ad, sonuc: a.sonuc, nedenler: a.nedenler,
  }]));
}

const setKartina = (a: s.SetAdaySatiri): SetKarti => ({
  ...zarfKartina(a), standartlar: a.standartlar, islemler: a.islemler, tolerans: a.tolerans,
  kimstd: a.kimstd, mekstd: a.mekstd, olcustd: a.olcustd, kaplamastd: a.kaplamastd, ut: a.ut, sertifikalar: a.sertifikalar,
});
// 3593: Birebir ve Pay ana kartın bugünkü değerine göre çözülür.
async function anaSetKartlari(db: Db, nolar: readonly number[]): Promise<Map<number, SetKarti>> {
  if (nolar.length === 0) return new Map();
  return new Map((await s.setAnaKartlari(db, [...new Set(nolar)])).map((a) => [a.no, setKartina(a)]));
}
const setUyanlari = (n: readonly SetNiteligiSatiri[], anaNo: number, adaylar: readonly s.SetAdaySatiri[], ana: SetKarti | null) =>
  adaylar.flatMap((a) => {
    if (a.no === anaNo) return [];
    const u = setUyumu(n, setKartina(a), ana);
    return u.uyar ? [{ no: a.no, kod: a.kod, ad: a.ad, neden: u.neden, yeni: a.yeni }] : [];
  });

async function alternatifGirdisi(db: Db, r: s.ZarfKartSatiri) {
  const esdeger = await s.esdegerler(db, r.no);
  const secili = await s.secililer(db, r.no);
  const setKayitlari = r.tur === 'hammadde' ? await s.setler(db, r.no) : [];
  const adaylar = setKayitlari.length > 0 ? await s.setAdaylari(db) : [];
  const ana = setKayitlari.length > 0 ? (await anaSetKartlari(db, [r.no])).get(r.no) ?? null : null;
  const setler = setKayitlari.map((t) => ({ ...t, uyanlar: setUyanlari(t.nitelikler, r.no, adaylar, ana) }));
  const kuraldan = await kuraldanGelenler(db, r, new Set(esdeger.map((e) => e.no)));
  return { esdeger, secili, setler, kuraldan, ana };
}

// 4280 D6a (Risk d3-1, D6-V4): müşteri onayının ayrıntısı (firma, onay no, özet) yalnız tanım yazana ya da emirde alternatif seçene gider;
// sayfayı okuyan yalnız geçerli onay sayısını görür. Süzgeç sunucudadır.
export const onayAyrintisiGorur = (k: Kullanici): boolean => islemVarMi(k, 'malzemeler.tanim-yaz') || islemVarMi(k, 'uretim-emirleri.duzenle');

// 3463: kartın Alternatifler bölümü: karta uyan sınırlar (her nitelik için en dar kapsam) ve eşdeğer kartlar.
export async function kartAlternatifleri(db: Db, no: number, onayGorur: boolean): Promise<KartAlternatifleriCevabi> {
  const r = await s.zarfKarti(db, no);
  if (!r) throw bulunamadi('Kart bulunamadı.');
  const tum = await s.siniri(db);
  const kart = zarfKartina(r);
  const uyan = SINIR_NITELIKLERI.flatMap((n) => { const x = uyanSinir(kart, tum, n); return x ? [x as s.SinirKaydi] : []; });
  const g = await alternatifGirdisi(db, r);
  const onerilmez = new Set(g.secili.filter((x) => x.onerilmez).map((x) => x.no));
  const tekil = new Set(g.secili.filter((x) => !x.onerilmez).map((x) => x.no));
  const kuraldan = new Set(g.kuraldan.map((x) => x.no));
  const firmalar = await firmaAdlari(db, g.setler.flatMap((t) => [...t.kosul.kosullar.flatMap((c) => (c.firmaId === null ? [] : [c.firmaId])), ...t.onaylar.map((o) => o.firmaId)]));
  const firmaAdi = (id: number) => firmalar.get(id) ?? `#${String(id)}`;
  const setler: AlternatifSeti[] = g.setler.map(({ anaNo: _a, uyanSayi: _u, uyanlar, kosul, onaylar, ...t }) => ({
    ...t, uyanSayisi: uyanlar.length, uyanlar: uyanDurumlari(uyanlar, tekil, onerilmez).slice(0, UYAN_EN_COK),
    kosul: {
      ...kosul,
      kosullar: kosul.kosullar.map(({ id: _i, mamulKod, ...c }) => ({
        ...c, ad: c.tur === 'mamul' ? mamulKod ?? `#${String(c.mamulNo)}` : c.tur === 'musteri' ? firmaAdi(c.firmaId!) : c.operasyon ?? '',
      })),
    },
    onaylar: !onayGorur ? [] : onaylar.map((o) => ({ ...o, firmaAd: firmaAdi(o.firmaId), ozetDegisti: o.ozet !== onayOzeti(t.ad, t.nitelikler, g.ana) })),
    onaySayisi: onaylar.filter((o) => o.iptalZamani === null).length,
  }));
  const secili: SeciliAlternatif[] = g.secili.map(({ no: alternatifNo, ...x }) => ({
    alternatifNo, ...x, setler: g.setler.filter((t) => t.uyanlar.some((u) => u.no === alternatifNo)).map((t) => t.id), kuraldan: kuraldan.has(alternatifNo),
  }));
  return {
    siniri: uyan.map((x) => ({ ...x, degerler: x.degerler === null ? null : [...x.degerler] })), esdegerler: g.esdeger,
    setler, secili, genisEsik: GENIS_SET_ESIGI, hesap: new Date().toISOString(),
  };
}

// 3572 a: set penceresi ve föy en çok bu kadar uyan kart gösterir; sayı her zaman tamdır.
const UYAN_EN_COK = 50;
const uyanDurumlari = (l: readonly { no: number; kod: string | null; ad: string | null; neden: string; yeni: boolean }[], tekil: ReadonlySet<number>,
  onerilmez: ReadonlySet<number>): SetUyanKarti[] =>
  l.map((u) => ({ ...u, durum: onerilmez.has(u.no) ? 'onerilmez' : tekil.has(u.no) ? 'tekil' : 'gecer' }));

async function setAnaKarti(db: Db, anaNo: number): Promise<s.ZarfKartSatiri> {
  const r = await s.zarfKarti(db, anaNo);
  if (!r) throw bulunamadi('Kart bulunamadı.');
  if (r.tur !== 'hammadde') throw dogrulama('Alternatif seti yalnız hammadde kartında kurulur; alternatifi Kart ekle ile seçin.', 'anaNo');
  return r;
}

export async function setOnizleme(db: Db, anaNo: number, nitelikler: readonly SetNiteligiYazimi[]): Promise<SetOnizlemeCevabi> {
  const r = await setAnaKarti(db, anaNo);
  const hata = nitelikler.length === 0 ? null : setHatasi(nitelikler);
  if (hata) throw dogrulama(hata.ileti, hata.alan);
  const adaylar = nitelikler.length === 0 ? [] : await s.setAdaylari(db);
  const ana = nitelikler.length === 0 ? null : (await anaSetKartlari(db, [anaNo])).get(anaNo) ?? null;
  const uyanlar = nitelikler.length === 0 ? [] : setUyanlari(nitelikler, anaNo, adaylar, ana);
  const yakinlar = setYakinlari(nitelikler, r, adaylar.filter((a) => r.aile !== null && a.aile === r.aile && a.form === r.form).map((a) => ({ ...a, kart: setKartina(a) })), ana, YAKIN_EN_COK);
  const secili = await s.secililer(db, anaNo);
  const durumlu = uyanDurumlari(uyanlar, new Set(secili.filter((x) => !x.onerilmez).map((x) => x.no)), new Set(secili.filter((x) => x.onerilmez).map((x) => x.no)));
  return {
    uyanSayisi: uyanlar.length, uyanlar: durumlu.slice(0, UYAN_EN_COK), sartli: setTuru('tam', nitelikler, await zarfOku(db, r)) === 'sartli',
    hesap: new Date().toISOString(), yakinlar,
  };
}

const SET_KISITLARI = {
  malzeme_alternatif_seti_niteligi_sira: { ileti: 'En az en çoktan büyük olamaz.', alan: 'nitelikler' },
  malzeme_alternatif_seti_niteligi_bicim: { ileti: 'Liste alanına değer, ölçüye en az ya da en çok girilir.', alan: 'nitelikler' },
  malzeme_secili_alternatif_pkey: { ileti: 'Bu kart zaten listede.', alan: 'alternatifNo' },
} as const;

// K5: sete sonradan açılan uyan kart kendiliğinden girer. Eşik üstünde "bu kadar geniş olduğunu biliyorum" işareti ister; 0 kart
// kaydedilebilir (ekran uyarır). Z4: şartlı muadil değer işaretliyse set şartlı kaydedilir.
export async function setKaydet(db: Db, k: Kullanici, g: AlternatifSetiKaydetGovdesi): Promise<{ id: number; tur: MuadilTuru; uyanSayisi: number }> {
  if ((g.id === undefined) !== (g.surum === undefined)) throw dogrulama('Var olan seti değiştirirken kimlik ve sürüm birlikte gelir.', 'surum');
  await s.anaKilidi(db, g.anaNo);
  if (g.id !== undefined && ((await s.setGetir(db, g.id))?.ortakKartId ?? null) !== null) throw dogrulama(ORTAK_BAGLI, 'id');
  const r = await setAnaKarti(db, g.anaNo);
  const hata = setHatasi(g.nitelikler);
  if (hata) throw dogrulama(hata.ileti, hata.alan === 'nitelikler' ? 'nitelikler' : `nitelikler.${hata.alan}`);
  if (g.kosul) await kosulDenetle(db, g.kosul);
  const uyanSayi = setUyanlari(g.nitelikler, g.anaNo, await s.setAdaylari(db), (await anaSetKartlari(db, [g.anaNo])).get(g.anaNo) ?? null).length;
  if (uyanSayi > GENIS_SET_ESIGI && !g.genisOnay) {
    throw dogrulama(`Bu set ${String(uyanSayi)} kartı kabul eder; kaydetmek için "Bu kadar geniş olduğunu biliyorum" işaretleyin.`, 'genisOnay');
  }
  const tur = setTuru(g.tur, g.nitelikler, await zarfOku(db, r));
  const yazim: s.SetYazimi = { anaNo: g.anaNo, ad: g.ad, tur, kullanimYerleri: g.kullanimYerleri, notu: g.notu, uyanSayi, genisOnay: g.genisOnay };
  const id = await kisitKorumali(SET_KISITLARI, async () => {
    let yeniId = g.id;
    if (yeniId === undefined) yeniId = await s.setEkle(db, yazim, await s.sonrakiSira(db, g.anaNo), k.id);
    else if (!(await s.setGuncelle(db, yeniId, yazim, g.surum!, k.id))) {
      const var_ = await s.setGetir(db, yeniId);
      throw var_ && var_.anaNo === g.anaNo ? eskiSurum() : bulunamadi('Set bulunamadı.');
    }
    await s.setNitelikleriYaz(db, g.anaNo, yeniId, g.nitelikler);
    if (g.kosul) await s.setKosuluYaz(db, yeniId, g.kosul);
    return yeniId;
  });
  return { id, tur, uyanSayisi: uyanSayi };
}

// 4280: koşuldaki mamul mamul kartı, müşteri kayıtlı firma olmalı; aynı koşul iki kez yazılmaz.
async function kosulDenetle(db: Db, k: SetKosulu): Promise<void> {
  const h = kosulHatasi(k.kosullar);
  if (h) throw dogrulama(h, 'kosul.kosullar');
  const mamuller = k.kosullar.flatMap((c) => (c.mamulNo === null ? [] : [c.mamulNo]));
  const varOlan = await s.mamulKartlari(db, mamuller);
  if (mamuller.some((m) => !varOlan.has(m))) throw dogrulama('Koşuldaki mamul kartı bulunamadı ya da mamul değil.', 'kosul.kosullar');
  for (const c of k.kosullar) if (c.firmaId !== null && !(await firmaVarMi(db, c.firmaId)).var) throw dogrulama('Koşuldaki müşteri bulunamadı.', 'kosul.kosullar');
}

// Açık talep, sipariş ve emirdeki seçimler değişmez (seçim somut karta yazılır). Müşteri onayı olan set kalkmaz (onay izi, Risk n2).
export async function setKaldir(db: Db, id: number, surum: number): Promise<{ tamam: true }> {
  const var_ = await s.setGetir(db, id);
  if (!var_) throw bulunamadi('Set bulunamadı.');
  await s.anaKilidi(db, var_.anaNo);
  if (await s.setOnayiVar(db, id)) throw cakisma('Müşteri onayı olan alternatif silinemez; onayları iptal edin, alternatifi kullanım yerinden çıkarın.');
  if (await s.setSil(db, id, surum)) return { tamam: true };
  throw (await s.setGetir(db, id)) ? eskiSurum() : bulunamadi('Set bulunamadı.');
}

const ONAY_KISITLARI = {
  malzeme_alternatif_onayi_no_tek: { ileti: 'Bu onay numarası bu alternatifte geçerli olarak zaten var.', alan: 'onayNo' },
  malzeme_alternatif_onayi_firma: { ileti: 'Müşteri bulunamadı.', alan: 'firmaId' },
  malzeme_alternatif_onayi_mamul: { ileti: 'Mamul kartı bulunamadı.', alan: 'mamulNo' },
} as const;

// b2: onay anında saklanan kapsam; okumada bugünküyle karşılaştırılır (ad değişikliği de farklı sayılır: onay belgesi o adı anar).
function onayOzeti(ad: string, nitelikler: Parameters<typeof alternatifOzeti>[0], ana: Parameters<typeof alternatifOzeti>[1]): string {
  const formAdi = (f: string): string => (FORM_ADLARI as Readonly<Record<string, string>>)[f] ?? f;
  return `${ad}: ${alternatifOzeti(nitelikler, ana, formAdi).join(' · ')}`.slice(0, 2000);
}

// 4280: Koşullar adımının seçenekleri. Firma ve operasyon tipi başka modülündür; yalnız disari ile ve tanım yazanın ucundan okunur.
export async function kosulSecenekleri(db: Db, ara: string): Promise<{ musteriler: { id: number; ad: string; kod: string | null }[]; operasyonlar: string[] }> {
  const musteriler = await firmaAra(db, { metin: ara, sinir: KOSUL_MUSTERI_EN_COK, tur: 'musteri' });
  const tipler = await operasyonTipleri(db);
  return { musteriler, operasyonlar: [...new Set(tipler.map((t) => t.ad))] };
}

// 4280 (M2 b, Risk b2): müşteri onayı tanım yetkisiyle girilir; onay anındaki set özeti saklanır, kapsam sonra değişmez.
export async function onayEkle(db: Db, k: Kullanici, setId: number, g: AlternatifOnayiEkleGovdesi): Promise<{ id: number }> {
  const t = await s.setGetir(db, setId);
  if (!t) throw bulunamadi('Alternatif bulunamadı.');
  await s.anaKilidi(db, t.anaNo);
  if (t.ortakKartId !== null) throw dogrulama(ORTAK_BAGLI, 'setId');
  if (g.mamulNo !== null && !(await s.mamulKartlari(db, [g.mamulNo])).has(g.mamulNo)) throw dogrulama('Mamul kartı bulunamadı ya da mamul değil.', 'mamulNo');
  if (!(await firmaVarMi(db, g.firmaId)).var) throw dogrulama('Müşteri bulunamadı.', 'firmaId');
  const kayit = (await s.setler(db, t.anaNo)).find((x) => x.id === setId)!;
  const ana = (await anaSetKartlari(db, [t.anaNo])).get(t.anaNo) ?? null;
  const ozet = onayOzeti(kayit.ad, kayit.nitelikler, ana);
  const govde = { ...g, mamulNo: g.mamulNo ?? null, bitis: g.bitis ?? null, miktarSiniri: g.miktarSiniri ?? null };
  return { id: await kisitKorumali(ONAY_KISITLARI, () => s.onayEkle(db, setId, govde, ozet, k.id)) };
}

// İptal kalıcıdır; onaya dayanan ikameler iz olarak kalır, yeni ikame bu onaya dayanamaz.
export async function onayIptal(db: Db, k: Kullanici, id: number, surum: number): Promise<{ tamam: true }> {
  const o = await s.onayGetir(db, id);
  if (!o) throw bulunamadi('Onay bulunamadı.');
  await s.anaKilidi(db, o.anaNo);
  if (o.iptal) throw cakisma('Onay zaten iptal edilmiş.');
  if (!(await s.onayIptal(db, id, surum, k.id))) throw eskiSurum();
  return { tamam: true };
}

async function seciliDenetle(db: Db, anaNo: number, alternatifNo: number): Promise<void> {
  if (anaNo === alternatifNo) throw dogrulama('Kart kendisinin alternatifi olamaz.', 'alternatifNo');
  if (!(await s.zarfKarti(db, anaNo))) throw bulunamadi('Kart bulunamadı.');
  const a = await s.seciliAdayi(db, anaNo, alternatifNo);
  if (!a) throw bulunamadi('Alternatif kart bulunamadı.');
  if (a.esdeger) throw dogrulama('Kart bu kartın eşdeğeri; eşdeğer bağ her zaman geçer.', 'alternatifNo');
  if (!a.aktif) throw dogrulama('Yalnız aktif kart alternatif olarak eklenir.', 'alternatifNo');
}

// K1: tanım yetkisiyle eklenen kart kabul sınırı dışında da olabilir (talepte seçilebilir hale gelir).
export async function seciliKaydet(db: Db, k: Kullanici, g: SeciliAlternatifKaydetGovdesi): Promise<{ tamam: true }> {
  await s.anaKilidi(db, g.anaNo);
  await seciliDenetle(db, g.anaNo, g.alternatifNo);
  const var_ = await s.seciliGetir(db, g.anaNo, g.alternatifNo);
  const sira = var_?.sira ?? await s.sonrakiSira(db, g.anaNo);
  const yazim: s.SeciliYazimi = { anaNo: g.anaNo, alternatifNo: g.alternatifNo, onerilmez: false, tur: g.tur, sira, kullanimYerleri: g.kullanimYerleri, notu: g.notu };
  await seciliYaz(db, k, yazim, var_, g.surum);
  return { tamam: true };
}

export async function onerilmesin(db: Db, k: Kullanici, g: OnerilmesinGovdesi): Promise<{ tamam: true }> {
  await s.anaKilidi(db, g.anaNo);
  await seciliDenetleOnerilmez(db, g.anaNo, g.alternatifNo);
  const var_ = await s.seciliGetir(db, g.anaNo, g.alternatifNo);
  await seciliYaz(db, k, { anaNo: g.anaNo, alternatifNo: g.alternatifNo, onerilmez: true, tur: null, sira: null, kullanimYerleri: null, notu: g.neden }, var_, g.surum);
  return { tamam: true };
}

// Önerilmesin pasif kartta da konur (kart yeniden açılırsa yine önerilmesin); eşdeğerde konmaz.
async function seciliDenetleOnerilmez(db: Db, anaNo: number, alternatifNo: number): Promise<void> {
  if (anaNo === alternatifNo) throw dogrulama('Kart kendisinin alternatifi olamaz.', 'alternatifNo');
  if (!(await s.zarfKarti(db, anaNo))) throw bulunamadi('Kart bulunamadı.');
  const a = await s.seciliAdayi(db, anaNo, alternatifNo);
  if (!a) throw bulunamadi('Alternatif kart bulunamadı.');
  if (a.esdeger) throw dogrulama('Eşdeğer kart önerilmesin diye işaretlenmez; önce eşdeğer bağı kaldırın.', 'alternatifNo');
}

async function seciliYaz(db: Db, k: Kullanici, y: s.SeciliYazimi, var_: { surum: number } | null, surum: number | undefined): Promise<void> {
  await kisitKorumali(SET_KISITLARI, async () => {
    if (var_ === null) {
      if (surum !== undefined) throw bulunamadi('Alternatif bulunamadı.');
      await s.seciliEkle(db, y, k.id);
      return;
    }
    if (surum === undefined) throw dogrulama('Bu kart zaten listede.', 'alternatifNo');
    if (!(await s.seciliGuncelle(db, y, surum, k.id))) throw eskiSurum();
  });
}

// Listeden kaldır ya da Önerilmesin'i geri al: kart kuraldan geliyorsa yine kuraldan gelir.
export async function seciliKaldir(db: Db, anaNo: number, alternatifNo: number, surum: number): Promise<{ tamam: true }> {
  await s.anaKilidi(db, anaNo);
  if (await s.seciliSil(db, anaNo, alternatifNo, surum)) return { tamam: true };
  throw (await s.seciliGetir(db, anaNo, alternatifNo)) ? eskiSurum() : bulunamadi('Alternatif bulunamadı.');
}

// Setler ve tekil kartlar tek sırada; gelen liste kartın bütün sıralı öğeleridir.
export async function siraKaydet(db: Db, g: AlternatifSirasiGovdesi): Promise<{ tamam: true }> {
  await s.anaKilidi(db, g.anaNo);
  const setler = await s.setler(db, g.anaNo);
  const kartlar = (await s.secililer(db, g.anaNo)).filter((x) => !x.onerilmez);
  const beklenen = new Set([...setler.map((t) => `set:${String(t.id)}`), ...kartlar.map((x) => `kart:${String(x.no)}`)]);
  const gelen = g.ogeler.map((o) => `${o.tur}:${String(o.no)}`);
  if (new Set(gelen).size !== gelen.length || gelen.length !== beklenen.size || gelen.some((x) => !beklenen.has(x))) {
    throw eskiSurum();
  }
  for (const [i, o] of g.ogeler.entries()) await s.siraYaz(db, g.anaNo, o.tur, o.no, i);
  return { tamam: true };
}

// K5: katalog değişince (kart onaylanır, iptal edilir, nitelikleri değişir) setlerin uyan sayısı tazelenir; değişim Geçmiş'e düşer.
export async function setSayilariniTazele(db: Db): Promise<void> {
  const setler = await s.butunSetler(db);
  if (setler.length === 0) return;
  const adaylar = await s.setAdaylari(db);
  const analar = await anaSetKartlari(db, setler.map((t) => t.anaNo));
  for (const t of setler) await s.setUyanSayisiYaz(db, t.id, setUyanlari(t.nitelikler, t.anaNo, adaylar, analar.get(t.anaNo) ?? null).length);
}

// 3593 (S8): alternatif kartını aynı form ve ailedeki kartlara kopyalar; her hedefte yeni kart (aynı ad, tür, yer, not, nitelikler) açılır.
// Birebir ve Pay hedefin kendi değerini izler; Aralık mutlak kalır. Uyan sayımı ve geniş eşik hedef başına; biri tutmazsa hiçbiri yazılmaz
// (uç tek işlemdedir). Kaynak kart ve hedefler sürüm denetimi gerektirmez: hedefte yalnız yeni satır açılır.
export async function setKopyala(db: Db, k: Kullanici, id: number, g: AlternatifSetiKopyalaGovdesi): Promise<AlternatifSetiKopyalaCevabi> {
  const kaynakSatiri = await s.setGetir(db, id);
  if (!kaynakSatiri) throw bulunamadi('Alternatif kartı bulunamadı.');
  const kaynak = (await s.setler(db, kaynakSatiri.anaNo)).find((t) => t.id === id)!;
  if (kaynak.surum !== g.surum) throw eskiSurum();
  const anaSatiri = await setAnaKarti(db, kaynak.anaNo);
  const okunan = new Map(g.hedefler.map((h) => [h.no, h.surum]));
  const hedefler = [...okunan.keys()].sort((a, b) => a - b);
  if (hedefler.includes(kaynak.anaNo)) throw dogrulama('Alternatif kartı kendi malzemesine kopyalanmaz.', 'hedefler');
  for (const no of hedefler) await s.anaKilidi(db, no);
  for (const no of hedefler) {
    const surum = await s.kartSurumu(db, no);
    if (surum !== null && surum !== okunan.get(no)) throw eskiSurum();
  }
  const adaylar = await s.setAdaylari(db);
  const analar = await anaSetKartlari(db, hedefler);
  const kopyalar: AlternatifSetiKopyalaCevabi['kopyalar'] = [];
  for (const no of hedefler) {
    const h = await s.zarfKarti(db, no);
    if (!h || h.tur !== 'hammadde') throw dogrulama(`#${String(no)} hammadde kartı değil ya da bulunamadı.`, 'hedefler');
    if (h.form !== anaSatiri.form || h.aile !== anaSatiri.aile) {
      throw dogrulama(`${h.kod ?? `#${String(no)}`} aynı form ve ailede değil; yalnız aynı form ve aile kartlarına kopyalanır.`, 'hedefler');
    }
    const aralik = kopyaAralikHatasi(kaynak.nitelikler, analar.get(no)?.olcu ?? {});
    if (aralik !== null) throw dogrulama(`${h.kod ?? `#${String(no)}`}: ${aralik}.`, 'hedefler');
    const uyanSayi = setUyanlari(kaynak.nitelikler, no, adaylar, analar.get(no) ?? null).length;
    if (uyanSayi > GENIS_SET_ESIGI && !g.genisOnay) {
      throw dogrulama(`${h.kod ?? `#${String(no)}`} için ${String(uyanSayi)} kart uyar; kopyalamak için "Bu kadar geniş olduğunu biliyorum" işaretleyin.`, 'genisOnay');
    }
    const yazim: s.SetYazimi = {
      // Risk K2: tür hedefin kendi kabul sınırına göre yeniden belirlenir (hedefte şartlı olan değer "tam" yazılmaz).
      anaNo: no, ad: kaynak.ad, tur: setTuru(kaynak.tur, kaynak.nitelikler, await zarfOku(db, h)), kullanimYerleri: kaynak.kullanimYerleri, notu: kaynak.notu, uyanSayi, genisOnay: uyanSayi > GENIS_SET_ESIGI,
    };
    const yeniId = await kisitKorumali(SET_KISITLARI, async () => {
      const i = await s.setEkle(db, yazim, await s.sonrakiSira(db, no), k.id);
      await s.setNitelikleriYaz(db, no, i, kaynak.nitelikler);
      return i;
    });
    kopyalar.push({ hedefNo: no, id: yeniId, uyanSayisi: uyanSayi });
  }
  return { kopyalar };
}

export async function kabulSiniriKaydet(db: Db, k: Kullanici, g: KabulSiniriKaydetGovdesi): Promise<{ tamam: true }> {
  const kapsamHatasi = KAPSAM_DOGRULAMA.kapsamHatasi(g.kapsamTuru, g.kapsam);
  if (kapsamHatasi) throw dogrulama(kapsamHatasi, 'kapsam');
  const hata = sinirHatasi(g.nitelik, g.degerler, g.alt, g.ust);
  if (hata) throw dogrulama(hata.ileti, hata.alan);
  if (g.kapsamTuru === 'kart' && !(await s.zarfKarti(db, Number(g.kapsam)))) throw bulunamadi('Kart bulunamadı.');
  if (g.kapsamTuru !== 'kart' && g.surum === undefined && !(await s.kapsamKatalogdaMi(db, g.kapsamTuru, g.kapsam))) {
    throw dogrulama(`${KAPSAM_ADI[g.kapsamTuru]} katalogdaki hiçbir kartta yok: ${g.kapsam}`, 'kapsam');
  }
  const yazim: s.SinirYazimi = { kapsamTuru: g.kapsamTuru, kapsam: g.kapsam, nitelik: g.nitelik, degerler: g.degerler, alt: g.alt, ust: g.ust };
  await kisitKorumali(KISITLAR, async () => {
    if (g.surum === undefined) { await s.sinirEkle(db, yazim, k.id); return; }
    if (await s.sinirGuncelle(db, yazim, g.surum, k.id)) return;
    throw (await s.sinirVarMi(db, g.kapsamTuru, g.kapsam, g.nitelik)) ? eskiSurum() : bulunamadi('Sınır bulunamadı.');
  });
  return { tamam: true };
}

export async function kabulSiniriKaldir(db: Db, id: number, surum: number): Promise<{ tamam: true }> {
  if (await s.sinirSil(db, id, surum)) return { tamam: true };
  throw (await s.sinirGetir(db, id)) ? eskiSurum() : bulunamadi('Sınır bulunamadı.');
}

const kartAnahtari = (x: { tur: string; form: string | null; anahtarlar: string[]; birim: string | null }) =>
  JSON.stringify([x.tur, x.form, x.anahtarlar, x.birim]);

// Eşdeğer bağ yalnız aynı tür, form, ölçü anahtarı ve stok biriminde kurulur (Risk K1): stok bu kartlar arasında birlikte sayılacak.
export async function esdegerBagla(db: Db, k: Kullanici, kartNo: number, esdegerNo: number): Promise<{ tamam: true }> {
  if (kartNo === esdegerNo) throw dogrulama('Kart kendisine eşdeğer bağlanamaz.', 'esdegerNo');
  const [a, b] = [await s.esdegerKarti(db, kartNo), await s.esdegerKarti(db, esdegerNo)];
  if (!a || !b) throw bulunamadi('Kart bulunamadı.');
  if (a.birim === null || kartAnahtari(a) !== kartAnahtari(b)) {
    throw dogrulama('Eşdeğer kart aynı tür, form, ölçü alanları ve stok biriminde olmalı.', 'esdegerNo');
  }
  await s.esdegerKilidi(db);
  const [ga, gb] = [await s.esdegerGrubu(db, kartNo, true), await s.esdegerGrubu(db, esdegerNo, true)];
  if (ga !== null && ga === gb) throw dogrulama('Kartlar zaten eşdeğer.', 'esdegerNo');
  if (gb !== null) throw dogrulama('Kart başka bir eşdeğer grubunda; önce oradan çıkarın.', 'esdegerNo');
  await kisitKorumali(KISITLAR, async () => {
    const grup = ga ?? kartNo;
    if (ga === null) await s.esdegerEkle(db, kartNo, grup, k.id);
    await s.esdegerEkle(db, esdegerNo, grup, k.id);
  });
  return { tamam: true };
}

export async function esdegerKaldir(db: Db, kartNo: number): Promise<{ tamam: true }> {
  await s.esdegerKilidi(db);
  const grup = await s.esdegerGrubu(db, kartNo, true);
  if (grup === null) throw bulunamadi('Kart bir eşdeğer grubunda değil.');
  await s.esdegerCikar(db, kartNo, grup);
  return { tamam: true };
}

// 3463-1b (Risk K1): stok ve plan, eşdeğer kartların stoğunu birlikte sayar. Yetki denetlemez.
// Müşterinin malı grubun ortak stoğuna katılmaz: yalnız kendi kartının ihtiyacını karşılar, bizim alacağımız malzemeyi eksik göstermez.
export async function esdegerGruplari(db: Db, nolar: readonly number[]): Promise<Map<number, number[]>> {
  const gruplar = await s.esdegerUyeleri(db, nolar);
  const musterinin = await musterininKartlari(db, [...gruplar.values()].flat());
  if (musterinin.size === 0) return gruplar;
  return new Map([...gruplar].flatMap(([no, uyeler]) => {
    const bizim = uyeler.filter((x) => !musterinin.has(x));
    return musterinin.has(no) || bizim.length < 2 ? [] : [[no, bizim] as const];
  }));
}

// 3463-1b: grup şablonu (aile, sınıf, kalite kapsamındaki sınırlar), geniş kapsamdan dara.
export async function grupSinirlari(db: Db): Promise<GrupSinirlariCevabi> {
  return {
    siniri: (await s.siniri(db)).filter((x) => x.kapsamTuru !== 'kart').map((x) => ({ ...x, degerler: x.degerler === null ? null : [...x.degerler] })),
    kapsamlar: await s.kapsamSayilari(db),
  };
}

// 4089 a (elle bağlama): ortak alternatif kartları. Ortak kart bir kez yazılır; bağlı her malzemede bir alternatif kartı (set) içeriğini
// taşır. Ortak kart değişince bağlı setler aynı işlemde yeniden yazılır; motor, talep, satın alma ve üretim seti okumaya devam eder.
// Birebir ve Pay her malzemenin kendi değerini izler; Aralık mutlak kalır ve her malzemenin ölçüsünü içermelidir (kopyadaki K1 kuralı).
// Uyan sayımı, geniş eşik ve tür (malzemenin kabul sınırında şartlıysa şartlı) malzeme başına; biri tutmazsa hiçbiri yazılmaz.
const ORTAK_KISITLARI = {
  ...SET_KISITLARI,
  malzeme_ortak_alternatif_karti_ad_tek: { ileti: 'Bu adla ortak kart zaten var.', alan: 'ad' },
  malzeme_ortak_alternatif_karti_niteligi_sira: { ileti: 'En az en çoktan büyük olamaz.', alan: 'nitelikler' },
  malzeme_ortak_alternatif_karti_niteligi_bicim: { ileti: 'Liste alanına değer, ölçüye en az ya da en çok girilir.', alan: 'nitelikler' },
  malzeme_alternatif_seti_ortak_tek: { ileti: 'Ortak kart bu malzemeye zaten bağlı.', alan: 'hedefler' },
} as const;

interface OrtakIcerik { ad: string; tur: MuadilTuru; kullanimYerleri: readonly KullanimYeri[]; notu: string | null; nitelikler: readonly SetNiteligiSatiri[] }

// Bir malzeme için ortak kartın set yazımı; tutmazsa malzemenin kodu iletide.
async function ortakHedefYazimi(db: Db, o: OrtakIcerik, anaNo: number, adaylar: readonly s.SetAdaySatiri[], ana: SetKarti | null,
  genisOnay: boolean): Promise<s.SetYazimi> {
  const h = await s.zarfKarti(db, anaNo);
  if (!h || h.tur !== 'hammadde') throw dogrulama(`#${String(anaNo)} hammadde kartı değil ya da bulunamadı.`, 'hedefler');
  const etiket = h.kod ?? `#${String(anaNo)}`;
  const aralik = kopyaAralikHatasi(o.nitelikler, ana?.olcu ?? {});
  if (aralik !== null) throw dogrulama(`${etiket}: ${aralik}.`, 'hedefler');
  const uyanSayi = setUyanlari(o.nitelikler, anaNo, adaylar, ana).length;
  if (uyanSayi > GENIS_SET_ESIGI && !genisOnay) {
    throw dogrulama(`${etiket} için ${String(uyanSayi)} kart uyar; kaydetmek için "Bu kadar geniş olduğunu biliyorum" işaretleyin.`, 'genisOnay');
  }
  return {
    anaNo, ad: o.ad, tur: setTuru(o.tur, o.nitelikler, await zarfOku(db, h)), kullanimYerleri: o.kullanimYerleri, notu: o.notu, uyanSayi,
    genisOnay: uyanSayi > GENIS_SET_ESIGI,
  };
}

const bagCevabi = (b: s.OrtakBagSatiri): OrtakKartBagi => ({ setId: b.setId, anaNo: b.anaNo, kod: b.kod, ad: b.ad, uyanSayisi: b.uyanSayi, tur: b.tur });

// 4629: İkame ve alternatifler sayfasının listesi; toplama kurallar.ts'tedir.
export async function alternatifListesi(db: Db): Promise<AlternatifListesiCevabi> {
  return { alternatifler: alternatifListesiKur(await s.listeSetleri(db), await s.ortakKartlar(db)) };
}

export async function ortakKartlar(db: Db): Promise<OrtakKartlarCevabi> {
  const kartlar = await s.ortakKartlar(db);
  const baglar = await s.ortakBaglari(db);
  const firmalar = await firmaAdlari(db, kartlar.flatMap((o) => o.kosul.kosullar.flatMap((c) => (c.firmaId === null ? [] : [c.firmaId]))));
  return {
    kartlar: kartlar.map((o) => ({ ...o, kosul: kosulOkumasi(o.kosul, firmalar), bagli: baglar.filter((b) => b.ortakKartId === o.id).map(bagCevabi) })),
  };
}

// Okumada koşul satırına görünen ad (mamul kodu, firma adı, operasyon).
function kosulOkumasi(k: s.SetKosuluKaydi, firmalar: ReadonlyMap<number, string>): AlternatifSeti['kosul'] {
  return {
    ...k,
    kosullar: k.kosullar.map(({ id: _i, mamulKod, ...c }) => ({
      ...c, ad: c.tur === 'mamul' ? mamulKod ?? `#${String(c.mamulNo)}` : c.tur === 'musteri' ? firmalar.get(c.firmaId!) ?? `#${String(c.firmaId)}` : c.operasyon ?? '',
    })),
  };
}
// Ortak kartın koşulu bağlı sete yazılırken: satırlar aynen, müşteri onayı şartı yok.
const setKosulunaCevir = (k: s.SetKosuluKaydi) => ({
  kosullar: k.kosullar.map((c) => ({ tur: c.tur, mamulNo: c.mamulNo, firmaId: c.firmaId, operasyon: c.operasyon })),
  ekIslem: k.ekIslem, onayGerekir: false, bitis: k.bitis, miktarSiniri: k.miktarSiniri,
});
export const ORTAK_ONAY_YOK = 'Ortak kartta müşteri onayı şartı olmaz; onay malzemenin kendi alternatif kartına girilir.';

export async function ortakKartKaydet(db: Db, k: Kullanici, g: OrtakKartKaydetGovdesi): Promise<OrtakKartKaydetCevabi> {
  if ((g.id === undefined) !== (g.surum === undefined)) throw dogrulama('Var olan ortak kartı değiştirirken kimlik ve sürüm birlikte gelir.', 'surum');
  const nitelikler = g.nitelikler.map((x) => ({ ...x, kip: x.kip ?? null, payAlt: x.payAlt ?? null, payUst: x.payUst ?? null }));
  const hata = setHatasi(nitelikler);
  if (hata) throw dogrulama(hata.ileti, hata.alan === 'nitelikler' ? 'nitelikler' : `nitelikler.${hata.alan}`);
  const icerik: OrtakIcerik = { ad: g.ad, tur: g.tur, kullanimYerleri: g.kullanimYerleri, notu: g.notu, nitelikler };
  if (g.kosul?.onayGerekir) throw dogrulama(ORTAK_ONAY_YOK, 'kosul.onayGerekir');
  if (g.kosul) await kosulDenetle(db, g.kosul);
  return kisitKorumali(ORTAK_KISITLARI, async () => {
    if (g.id === undefined) {
      const id = await s.ortakKartEkle(db, icerik, k.id);
      await s.ortakKartNitelikleriYaz(db, id, nitelikler);
      if (g.kosul) await s.ortakKartKosuluYaz(db, id, g.kosul);
      if (g.hedefler === undefined) return { id, bagli: [] };
      // 4629: tek ekran formdan birden çok malzeme; bağlama aynı işlemdedir, biri reddedilirse kart da geri alınır.
      const o = (await s.ortakKart(db, id))!;
      const baglar = await ortakBaglari(db, k, id, o, g.hedefler, g.genisOnay);
      return { id, bagli: baglar };
    }
    const id = g.id;
    await s.ortakKartKilidi(db, id);
    if (!(await s.ortakKartGuncelle(db, id, icerik, g.surum!, k.id))) throw (await s.ortakKart(db, id)) ? eskiSurum() : bulunamadi('Ortak kart bulunamadı.');
    await s.ortakKartNitelikleriYaz(db, id, nitelikler);
    if (g.kosul) await s.ortakKartKosuluYaz(db, id, g.kosul);
    // Bağlı setlere kartın kayıtlı koşulu yazılır (gövdede koşul gelmese de setler kartla aynı kalır).
    const kosul = setKosulunaCevir((await s.ortakKart(db, id))!.kosul);
    const baglar = await s.ortakBaglari(db, id);
    if (baglar.length > 0) {
      const analar = baglar.map((b) => b.anaNo).sort((a, b) => a - b);
      for (const no of analar) await s.anaKilidi(db, no);
      const adaylar = await s.setAdaylari(db);
      const anaKartlar = await anaSetKartlari(db, analar);
      for (const b of baglar) {
        const yazim = await ortakHedefYazimi(db, icerik, b.anaNo, adaylar, anaKartlar.get(b.anaNo) ?? null, g.genisOnay);
        // Bağlı set yalnız buradan yazılır; satır ana kilidin altında okunduğu için sürümü güncel.
        const guncel = (await s.setGetir(db, b.setId))!;
        if (!(await s.setGuncelle(db, b.setId, yazim, guncel.surum, k.id))) throw eskiSurum();
        await s.setNitelikleriYaz(db, b.anaNo, b.setId, nitelikler);
        await s.setKosuluYaz(db, b.setId, kosul);
      }
    }
    return { id, bagli: (await s.ortakBaglari(db, id)).map(bagCevabi) };
  });
}

// Ortak kart kalkınca bağlı setler silinmez: her biri o anki haliyle malzemenin kendi kartı kalır (Ayır ile aynı).
export async function ortakKartKaldir(db: Db, k: Kullanici, id: number, surum: number): Promise<{ tamam: true }> {
  await s.ortakKartKilidi(db, id);
  const o = await s.ortakKart(db, id);
  if (!o) throw bulunamadi('Ortak kart bulunamadı.');
  if (o.surum !== surum) throw eskiSurum();
  // Kilitler kaydet ve bağla ile aynı sırada (ana_no) alınır; ters sıra eşzamanlı işlemde kilitlenmeye düşer.
  const baglar = [...await s.ortakBaglari(db, id)].sort((a, b) => a.anaNo - b.anaNo);
  for (const b of baglar) await s.anaKilidi(db, b.anaNo);
  for (const b of baglar) {
    if (!(await s.setAyir(db, b.setId, (await s.setGetir(db, b.setId))!.surum, k.id))) throw eskiSurum();
  }
  if (!(await s.ortakKartSil(db, id, surum))) throw eskiSurum();
  return { tamam: true };
}

// Elle bağlama: seçilen her malzemede ortak karta bağlı yeni alternatif kartı açılır (yeni malzeme kendiliğinden bağlanmaz).
export async function ortakKartBagla(db: Db, k: Kullanici, id: number, g: OrtakKartBaglaGovdesi): Promise<OrtakKartBaglaCevabi> {
  await s.ortakKartKilidi(db, id);
  const o = await s.ortakKart(db, id);
  if (!o) throw bulunamadi('Ortak kart bulunamadı.');
  if (o.surum !== g.surum) throw eskiSurum();
  return { baglar: await ortakBaglari(db, k, id, o, g.hedefler, g.genisOnay) };
}

async function ortakBaglari(
  db: Db, k: Kullanici, id: number, o: NonNullable<Awaited<ReturnType<typeof s.ortakKart>>>, gelen: readonly { no: number; surum: number }[], genisOnay: boolean,
): Promise<OrtakKartBaglaCevabi['baglar']> {
  const okunan = new Map(gelen.map((h) => [h.no, h.surum]));
  const hedefler = [...okunan.keys()].sort((a, b) => a - b);
  for (const no of hedefler) await s.anaKilidi(db, no);
  for (const no of hedefler) {
    const surum = await s.kartSurumu(db, no);
    if (surum === null) throw bulunamadi(`#${String(no)} bulunamadı.`);
    if (surum !== okunan.get(no)) throw eskiSurum();
  }
  const adaylar = await s.setAdaylari(db);
  // Yalnız aktif hammadde bağlanır (ekran da yalnız onları listeler); bağlıyken pasifleşen kart kaydette yine güncellenir.
  const aktif = new Set(adaylar.map((a) => a.no));
  const pasif = hedefler.find((no) => !aktif.has(no));
  if (pasif !== undefined) throw dogrulama(`#${String(pasif)} aktif hammadde kartı değil; bağlanmaz.`, 'hedefler');
  const anaKartlar = await anaSetKartlari(db, hedefler);
  const yeni: number[] = [];
  await kisitKorumali(ORTAK_KISITLARI, async () => {
    for (const no of hedefler) {
      const yazim = await ortakHedefYazimi(db, o, no, adaylar, anaKartlar.get(no) ?? null, genisOnay);
      const setId = await s.setEkle(db, yazim, await s.sonrakiSira(db, no), k.id, id);
      await s.setNitelikleriYaz(db, no, setId, o.nitelikler);
      await s.setKosuluYaz(db, setId, setKosulunaCevir(o.kosul));
      yeni.push(setId);
    }
  });
  return (await s.ortakBaglari(db, id)).filter((b) => yeni.includes(b.setId)).map(bagCevabi);
}

export async function setAyir(db: Db, k: Kullanici, id: number, surum: number): Promise<{ tamam: true }> {
  const var_ = await s.setGetir(db, id);
  if (!var_) throw bulunamadi('Alternatif kartı bulunamadı.');
  await s.anaKilidi(db, var_.anaNo);
  if (var_.ortakKartId === null) throw dogrulama('Bu alternatif kartı ortak karta bağlı değil.', 'id');
  if (!(await s.setAyir(db, id, surum, k.id))) throw eskiSurum();
  return { tamam: true };
}
