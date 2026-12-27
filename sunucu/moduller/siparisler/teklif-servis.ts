import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { korumaliSil } from '#cekirdek/kullanim-yerleri.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { TEKLIF_GEREKCESI_GEREKIR, gerekceNotu, teklifUyarilari } from '#paylasilan/teklif-uyarisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { PARA_BIRIMI_LISTEDE_YOK, paraBirimiSemasi } from '#paylasilan/sozlesme/siparisler.ts';
import type {
  SiparisDonusumVerisi, Teklif, TeklifArsivVerisi, TeklifAyrintisi, TeklifDurumu, TeklifDuzenleVerisi, TeklifEkleVerisi, TeklifFormuMetni, TeklifGuncelleVerisi, TeklifListesiSuzgeci,
  TeklifOnaySiniriCevabi, TeklifProjeSecenegi, TeklifProjeVerisi, TeklifSilmeCevabi, TeklifSiparisUygulaVerisi, TeklifSurumuVerisi,
} from '#paylasilan/sozlesme/siparisler.ts';
import { TEKLIF_KUMELERI, type BirlesikTeklifCevabi, type BirlesikTeklifSuzgeci, type TeklifKumesi, type TeklifListeSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { firmaKoduSecimi, numaraAl, sistemAyariOku } from '../ayarlar/disari.ts';
import { bildirimGonder, bildirimKapat, kalanGun, kararMetni } from '../bildirim/disari.ts';
import { olayAlanlari } from '#paylasilan/sozlesme/bildirim-kural-sabitleri.ts';
import { kdvSecenekleri, kurCiftiGetir, kurEskiHatasi } from '../finans/disari.ts';
import { kayitIzleri, kayitOnaylari, kisiAdlari, kisiAdSirasi } from '../kisiler/disari.ts';
import { logoTaslakKartDurumlari, malzemeOzetleri, malzemeSatinAlmaAyrintilari, malzemeYerlilikOranlari, satisBirimleri } from '../malzemeler/disari.ts';
import { firmaAdlari, firmaAdSirasi, firmaOzeti } from '../musteri-tedarikci/disari.ts';
import {
  ARSIVDE_DEGIL, UYGULA_KALEM_UYUMSUZ, UYGULA_TERMINSIZ, arsivdeReddi, arsivReddi, silmeReddi, silmeYetkisiReddi, BIRIM_LISTEDE_YOK, FIRMA_YOK, NUMARA_UZUN, ONAYLANACAK_SURUM_YOK, ONAYLANACAK_TERMIN_YOK, SURUM_YOK, TEKLIF_YOK, fiyatReddi, firmaReddi,
  formMetniReddi, kartBaglamaReddi, kartsizSatirReddi, malzemeReddi, miktarReddi, onayHedefi, talepDuzenlemeReddi, talepKalemi, dortGozReddi, surumDurumu, kabulSonrasiMi, kabulSonrasiPlanReddi, yenidenKabulReddi, kabulKalemReddi, kalemKumesiDegisir, siparisUygulaReddi, teklifGecisReddi, teklifHedefi, kabulGeriAlmaReddi, kabulGeriAlmaHedefi, kalemMetinleri, sipariseGecenAciklama,
  bekleyenKumede, bekleyenTeklifSekmede, siparisBirimiFiyati, teklifSatisFiyati,
} from './kurallar.ts';
import type { TeklifKomutu } from './kurallar.ts';
import { talepSatisBirimi, teklifBirimleriniUygula, teklifFiyatBirimleri } from './birim-servis.ts';
import {
  araToplam, fiyatIndirimi, nedenVar, onayNedeniMetni, surumOnayiGerekir, tutarNedeni, yalnizKurEski, type OnayNedenleri,
} from './teklif-onay-kurallari.ts';
import { teklifSurumuBelgeIzi } from './rfq-belgeleri.ts';
import { logoBekleyenleri, siparisAyrintisi, siparisEkle, siparisRevizeEt } from './servis.ts';
import { siparisEpostasi, teklifEpostasi } from './satis-epostasi-kurallar.ts';
import { eslesenBelgeler, eslesenTeklifler, projeAdSirasi } from './liste-arama.ts';
import * as sorgular from './sorgular.ts';
import { satisTaslagiHazirla, satisTaslagiYaz, yerTutaniKaldir } from './teklif-deneme.ts';
import {
  birakilanProjeler, musteriProjeSecenekleri, projeBilgileri, projeOzeti, satisProjeleriniKur, silinenTeklifProjeleri, teklifProjesiDegistir,
} from './teklif-projesi.ts';
import type { KilitliTeklif, TalepSatiri, TeklifAlanlari, TeklifBaslikSatiri, TeklifSurumSatiri } from './sorgular.ts';

const KISITLAR = {
  siparisler_teklif_firma: { ileti: FIRMA_YOK, alan: 'firmaId' },
  siparisler_teklif_satiri_malzeme: { ileti: 'Malzeme kartı bulunamadı.', alan: 'malzemeNo' },
  siparisler_teklif_no_bicim: NUMARA_UZUN,
} as const;

async function cevir(db: Db, satirlar: TeklifBaslikSatiri[]): Promise<Teklif[]> {
  const adlar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  const projeler = await projeBilgileri(db, satirlar.map((s) => s.proje_id));
  const arsivleyenler = await kisiAdlari(db, satirlar.flatMap((s) => (s.arsivleyen_id === null ? [] : [s.arsivleyen_id])));
  return satirlar.map((s) => ({
    id: s.id, no: s.no, durum: s.durum, firmaId: s.firma_id, firmaAd: adlar.get(s.firma_id) ?? null, firmaKodu: s.firma_kodu, baslik: s.baslik,
    paraBirimi: s.para_birimi, istenenTarih: s.istenen_tarih, aciklama: s.aciklama, not: s.not_metni, kabulSurumu: s.kabul_surumu,
    siparisId: s.siparis_id, sonSurumNo: s.son_surum_no, olusturma: s.olusturma, guncelleme: s.guncelleme, surum: s.surum,
    olusturanId: s.olusturan_id, rfqId: s.rfq_id, rfqNo: s.rfq_no,
    proje: s.proje_id === null ? null : projeOzeti(projeler.get(s.proje_id)),
    arsiv: s.arsiv_an === null || s.arsiv_nedeni === null ? null : {
      an: s.arsiv_an, kisi: s.arsivleyen_id === null ? null : (arsivleyenler.get(s.arsivleyen_id) ?? null), neden: s.arsiv_nedeni, not: s.arsiv_notu,
    },
  }));
}

// `kullanici` yalnız tutara göre sıralamada gerekir; başka modüllerin okuması onsuz çağırır.
export async function teklifListesi(db: Db, sorgu: TeklifListesiSuzgeci, kullanici?: Kullanici): Promise<SayfaliListe<Teklif>> {
  const suzgec = { eslesen: await eslesenTeklifler(db, sorgu.ara), durum: sorgu.durum ?? null, firmaId: sorgu.firmaId ?? null, arsiv: sorgu.arsiv === 'evet', malzemeNo: sorgu.malzemeNo ?? null };
  const firmaSirasi = sorgu.sirala === 'firma' ? await firmaAdSirasi(db) : [];
  const projeSirasi = sorgu.sirala === 'proje' ? await projeAdSirasi(db, 'teklif') : [];
  const kisiSirasi = sorgu.sirala === 'onaylayan' ? await kisiAdSirasi(db) : [];
  return sayfaliListe(sorgu, {
    say: () => sorgular.teklifSay(db, suzgec),
    satirlar: async (dilim) => cevir(db, await sorgular.teklifSatirlari(db, suzgec, sorgu, { firmaSirasi, projeSirasi, kisiSirasi, kullanici }, dilim)),
  });
}

// 5045: listede teklifin kalemleri, tutarı ve bağlı belgelerinin numaraları. Tutarı fiyatı görmeyene null.
async function listeBilgileriyle(db: Db, teklifler: readonly Teklif[], fiyatGorur: boolean): Promise<TeklifListeSatiri[]> {
  const idler = teklifler.map((t) => t.id);
  const bilgiler = new Map((await sorgular.teklifListeBilgileri(db, idler)).map((b) => [b.id, b]));
  const kalemler = await sorgular.tekliflerinKalemleri(db, idler);
  const kartlar = await malzemeOzetleri(db, kalemler.flatMap((k) => (k.malzeme_no === null ? [] : [k.malzeme_no])));
  const projeler = await projeBilgileri(db, kalemler.map((k) => k.proje_id));
  const logodan = await sorgular.logodanAcilanlar(db, 'teklif', idler);
  const teklife = new Map<number, NonNullable<TeklifListeSatiri['kalemler']>>();
  for (const k of kalemler) {
    const kart = k.malzeme_no === null ? undefined : kartlar.get(k.malzeme_no);
    const b = talepSatisBirimi(k);
    const dizi = teklife.get(k.teklif_id) ?? [];
    dizi.push({
      id: k.id, sira: k.sira, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null, tanim: k.tanim, birim: k.birim ?? kart?.birim ?? null, miktar: k.miktar,
      siparisBirimi: b === null ? null : { ad: b.ad, miktar: b.miktar }, proje: k.proje_id === null ? null : projeOzeti(projeler.get(k.proje_id)),
    });
    teklife.set(k.teklif_id, dizi);
  }
  return teklifler.map((t) => {
    const b = bilgiler.get(t.id);
    return {
      ...t, kalemler: teklife.get(t.id) ?? [], tutar: fiyatGorur ? (b?.tutar ?? null) : null, tutarSurumNo: b?.tutar_surumu ?? null,
      musteriRfqNo: b?.musteri_rfq_no ?? null, siparisNo: b?.siparis_no ?? null, musteriSiparisNo: b?.musteri_siparis_no ?? null, logodanAlindi: logodan.has(t.id),
    };
  });
}

const ONAY_KONUSU = { iskonto: 'İskonto onayı', termin: 'Termin onayı' } as const;
// Listenin "Açan / düzenleyen" ve "Onaylayan" sütunları.
async function kisiBilgileri(db: Db, satirlar: readonly TeklifBaslikSatiri[]): Promise<{ iz: KayitIzi; onaylar: KayitOnayi[] }[]> {
  const izler = await kayitIzleri(db, satirlar.map((t) => ({ acanId: t.olusturan_id, acilis: t.olusturma, duzenleyenId: t.guncelleyen_id, duzenleme: t.guncelleme })));
  const teklife = new Map<number, sorgular.TeklifOnayiSatiri[]>();
  for (const o of await sorgular.tekliflerinOnaylari(db, satirlar.map((t) => t.id))) teklife.set(o.teklif_id, [...(teklife.get(o.teklif_id) ?? []), o]);
  const onaylar = await kayitOnaylari(db, satirlar.map((t) => (teklife.get(t.id) ?? []).map((o) => ({ kisiId: o.onaylayan_id, zaman: o.an, ne: ONAY_KONUSU[o.ne] }))));
  return satirlar.map((_t, i) => ({ iz: izler[i]!, onaylar: onaylar[i]! }));
}

// 4763 S6: teklifler ile eksiği yüzünden henüz teklif olmamış Logo teklifleri tek listede (satış siparişlerindeki kural).
export async function birlesikTeklifListesi(db: Db, sorgu: BirlesikTeklifSuzgeci, fiyatGorur: boolean, kullanici: Kullanici): Promise<BirlesikTeklifCevabi> {
  const suzgec = { eslesen: await eslesenTeklifler(db, sorgu.ara), durum: sorgu.durum ?? null, firmaId: sorgu.firmaId ?? null, arsiv: sorgu.arsiv === 'evet', malzemeNo: null };
  const { belgeler, senkronOncesi, eksikler } = await logoBekleyenleri(db, 'satis-teklifi', { ara: '', firmaId: suzgec.firmaId, fiyatGorur });
  const sekmede = sorgu.kaynak !== 'core' && bekleyenTeklifSekmede(suzgec.durum, suzgec.arsiv) ? eslesenBelgeler(belgeler, sorgu.ara) : [];
  const kaynak = (kume: TeklifKumesi | null): sorgular.BirlesikTeklifKaynagi => ({
    suzgec, logodan: sorgu.kaynak === undefined ? null : sorgu.kaynak === 'logo', tekliflerDahil: kume !== 'cift-sayim', degisenler: kume === 'eksik' ? [...eksikler.keys()] : null,
    belgeler: sekmede.filter((b) => kume === null || bekleyenKumede(b, kume)).map((b) => ({
      logoKayitNo: b.logoKayitNo, no: b.no ?? b.logoNo, tarih: b.tarih, termin: b.termin, hal: b.hal, firmaId: b.coreFirma?.id ?? null, firma: b.cariAdi ?? b.cariKodu,
      tutar: b.net, paraBirimi: b.paraBirimi, musteriSiparisNo: b.musteriSiparisNo,
    })),
  });
  const secilen = kaynak(sorgu.kume ?? null);
  const firmalar = sorgu.sirala === 'firma' ? await firmaAdlari(db, await firmaAdSirasi(db)) : new Map<number, string>();
  const projeSirasi = sorgu.sirala === 'proje' ? await projeAdSirasi(db, 'teklif') : [];
  const kisiSirasi = sorgu.sirala === 'onaylayan' ? await kisiAdSirasi(db) : [];
  const liste = await sayfaliListe(sorgu, {
    say: () => sorgular.birlesikTeklifSay(db, secilen),
    satirlar: (dilim) => sorgular.birlesikTeklifAnahtarlari(db, secilen, sorgu, { firmalar, projeSirasi, kisiSirasi, kullanici }, dilim),
  });
  const ham = await sorgular.tekliflerKimlikle(db, liste.satirlar.filter((a) => a > 0));
  const kisiler = await kisiBilgileri(db, ham);
  const teklifler = new Map((await listeBilgileriyle(db, await cevir(db, ham), fiyatGorur)).map((t, i) => [t.id, { ...t, ...kisiler[i]! }]));
  const bekleyen = new Map(sekmede.map((b) => [b.logoKayitNo, b]));
  const satirlar = liste.satirlar.flatMap((a): BirlesikTeklifCevabi['satirlar'] => {
    const b = bekleyen.get(-a);
    if (a < 0) return b === undefined ? [] : [{ ...b, kaynak: 'logo' }];
    const t = teklifler.get(a);
    return t === undefined ? [] : [{ ...t, kaynak: 'core', eksik: eksikler.get(a) ?? null }];
  });
  const kumeler = [];
  for (const deger of TEKLIF_KUMELERI) kumeler.push({ deger, sayi: await sorgular.birlesikTeklifSay(db, kaynak(deger)) });
  return { ...liste, satirlar, kumeler, senkronOncesi };
}

export async function teklifAyrintisi(db: Db, id: number): Promise<TeklifAyrintisi> {
  const satir = await sorgular.teklifGetir(db, id);
  if (satir === null) throw bulunamadi(TEKLIF_YOK);
  const [teklif] = await cevir(db, [satir]);
  if (teklif === undefined) throw new Error('Teklif çevrilemedi');
  const talep = await sorgular.butunTalepSatirlari(db, id);
  const kalemProjesi = await projeBilgileri(db, talep.map((t) => t.proje_id));
  const nolar = talep.flatMap((t) => (t.malzeme_no === null ? [] : [t.malzeme_no]));
  const kartlar = await malzemeOzetleri(db, nolar);
  const ayrintilar = await malzemeSatinAlmaAyrintilari(db, nolar);
  const fiyatlar = await sorgular.teklifFiyatlari(db, id);
  const ham = await sorgular.teklifSurumleri(db, id);
  const onaylayanlar = await kisiAdlari(db, ham.flatMap((v) => (v.onaylayan_id === null ? [] : [v.onaylayan_id])));
  const surumler = ham.map((v) => {
    const kendi = fiyatlar.filter((f) => f.surum_id === v.id);
    return {
      surumNo: v.surum_no, iskontoOrani: v.iskonto_orani, teslimGun: v.teslim_gun, terminTarihi: v.termin_tarihi, odemeKosulu: v.odeme_kosulu, gecerlilik: v.gecerlilik,
      aciklama: v.aciklama, olusturma: v.olusturma,
      fiyatlar: kendi.map((f) => ({ satirId: f.satir_id, birimFiyat: f.birim_fiyat, iskontoluFiyat: f.iskontolu_fiyat, tutar: f.tutar, birimFiyati: f.birim_fiyati })),
      toplam: v.toplam,
      kdvOrani: v.kdv_orani, kdvTutari: v.kdv_tutari, genelToplam: v.genel_toplam,
      iskontoOnaylayan: v.onaylayan_id === null ? null : (onaylayanlar.get(v.onaylayan_id) ?? null), iskontoOnayAni: v.onay_ani,
      onay: {
        gerekir: surumOnayiGerekir({ iskontoOrani: v.iskonto_orani, nedenVar: v.neden_var }), indirim: v.indirim,
        tutar: v.neden_tutari === null || v.sinir === null || v.sinir_para_birimi === null ? null
          : { tutar: v.neden_tutari, sinir: v.sinir, paraBirimi: v.sinir_para_birimi, kur: v.kur, sinirKuru: v.sinir_kuru, kurGunu: v.kur_gunu,
              kurEski: yalnizKurEski({ tutar: v.neden_tutari, sinir: v.sinir, kur: v.kur, sinirKuru: v.sinir_kuru }) },
      },
    };
  });
  const satirCevir = (t: (typeof talep)[number]) => {
    const kart = t.malzeme_no === null ? undefined : kartlar.get(t.malzeme_no);
    const aciklamalar = t.malzeme_no === null ? [] : (ayrintilar.get(t.malzeme_no)?.aciklamalar ?? []);
    return {
      id: t.id, sira: t.sira, malzemeNo: t.malzeme_no, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null, aciklamalar,
      tanim: t.tanim, birim: t.birim ?? kart?.birim ?? null, miktar: t.miktar, yerlilikOrani: t.yerlilik_orani, siparisBirimi: talepSatisBirimi(t),
      proje: t.proje_id === null ? null : projeOzeti(kalemProjesi.get(t.proje_id)),
      aciklama: t.aciklama, musteriKodu: t.musteri_kodu,
    };
  };
  const eski = talep.filter((t) => !t.gecerli);
  return {
    ...teklif,
    satirlar: talep.filter((t) => t.gecerli).map(satirCevir),
    ...(eski.length === 0 ? {} : { eskiSatirlar: eski.map(satirCevir) }),
    surumler,
    siparisteSurumNo: teklif.siparisId === null ? null : await sorgular.siparistekiTeklifSurumu(db, teklif.siparisId),
    kdvSecenekleri: await kdvSecenekleri(db, tesisGunu(Date.now())),
    logodanAlindi: (await sorgular.logodanAcilanlar(db, 'teklif', [id])).has(id),
  };
}

export async function firmayiDenetle(db: Db, firmaId: number, mevcut: number | null): Promise<void> {
  const ret = firmaReddi(await firmaOzeti(db, firmaId), firmaId, mevcut);
  if (ret !== null) throw dogrulama(ret, 'firmaId');
}

// Talepte kart isteğe bağlıdır; verilen kart SIP-02'ye uymalı ve adet birimli kartta miktar tam sayıdır (SIP-4 a).
async function kartRetleri(db: Db, satirlar: readonly { malzemeNo: number | null; miktar: string }[]): Promise<({ alan: 'malzemeNo' | 'miktar'; ret: string } | null)[]> {
  const nolar = satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo]));
  const kartlar = await malzemeOzetleri(db, nolar);
  const logoTaslaklari = await logoTaslakKartDurumlari(db, nolar);
  return satirlar.map((s) => {
    if (s.malzemeNo === null) return null;
    const kart = kartlar.get(s.malzemeNo) ?? null;
    const ret = malzemeReddi(kart, logoTaslaklari.get(s.malzemeNo) ?? null);
    if (ret !== null) return { alan: 'malzemeNo', ret };
    const miktar = miktarReddi(kart?.birim ?? null, s.miktar);
    return miktar === null ? null : { alan: 'miktar', ret: miktar };
  });
}

