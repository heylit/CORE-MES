import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi, IkiliCevap } from '#cekirdek/uc.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kurallariUygula } from '#paylasilan/sozlesme/formlar-kural.ts';
import { baglamSemasi, ogeCevabiSemasi, sablonIcerigiSemasi } from '#paylasilan/sozlesme/formlar.ts';
import type {
  FormAraCevabi, FormAyariCevabi, FormAyariVerisi, SablonAlCevabi, SablonAlVerisi, TasarimRolleriCevabi, OrtakDosyaCevabi, KategoriEkleVerisi, KategoriKaydetVerisi, KategorilerCevabi, NumaraCevabi,
  FormEki, FormEkiVerisi, FormEkleriCevabi, KayitBaglami, KayitCevabi, KayitGeriGonderVerisi, KayitListesiCevabi, SecimAraCevabi, KayitYazVerisi, OgeCevabi, SablonIcerigi, SablonBilgisi, SablonKaydetVerisi, SablonListesiCevabi, SablonTasarimCevabi, SablonYayinlaVerisi, YayinlanmisSablonCevabi, SablonEkleVerisi, TemelSablonlarCevabi,
} from '#paylasilan/sozlesme/formlar.ts';
import { basDeseni, icindeDeseni, aramaSade, type KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { FORM_EKI_AZAMI_BAYT, FORM_EKI_TURLERI, kisiselBolumMu, type BagliKaynak } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { numaraAl } from '../ayarlar/disari.ts';
import { dosyaTutamagi } from '../dosya/disari.ts';
import { formBolumuAdiniEsitle, formBolumuneDosyaEkle } from '../ortak-dosyalar/disari.ts';
import { kayitAramaKaynaklari as istasyonKaynaklari } from '../istasyonlar/disari.ts';
import { kayitAramaKaynaklari as olcuAletiKaynaklari } from '../kalibrasyon/disari.ts';
import { kayitAramaKaynaklari as kisiKaynaklari } from '../kisiler/disari.ts';
import { kayitAramaKaynaklari as firmaKaynaklari } from '../musteri-tedarikci/disari.ts';
import { kisiAdlari, kisininRolleri, rollerVeBayraklari } from '../kisiler/disari.ts';
import {
  KATEGORI_YOK, KAYIT_YOK, KISISEL_ONAYLAYAN, bolumNotu, bosHucreSayisi, okuyanGenisler, SABLON_YOK, numaraBasi, ortakDosyaAdi, siradakiNumara, baglamCevaplari, cevapHatalari, dolduranRolReddi, kayitOkur, onayReddi, sablonKayitlariniOkur, secimKaynagi, secimSatiri, doldurmaReddi, ekReddi, sablonHatalari, satirSonuclari, yazmaReddi,
} from './kurallar.ts';
import type { FormOkuru, SablonGorunurlugu } from './kurallar.ts';
import { belgedeOlmasin, belgeNumaralariBasiyla, numaraKilidiAl } from './numara-ortakligi.ts';
import { onayBekliyorBildir, onaySonucuBildir } from './onay-bildirimi.ts';
import * as sorgular from './sorgular.ts';
import { TEMEL_SABLONLAR, temelSablon } from './temel-sablonlar.ts';

const KISITLAR = {
  formlar_sablon_kod_tek: { ileti: 'Bu doküman no başka bir şablonda kullanılıyor.', alan: 'bilgi.kod' },
  formlar_sablon_surumu_rev_tek: { ileti: 'Bu revizyon no bu şablonda zaten yayınlanmış.', alan: 'revNo' },
};
const KATEGORI_KISITLARI = {
  formlar_kategori_kod_tek: { ileti: 'Bu bölüm kodu başka bir bölümde kullanılıyor.', alan: 'kod' },
  formlar_kategori_ad_tek: { ileti: 'Bu bölüm adı zaten var.', alan: 'ad' },
};

// Saklanan içerik uygulamanın yazdığıdır; okurken yine sözleşmeden geçer ki bozuk satır sessizce ekrana gitmesin.
const icerikOku = (ham: unknown) => sablonIcerigiSemasi.parse(ham);

const kisiselMi = (s: Pick<sorgular.SablonSatiri, 'kisisel' | 'kategori_kod'>): boolean => s.kisisel || kisiselBolumMu(s.kategori_kod ?? '');

// Kategori yazısı seçilen bölümün adıdır; bölüm yoksa doğrulama hatası.
async function bilgiSatiri(db: Db, b: SablonBilgisi, kisisel: boolean): Promise<sorgular.SablonBilgiSatiri> {
  const k = await sorgular.kategori(db, b.kategoriId);
  if (k === null) throw dogrulama(KATEGORI_YOK, 'bilgi.kategoriId');
  return { kod: b.kod, ad: b.ad, kategori: k.ad, kategoriId: k.id, yon: b.yon, dolduranRoller: b.dolduranRoller, onaylayanRoller: b.onaylayanRoller,
    gorenRoller: b.gorenRoller, herkesGorur: b.herkesGorur, kisisel: kisisel || kisiselBolumMu(k.kod) };
}

// `dolduran` verilirse yalnız yayındaki formlar döner ve kişinin hangisini doldurabildiği yazılır; verilmezse tasarım listesidir.
export async function sablonListesi(db: Db, dolduran: Kullanici | null): Promise<SablonListesiCevabi> {
  const yalnizYayinda = dolduran !== null;
  const satirlar = await sorgular.sablonlar(db, yalnizYayinda);
  const roller = dolduran === null ? [] : await kisininRolleri(db, dolduran.id);
  const doldurur = (s: { dolduran_roller: number[] }) => dolduran !== null && islemVarMi(dolduran, 'formlar.doldur')
    && dolduranRolReddi(roller.map((r) => r.id), s.dolduran_roller, roller.some((r) => r.yonetici)) === null;
  return {
    sablonlar: satirlar.map((s) => ({
      id: s.id, kod: s.kod, ad: s.ad, kategori: s.kategori, kategoriId: s.kategori_id, durum: s.durum, yon: s.yon, revNo: s.rev_no, revTarihi: s.rev_tarihi,
      guncelleme: s.guncelleme, surum: s.surum,
      ...(yalnizYayinda && { doldurulur: doldurur(s) }),
      ...(!yalnizYayinda && { tasarim: {
        kisisel: kisiselMi(s), onaylayanVar: s.onaylayan_roller.length > 0, bosHucre: s.bos_hucre, asilRevNo: s.asil_rev_no, asilRevTarihi: s.asil_rev_tarihi,
      } }),
    })),
  };
}

export async function formAra(db: Db, k: Kullanici, q: string): Promise<FormAraCevabi> {
  return { eslesenler: await sorgular.icerikteAra(db, icindeDeseni(q), !islemVarMi(k, 'formlar.sablon-yaz')) };
}

export async function tasarimRolleri(db: Db): Promise<TasarimRolleriCevabi> {
  return { roller: (await rollerVeBayraklari(db)).filter((r) => !r.yonetici).map((r) => ({ id: r.id, ad: r.ad })) };
}

export async function sablonTasarimi(db: Db, id: number): Promise<SablonTasarimCevabi> {
  const s = await sorgular.sablon(db, id);
  if (s === null) throw bulunamadi(SABLON_YOK);
  const revler = await sorgular.revizyonlar(db, id);
  const adlar = await kisiAdlari(db, revler.map((r) => r.yayinlayan_id));
  return {
    id: s.id,
    // Göç (4102) bütün şablonları bir bölüme bağlar; bağsız satır kalmaz.
    bilgi: {
      kod: s.kod, ad: s.ad, kategoriId: s.kategori_id ?? 0, yon: s.yon, dolduranRoller: s.dolduran_roller, onaylayanRoller: s.onaylayan_roller,
      herkesGorur: s.herkes_gorur, gorenRoller: s.goren_roller, kisisel: kisiselMi(s),
    },
    durum: s.durum,
    icerik: icerikOku(s.taslak),
    revizyonlar: revler.map((r) => ({ id: r.id, revNo: r.rev_no, revTarihi: r.rev_tarihi, yayinlayan: adlar.get(r.yayinlayan_id) ?? null, zaman: r.zaman, ozet: r.ozet })),
    asil: s.asil_no === null ? null : { asilRevNo: s.asil_rev_no, asilRevTarihi: s.asil_rev_tarihi },
    kaynak: await sablonKaynagi(db, s),
    surum: s.surum,
  };
}

// 4102: doküman no boşsa bölümün sıradaki numarası verilir; yeni şablon taslak açılır.
export async function sablonEkle(db: Db, k: Kullanici, g: SablonEkleVerisi): Promise<SablonTasarimCevabi> {
  await numaraKilidiAl(db);
  const bas = await baslangic(g.kaynak);
  const kod = g.bilgi.kod === '' ? await yeniNumara(db, g.bilgi.kategoriId) : g.bilgi.kod;
  await belgedeOlmasin(db, kod, 'bilgi.kod');
  // Sayfa yönü kaynaktan gelir (takip çizelgesi yatay); boş başlangıçta formdaki seçim geçerlidir.
  const satir = await bilgiSatiri(db, { ...g.bilgi, kod, yon: bas.yon ?? g.bilgi.yon }, g.bilgi.kisisel === true || bas.kisisel);
  const id = await kisitKorumali(KISITLAR, () => sorgular.sablonEkle(db, satir, bas, k.id));
  return sablonTasarimi(db, id);

  // 4102-4: türetme kaynağın son yayınlanmış revizyonunu kopyalar; taslak hâli yayınlanmadığı için alınmaz.
  async function baslangic(kaynak: SablonEkleVerisi['kaynak']): Promise<sorgular.SablonBaslangici & { yon: 'dikey' | 'yatay' | null; kisisel: boolean }> {
    if (kaynak === null) return { taslak: { ogeler: [] }, temel: null, turedigiSurumId: null, yon: null, bosHucre: 0, kisisel: false };
    if (kaynak.tur === 'temel') {
      const t = temelSablon(kaynak.anahtar);
      if (t === null) throw dogrulama('Böyle bir temel şablon yok.', 'kaynak.anahtar');
      return { taslak: t.icerik, temel: t.anahtar, turedigiSurumId: null, yon: t.yon, bosHucre: bosHucreSayisi(t.icerik), kisisel: false };
    }
    const v = await sorgular.sonYayin(db, kaynak.sablonId);
    if (v === null) throw dogrulama('Kaynak şablonun yayınlanmış revizyonu yok; önce yayınlayın.', 'kaynak.sablonId');
    const icerik = icerikOku(v.icerik);
    const asil = await sorgular.sablon(db, kaynak.sablonId);
    return { taslak: icerik, temel: null, turedigiSurumId: v.surum_id, yon: v.yon, bosHucre: bosHucreSayisi(icerik), kisisel: asil !== null && kisiselMi(asil) };
  }
}

// Hazır form paketinden bir form taslak açılır. Numarası duran forma dokunulmaz; bölüm yoksa açılır, varsa adı ve kodu değişmez.
export async function sablonAl(db: Db, k: Kullanici, g: SablonAlVerisi): Promise<SablonAlCevabi> {
  const vardi = (s: { id: number; kod: string }): SablonAlCevabi =>
    ({ durum: 'vardi', id: s.id, not: s.kod === g.kod ? 'Bu numara kütüphanede var.' : `Daha önce alındı, numarası ${s.kod} oldu.` });
  await numaraKilidiAl(db);
  const once = await sorgular.numaraninFormu(db, g.kod);
  if (once !== null) return vardi(once);
  await belgedeOlmasin(db, g.kod, 'kod');
  const hatalar = sablonHatalari(g.icerik);
  if (hatalar.length > 0) throw dogrulama(hatalar.join(' '), 'icerik');
  const bolum = await sorgular.kategoriBulYaDaAc(db, g.bolumKodu, g.bolumAdi, k.id);
  const id = await sorgular.sablonAl(db, {
    kod: g.kod, ad: g.ad, kategori: bolum.ad, kategoriId: bolum.id, yon: g.yon, dolduranRoller: [], onaylayanRoller: [], gorenRoller: [], herkesGorur: false,
    kisisel: kisiselBolumMu(g.bolumKodu) || kisiselBolumMu(bolum.kod),
  }, { taslak: g.icerik, temel: null, turedigiSurumId: null, bosHucre: bosHucreSayisi(g.icerik) }, { no: g.kod, revNo: g.revNo, revTarihi: g.revTarihi }, k.id);
  if (id !== null) return { durum: 'alindi', id, not: bolumNotu({ kod: g.bolumKodu, ad: g.bolumAdi }, bolum) };
  // Araya aynı numarayı alan başkası girdi.
  const simdi = await sorgular.numaraninFormu(db, g.kod);
  if (simdi === null) throw gecersiz('Form alınamadı; yeniden deneyin.');
  return vardi(simdi);
}

const kullanilanNumaralar = async (db: Db, bas: string): Promise<string[]> => [...await sorgular.numaraBasiylaKodlar(db, bas), ...await belgeNumaralariBasiyla(db, bas)];

async function yeniNumara(db: Db, kategoriId: number): Promise<string> {
  const kat = await sorgular.kategoriKilitle(db, kategoriId);
  if (kat === null) throw dogrulama(KATEGORI_YOK, 'bilgi.kategoriId');
  const onek = (await sorgular.ayar(db))?.numara_oneki ?? null;
  return siradakiNumara(onek, kat.kod, await kullanilanNumaralar(db, numaraBasi(onek, kat.kod)));
}

export async function siradakiNo(db: Db, kategoriId: number): Promise<NumaraCevabi> {
  const kat = await sorgular.kategori(db, kategoriId);
  if (kat === null) throw bulunamadi(KATEGORI_YOK);
  const onek = (await sorgular.ayar(db))?.numara_oneki ?? null;
  return { numara: siradakiNumara(onek, kat.kod, await kullanilanNumaralar(db, numaraBasi(onek, kat.kod))) };
}

// ---- 4102: bölümler ve ayar ----
export async function kategoriListesi(db: Db, k: Kullanici): Promise<KategorilerCevabi> {
  const satirlar = await sorgular.kategoriler(db, !islemVarMi(k, 'formlar.sablon-yaz') && !islemVarMi(k, 'formlar.ayar-yaz'));
  return { kategoriler: satirlar.map((r) => ({ id: r.id, kod: r.kod, ad: r.ad, sablonSayisi: r.sablon_sayisi, surum: r.surum })) };
}

export async function kategoriEkle(db: Db, k: Kullanici, g: KategoriEkleVerisi): Promise<KategorilerCevabi> {
  await kisitKorumali(KATEGORI_KISITLARI, () => sorgular.kategoriEkle(db, g.kod, g.ad, k.id));
  return kategoriListesi(db, k);
}

// Kod değişince var olan numaralar değişmez (4102 madde 3 a); yalnız bundan sonra açılan formlar yeni kodla numaralanır.
export async function kategoriKaydet(db: Db, k: Kullanici, id: number, g: KategoriKaydetVerisi): Promise<KategorilerCevabi> {
  await kisitKorumali(KATEGORI_KISITLARI, () => surumluGuncelle({
    guncelle: () => sorgular.kategoriGuncelle(db, id, g.kod, g.ad, g.surum, k.id),
    varMi: () => sorgular.kategoriVarMi(db, id),
    bulunamadiIletisi: KATEGORI_YOK,
  }));
  await sorgular.kategoriAdiniYay(db, id, g.ad, k.id);
  // Ortak Dosyalar'daki bölüm klasörü adı da izler; ad çakışması bölüm kaydını durdurmaz.
  await formBolumuAdiniEsitle(db, { bolumId: id, ad: g.ad });
  return kategoriListesi(db, k);
}

export async function formAyari(db: Db): Promise<FormAyariCevabi> {
  const a = await sorgular.ayar(db);
  return { numaraOneki: a?.numara_oneki ?? null, surum: a?.surum ?? 1 };
}

export async function formAyariKaydet(db: Db, k: Kullanici, g: FormAyariVerisi): Promise<FormAyariCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.ayarYaz(db, g.numaraOneki, g.surum, k.id),
    varMi: async () => (await sorgular.ayar(db)) !== null,
    bulunamadiIletisi: 'Form ayarı bulunamadı.',
  });
  return formAyari(db);
}