export async function kartlariDenetle(
  db: Db, satirlar: readonly { malzemeNo: number | null; miktar: string }[], alan: (i: number, ad: 'malzemeNo' | 'miktar') => string,
): Promise<void> {
  (await kartRetleri(db, satirlar)).forEach((r, i) => { if (r !== null) throw dogrulama(r.ret, alan(i, r.alan)); });
}

// 4763: teklifi açmadan önce firma ve kartların teklife girip giremeyeceği (teklifEkle'nin aynı kuralları); atmaz, nedeni döner.
export async function teklifRetleri(
  db: Db, firmaId: number | null, satirlar: readonly { malzemeNo: number | null; miktar: string }[],
): Promise<{ firma: string | null; satirlar: (string | null)[] }> {
  return {
    firma: firmaId === null ? null : firmaReddi(await firmaOzeti(db, firmaId), firmaId, null),
    satirlar: (await kartRetleri(db, satirlar)).map((r) => r?.ret ?? null),
  };
}

// 3400-2/3: kalemin yazılacak birimi ve yerlilik oranı; kartsız kalemin birimi aktif listede olmalı. 4341: satış birimi seçilen
// kalemin miktarı kalemin birimine çevrilir; kart ve miktar denetimi çevrilmiş miktarla yapılır (adet birimli kartta tam sayı).
async function talepKalemleri(db: Db, satirlar: TeklifEkleVerisi['satirlar'], onceki: readonly TalepSatiri[] = []) {
  const kayitliBirimler = new Set(onceki.flatMap((t) => (t.siparis_birimi_id === null ? [] : [t.siparis_birimi_id])));
  const oranlar = await malzemeYerlilikOranlari(db, satirlar.flatMap((s) => (s.malzemeNo === null ? [] : [s.malzemeNo])));
  const birimler = new Set((await satisBirimleri(db)).map((b) => b.kod));
  const kalemler = satirlar.map((s, i) => {
    if (s.malzemeNo === null && s.birim !== null && !birimler.has(s.birim)) throw dogrulama(BIRIM_LISTEDE_YOK, `satirlar.${i}.birim`);
    const t = onceki[i];
    const metinler = kalemMetinleri(s, t === undefined ? undefined : { malzemeNo: t.malzeme_no, tanim: t.tanim, aciklama: t.aciklama, musteriKodu: t.musteri_kodu });
    return { ...talepKalemi(s, s.malzemeNo === null ? null : (oranlar.get(s.malzemeNo) ?? null)), ...metinler };
  });
  const cevrilmis = await teklifBirimleriniUygula(db, kalemler, kayitliBirimler);
  await kartlariDenetle(db, cevrilmis, (i, ad) => `satirlar.${i}.${ad}`);
  return cevrilmis;
}