// Taslak her zaman kaydedilir; yayındaki şablonun taslağı değişse de doldurulan form son yayınlanan revizyonla açılır.
export async function sablonKaydet(db: Db, k: Kullanici, id: number, g: SablonKaydetVerisi): Promise<SablonTasarimCevabi> {
  await numaraKilidiAl(db);
  const once = await sorgular.sablonKilitle(db, id);
  if (once === null) throw bulunamadi(SABLON_YOK);
  if (g.bilgi.kod !== once.kod) await belgedeOlmasin(db, g.bilgi.kod, 'bilgi.kod');
  const satir = await bilgiSatiri(db, g.bilgi, g.bilgi.kisisel ?? kisiselMi(once));
  await okuyanKapisi(db, k, once, satir);
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.sablonGuncelle(db, id, satir, g.icerik, bosHucreSayisi(g.icerik), g.surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  }));
  return sablonTasarimi(db, id);
}

// Seçim yayımlamayı beklemeden eski kayıtlara da işler: bir kez yayımlanmış formu (arşivdeki dahil) okuyanlara yalnız yönetici
// birini katar, kişisel bilgi işaretini yalnız o kaldırır. Daraltmak ve ilk yayımdan önce seçmek form hazırlayana açıktır.
async function okuyanKapisi(db: Db, k: Kullanici, once: sorgular.SablonSatiri, yeni: sorgular.SablonBilgiSatiri): Promise<void> {
  const yonetir = islemVarMi(k, 'formlar.ayar-yaz');
  if (kisiselMi(once) && !yeni.kisisel && !yonetir) throw yetkiYok('Kişisel bilgi işaretini yalnız yönetici kaldırır.');
  if (once.rev_no === null) return;
  if (!yonetir && okuyanGenisler(gorunurluk(once), yeni)) {
    throw yetkiYok('Yayımlanmış formu daha çok kişinin okumasını yalnız yönetici açar ("Kim onaylar", "Kim görür"); seçim eski kayıtları da açar.');
  }
  if (yeni.kisisel && yeni.onaylayanRoller.length === 0) throw dogrulama(KISISEL_ONAYLAYAN, 'bilgi.onaylayanRoller');
}