const alanlar = (g: TeklifEkleVerisi): TeklifAlanlari => ({
  firmaId: g.firmaId, baslik: g.baslik, paraBirimi: g.paraBirimi, istenenTarih: g.istenenTarih, aciklama: g.aciklama,
});

// 4612 a: teklifin adı başlığıdır; kalem ayrı projesi "başlık · tanım" adını alır.
const projeleriKur = (db: Db, kullanici: Kullanici, g: TeklifEkleVerisi, mevcut: { baslikProjesi: number | null; kalemler: ReadonlySet<number> }) =>
  satisProjeleriniKur(db, kullanici.id, { ...g, belgeAdi: g.baslik }, mevcut);

const yeniTeklifNo = (db: Db, firmaKodu: string | null): Promise<string> =>
  numaraAl(db, 'siparisler.teklif-no', { alanlar: { FIRMA: firmaKodu }, varMi: (n) => sorgular.teklifNoVarMi(db, n) });
// 4763: Logo'dan eksik gelen teklife kaydı açılmadan numara ayrılır (varsayılan firma koduyla, tekliflerin ortak sayacından).
export const teklifNoAyir = async (db: Db): Promise<string> => yeniTeklifNo(db, await firmaKoduSecimi(db, undefined, 'firmaKodu'));

// ayrilanNo: Logo'dan alınan teklife önceden ayrılmış numara (4763).
export async function teklifEkle(db: Db, kullanici: Kullanici, g: TeklifEkleVerisi, ayrilanNo?: string): Promise<TeklifAyrintisi> {
  await firmayiDenetle(db, g.firmaId, null);
  const kalemler = await talepKalemleri(db, g.satirlar);
  // 3399 a: seçilmediyse varsayılan kod; numara bu kodla verilir.
  const firmaKodu = await firmaKoduSecimi(db, g.firmaKodu, 'firmaKodu');
  const no = ayrilanNo ?? await yeniTeklifNo(db, firmaKodu);
  const id = await kisitKorumali(KISITLAR, () => sorgular.teklifEkle(db, no, { ...alanlar(g), firmaKodu }, kullanici.id));
  const projeler = await projeleriKur(db, kullanici, g, { baslikProjesi: null, kalemler: new Set() });
  await sorgular.teklifProjeYaz(db, id, projeler.baslik);
  await sorgular.talepSatirlariniYaz(db, id, kalemler, projeler.kalemler);
  return teklifAyrintisi(db, id);
}