// Yayınlamak taslağı değişmez bir revizyon satırına kopyalar ve şablonu doldurmaya açar.
export async function sablonYayinla(db: Db, k: Kullanici, id: number, g: SablonYayinlaVerisi): Promise<SablonTasarimCevabi> {
  const s = await sorgular.sablonKilitle(db, id);
  if (s === null) throw bulunamadi(SABLON_YOK);
  if (kisiselMi(s) && s.onaylayan_roller.length === 0) throw dogrulama(KISISEL_ONAYLAYAN, 'bilgi.onaylayanRoller');
  const icerik = icerikOku(s.taslak);
  if (icerik.ogeler.length === 0) throw dogrulama('Boş şablon yayınlanamaz; en az bir öğe ekleyin.', 'icerik');
  const hatalar = sablonHatalari(icerik);
  if (hatalar.length > 0) throw dogrulama(hatalar.join(' '), 'icerik');
  await surumluGuncelle({
    guncelle: () => sorgular.sablonDurumuYaz(db, id, 'yayinda', g.surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  });
  await kisitKorumali(KISITLAR, () => sorgular.surumEkle(db, { sablonId: id, revNo: g.revNo, revTarihi: g.revTarihi, ozet: g.ozet, kod: s.kod, ad: s.ad, yon: s.yon, icerik }, k.id));
  return sablonTasarimi(db, id);
}

// Arşivlenen şablon doldurulmaz; eski kayıtlar kendi revizyonlarıyla okunmaya devam eder.
export async function sablonArsivle(db: Db, k: Kullanici, id: number, surum: number): Promise<SablonTasarimCevabi> {
  await surumluGuncelle({
    guncelle: () => sorgular.sablonDurumuYaz(db, id, 'arsiv', surum, k.id),
    varMi: () => sorgular.sablonVarMi(db, id),
    bulunamadiIletisi: SABLON_YOK,
  });
  return sablonTasarimi(db, id);
}

export async function yayinlanmisSablon(db: Db, id: number): Promise<YayinlanmisSablonCevabi> {
  const v = await sorgular.sonYayin(db, id);
  if (v === null) throw bulunamadi(SABLON_YOK);
  if (v.durum !== 'yayinda') throw gecersiz('Bu şablon yayında değil.');
  return {
    sablonId: v.sablon_id, surumId: v.surum_id, kod: v.kod, ad: v.ad, kategori: v.kategori, yon: v.yon, revNo: v.rev_no, revTarihi: v.rev_tarihi,
    icerik: icerikOku(v.icerik),
  };
}

// 4102-5: yalnız son yayınlanmış revizyon gönderilir (eskisi en yeni sürüm olup yanıltmasın). Dosya adı form numarası ve adıdır;
// her yeni revizyon aynı dosyanın yeni sürümü olur. Klasör düzeyi Ortak Dosyalar'da aranmaz: yetki bu ucun formlar.ayar-yaz'ıdır.
export async function ortakDosyayaEkle(
  db: Db, k: Kullanici, sablonId: number, revId: number, ozet: string, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<OrtakDosyaCevabi> {
  const s = await sorgular.sablon(db, sablonId);
  if (s === null) throw bulunamadi(SABLON_YOK);
  const son = await sorgular.sonYayin(db, sablonId);
  if (son === null || son.surum_id !== revId) throw gecersiz('Yalnız son yayınlanan revizyon Ortak Dosyalar\'a eklenir.');
  if (s.kategori_id === null) throw gecersiz('Formun bölümü yok; önce bölüm seçin.');
  const dosyaAdi = ortakDosyaAdi(son.kod, son.ad);
  const r = await formBolumuneDosyaEkle(db, k, { bolumId: s.kategori_id, ad: s.kategori }, { ad: dosyaAdi, ozet }, denetimEki);
  return { klasorId: r.klasorId, dosyaAdi, surumSirasi: r.surumSirasi };
}

// Tasarlayıcı yayınlanmış her revizyonu (arşivdeki şablonunki de) kendi değişmez içeriğiyle açar.
export async function revizyonKagidi(db: Db, sablonId: number, revId: number): Promise<YayinlanmisSablonCevabi> {
  const v = await sorgular.yayinSurumu(db, revId);
  if (v === null || v.sablon_id !== sablonId) throw bulunamadi('Revizyon bulunamadı.');
  return {
    sablonId: v.sablon_id, surumId: v.surum_id, kod: v.kod, ad: v.ad, kategori: v.kategori, yon: v.yon, revNo: v.rev_no, revTarihi: v.rev_tarihi,
    icerik: icerikOku(v.icerik),
  };
}

async function sablonKaynagi(db: Db, s: sorgular.SablonSatiri): Promise<SablonTasarimCevabi['kaynak']> {
  if (s.temel !== null) return { tur: 'temel', anahtar: s.temel, ad: temelSablon(s.temel)?.ad ?? s.temel };
  if (s.turedigi_surum_id === null) return null;
  const v = await sorgular.yayinSurumu(db, s.turedigi_surum_id);
  return v === null ? null : { tur: 'sablon', sablonId: v.sablon_id, kod: v.kod, ad: v.ad, revNo: v.rev_no };
}

export const temelSablonlar = (): TemelSablonlarCevabi => ({ sablonlar: [...TEMEL_SABLONLAR] });

// ---- Kayıt ----
const cevaplarOku = (ham: unknown): Record<string, OgeCevabi> => {
  const sonuc: Record<string, OgeCevabi> = {};
  for (const [anahtar, deger] of Object.entries((ham ?? {}) as Record<string, unknown>)) sonuc[anahtar] = ogeCevabiSemasi.parse(deger);
  return sonuc;
};

function olcumSonuclari(icerik: SablonIcerigi, cevaplar: Record<string, OgeCevabi>): KayitCevabi['olcumSonuclari'] {
  const sonuc: KayitCevabi['olcumSonuclari'] = {};
  for (const oge of icerik.ogeler) {
    const c = cevaplar[oge.anahtar];
    if (oge.tur !== 'tablo' || c === undefined || !('satirlar' in c)) continue;
    sonuc[oge.anahtar] = satirSonuclari(oge.sutunlar.map((x) => x.tur), c.satirlar);
  }
  return sonuc;
}

// Tür sözleşmeden geçer; tanınmayan tür (kaldırılmış arama türü) bağsız sayılır, kayıt yine açılır.
function baglamOku(r: { baglam_tur: string | null; baglam_id: number | null; baglam_kimlik: string | null; baglam_ad: string | null }): KayitBaglami | null {
  if (r.baglam_tur === null) return null;
  const b = baglamSemasi.safeParse({ tur: r.baglam_tur, id: r.baglam_id, kimlik: r.baglam_kimlik, ad: r.baglam_ad });
  return b.success ? b.data : null;
}

// Kişinin rolleri ve şablonun güncel rol listeleri: ekranın düğmeleri ve sunucunun yazma kapıları aynı kuralı okur.
async function rolDurumu(db: Db, k: Kullanici, sablonId: number) {
  const roller = await kisininRolleri(db, k.id);
  const liste = await sorgular.sablonRolleri(db, sablonId);
  if (liste === null) throw bulunamadi(SABLON_YOK);
  return { roller: roller.map((r) => r.id), yonetici: roller.some((r) => r.yonetici), dolduran: liste.dolduran_roller, onaylayan: liste.onaylayan_roller };
}
type RolDurumu = Awaited<ReturnType<typeof rolDurumu>>;
const dolduranRed = (r: RolDurumu) => dolduranRolReddi(r.roller, r.dolduran, r.yonetici);

// 4893: okuma kapısı. Okunamayan kayıt yokmuş gibi cevaplanır: durumu ve varlığı da görünmesin; yazma ve onay uçları da buradan geçer.
async function formOkuru(db: Db, k: Kullanici): Promise<FormOkuru> {
  const roller = await kisininRolleri(db, k.id);
  return { kisiId: k.id, roller: roller.map((r) => r.id), yonetici: roller.some((r) => r.yonetici), onaylar: islemVarMi(k, 'formlar.onayla') };
}
const gorunurluk = (s: sorgular.SablonRolSatiri): SablonGorunurlugu =>
  ({ herkesGorur: s.herkes_gorur, gorenRoller: s.goren_roller, onaylayanRoller: s.onaylayan_roller });

async function okunanKayit(db: Db, k: Kullanici, r: sorgular.KayitSatiri | null): Promise<sorgular.KayitSatiri> {
  if (r === null) throw bulunamadi(KAYIT_YOK);
  const v = await sorgular.yayinSurumu(db, r.sablon_surumu_id);
  const s = v === null ? null : await sorgular.sablonRolleri(db, v.sablon_id);
  if (s === null || !kayitOkur(await formOkuru(db, k), gorunurluk(s), r.hazirlayan_id, r.onaylayan_id)) throw bulunamadi(KAYIT_YOK);
  return r;
}

export async function kayitGetir(db: Db, k: Kullanici, id: number): Promise<KayitCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayit(db, id));
  const v = await sorgular.yayinSurumu(db, r.sablon_surumu_id);
  if (v === null) throw bulunamadi(SABLON_YOK);
  const icerik = icerikOku(v.icerik);
  const cevaplar = cevaplarOku(r.cevaplar);
  const geri = r.durum === 'geri-gonderildi' ? await sorgular.sonGeriGonderme(db, r.id) : null;
  const adlar = await kisiAdlari(db, [r.hazirlayan_id, ...(r.onaylayan_id === null ? [] : [r.onaylayan_id]), ...(geri === null ? [] : [geri.kisi_id])]);
  const kisi = (kid: number | null) => (kid === null ? null : { id: kid, ad: adlar.get(kid) ?? '—' });
  const rol = await rolDurumu(db, k, v.sablon_id);
  return {
    id: r.id, no: r.no, durum: r.durum,
    sablon: { sablonId: v.sablon_id, surumId: v.surum_id, kod: v.kod, ad: v.ad, kategori: v.kategori, yon: v.yon, revNo: v.rev_no, revTarihi: v.rev_tarihi, icerik },
    cevaplar, ...(await kayitEkleri(db, r.id, icerik)), olcumSonuclari: olcumSonuclari(icerik, cevaplar),
    hazirlayan: kisi(r.hazirlayan_id), olusturma: r.olusturma, guncelleme: r.guncelleme, onaylayan: kisi(r.onaylayan_id), onayZamani: r.onay_zamani,
    yazabilir: islemVarMi(k, 'formlar.doldur') && yazmaReddi(r.durum, r.hazirlayan_id, k.id) === null && dolduranRed(rol) === null,
    onaylayabilir: islemVarMi(k, 'formlar.onayla') && onayReddi(r.durum, r.hazirlayan_id, k.id, rol.roller, rol.onaylayan, rol.yonetici) === null,
    geriGonderme: geri === null ? null : { neden: geri.neden, kisi: kisi(geri.kisi_id), zaman: geri.zaman },
    baglam: baglamOku(r),
    surum: r.surum,
  };
}

export interface KayitListesiSuzgeci {
  sablonId?: number | undefined; durum?: sorgular.KayitDurumu | undefined; baglamTur?: string | undefined; baglamId?: number | undefined;
  baglamKimlik?: string | undefined;
}
export async function kayitListesi(db: Db, k: Kullanici, s: KayitListesiSuzgeci): Promise<KayitListesiCevabi> {
  const okur = await formOkuru(db, k);
  const sablonIdleri = (await sorgular.butunSablonRolleri(db)).filter((x) => sablonKayitlariniOkur(okur, gorunurluk(x))).map((x) => x.id);
  const satirlar = await sorgular.kayitlar(db, {
    sablonId: s.sablonId ?? null, durum: s.durum ?? null, baglamTur: s.baglamTur ?? null, baglamId: s.baglamId ?? null, baglamKimlik: s.baglamKimlik ?? null, kisiId: k.id, sablonIdleri,
  });
  const gorunen = satirlar.slice(0, sorgular.KAYIT_LISTE_EN_COK);
  const adlar = await kisiAdlari(db, [...new Set(gorunen.map((r) => r.hazirlayan_id))]);
  return {
    kayitlar: gorunen.map((r) => ({
      id: r.id, no: r.no, sablonId: r.sablon_id, kod: r.kod, ad: r.ad, revNo: r.rev_no, durum: r.durum,
      hazirlayan: { id: r.hazirlayan_id, ad: adlar.get(r.hazirlayan_id) ?? '—' }, olusturma: r.olusturma, guncelleme: r.guncelleme,
      baglam: baglamOku(r),
    })),
    dahaVar: satirlar.length > sorgular.KAYIT_LISTE_EN_COK,
  };
}