async function kilitleArsivDahil(db: Db, id: number): Promise<KilitliTeklif> {
  const mevcut = await sorgular.teklifKilitle(db, id);
  if (mevcut === null) throw bulunamadi(TEKLIF_YOK);
  return mevcut;
}

// 3419 a (Risk K1): arşivdeki teklife hiçbir komut işlemez; denetim satır kilidi altındadır.
async function kilitle(db: Db, id: number): Promise<KilitliTeklif> {
  const mevcut = await kilitleArsivDahil(db, id);
  const ret = arsivdeReddi(mevcut.arsivde);
  if (ret !== null) throw gecersiz(ret);
  return mevcut;
}

const surumluYaz = (db: Db, id: number, guncelle: () => Promise<{ id: number } | null>) =>
  kisitKorumali(KISITLAR, () => surumluGuncelle({ guncelle, varMi: () => sorgular.teklifVarMi(db, id), bulunamadiIletisi: TEKLIF_YOK }));

function gecisDenetle(durum: TeklifDurumu, komut: TeklifKomutu): void {
  const ret = teklifGecisReddi(durum, komut);
  if (ret !== null) throw gecersiz(ret);
}

export async function teklifGuncelle(db: Db, kullanici: Kullanici, id: number, g: TeklifGuncelleVerisi): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = talepDuzenlemeReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  await firmayiDenetle(db, g.firmaId, mevcut.firma_id);
  const onceki = await sorgular.talepSatirlari(db, id);
  const kalemler = await talepKalemleri(db, g.satirlar, onceki);
  await surumluYaz(db, id, () => sorgular.teklifGuncelle(db, id, alanlar(g), g.surum, kullanici.id));
  // Müşteri değiştiyse eski müşterinin projesi bu teklifte kalmaz; yeni müşteriye proje açılır (ya da seçilen kullanılır).
  const ayniMusteri = g.firmaId === mevcut.firma_id;
  const projeler = await projeleriKur(db, kullanici, g, {
    baslikProjesi: ayniMusteri ? mevcut.proje_id : null,
    kalemler: new Set(ayniMusteri ? onceki.flatMap((t) => (t.proje_id === null ? [] : [t.proje_id])) : []),
  });
  await sorgular.teklifProjeYaz(db, id, projeler.baslik);
  await sorgular.talepSatirlariniYaz(db, id, kalemler, projeler.kalemler);
  // Risk D2 not 3: bu teklifin bıraktığı proje (müşteri değişti, başka proje seçildi) silinen teklifin kuralıyla arşive gider.
  await silinenTeklifProjeleri(db, birakilanProjeler([mevcut.proje_id, ...onceki.map((t) => t.proje_id)], [projeler.baslik, ...projeler.kalemler]), kullanici.id);
  return teklifAyrintisi(db, id);
}

const yapanAdi = async (db: Db, kullanici: Kullanici): Promise<string | null> => (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? null;
// SIP-EP-1 (4686): fiyatı müşteriye verilebilir hâle gelen sürüm satışa haber verilir (onay gerekiyorsa son onayla); kabul edilmiş ya da
// siparişe dönmüş teklifin sonraki sürümü yeni teklif sayılmaz.
async function teklifVerildiBildir(db: Db, kullanici: Kullanici, t: TeklifAyrintisi): Promise<void> {
  if (t.durum !== 'verildi') return;
  await bildirimGonder(db, {
    tur: 'siparisler.teklif-verildi', kayitNo: t.no, baslik: `Verilen teklif: ${t.no}`, metin: t.baslik, yol: `/siparisler/teklifler/${String(t.id)}`,
    kaynakKimlik: `${String(t.id)}:${String(t.sonSurumNo)}`, haric: kullanici.id, eposta: { ayrinti: teklifEpostasi(t, await yapanAdi(db, kullanici)) },
  });
}

// Sıfır fiyat ve geçmiş geçerlilik gerekçesiz geçmez; uyarı yoksa gelen gerekçe yazılmaz.
async function gerekceDenetle(db: Db, g: { gecerlilik: string | null; gerekce: string | null }, fiyatlar: readonly string[], alan: string): Promise<string | null> {
  const uyarilar = teklifUyarilari({ fiyatlar, gecerlilik: g.gecerlilik, bugun: await sorgular.bugun(db) });
  if (uyarilar.length === 0) return null;
  if (g.gerekce === null) throw dogrulama(`${uyarilar.join(' ')} ${TEKLIF_GEREKCESI_GEREKIR}`, alan);
  return g.gerekce;
}

// Logo'dan alınan teklifin fiyatı ve tarihi Logo'da verilmiştir; gerekçe, fiyat indirimi ve tutar sınırı yalnız kişinin verdiği sürümde sorulur.
export async function surumVer(db: Db, kullanici: Kullanici, id: number, g: TeklifSurumuVerisi, logodan = false): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'surum');
  // 3637: kabul edilmiş teklifin plandaki yeri değişmez; plan taslaklı sürüm de, yeri kaldıran elle sürüm de bu durumda yoktur.
  const planRet = kabulSonrasiPlanReddi(mevcut.durum, g.planTaslagi !== null);
  if (planRet !== null) throw dogrulama(planRet, 'planTaslagi');
  const talep = await sorgular.talepSatirlari(db, id);
  const ret = fiyatReddi(talep.map((t) => t.id), g.fiyatlar.map((f) => f.satirId));
  if (ret !== null) throw dogrulama(ret, 'fiyatlar');
  const fiyatlar = teklifFiyatBirimleri(talep, g.fiyatlar);
  const gerekce = logodan ? null : await gerekceDenetle(db, g, g.fiyatlar.map((f) => f.birimFiyat), 'gerekce');
  // 49, 59-60 a: plan taslağıyla verilen sürümün termini denemeden gelir; sürüm yazılmadan önce denenir.
  const plan = g.planTaslagi !== null && g.gecerlilik !== null ? await satisTaslagiHazirla(db, kullanici, id, g.gecerlilik, g.planTaslagi) : null;
  return surumuYaz(db, kullanici, id, mevcut, { ...g, gerekce }, { kume: talep[0]?.kalem_kumesi ?? 1, fiyatlar }, plan, logodan);
}

export async function teklifOnaySiniri(db: Db): Promise<TeklifOnaySiniriCevabi> {
  const tutar = await sistemAyariOku(db, 'siparisler.teklif-onay-siniri');
  return { tutar: tutar === null ? null : tutar.toFixed(2), paraBirimi: await sistemAyariOku(db, 'siparisler.teklif-onay-siniri-para-birimi') };
}

// 4935 (SIP-5 a): verilecek sürümün iskontodan başka onay nedenleri. Teklif satırı kilitlidir; önceki sürümler ve onayları bu sırada değişmez.
async function onayNedenleri(
  db: Db, id: number, paraBirimi: string, yeni: { iskontoOrani: string; fiyatlar: readonly { satirId: number; birimFiyat: string }[] },
): Promise<OnayNedenleri> {
  const kalemler = (await sorgular.butunTalepSatirlari(db, id)).map((r) => ({ id: r.id, malzemeNo: r.malzeme_no, tanim: r.tanim, birim: r.birim, miktar: r.miktar }));
  const fiyatlar = await sorgular.teklifFiyatlari(db, id);
  const oncekiler = (await sorgular.teklifSurumleri(db, id)).map((v) => ({
    onay: v.onaylayan_id !== null ? 'onayli' as const : onayBekler(v) ? 'bekliyor' as const : 'gerekmez' as const,
    fiyatlar: fiyatlar.filter((f) => f.surum_id === v.id).map((f) => ({ satirId: f.satir_id, birimFiyat: f.birim_fiyat, iskontoluFiyat: f.iskontolu_fiyat })),
  }));
  const indirim = fiyatIndirimi(yeni, oncekiler, kalemler);
  const sinir = await teklifOnaySiniri(db);
  if (sinir.tutar === null) return { indirim, tutar: null };
  const gun = tesisGunu(Date.now());
  const ayni = paraBirimi === sinir.paraBirimi;
  const kur = async (pb: string) => {
    const k = ayni ? null : await kurCiftiGetir(db, pb, gun, 'alis');
    return k === null ? null : { ...k, eski: kurEskiHatasi(pb, k.tarih, gun) !== null };
  };
  return {
    indirim,
    tutar: tutarNedeni(
      { tutar: araToplam(yeni.fiyatlar, kalemler), paraBirimi, kur: await kur(paraBirimi) },
      { tutar: sinir.tutar, paraBirimi: sinir.paraBirimi, kur: await kur(sinir.paraBirimi) },
    ),
  };
}