// Kayıt şablonun son yayınlanan revizyonuyla açılır ve o revizyona bağlı kalır. Uç formlar.doldur ister; şablonun rol listesi ayrıca daraltır.
export async function kayitAc(db: Db, k: Kullanici, sablonId: number, baglam: KayitBaglami | null = null): Promise<KayitCevabi> {
  const izin = await sorgular.doldurmaBilgisi(db, sablonId);
  if (izin === null) throw bulunamadi(SABLON_YOK);
  const roller = await kisininRolleri(db, k.id);
  const red = doldurmaReddi(izin.durum, roller.map((r) => r.id), izin.dolduran_roller, roller.some((r) => r.yonetici));
  if (red !== null) throw izin.durum === 'yayinda' ? yetkiYok(red) : gecersiz(red);
  const v = await sorgular.sonYayin(db, sablonId);
  if (v === null) throw gecersiz('Bu şablon yayında değil.');
  const no = await numaraAl(db, 'formlar.kayit-no', { varMi: (n) => sorgular.kayitNoVarMi(db, n) });
  const bag = baglam === null ? null : { id: null, kimlik: null, ...baglam };
  const id = await sorgular.kayitEkle(db, no, v.surum_id, k.id, bag, baglamCevaplari(icerikOku(v.icerik), baglam));
  await sorgular.olayYaz(db, id, 'olusturdu', k.id);
  return kayitGetir(db, k, id);
}

// Yazma kapısı: hazırlayan, açık durum ve şablonun güncel dolduran rolleri (Risk 4016-2 N1: liste kayıt açıldıktan sonra
// daraltılırsa artık listede olmayan kişi kaydedemez, seçemez, onaya gönderemez).
async function yazmaKapisi(db: Db, k: Kullanici, r: sorgular.KayitSatiri) {
  const red = yazmaReddi(r.durum, r.hazirlayan_id, k.id);
  if (red !== null) throw r.hazirlayan_id === k.id ? gecersiz(red) : yetkiYok(red);
  const v = await sorgular.yayinSurumu(db, r.sablon_surumu_id);
  if (v === null) throw bulunamadi(SABLON_YOK);
  const rolRed = dolduranRed(await rolDurumu(db, k, v.sablon_id));
  if (rolRed !== null) throw yetkiYok(rolRed);
  return v;
}

// Kayda yazılacak cevaplar: gizlenen öğenin cevabı düşer, hesap burada yapılır; ekrandan gelen sonuca güvenilmez.
function yazilacakCevaplar(icerik: SablonIcerigi, gelen: KayitYazVerisi['cevaplar'], tam: boolean, ekSayilari?: ReadonlyMap<string, number>) {
  const { gizli, cevaplar } = kurallariUygula(icerik.ogeler, gelen);
  const hatalar = cevapHatalari(icerik, cevaplar, tam, ekSayilari);
  if (hatalar.length > 0) throw dogrulama(hatalar.map((h) => h.mesaj).join(' '), 'cevaplar', hatalar);
  return { gizli, cevaplar };
}