// Sürüm vermenin ve verilmiş teklifi düzenlemenin ortak yazımı: durum, sürüm, Logo sırası, plandaki yer, RFQ belge izi ve onay bildirimleri.
async function surumuYaz(
  db: Db, kullanici: Kullanici, id: number, mevcut: KilitliTeklif, g: Omit<TeklifSurumuVerisi, 'fiyatlar'>,
  kalem: { kume: number; fiyatlar: { satirId: number; birimFiyat: string; birimFiyati: string | null }[] },
  plan: Awaited<ReturnType<typeof satisTaslagiHazirla>> | null, logodan = false,
): Promise<TeklifAyrintisi> {
  const terminOnayi = plan?.onayBekler ?? false;
  // Muafiyet yalnız Logo'dan alınan ilk sürümündür; onun fiyatı müşteriye Logo'dan gitmiştir.
  const nedenler = logodan && mevcut.durum === 'yeni' ? { indirim: null, tutar: null } : await onayNedenleri(db, id, mevcut.para_birimi, { iskontoOrani: g.iskontoOrani, fiyatlar: kalem.fiyatlar });
  const surumOnayi = surumOnayiGerekir({ iskontoOrani: g.iskontoOrani, nedenVar: nedenVar(nedenler) });
  const hedef = onayHedefi({ surum: surumOnayi, termin: terminOnayi });
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: surumDurumu(mevcut.durum, hedef), surum: g.surum, kisiId: kullanici.id, not: null, kabulSurumu: null, siparisId: null,
  }));
  const surum = await sorgular.surumEkle(db, id, { ...g, terminTarihi: plan === null ? g.terminTarihi : plan.termin }, kalem.fiyatlar, kalem.kume, kullanici.id);
  if (nedenVar(nedenler)) await sorgular.onayNedeniEkle(db, surum.id, nedenler);
  if (g.gerekce !== null) await sorgular.teklifNotuYaz(db, id, gerekceNotu(surum.surumNo, 'verildi', g.gerekce, null));
  if (hedef === 'verildi') await sorgular.logoTeklifSirasinaEkle(db, id, null);
  if (plan !== null && g.planTaslagi !== null && g.gecerlilik !== null) {
    await satisTaslagiYaz(db, kullanici, id, surum.id, g.gecerlilik, g.planTaslagi, plan.hazirlik);
  } else if (!kabulSonrasiMi(mevcut.durum)) {
    await yerTutaniKaldir(db, id);
  }
  const t = await teklifAyrintisi(db, id);
  if (t.rfqId !== null) await teklifSurumuBelgeIzi(db, kullanici, t.rfqId, surum.id);
  if (surumOnayi) {
    await bildirimGonder(db, {
      tur: 'siparisler.iskonto-onay-bekliyor', kayitNo: t.no, baslik: `Onay bekleyen teklif: ${t.no}`, metin: onayNedeniMetni(g.iskontoOrani, nedenler),
      yol: `/siparisler/teklifler/${id}`, kaynakKimlik: String(id), haric: kullanici.id, alanlar: olayAlanlari('siparisler.iskonto-onay-bekliyor', { iskonto_orani: g.iskontoOrani }),
      eposta: { ayrinti: teklifEpostasi(t, await yapanAdi(db, kullanici)) },
    });
  }
  if (terminOnayi) {
    await bildirimGonder(db, {
      tur: 'siparisler.termin-onay-bekliyor', kayitNo: t.no, baslik: `Termin onayı bekleyen teklif: ${t.no}`, metin: `İstenen termin ${g.planTaslagi?.istenenTermin ?? ''} başka siparişi geciktiriyor`,
      yol: `/siparisler/teklifler/${id}`, kaynakKimlik: String(id), haric: kullanici.id,
      alanlar: olayAlanlari('siparisler.termin-onay-bekliyor', { termine_kalan_gun: kalanGun(g.planTaslagi?.istenenTermin, Date.now()) }),
      eposta: { ayrinti: teklifEpostasi(t, await yapanAdi(db, kullanici)) },
    });
  }
  await teklifVerildiBildir(db, kullanici, t);
  return t;
}

// 4687 D2: verilmiş teklif düzenlenir ve sonuç yeni sürümdür. Kalemler değiştiyse yeni kümeye yazılır, eski sürümler kendi kalemleri ve
// tutarlarıyla kalır; değişmediyse sürüm var olan kalemlere bağlanır. Kart, birim ve miktar kuralları talep düzenlemesiyle aynıdır.
export async function teklifDuzenle(db: Db, kullanici: Kullanici, id: number, g: TeklifDuzenleVerisi): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'duzenle');
  if (mevcut.surum !== g.surum) throw eskiSurum();
  const gerekce = await gerekceDenetle(db, g.kosullar, g.satirlar.map((s) => s.birimFiyat), 'kosullar.gerekce');
  const onceki = await sorgular.talepSatirlari(db, id);
  const kalemler = await talepKalemleri(db, g.satirlar, onceki);
  const projeler = await satisProjeleriniKur(db, kullanici.id, { firmaId: mevcut.firma_id, belgeAdi: mevcut.baslik, satirlar: g.satirlar }, {
    baslikProjesi: mevcut.proje_id, kalemler: new Set(onceki.flatMap((t) => (t.proje_id === null ? [] : [t.proje_id]))),
  });
  await sorgular.teklifProjeYaz(db, id, projeler.baslik);
  const degisti = kalemKumesiDegisir(onceki.map((t) => ({
    malzemeNo: t.malzeme_no, tanim: t.tanim, miktar: t.miktar, birim: t.birim, yerlilikOrani: t.yerlilik_orani,
    birimGirdisi: t.siparis_birimi_id === null || t.birim_miktari === null || t.birim_katsayisi === null ? null
      : { siparisBirimiId: t.siparis_birimi_id, miktar: t.birim_miktari, katsayi: t.birim_katsayisi },
    aciklama: t.aciklama, musteriKodu: t.musteri_kodu,
  })), kalemler);
  let kume = onceki[0]?.kalem_kumesi ?? 1;
  let idler = onceki.map((t) => t.id);
  if (degisti) {
    kume = (await sorgular.enYeniKalemKumesi(db, id)) + 1;
    idler = await kisitKorumali(KISITLAR, () => sorgular.talepSatirlariEkle(db, id, kume, kalemler, projeler.kalemler));
  } else {
    await sorgular.kalemProjeleriniYaz(db, id, idler.flatMap((satirId, i) => {
      const projeId = projeler.kalemler[i] ?? null;
      return projeId === null ? [] : [{ satirId, projeId }];
    }));
  }
  // Eski kümenin kaleminde kalan proje bağlıdır, arşive gitmez; yalnız hiçbir kayıtta kalmayan proje gider ("Projeyi değiştir" ile aynı).
  await silinenTeklifProjeleri(db, birakilanProjeler([mevcut.proje_id, ...onceki.map((t) => t.proje_id)], [projeler.baslik, ...projeler.kalemler]), kullanici.id);
  const kimlikli = kalemler.map((k, i) => ({ satirId: idler[i] ?? 0, birimFiyat: g.satirlar[i]?.birimFiyat ?? '', birimGirdisi: k.birimGirdisi }));
  const fiyatlar = teklifFiyatBirimleri(
    kimlikli.map((k) => ({ id: k.satirId, birim_miktari: k.birimGirdisi?.miktar ?? null, birim_katsayisi: k.birimGirdisi?.katsayi ?? null })),
    kimlikli.map(({ satirId, birimFiyat }) => ({ satirId, birimFiyat })), (i) => `satirlar.${i}.birimFiyat`,
  );
  await sorgular.teklifTarihVeAciklamaYaz(db, id, { istenenTarih: g.istenenTarih, aciklama: g.aciklama });
  return surumuYaz(db, kullanici, id, mevcut, { ...g.kosullar, gerekce, surum: g.surum, planTaslagi: null }, { kume, fiyatlar }, null);
}