// Taslak yalnız biçimce denetlenir; zorunluluk ve madde açıklaması onaya gönderirken aranır.
export async function kayitKaydet(db: Db, k: Kullanici, id: number, g: KayitYazVerisi): Promise<KayitCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const v = await yazmaKapisi(db, k, r);
  const { cevaplar } = yazilacakCevaplar(icerikOku(v.icerik), g.cevaplar, false);
  await surumluGuncelle({
    guncelle: () => sorgular.cevaplariYaz(db, id, cevaplar, g.surum),
    varMi: () => sorgular.kayitVarMi(db, id),
    bulunamadiIletisi: KAYIT_YOK,
  });
  await sorgular.olayYaz(db, id, 'kaydetti', k.id);
  return kayitGetir(db, k, id);
}

// Onaya gönderme son cevapları da yazar ve bütün kuralları (zorunlu alan, "uygun değil" açıklaması) arar.
export async function kayitOnayaGonder(db: Db, k: Kullanici, id: number, g: KayitYazVerisi): Promise<KayitCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const v = await yazmaKapisi(db, k, r);
  const icerik = icerikOku(v.icerik);
  const sayilar = await ekSayilari(db, id, icerik);
  const { gizli, cevaplar } = yazilacakCevaplar(icerik, g.cevaplar, true, sayilar);
  await surumluGuncelle({
    guncelle: () => sorgular.onayaGonder(db, id, cevaplar, g.surum),
    varMi: () => sorgular.kayitVarMi(db, id),
    bulunamadiIletisi: KAYIT_YOK,
  });
  // Gizlenen soruya eklenmiş dosya onaylayana da kâğıda da gitmez; geçmişte silindiği yazar.
  for (const [oge, sayi] of sayilar) if (sayi > 0 && gizli.has(oge)) await ekleriSil(db, k, id, oge, null);
  await sorgular.olayYaz(db, id, 'onaya-gonderdi', k.id);
  const roller = await sorgular.sablonRolleri(db, v.sablon_id);
  await onayBekliyorBildir(db, r, v.ad, roller?.onaylayan_roller ?? []);
  return kayitGetir(db, k, id);
}

// ---- Kayıt eki (4886 D2b) ----
// Bağ kaydın ve öğenin adresindedir: dosya yalnız o öğede görünür, başka kaydın ucundan akmaz. Ekleme ve silme kaydı kilitler;
// sayı sınırı ve onaya gönderme aynı anda gelen istekle yarışmaz. Kaydın sürümü değişmez: ekrandaki yazılmamış cevaplar korunur.
const ekTutamagi = dosyaTutamagi('formlar');
const EK_SINIRI = { turler: FORM_EKI_TURLERI, azamiBayt: FORM_EKI_AZAMI_BAYT };
const EK_YOK = 'Dosya bulunamadı.';
const ekKaydi = (kayitId: number, oge: string) => `kayit:${String(kayitId)}:${oge}`;
const ekTuruMu = (t: string): t is FormEki['tur'] => (FORM_EKI_TURLERI as readonly string[]).includes(t);

async function ekSayilari(db: Db, kayitId: number, icerik: SablonIcerigi): Promise<Map<string, number>> {
  const ogeler = icerik.ogeler.filter((o) => o.tur === 'ek').map((o) => o.anahtar);
  const sayilar = await ekTutamagi.bagSayilari(db, ogeler.map((o) => ekKaydi(kayitId, o)));
  return new Map(ogeler.map((o) => [o, sayilar.get(ekKaydi(kayitId, o)) ?? 0]));
}

async function kayitEkleri(db: Db, kayitId: number, icerik: SablonIcerigi): Promise<FormEkleriCevabi> {
  const sayilar = await ekSayilari(db, kayitId, icerik);
  if (sayilar.size === 0) return { ekler: {}, ekGecmisi: [] };
  const bagli = [];
  for (const [oge, sayi] of sayilar) if (sayi > 0) bagli.push({ oge, dosyalar: await ekTutamagi.bagliDosyalar(db, ekKaydi(kayitId, oge)) });
  const olaylar = await sorgular.ekOlaylari(db, kayitId);
  const adlar = await kisiAdlari(db, [...new Set([...bagli.flatMap((b) => b.dosyalar.map((d) => d.ekleyenId)), ...olaylar.map((o) => o.kisi_id)])]);
  const kisi = (id: number) => ({ id, ad: adlar.get(id) ?? '—' });
  return {
    ekler: Object.fromEntries(bagli.map(({ oge, dosyalar }) => [oge, dosyalar.map((d): FormEki => {
      if (!ekTuruMu(d.tur)) throw new Error(`Form ekinde beklenmeyen dosya türü: ${d.tur}`);
      return { ozet: d.ozet, ad: d.ad, boyut: d.boyut, tur: d.tur, ekleyen: kisi(d.ekleyenId), zaman: d.zaman };
    })])),
    ekGecmisi: olaylar.map((o) => ({ olay: o.olay, oge: o.ek_oge, ad: o.ek_ad, kisi: kisi(o.kisi_id), zaman: o.zaman })),
  };
}

// Yinelenen istek (cevabı kaybolan ekleme) aynı dosyayı ikinci kez saymaz ve geçmişe ikinci satır yazmaz.
export async function kayitEkiEkle(db: Db, k: Kullanici, id: number, g: FormEkiVerisi): Promise<FormEkleriCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const icerik = icerikOku((await yazmaKapisi(db, k, r)).icerik);
  const adres = ekKaydi(id, g.oge);
  if ((await ekTutamagi.bagliOlanlar(db, adres, [g.ozet])).length === 0) {
    const red = ekReddi(icerik, g.oge, (await ekSayilari(db, id, icerik)).get(g.oge) ?? 0);
    if (red !== null) throw dogrulama(red, 'oge');
    await ekTutamagi.dosyaBagla(db, k, { ozet: g.ozet, kayit: adres, ad: g.ad, belgeTuru: null }, EK_SINIRI);
    await sorgular.ekOlayiYaz(db, id, 'ek-ekledi', k.id, g.oge, g.ad);
  }
  return kayitEkleri(db, id, icerik);
}