// Sürüm onay istiyor ve henüz onaylanmamış mı.
export const onayBekler = (v: TeklifSurumSatiri): boolean =>
  surumOnayiGerekir({ iskontoOrani: v.iskonto_orani, nedenVar: v.neden_var }) && v.onaylayan_id === null;

async function bekleyenOnaylar(db: Db, id: number): Promise<{ surum: boolean; termin: boolean }> {
  const son = await sorgular.sonSurumOnayi(db, id);
  const yer = await sorgular.yerTutanTaslak(db, id);
  return { surum: son !== null && surumOnayiGerekir({ iskontoOrani: son.iskonto_orani, nedenVar: son.neden_var }) && !son.onayli, termin: yer?.durum === 'onay-bekliyor' };
}

// 291 a, 4935: müdür son sürümü iskontosu, fiyat indirimi ve tutarıyla bir kez onaylar. Termin onayı da bekleniyorsa teklif plancıyı bekler (63 b). Geri çevirmek yeni sürüm ya da redle olur.
export async function iskontoOnayla(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'iskonto-onay');
  const bekleyen = await bekleyenOnaylar(db, id);
  if (!bekleyen.surum) throw gecersiz(ONAYLANACAK_SURUM_YOK);
  const veren = await sorgular.sonSurumuVeren(db, id);
  const ret = veren === null ? null : dortGozReddi(await sistemAyariOku(db, 'siparisler.iskonto-dort-goz'), veren, kullanici.id);
  if (ret !== null) throw gecersiz(ret);
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: surumDurumu(mevcut.durum, onayHedefi({ ...bekleyen, surum: false })), surum: g.surum, kisiId: kullanici.id, not: null, kabulSurumu: null, siparisId: null,
  }));
  await sorgular.iskontoOnayiEkle(db, id, kullanici.id);
  if (onayHedefi({ ...bekleyen, surum: false }) === 'verildi') await sorgular.logoTeklifSirasinaEkle(db, id, null);
  return onaySonucunuBildir(db, kullanici, id, 'surum', veren);
}

// TKL-15 (63 b): istenen termin bir siparişi geciktiren satış taslağını `siparisler.termin-onayla` yetkilisi onaylar; onaya kadar yer tutar,
// teklif müşteriye verilmiş sayılmaz. İskonto onayı da bekleniyorsa teklif müdürü bekler.
export async function terminOnayla(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'termin-onay');
  const bekleyen = await bekleyenOnaylar(db, id);
  if (!bekleyen.termin) throw gecersiz(ONAYLANACAK_TERMIN_YOK);
  const veren = await sorgular.sonSurumuVeren(db, id);
  const ret = veren === null ? null : dortGozReddi(await sistemAyariOku(db, 'siparisler.termin-dort-goz'), veren, kullanici.id, 'termin');
  if (ret !== null) throw gecersiz(ret);
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: onayHedefi({ ...bekleyen, termin: false }), surum: g.surum, kisiId: kullanici.id, not: null, kabulSurumu: null, siparisId: null,
  }));
  if ((await sorgular.terminOnayiYaz(db, id, kullanici.id)) === null) throw new Error('Termin onayı yazılamadı');
  if (onayHedefi({ ...bekleyen, termin: false }) === 'verildi') await sorgular.logoTeklifSirasinaEkle(db, id, null);
  return onaySonucunuBildir(db, kullanici, id, 'termin', veren);
}

// 3478: onaylanan sürüm ya da termin için bekleyen onay işi kapanır, sürümü veren haber alır (olay varsayılan kapalı).
async function onaySonucunuBildir(db: Db, kullanici: Kullanici, id: number, ne: 'surum' | 'termin', veren: number | null): Promise<TeklifAyrintisi> {
  await bildirimKapat(db, {
    tur: ne === 'surum' ? 'siparisler.iskonto-onay-bekliyor' : 'siparisler.termin-onay-bekliyor', kaynakKimlik: String(id), karar: { sonuc: 'onaylandi', kisiId: kullanici.id },
  });
  const t = await teklifAyrintisi(db, id);
  if (veren !== null) {
    await bildirimGonder(db, {
      tur: ne === 'surum' ? 'siparisler.iskonto-onaylandi' : 'siparisler.termin-onaylandi',
      kayitNo: t.no, baslik: `${ne === 'surum' ? 'Onaylanan teklif' : 'Termini onaylanan teklif'}: ${t.no}`, yol: `/siparisler/teklifler/${id}`, kaynakKimlik: String(id), kisiler: [veren], haric: kullanici.id,
      eposta: { ayrinti: teklifEpostasi(t, await yapanAdi(db, kullanici)) },
    });
  }
  await teklifVerildiBildir(db, kullanici, t);
  return t;
}

export async function notluGecis(
  db: Db, kullanici: Kullanici, id: number, komut: 'revizyon' | 'red', g: { surum: number; not: string },
): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, komut);
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: teklifHedefi(komut), surum: g.surum, kisiId: kullanici.id, not: g.not, kabulSurumu: null, siparisId: null,
  }));
  if (komut === 'red') await yerTutaniKaldir(db, id);
  const t = await teklifAyrintisi(db, id);
  if (komut === 'red') {
    // Onay bekleyen teklif reddedilince onaycıda bekleyen iş de kalmaz.
    for (const tur of ['siparisler.iskonto-onay-bekliyor', 'siparisler.termin-onay-bekliyor'] as const) await bildirimKapat(db, { tur, kaynakKimlik: String(id) });
    const veren = await sorgular.sonSurumuVeren(db, id);
    if (veren !== null) {
      await bildirimGonder(db, {
        tur: 'siparisler.teklif-reddedildi', kayitNo: t.no, baslik: `Reddedilen teklif: ${t.no}`, metin: kararMetni(null, g.not), yol: `/siparisler/teklifler/${id}`,
        kaynakKimlik: String(id), kisiler: [veren], haric: kullanici.id,
      });
    }
  }
  return t;
}

// 3328: teklife özel form metni; fiyat ve kalem değişmez, yalnız basılan metin. Kabul, red ve siparişte kapalı; null şablona döner.
export async function formMetniKaydet(db: Db, kullanici: Kullanici, id: number, g: { surum: number; metin: TeklifFormuMetni | null }): Promise<TeklifAyrintisi> {
  const ret = formMetniReddi((await kilitle(db, id)).durum);
  if (ret !== null) throw gecersiz(ret);
  await surumluYaz(db, id, () => sorgular.teklifFormMetniYaz(db, id, g.metin, g.surum, kullanici.id));
  return teklifAyrintisi(db, id);
}

export async function kabulEt(db: Db, kullanici: Kullanici, id: number, g: { surum: number; surumNo: number; gerekce: string | null }): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'kabul');
  const surumler = await sorgular.teklifSurumleri(db, id);
  const kabulEdilen = surumler.find((v) => v.surum_no === g.surumNo);
  if (kabulEdilen === undefined) throw dogrulama(SURUM_YOK, 'surumNo');
  // Kabul edilen sürüm onay istiyorsa onaylı olmalı (3946); kabuldeki ya da siparişteki teklifte yeni kabul kabul edilenden sonraki sürüme olur (3637).
  const yeniden = yenidenKabulReddi(mevcut.durum, mevcut.kabul_surumu, g.surumNo, onayBekler(kabulEdilen));
  if (yeniden !== null) throw gecersiz(yeniden);
  const kalemRet = kabulKalemReddi(mevcut.durum, surumler.find((v) => v.surum_no === mevcut.kabul_surumu)?.kalem_kumesi ?? null, kabulEdilen.kalem_kumesi);
  if (kalemRet !== null) throw gecersiz(kalemRet);
  // Sıfır fiyat sürüm verilirken sorulmuştur; kabulde yalnız geçerlilik sorulur.
  const gerekce = await gerekceDenetle(db, { gecerlilik: kabulEdilen.gecerlilik, gerekce: g.gerekce }, [], 'gerekce');
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: surumDurumu(mevcut.durum, teklifHedefi('kabul')), surum: g.surum, kisiId: kullanici.id, not: gerekce === null ? null : gerekceNotu(g.surumNo, 'kabul edildi', gerekce, mevcut.not_metni), kabulSurumu: g.surumNo, siparisId: null,
  }));
  return teklifAyrintisi(db, id);
}