async function ekleriSil(db: Db, k: Kullanici, id: number, oge: string, ozet: string | null): Promise<void> {
  for (const d of await ekTutamagi.bagKaldir(db, ekKaydi(id, oge), ozet)) await sorgular.ekOlayiYaz(db, id, 'ek-sildi', k.id, oge, d.ad);
}

export async function kayitEkiKaldir(db: Db, k: Kullanici, id: number, oge: string, ozet: string): Promise<FormEkleriCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const icerik = icerikOku((await yazmaKapisi(db, k, r)).icerik);
  await ekleriSil(db, k, id, oge, ozet);
  return kayitEkleri(db, id, icerik);
}

// Eki kaydı okuyabilen açar (4893); okuyamayan "bulunamadı" alır.
export async function kayitEkiDosyasi(db: Db, k: Kullanici, id: number, oge: string, ozet: string): Promise<IkiliCevap> {
  await okunanKayit(db, k, await sorgular.kayit(db, id));
  const dosya = await ekTutamagi.dosyaAkisi(db, ekKaydi(id, oge), ozet);
  if (dosya === null) throw bulunamadi(EK_YOK);
  return dosya;
}

// Onaylayan kapısı: onay bekleyen form, kendi hazırladığı değil, şablonun güncel onaylayan rolleri.
async function onayKapisi(db: Db, k: Kullanici, r: sorgular.KayitSatiri): Promise<sorgular.YayinSatiri> {
  const v = await sorgular.yayinSurumu(db, r.sablon_surumu_id);
  if (v === null) throw bulunamadi(SABLON_YOK);
  const rol = await rolDurumu(db, k, v.sablon_id);
  const red = onayReddi(r.durum, r.hazirlayan_id, k.id, rol.roller, rol.onaylayan, rol.yonetici);
  if (red !== null) throw r.durum === 'onay-bekliyor' ? yetkiYok(red) : gecersiz(red);
  return v;
}

// Onaylanan kayıt kilitlenir (veritabanı tetikleyicisi de reddeder); düzeltme yeni kayıttır.
export async function kayitOnayla(db: Db, k: Kullanici, id: number, surum: number): Promise<KayitCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const v = await onayKapisi(db, k, r);
  await surumluGuncelle({
    guncelle: () => sorgular.onayla(db, id, k.id, surum),
    varMi: () => sorgular.kayitVarMi(db, id),
    bulunamadiIletisi: KAYIT_YOK,
  });
  await sorgular.olayYaz(db, id, 'onayladi', k.id);
  await onaySonucuBildir(db, r, v.ad, 'onaylandi', k.id);
  return kayitGetir(db, k, id);
}

// Geri gönderilen form hazırlayana döner; neden olay defterine yazılır ve formda görünür.
export async function kayitGeriGonder(db: Db, k: Kullanici, id: number, g: KayitGeriGonderVerisi): Promise<KayitCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayitKilitle(db, id));
  const v = await onayKapisi(db, k, r);
  await surumluGuncelle({
    guncelle: () => sorgular.geriGonder(db, id, g.surum),
    varMi: () => sorgular.kayitVarMi(db, id),
    bulunamadiIletisi: KAYIT_YOK,
  });
  await sorgular.olayYaz(db, id, 'geri-gonderdi', k.id, g.neden);
  await onaySonucuBildir(db, r, v.ad, 'geri-gonderildi', k.id);
  return kayitGetir(db, k, id);
}

// 4016-3 b (Soru Merkezi kartı, 01.12): seçim kişinin o kaynağı okuma yetkisini değil bu kapıyı ister: kendi açık taslağı ve
// şablonda o kaynağın alanı. Kaynağa okuma işlemi yalnız bu arama için verilir; kaynak kod, ad ve kısa açıklama döndürür.
// Malzeme ve iş emri formlar'ın altında değildir (katman); onlar sahiplerinin seçim ucundan seçilir.
const ALT_KAYNAKLAR: Partial<Record<BagliKaynak, KayitAramaKaynagi<Db> | undefined>> = {
  kisi: kisiKaynaklari.find((k) => k.tur === 'kisi'),
  firma: firmaKaynaklari.find((k) => k.tur === 'firma'),
  istasyon: istasyonKaynaklari.find((k) => k.tur === 'istasyon'),
  'olcu-aleti': olcuAletiKaynaklari.find((k) => k.tur === 'olcuAleti'),
};
export const SECIM_EN_COK = 20;

export async function secimAra(db: Db, k: Kullanici, kayitId: number, s: { oge: string; q: string }): Promise<SecimAraCevabi> {
  const r = await okunanKayit(db, k, await sorgular.kayit(db, kayitId));
  const v = await yazmaKapisi(db, k, r);
  const kaynakAdi = secimKaynagi(icerikOku(v.icerik), s.oge);
  if (kaynakAdi === null) throw dogrulama('Bu öğe kayıt seçmez.', 'oge');
  const kaynak = ALT_KAYNAKLAR[kaynakAdi];
  if (kaynak === undefined) throw gecersiz('Bu kaynak sahibinin seçim ucundan seçilir.');
  const satirlar = await kaynak.ara(db, {
    q: s.q, sade: aramaSade(s.q), icindeDeseni: icindeDeseni(s.q), basDeseni: basDeseni(s.q), sinir: SECIM_EN_COK,
    kullanici: { id: k.id, islemler: kaynak.yetki },
  });
  return { sonuclar: satirlar.flatMap((x) => secimSatiri(kaynakAdi, x) ?? []) };
}