// 4576 a: müşteri kabulü gerekçeyle geri alınır. Kabul yalnız durumu yazdığı için geri almanın yan etkisi yoktur; siparişe dönmüş
// teklifte bağlı sipariş iptal edilmiş olmalı (iptal emirleri ve tahsilatı zaten çözer), sipariş bağı boşalır, sipariş kaydı kalır.
export async function kabulGeriAl(db: Db, kullanici: Kullanici, id: number, g: { surum: number; not: string }): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  const bagli = mevcut.siparis_id === null ? null : (await sorgular.siparisKilitle(db, mevcut.siparis_id))?.durum ?? null;
  const ret = kabulGeriAlmaReddi(mevcut.durum, bagli);
  if (ret !== null) throw gecersiz(ret);
  const son = (await sorgular.teklifSurumleri(db, id)).at(-1);
  const hedef = kabulGeriAlmaHedefi(son !== undefined && onayBekler(son));
  await surumluYaz(db, id, () => sorgular.teklifKabulGeriAlYaz(db, id, { hedef, surum: g.surum, kisiId: kullanici.id, not: g.not }));
  return teklifAyrintisi(db, id);
}

export async function kartBagla(
  db: Db, kullanici: Kullanici, id: number, satirId: number, g: { surum: number; malzemeNo: number },
): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = kartBaglamaReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  const satir = (await sorgular.talepSatirlari(db, id)).find((t) => t.id === satirId);
  if (satir === undefined) throw bulunamadi('Teklif satırı bulunamadı.');
  await kartlariDenetle(db, [{ malzemeNo: g.malzemeNo, miktar: satir.miktar }], (_, ad) => ad);
  await surumluYaz(db, id, () => sorgular.teklifSurumuArtir(db, id, g.surum, kullanici.id));
  if ((await kisitKorumali(KISITLAR, () => sorgular.kartBagla(db, id, satirId, g.malzemeNo))) === null) throw bulunamadi('Teklif satırı bulunamadı.');
  return teklifAyrintisi(db, id);
}

// TKL-07: kabul edilen sürümün iskontolu fiyatlarıyla taslak sipariş açılır; teklif siparişe bağlanır. Sipariş kuralları (SIP-01, 02, 07, 08) aynen işler.
export async function siparisDonustur(
  db: Db, kullanici: Kullanici, id: number, g: SiparisDonusumVerisi,
): Promise<{ teklif: TeklifAyrintisi; siparisId: number }> {
  const mevcut = await kilitle(db, id);
  gecisDenetle(mevcut.durum, 'siparis');
  const teklif = await teklifAyrintisi(db, id);
  const kartsiz = kartsizSatirReddi(teklif.satirlar.map((s) => s.malzemeNo));
  if (kartsiz !== null) throw gecersiz(kartsiz);
  const kabul = teklif.surumler.find((v) => v.surumNo === teklif.kabulSurumu);
  if (kabul === undefined) throw new Error('Kabul edilen sürüm bulunamadı');
  const fiyat = new Map(kabul.fiyatlar.map((f) => [f.satirId, f]));
  // Liste kuralından (SIP-4 a) önce açılmış teklif listede olmayan kodla kalmış olabilir; sipariş o kodla açılmaz.
  const paraBirimi = paraBirimiSemasi.safeParse(mevcut.para_birimi);
  if (!paraBirimi.success) throw dogrulama(PARA_BIRIMI_LISTEDE_YOK, 'paraBirimi');
  const siparis = await siparisEkle(db, kullanici, {
    firmaId: mevcut.firma_id, firmaKodu: mevcut.firma_kodu, musteriSiparisNo: g.musteriSiparisNo, siparisTarihi: g.siparisTarihi, termin: g.termin,
    paraBirimi: paraBirimi.data, kdvOrani: g.kdvOrani, odemeKosulu: kabul.odemeKosulu, aciklama: `${teklif.no} teklifinden (sürüm ${kabul.surumNo}).`,
    cezaOraniGun: g.cezaOraniGun, cezaTavaniOrani: g.cezaTavaniOrani, odemeVadesiGun: g.odemeVadesiGun,
    satirlar: teklif.satirlar.map((s) => {
      const f = fiyat.get(s.id);
      const sb = s.siparisBirimi;
      return {
        malzemeNo: s.malzemeNo ?? 0, miktar: s.miktar, birimFiyat: f?.iskontoluFiyat ?? null, termin: null, aciklama: sipariseGecenAciklama(s),
        // 3438 a: müşteri teklifteki kartı kabul etti; kart sonradan eskiye düştüyse sipariş o revizyonla açılır. Yürürlükteki kartta silinir.
        eskiRevizyonGerekcesi: `${teklif.no} teklifinde kabul edilen revizyon.`,
        // 4341 D5 (Risk r2): satış birimi teklif satırındaki katsayı kopyasıyla geçer.
        teklifBirimi: sb === null ? null : {
          id: sb.id, katsayi: sb.katsayi, miktar: sb.miktar, birimFiyat: f === undefined ? null : teklifSatisFiyati(f, s.miktar, sb),
        },
      };
    }),
    // 4612 D3: teklif ve sipariş aynı projede kalır; kalem projeleri de taşınır.
    devralinanProjeler: { baslik: mevcut.proje_id, kalemler: teklif.satirlar.map((s) => s.proje?.id ?? null) },
  }, true, mevcut.firma_kodu);
  await surumluYaz(db, id, () => sorgular.teklifDurumYaz(db, id, {
    hedef: teklifHedefi('siparis'), surum: g.surum, kisiId: kullanici.id, not: null, kabulSurumu: null, siparisId: siparis.id,
  }));
  // Logo siparişi kabul edilen sürümün teklifinden açılır; o sürüm sıraya girmemişse (H10'dan önce verilmiş) burada girer.
  await sorgular.logoTeklifSirasinaEkle(db, id, kabul.surumNo);
  await sorgular.logoSiparisSirasinaEkle(db, id, kabul.surumNo, siparis.id);
  // Sipariş plana kendi emriyle girer; satış taslağının yeri kalkar.
  await yerTutaniKaldir(db, id);
  await bildirimGonder(db, {
    tur: 'siparisler.teklif-siparise-dondu', kayitNo: siparis.no, baslik: `${teklif.no} siparişe dönüştü: ${siparis.no}`, metin: teklif.baslik, yol: `/siparisler/${String(siparis.id)}`,
    kaynakKimlik: String(id), kisiler: [teklif.olusturanId], haric: kullanici.id, eposta: { ayrinti: siparisEpostasi(siparis, await yapanAdi(db, kullanici), teklif.no) },
  });
  return { teklif: await teklifAyrintisi(db, id), siparisId: siparis.id };
}

// 3637: kabul edilen sürümün fiyatları, KDV oranı ve ödeme koşulu onaylı siparişin yeni sürümü (Rev) olarak uygulanır. Kalem, miktar, termin,
// müşteri ve para birimi değişmez (sipariş Rev kuralı da bunu ister); sürümdeki termin siparişe geçmez, sipariş ekranından elle değişir.
// Sipariş Rev yetkisi ve kuralları aynen işler (yetki uçta: siparisler.onayla ve fiyat görme); Finans beklenen tahsilatı Rev ile yeniden yazılır.
export async function siparisUygula(
  db: Db, kullanici: Kullanici, id: number, g: TeklifSiparisUygulaVerisi,
): Promise<{ teklif: TeklifAyrintisi; siparisId: number }> {
  const mevcut = await kilitle(db, id);
  const siparisteki = mevcut.siparis_id === null ? null : await sorgular.siparistekiTeklifSurumu(db, mevcut.siparis_id);
  const ret = siparisUygulaReddi({ durum: mevcut.durum, siparisId: mevcut.siparis_id, kabulSurumu: mevcut.kabul_surumu }, g.surumNo, siparisteki);
  if (ret !== null) throw gecersiz(ret);
  const siparisId = mevcut.siparis_id;
  if (siparisId === null) throw new Error('Teklifin siparişi yok');
  const teklif = await teklifAyrintisi(db, id);
  const surum = teklif.surumler.find((v) => v.surumNo === g.surumNo);
  if (surum === undefined) throw dogrulama(SURUM_YOK, 'surumNo');
  const fiyat = new Map(surum.fiyatlar.map((f) => [f.satirId, f]));
  const siparis = await siparisAyrintisi(db, siparisId);
  const satirlar = siparis.satirlar.map((k) => {
    const t = teklif.satirlar.find((x) => x.sira === k.sira && x.malzemeNo === k.malzemeNo);
    const yeni = t === undefined ? undefined : fiyat.get(t.id);
    const ortak = { id: k.id, malzemeNo: k.malzemeNo, termin: k.termin, aciklama: k.aciklama, eslesti: yeni !== undefined };
    // 4341 D5: satış birimli kalemin Rev gövdesi o birimdedir (siparisRevizeEt kayıtlı katsayıyla çevirir); birim değişmez.
    const sb = k.siparisBirimi;
    if (sb === null || yeni === undefined || t === undefined) return { ...ortak, miktar: k.miktar, birimFiyat: yeni?.iskontoluFiyat ?? null };
    // Teklifte girilen fiyat yalnız kalem aynı birim ve katsayıdaysa kullanılır; taslakta başka birime çevrilmiş kalemde fiyat
    // kalemin birimindeki iskontolu fiyattan o birime hesaplanır (Risk m1).
    const tb = t.siparisBirimi;
    const ayniBirim = tb !== null && tb.id === sb.id && tb.katsayi === sb.katsayi;
    const girilen = (ayniBirim ? teklifSatisFiyati(yeni, t.miktar, tb) : null) ?? siparisBirimiFiyati(yeni.iskontoluFiyat, sb.katsayi);
    return { ...ortak, miktar: sb.miktar, birimFiyat: girilen, siparisBirimiId: sb.id };
  });
  if (satirlar.length !== teklif.satirlar.length || satirlar.some((k) => !k.eslesti)) throw gecersiz(UYGULA_KALEM_UYUMSUZ);
  const gerekce = `${teklif.no} sürüm ${String(g.surumNo)}: ${g.gerekce}`;
  const paraBirimi = paraBirimiSemasi.safeParse(siparis.paraBirimi);
  if (!paraBirimi.success) throw dogrulama(PARA_BIRIMI_LISTEDE_YOK, 'paraBirimi');
  if (siparis.termin === null) throw gecersiz(UYGULA_TERMINSIZ);
  await siparisRevizeEt(db, kullanici, siparisId, {
    firmaId: siparis.firmaId, musteriSiparisNo: siparis.musteriSiparisNo, siparisTarihi: siparis.siparisTarihi, termin: siparis.termin,
    paraBirimi: paraBirimi.data, kdvOrani: surum.kdvOrani ?? siparis.kdvOrani, odemeKosulu: surum.odemeKosulu ?? siparis.odemeKosulu,
    aciklama: siparis.aciklama, cezaOraniGun: siparis.cezaOraniGun, cezaTavaniOrani: siparis.cezaTavaniOrani, odemeVadesiGun: siparis.odemeVadesiGun,
    satirlar: satirlar.map(({ eslesti: _e, ...k }) => k), surum: g.siparisSurum, gerekce,
  }, true, g.surumNo);
  return { teklif: await teklifAyrintisi(db, id), siparisId };
}

const TEKLIF_KULLANIMDA = 'Teklif başka kayıtlarda kullanıldığı için silinemez.';

// 3419 a: yalnız sürümü olmayan teklif kalıcı silinir; açan ya da sipariş onay yetkilisi siler. Numara geri verilmez.
// Denetim kaydı aynı transaction'da, uç kaydının ekinde: no, firma, başlık, kalem ve taslak sayısı (Risk K4).
export async function teklifSil(
  db: Db, kullanici: Kullanici, id: number, surum: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<TeklifSilmeCevabi> {
  const mevcut = await kilitle(db, id);
  const yetki = silmeYetkisiReddi(mevcut.olusturan_id, kullanici.id, islemVarMi(kullanici, 'siparisler.onayla'));
  if (yetki !== null) throw yetkiYok(yetki);
  if (mevcut.surum !== surum) throw eskiSurum();
  const silme = silmeReddi({ durum: mevcut.durum, surumSayisi: await sorgular.teklifSurumSayisi(db, id) });
  if (silme !== null) throw gecersiz(silme);
  const baslik = await sorgular.teklifGetir(db, id);
  const silinecek = await sorgular.teklifSilinecekleri(db, id);
  // 3829 dilim 4a: RFQ'dan hazırlanmış teklif silinirse RFQ GO'ya döner; teklif yeniden hazırlanabilir.
  const rfq = await sorgular.rfqTeklifSilinince(db, id, kullanici.id);
  const projeler = await sorgular.teklifProjeleri(db, id);
  // Silmeyi engelleyen kayıtlar yerleriyle ve sayılarıyla iletiye eklenir (4632 a); ret bütün transaction'ı geri alır.
  // Ret yakalanıp aynı transaction'da sürdürülmez: satırlar önceden silindiği için kaybolurdu.
  await sorgular.teklifBagliSatirlariniSil(db, id);
  if (!(await korumaliSil(db, { tablo: 'siparisler_teklif', id, ileti: TEKLIF_KULLANIMDA, sil: () => sorgular.teklifSil(db, id) }))) throw bulunamadi(TEKLIF_YOK);
  // 4612 a (tur 2): silinen teklifin başka kayda bağlı olmayan projesi arşive gider; proje silinmez.
  await silinenTeklifProjeleri(db, projeler, kullanici.id);
  denetimEki([{
    islem: 'teklif-sil', teklif: id, no: mevcut.no, firma: mevcut.firma_id, baslik: baslik?.baslik ?? null, kalem: silinecek.kalem, taslak: silinecek.taslak, rfq,
  }]);
  return { id, no: mevcut.no };
}

// 3419 a: fiyatı verilmiş, siparişe dönmemiş teklif arşivlenir. Plandaki yeri kalkar, onay bildirimleri kapanır (K3);
// Logo'ya gitmemiş sürümü gönderim sırasında bekler ve arşivden çıkınca gider (K2). Logo'ya gitmiş kayıt Logo'da kalır (2963 a).
export async function teklifArsivle(db: Db, kullanici: Kullanici, id: number, g: TeklifArsivVerisi): Promise<TeklifAyrintisi> {
  const mevcut = await kilitleArsivDahil(db, id);
  const ret = arsivReddi(mevcut.durum, mevcut.arsivde);
  if (ret !== null) throw gecersiz(ret);
  await surumluYaz(db, id, () => sorgular.teklifArsivle(db, id, { surum: g.surum, kisiId: kullanici.id, neden: g.neden, not: g.not }));
  await yerTutaniKaldir(db, id);
  await bildirimKapat(db, { tur: 'siparisler.iskonto-onay-bekliyor', kaynakKimlik: String(id), karar: { sonuc: 'geri-cekildi', kisiId: kullanici.id } });
  await bildirimKapat(db, { tur: 'siparisler.termin-onay-bekliyor', kaynakKimlik: String(id), karar: { sonuc: 'geri-cekildi', kisiId: kullanici.id } });
  return teklifAyrintisi(db, id);
}

export async function teklifArsivdenCikar(db: Db, kullanici: Kullanici, id: number, g: { surum: number }): Promise<TeklifAyrintisi> {
  const mevcut = await kilitleArsivDahil(db, id);
  if (!mevcut.arsivde) throw gecersiz(ARSIVDE_DEGIL);
  await surumluYaz(db, id, () => sorgular.teklifArsivdenCikar(db, id, g.surum, kullanici.id));
  return teklifAyrintisi(db, id);
}

// Portal talep listesi (254 a): tek sorgu; boş dizide sorgu yok; olmayan kimlik haritada yok.
export async function teklifDurumlari(db: Db, idler: readonly number[]): Promise<Map<number, TeklifDurumu>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.teklifDurumlariniBul(db, tekil)).map((t) => [t.id, t.durum]));
}

// 4612 a: başlık ve kalem projesi sonradan değişir; başlık projesinin adı da buradan yazılır.
export async function teklifProjesiniDegistir(db: Db, kullanici: Kullanici, id: number, g: TeklifProjeVerisi): Promise<TeklifAyrintisi> {
  const mevcut = await kilitle(db, id);
  if (mevcut.surum !== g.surum) throw eskiSurum();
  await teklifProjesiDegistir(db, kullanici, id, mevcut, g);
  await surumluYaz(db, id, () => sorgular.teklifSurumuArtir(db, id, g.surum, kullanici.id));
  return teklifAyrintisi(db, id);
}

export async function teklifProjeSecenekleri(db: Db, firmaId: number): Promise<{ projeler: TeklifProjeSecenegi[] }> {
  return { projeler: await musteriProjeSecenekleri(db, firmaId) };
}
