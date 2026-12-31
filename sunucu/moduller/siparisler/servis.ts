import { TAKVIM_TERMINI_TAKVIMDEN, takvimReddi, takvimTermini } from '#paylasilan/teslim-takvimi.ts';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, UygulamaHatasi, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import type { SayfaliListe } from '#paylasilan/liste.ts';
import { type KarsilamaYolu, SIPARIS_OZETI_AY, YAKLASAN_TERMIN_GUN, logodanSiparisGovdesi, siparisEkleGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import { type BirlesikSiparisCevabi, type BirlesikSiparisSuzgeci, type LogoBekleyenBelge, type LogoEksigi, SIPARIS_KUMELERI, type SiparisKumesi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type {
  BirimSecenekleriCevabi, KalemRevizyonu, MalzemeSecenekleriCevabi, Siparis, LogodanSiparisVerisi, SiparisAyrintisi, SiparisOzetiCevabi, SiparisDurumu, TerminDagilimiCevabi, SiparisEkleVerisi, SiparisGuncelleVerisi, SiparisListesiSuzgeci, SiparisListeSatiri, SiparisRevizyonlariCevabi, SiparisRevizyonVerisi, SiparisSatiri,
} from '#paylasilan/sozlesme/siparisler.ts';
import { denemeIsaretliKimlikler, firmaKoduSecimi, numaraAl } from '../ayarlar/disari.ts';
import { bildirimGonder, bildirimKapat, kalanGun, kararMetni } from '../bildirim/disari.ts';
import { iadeEkli } from './iade/kurallar.ts';
import { kalemIadeleri, yerineAdaylari } from './iade/okuma.ts';
import { olayAlanlari } from '#paylasilan/sozlesme/bildirim-kural-sabitleri.ts';
import { logoTaslakKartAra, logoTaslakKartDurumlari, malzemeAra, malzemeOzetleri, malzemeSatinAlmaAyrintilari, malzemeYerlilikOranlari, revizyonBilgileri, satisBirimleri, type RevizyonBilgisi } from '../malzemeler/disari.ts';
import { beklenenTahsilatKaldir, beklenenTahsilatYaz } from '../finans/disari.ts';
import { firmaAdlari, firmaAdSirasi, firmaOzeti } from '../musteri-tedarikci/disari.ts';
import { kayitIzleri, kayitOnaylari, kisiAdlari, kisiAdSirasi } from '../kisiler/disari.ts';
import { siparisEpostasi } from './satis-epostasi-kurallar.ts';
import {
  bekleyenKumede, bekleyenSekmede, siparisEksigi, siparisListeSatiriFiyatsiz, FIRMA_YOK, MUSTERI_NO_KULLANILIYOR, siparisArsivReddi, NUMARA_UZUN, bagliTalepReddi, SATILAN_TURLER, SIPARIS_YOK, bagliEmirReddi, kapanisReddi, duzenlemeReddi, firmaReddi, fiyatEksikReddi, fiyatlariKoru, fiyatYazmaReddi, ticariSartReddi, gecisHedefi, gecisReddi, bagliSevkReddi,
  TAKVIM_SIPARIS_DURUMU, REVIZYON_DEGISIKLIK_YOK, eskiRevizyonReddi, degisiklikFiyatsiz, kilitliKalemReddi, bagliTakvimReddi, silinenBagliTakvimReddi, revizyonDegisiklikleri, revizyonGirdiReddi, revizyonReddi, kalemEklemeReddi, malzemeReddi, miktarReddi, KART_ONAY_BEKLIYOR, kartReddedildi, onayKartReddi, kalemKarsilamasi, karsilamaPartiReddi, partiReddi, reworkCesidiReddi, tarihAraligiReddi, terminDagilimi as terminAraliklari, tutarTasmaReddi,
  BAGLI_KALEM_PROJESI, EMIRLI_MUSTERI_DEGISMEZ,
} from './kurallar.ts';
import { bagliEmirler, bagliSevkler, bagliTalepler, kapanisEksikleri, emreBagliKalemler, emreBagliKalemlerOku, emreBagliTakvimSatirlari } from './bagli-emirler.ts';
import type { DurumKomutu, RevizyonDegisikligi, RevizyonHali } from './kurallar.ts';
import { siparisDegistiBildir, siparisIptalEdildiBildir, siparisKapandiBildir, siparisRevizeEdildiBildir, siparisOnaylandiBildir, siparisOnayiGeriAlindiBildir, type SiparisOnaylandiOlayi } from './siparis-olaylari.ts';
import { kalemBirimleriniUygula, kalemSiparisBirimi, korunanBirimFiyatlari, revizyonBirimleriniUygula, type TeklifBirimi } from './birim-servis.ts';
import { eslesenBelgeler, eslesenSiparisler, projeAdSirasi } from './liste-arama.ts';
import { adetDegisimiOnayi } from './siparis-adedi.ts';
import { adetDegisimi, partiMetni, takvimMetni } from './siparis-adedi-kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { BaslikAlanlari, SiparisKilidi, KalemSatiri, SiparisSatiri as BaslikSatiri } from './sorgular.ts';
import { birakilanProjeler, projeBilgileri, projeOzeti, satisProjeleriniKur, silinenTeklifProjeleri, siparisProjeleriniBagla } from './teklif-projesi.ts';

const KISITLAR = {
  siparisler_siparis_musteri_no_tekil: { ileti: MUSTERI_NO_KULLANILIYOR, alan: 'musteriSiparisNo' },
  siparisler_siparis_tarih_sirasi: { ileti: 'Termin sipariş tarihinden önce olamaz.', alan: 'termin' },
  siparisler_siparis_firma: { ileti: FIRMA_YOK, alan: 'firmaId' },
  siparisler_siparis_no_bicim: NUMARA_UZUN,
} as const;

async function kalemPartileri(db: Db, satirIdleri: number[]): Promise<Map<number, sorgular.PartiSatiri[]>> {
  const harita = new Map<number, sorgular.PartiSatiri[]>();
  for (const p of await sorgular.partileriGetir(db, satirIdleri)) harita.set(p.satir_id, [...(harita.get(p.satir_id) ?? []), p]);
  return harita;
}

async function kalemTakvimleri(db: Db, satirIdleri: number[]): Promise<Map<number, sorgular.TakvimSatiri[]>> {
  const harita = new Map<number, sorgular.TakvimSatiri[]>();
  for (const t of await sorgular.takvimleriGetir(db, satirIdleri)) harita.set(t.satir_id, [...(harita.get(t.satir_id) ?? []), t]);
  return harita;
}

const takvimCevabi = (l: readonly sorgular.TakvimSatiri[] | undefined) => (l ?? []).map((t) => ({ id: t.id, sira: t.sira, adet: t.adet, termin: t.termin }));

async function cevir(db: Db, satirlar: BaslikSatiri[]): Promise<Siparis[]> {
  const adlar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  const projeler = await projeBilgileri(db, satirlar.map((s) => s.proje_id ?? null));
  const arsivleyenler = await kisiAdlari(db, satirlar.flatMap((s) => (s.arsivleyen_id === null ? [] : [s.arsivleyen_id])));
  return satirlar.map((s) => ({
    id: s.id, no: s.no, durum: s.durum, firmaId: s.firma_id, firmaAd: adlar.get(s.firma_id) ?? null, firmaKodu: s.firma_kodu,
    musteriSiparisNo: s.musteri_siparis_no, siparisTarihi: s.siparis_tarihi, termin: s.termin, paraBirimi: s.para_birimi,
    kdvOrani: s.kdv_orani, odemeKosulu: s.odeme_kosulu, aciklama: s.aciklama, araToplam: s.ara_toplam, kdvTutari: s.kdv_tutari,
    genelToplam: s.genel_toplam, cezaOraniGun: s.gecikme_ceza_orani, cezaTavaniOrani: s.ceza_tavani_orani, odemeVadesiGun: s.odeme_vadesi_gun, iptalNedeni: s.iptal_nedeni, olusturma: s.olusturma, guncelleme: s.guncelleme,
    onayZamani: s.onay_zamani, surum: s.surum, topluYukleme: s.toplu ?? false, logoBaglanacak: s.logo_baglanacak ?? false,
    arsiv: s.arsiv_an === null ? null : { an: s.arsiv_an, kisi: s.arsivleyen_id === null ? null : (arsivleyenler.get(s.arsivleyen_id) ?? null) },
    proje: s.proje_id === null || s.proje_id === undefined ? null : projeOzeti(projeler.get(s.proje_id)),
  }));
}

// Listenin "Açan / düzenleyen" ve "Onaylayan" sütunları. Onay geri alınınca satırdaki onaylayan silinir; kapanan ve iptal edilen siparişte kalır.
async function kisiBilgileri(db: Db, satirlar: readonly BaslikSatiri[]): Promise<{ iz: KayitIzi; onaylar: KayitOnayi[] }[]> {
  const izler = await kayitIzleri(db, satirlar.map((s) => ({ acanId: s.olusturan_id, acilis: s.olusturma, duzenleyenId: s.guncelleyen_id, duzenleme: s.guncelleme })));
  const onaylar = await kayitOnaylari(db, satirlar.map((s) => (s.onaylayan_id === null ? [] : [{ kisiId: s.onaylayan_id, zaman: s.onay_zamani }])));
  return satirlar.map((_s, i) => ({ iz: izler[i]!, onaylar: onaylar[i]! }));
}

async function kalemleriCevir(db: Db, kalemler: KalemSatiri[]): Promise<SiparisSatiri[]> {
  const nolar = kalemler.map((k) => k.malzeme_no);
  const kartlar = await malzemeOzetleri(db, nolar);
  const ayrintilar = await malzemeSatinAlmaAyrintilari(db, nolar);
  const partiler = await kalemPartileri(db, kalemler.map((k) => k.id));
  const takvimler = await kalemTakvimleri(db, kalemler.map((k) => k.id));
  const bagli = await emreBagliKalemlerOku(db, kalemler.map((k) => k.id));
  const revizyonlar = await revizyonBilgileri(db, nolar);
  const logoTaslaklari = await logoTaslakKartDurumlari(db, nolar);
  const projeler = await projeBilgileri(db, kalemler.map((k) => k.proje_id));
  return kalemler.map((k) => {
    const kart = kartlar.get(k.malzeme_no);
    const logoTaslak = logoTaslaklari.get(k.malzeme_no);
    return {
      id: k.id, sira: k.sira, malzemeNo: k.malzeme_no, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null,
      aciklamalar: ayrintilar.get(k.malzeme_no)?.aciklamalar ?? [], birim: kart?.birim ?? null,
      miktar: k.miktar, birimFiyat: k.birim_fiyat, tutar: k.tutar, termin: k.termin, aciklama: k.aciklama,
      partiler: (partiler.get(k.id) ?? []).map((p) => ({ id: p.id, emirTuru: p.emir_turu, adet: p.adet, rotaId: p.rota_id })),
      teslimTakvimi: takvimCevabi(takvimler.get(k.id)),
      karsilama: k.karsilama,
      emreBagli: bagli.has(k.id),
      revizyon: kalemRevizyonu(k.malzeme_no, revizyonlar.get(k.malzeme_no)),
      eskiRevizyonGerekcesi: k.eski_revizyon_gerekcesi,
      siparisBirimi: kalemSiparisBirimi(k),
      kartUyarisi: logoTaslak === undefined ? null : logoTaslak === 'bekliyor' ? KART_ONAY_BEKLIYOR : kartReddedildi(kart?.kod ?? String(k.malzeme_no)),
      proje: k.proje_id === null ? null : projeOzeti(projeler.get(k.proje_id)),
    };
  });
}

const kalemRevizyonu = (no: number, r: RevizyonBilgisi | undefined): KalemRevizyonu | null => (r === undefined ? null : {
  etiket: r.etiket, yururlukte: r.yururlukteki.no === no, yururluktekiNo: r.yururlukteki.no, yururluktekiKodu: r.yururlukteki.stokKodu, yururluktekiEtiketi: r.yururlukteki.etiket,
});

// 4827: fazlayı sevkiyat hesaplar ve siparişleri ithal eder; okuma çözücüyle gelir (kablolama).
export type FazlaliSiparisCozucusu = (db: Db) => Promise<number[]>;
let fazlaliSiparisler: FazlaliSiparisCozucusu | null = null;
export const fazlaliSiparisCozucusu = (c: FazlaliSiparisCozucusu | null): void => { fazlaliSiparisler = c; };
async function fazlalilar(db: Db): Promise<number[]> {
  if (fazlaliSiparisler === null) throw new Error('Fazla süzgeci için sevkiyat çözücüsü kayıtlı değil (kablolama/siparisler.ts).');
  return fazlaliSiparisler(db);
}

// `kullanici` yalnız tutara göre sıralamada gerekir; başka modüllerin okuması onsuz çağırır.
export async function siparisListesi(db: Db, sorgu: SiparisListesiSuzgeci, kullanici?: Kullanici): Promise<SayfaliListe<Siparis>> {
  const suzgec = {
    eslesen: await eslesenSiparisler(db, sorgu.ara), durum: sorgu.durum ?? null, firmaId: sorgu.firmaId ?? null, gizli: await denemeIsaretliKimlikler(db, 'siparis'),
    arsiv: sorgu.arsiv === undefined ? null : sorgu.arsiv === 'evet', malzemeNo: sorgu.malzemeNo ?? null,
    yalniz: sorgu.fazla === undefined ? null : await fazlalilar(db),
  };
  const firmaSirasi = sorgu.sirala === 'firma' ? await firmaAdSirasi(db) : [];
  const projeSirasi = sorgu.sirala === 'proje' ? await projeAdSirasi(db, 'siparis') : [];
  const kisiSirasi = sorgu.sirala === 'onaylayan' ? await kisiAdSirasi(db) : [];
  return sayfaliListe(sorgu, {
    say: () => sorgular.siparisSay(db, suzgec),
    satirlar: async (dilim) => cevir(db, await sorgular.siparisSatirlari(db, suzgec, sorgu, { firmaSirasi, projeSirasi, kisiSirasi, kullanici }, dilim)),
  });
}

// Satış siparişleri ekranı kalem kalem gösterir (4457); disari'daki liste (finans, kalite, ortak dosyalar) kalem okumaz.
export async function siparisListesiKalemli(db: Db, sorgu: SiparisListesiSuzgeci, kullanici: Kullanici): Promise<SayfaliListe<SiparisListeSatiri>> {
  const liste = await siparisListesi(db, sorgu, kullanici);
  return { ...liste, satirlar: await kalemleriyle(db, liste.satirlar) };
}

async function kalemleriyle(db: Db, siparisler: readonly Siparis[]): Promise<SiparisListeSatiri[]> {
  const kalemler = await sorgular.siparislerinKalemleri(db, siparisler.map((s) => s.id));
  const kartlar = await malzemeOzetleri(db, kalemler.map((k) => k.malzeme_no));
  const projeler = await projeBilgileri(db, kalemler.map((k) => k.proje_id));
  const siparise = new Map<number, SiparisListeSatiri['kalemler'] & object>();
  for (const k of kalemler) {
    const kart = kartlar.get(k.malzeme_no);
    const b = kalemSiparisBirimi(k);
    const dizi = siparise.get(k.siparis_id) ?? [];
    dizi.push({
      id: k.id, sira: k.sira, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null, birim: kart?.birim ?? null,
      miktar: k.miktar, birimFiyat: k.birim_fiyat, tutar: k.tutar, termin: k.termin,
      siparisBirimi: b === null ? null : { ad: b.ad, miktar: b.miktar, birimFiyat: b.birimFiyat },
      proje: k.proje_id === null ? null : projeOzeti(projeler.get(k.proje_id)),
    });
    siparise.set(k.siparis_id, dizi);
  }
  return siparisler.map((s) => ({ ...s, kalemler: siparise.get(s.id) ?? [] }));
}

// 4763 S2: siparişler ile eksiği yüzünden henüz sipariş olmamış Logo belgeleri tek listede. Belgeleri Logo tarafı verir (kablolama; bu modül
// logoyu ithal etmez). Belge yalnız "Tümü" ve "İptal" sekmesinde ve çiplerde görünür; öteki sekmeler gerçek siparişin durumudur.
export type BekleyenLogoTuru = 'satis-siparisi' | 'satis-teklifi';
export type BekleyenLogoBelgeleriOkuyucu = (db: Db, tur: BekleyenLogoTuru, g: { ara: string; firmaId: number | null; fiyatGorur: boolean }) => Promise<{ belgeler: LogoBekleyenBelge[]; senkronOncesi: number }>;
// Sipariş ya da teklif kimliği -> Logo'da kalan satırlarının ve sonradan değiştiğinin özeti.
export type SiparisLogoEksigiOkuyucu = (db: Db, tur: BekleyenLogoTuru) => Promise<ReadonlyMap<number, LogoEksigi>>;
let bekleyenOkuyucu: BekleyenLogoBelgeleriOkuyucu | null = null;
let logoEksigiOkuyucu: SiparisLogoEksigiOkuyucu | null = null;
export function bekleyenLogoBelgeleriOkuyucuKaydet(o: BekleyenLogoBelgeleriOkuyucu | null): void { bekleyenOkuyucu = o; }
export function siparisLogoEksigiOkuyucuKaydet(o: SiparisLogoEksigiOkuyucu | null): void { logoEksigiOkuyucu = o; }

export async function logoBekleyenleri(
  db: Db, tur: BekleyenLogoTuru, g: Parameters<BekleyenLogoBelgeleriOkuyucu>[2],
): Promise<{ belgeler: LogoBekleyenBelge[]; senkronOncesi: number; eksikler: ReadonlyMap<number, LogoEksigi> }> {
  if (bekleyenOkuyucu === null || logoEksigiOkuyucu === null) throw new Error('Bekleyen Logo belgeleri kaynağı kayıtlı değil (kablolama).');
  return { ...await bekleyenOkuyucu(db, tur, g), eksikler: await logoEksigiOkuyucu(db, tur) };
}

export async function birlesikSiparisListesi(db: Db, sorgu: BirlesikSiparisSuzgeci, fiyatGorur: boolean, kullanici: Kullanici): Promise<BirlesikSiparisCevabi> {
  const suzgec = {
    eslesen: await eslesenSiparisler(db, sorgu.ara), durum: sorgu.durum ?? null, firmaId: sorgu.firmaId ?? null, gizli: await denemeIsaretliKimlikler(db, 'siparis'),
    arsiv: sorgu.arsiv === undefined ? null : sorgu.arsiv === 'evet', malzemeNo: null,
    yalniz: sorgu.fazla === undefined ? null : await fazlalilar(db),
  };
  const { belgeler, senkronOncesi, eksikler } = await logoBekleyenleri(db, 'satis-siparisi', { ara: '', firmaId: suzgec.firmaId, fiyatGorur });
  // Sipariş olmamış belgenin sevki yoktur; fazla süzgecinde görünmez.
  const sekmede = (sorgu.kaynak === 'core' || sorgu.fazla !== undefined ? [] : eslesenBelgeler(belgeler, sorgu.ara)).filter((b) => bekleyenSekmede(b, suzgec.durum, suzgec.arsiv === true));
  const kaynak = (kume: SiparisKumesi | null): sorgular.BirlesikKaynak => ({
    suzgec, logodan: sorgu.kaynak === undefined ? null : sorgu.kaynak === 'logo', siparislerDahil: kume === null || kume === 'eksik', eksikliler: kume === 'eksik' ? [...eksikler.keys()] : null,
    belgeler: sekmede.filter((b) => kume === null || bekleyenKumede(b, kume)).map((b) => ({
      logoKayitNo: b.logoKayitNo, no: b.no ?? b.logoNo, tarih: b.tarih, termin: b.termin, hal: b.hal, tutar: b.net, paraBirimi: b.paraBirimi,
      firmaId: b.coreFirma?.id ?? null, firma: b.cariAdi ?? b.cariKodu, musteriSiparisNo: b.musteriSiparisNo,
    })),
  });
  const secilen = kaynak(sorgu.kume ?? null);
  const firmalar = sorgu.sirala === 'firma' ? await firmaAdlari(db, await firmaAdSirasi(db)) : new Map<number, string>();
  const projeSirasi = sorgu.sirala === 'proje' ? await projeAdSirasi(db, 'siparis') : [];
  const kisiSirasi = sorgu.sirala === 'onaylayan' ? await kisiAdSirasi(db) : [];
  const liste = await sayfaliListe(sorgu, {
    say: () => sorgular.birlesikSay(db, secilen),
    satirlar: (dilim) => sorgular.birlesikAnahtarlar(db, secilen, sorgu, { firmalar, projeSirasi, kisiSirasi, kullanici }, dilim),
  });
  const idler = liste.satirlar.filter((a) => a > 0);
  const ham = await sorgular.siparislerKimlikle(db, idler);
  const kisiler = await kisiBilgileri(db, ham);
  const siparisler = new Map((await kalemleriyle(db, await cevir(db, ham))).map((s, i) => [s.id, { ...s, ...kisiler[i]! }]));
  const logodan = await sorgular.logodanAlinanlar(db, idler);
  const acilan = await sorgular.logodanAcilanlar(db, 'siparis', idler);
  const bekleyen = new Map(sekmede.map((b) => [b.logoKayitNo, b]));
  const satirlar = liste.satirlar.flatMap((a): BirlesikSiparisCevabi['satirlar'] => {
    if (a < 0) { const b = bekleyen.get(-a); return b === undefined ? [] : [{ ...b, kaynak: 'logo' }]; }
    const s = siparisler.get(a);
    if (s === undefined) return [];
    const fiyatsiz = fiyatGorur && s.durum === 'taslak' && logodan.has(s.id) ? (s.kalemler ?? []).filter((k) => k.birimFiyat === null).length : 0;
    return [{ ...(fiyatGorur ? s : siparisListeSatiriFiyatsiz(s)), kaynak: 'core', logodanAlindi: acilan.has(s.id), eksik: siparisEksigi(eksikler.get(s.id) ?? null, fiyatsiz, s.termin === null && (s.durum === 'taslak' || s.durum === 'onayli')) }];
  });
  const kumeler = [];
  for (const deger of SIPARIS_KUMELERI) kumeler.push({ deger, sayi: await sorgular.birlesikSay(db, kaynak(deger)) });
  return { ...liste, satirlar, kumeler, senkronOncesi };
}

// 3478-3: bildirim kuralının koşul alanları. Tutar yalnız koşulda kullanılır, bildirim metnine yazılmaz (bildirim modülü denetler).
const kuralAlanlari = (s: SiparisAyrintisi) => olayAlanlari('siparisler.onay-bekliyor', {
  firma: s.firmaAd, tutar: s.genelToplam, para_birimi: s.paraBirimi, termine_kalan_gun: kalanGun(s.termin, Date.now()),
});

export async function siparisAyrintisi(db: Db, id: number): Promise<SiparisAyrintisi> {
  const satir = await sorgular.siparisGetir(db, id);
  if (satir === null) throw bulunamadi(SIPARIS_YOK);
  const [siparis] = await cevir(db, [satir]);
  if (siparis === undefined) throw new Error('Sipariş çevrilemedi');
  const onaylayan = satir.onaylayan_id === null ? null : (await kisiAdlari(db, [satir.onaylayan_id])).get(satir.onaylayan_id) ?? null;
  return {
    ...siparis, onaylayan, satirlar: await kalemleriCevir(db, await sorgular.kalemler(db, id)), logodanAlindi: (await sorgular.logodanAcilanlar(db, 'siparis', [id])).has(id),
  };
}

async function firmayiDenetle(db: Db, firmaId: number, mevcut: number | null): Promise<void> {
  const ret = firmaReddi(await firmaOzeti(db, firmaId), firmaId, mevcut);
  if (ret !== null) throw dogrulama(ret, 'firmaId');
}

// `kayitliKartlar`: siparişte zaten kayıtlı kalemlerin kartları; onlar sonradan eskiye düşse de kalemi durdurmaz (3438 a). `kayitliReworklu`: çeşidinde
// "Rework" kayıtlı kalemler; tür yeni kayda kapalıdır ama eski kalem başka alanı değişince takılmaz.
// Kalemleri yazılacak haliyle döner: karşılama yolu kart türüne göre tamamlanır (SIP-43); yürürlükteki karttaki gerekçe silinir (eski gerekçe yeni kartla kalmaz).
async function kalemleriDenetle<T extends SiparisEkleVerisi['satirlar'][number]>(
  db: Db, g: Omit<LogodanSiparisVerisi, 'satirlar'> & { satirlar: T[] }, kayitliKartlar: ReadonlySet<number> = new Set(),
  kayitliReworklu: ReadonlySet<number> = new Set(),
): Promise<T[]> {
  const kartlar = await malzemeOzetleri(db, g.satirlar.map((s) => s.malzemeNo));
  const revizyonlar = await revizyonBilgileri(db, g.satirlar.map((s) => s.malzemeNo));
  const logoTaslaklari = await logoTaslakKartDurumlari(db, g.satirlar.map((s) => s.malzemeNo));
  const satirlar = g.satirlar.map((s, i) => {
    const kart = kartlar.get(s.malzemeNo) ?? null;
    const ret = malzemeReddi(kart, logoTaslaklari.get(s.malzemeNo) ?? null);
    if (ret !== null) throw dogrulama(ret, `satirlar.${i}.malzemeNo`);
    const miktar = miktarReddi(kart?.birim ?? null, s.miktar);
    if (miktar !== null) throw dogrulama(miktar, `satirlar.${i}.miktar`);
    const karsilama = kalemKarsilamasi(kart?.tur ?? null, s.karsilama);
    const parti = karsilamaPartiReddi(karsilama, s.partiler ?? []) ?? partiReddi(kart?.birim ?? null, s.miktar, s.partiler ?? [])
      ?? reworkCesidiReddi(s.partiler ?? [], kayitliReworklu.has((s as { id?: number | undefined }).id ?? 0));
    if (parti !== null) throw dogrulama(parti, `satirlar.${i}.partiler`);
    const r = kalemRevizyonu(s.malzemeNo, revizyonlar.get(s.malzemeNo));
    const rev = eskiRevizyonReddi(r === null ? null : { ...r, kod: kart?.kod ?? null }, s.eskiRevizyonGerekcesi ?? null, kayitliKartlar.has(s.malzemeNo));
    if (rev !== null) throw dogrulama(rev, `satirlar.${i}.eskiRevizyonGerekcesi`);
    // 4323 a (Risk t2): takvimli kalemin termini kayıtta en geç takvim günü olarak yazılır; plan, sevkiyat ve raporlar sütunu okur.
    const takvim = s.teslimTakvimi ?? [];
    const takvimRet = takvimReddi(s.miktar, takvim, s.termin ?? null);
    if (takvimRet !== null) throw dogrulama(takvimRet, `satirlar.${i}.teslimTakvimi`);
    return { ...s, karsilama, ...(takvim.length === 0 ? {} : { termin: takvimTermini(takvim) }) };
  });
  const tarih = tarihAraligiReddi(tesisGunu(Date.now()), { ...g, satirlar });
  if (tarih !== null) throw dogrulama(tarih.mesaj, tarih.alan);
  const tasma = tutarTasmaReddi(g.kdvOrani, g.satirlar);
  if (tasma !== null) throw dogrulama(tasma.mesaj, tasma.alan);
  return satirlar.map((s) => {
    const r = revizyonlar.get(s.malzemeNo);
    return r === undefined || r.yururlukteki.no === s.malzemeNo ? { ...s, eskiRevizyonGerekcesi: null } : s;
  });
}

const baslik = (g: LogodanSiparisVerisi): BaslikAlanlari => ({
  firmaId: g.firmaId, musteriSiparisNo: g.musteriSiparisNo, siparisTarihi: g.siparisTarihi, termin: g.termin,
  paraBirimi: g.paraBirimi, kdvOrani: g.kdvOrani, odemeKosulu: g.odemeKosulu, aciklama: g.aciklama,
  cezaOraniGun: g.cezaOraniGun, cezaTavaniOrani: g.cezaTavaniOrani, odemeVadesiGun: g.odemeVadesiGun,
});

const kayitliTicariSart = (m: SiparisKilidi) => ({ cezaOraniGun: m.gecikme_ceza_orani, cezaTavaniOrani: m.ceza_tavani_orani, odemeVadesiGun: m.odeme_vadesi_gun });

// `fiyatYazar` uçta `siparisler.fiyat-oku`dan gelir (201 a); disari çağıranlar (Portal) fiyatı kendi yetkisiyle yazar.
// `devralinanFirmaKodu`: tekliften dönüşümde teklifin kodu; sonradan pasife alınmış olsa da sipariş onu taşır (3399 a).
// `bildirimsiz`: toplu yükleme (3455-3) yüzlerce siparişte "onay bekliyor" bildirimi göndermez.
// 4341 D5: tekliften dönüşte kalem satış birimini (teklifBirimi) taşır; uçtan gelen gövdede bu alan yoktur (sözleşme bilinmeyeni atar).
// 4612 a: tekliften dönüşte teklifin başlık ve kalem projeleri (kalem sırasıyla) sürer; yeni proje açılmaz.
type EklenecekSiparis = Omit<LogodanSiparisVerisi, 'satirlar'> & {
  satirlar: (SiparisEkleVerisi['satirlar'][number] & { teklifBirimi?: TeklifBirimi | null })[];
  devralinanProjeler?: { baslik: number | null; kalemler: readonly (number | null)[] } | undefined;
  // 4763: belge beklerken ayrılmış numara; bu arada kullanıldıysa sipariş yeni numara alır.
  ayrilanNo?: string | undefined;
  // 4763: yalnız Logo'dan alma açar; termini boş olabilen tek yol.
  logodan?: boolean;
};

// 4612 a: siparişin projesinin adı verilmezse müşterinin sipariş numarası, yoksa siparişin numarası; kalem ayrı projesi kalem sırasıyla.
const kalemProjeAdlari = <T extends { projeId?: number | null | undefined; ayriProje?: boolean | undefined }>(satirlar: readonly T[]) =>
  satirlar.map((s, i) => ({ projeId: s.projeId, ayriProje: s.ayriProje, tanim: `Kalem ${String(i + 1)}` }));

// SIP-EP-1 (4686): siparişin e-posta ayrıntısı; işlemi yapan kişinin adıyla.
const siparisEpostaEki = async (db: Db, kullanici: Kullanici, s: SiparisAyrintisi) => ({ ayrinti: siparisEpostasi(s, (await kisiAdlari(db, [kullanici.id])).get(kullanici.id) ?? null) });

const yeniSiparisNo = (db: Db, firmaKodu: string | null): Promise<string> =>
  numaraAl(db, 'siparisler.siparis-no', { alanlar: { FIRMA: firmaKodu }, varMi: (n) => sorgular.siparisNoVarMi(db, n) });
// 4763: Logo'dan eksik gelen siparişe kaydı açılmadan numara ayrılır (varsayılan firma koduyla, siparişlerin ortak sayacından).
export const siparisNoAyir = async (db: Db): Promise<string> => yeniSiparisNo(db, await firmaKoduSecimi(db, undefined, 'firmaKodu', null));

export async function siparisEkle(
  db: Db, kullanici: Kullanici, g: EklenecekSiparis, fiyatYazar = true, devralinanFirmaKodu: string | null = null, bildirimsiz = false,
): Promise<SiparisAyrintisi> {
  const fiyatRet = fiyatYazmaReddi(fiyatYazar, g.satirlar) ?? ticariSartReddi(fiyatYazar, g);
  if (fiyatRet !== null) throw yetkiYok(fiyatRet);
  await firmayiDenetle(db, g.firmaId, null);
  const satirlar = await kalemleriDenetle(db, { ...g, satirlar: await kalemBirimleriniUygula(db, g.satirlar) });
  // 3399 a: seçilmediyse varsayılan kod; numara bu kodla verilir.
  const firmaKodu = await firmaKoduSecimi(db, g.firmaKodu, 'firmaKodu', devralinanFirmaKodu);
  const ayrilan = g.ayrilanNo === undefined || await sorgular.siparisNoVarMi(db, g.ayrilanNo) ? null : g.ayrilanNo;
  const no = ayrilan ?? await yeniSiparisNo(db, firmaKodu);
  const id = await kisitKorumali(KISITLAR, () => sorgular.siparisEkle(db, no, { ...baslik(g), firmaKodu, logoTerminsiz: g.logodan === true && g.termin === null }, kullanici.id));
  const projeler = g.devralinanProjeler !== undefined && g.devralinanProjeler.baslik !== null
    ? { baslik: g.devralinanProjeler.baslik, kalemler: satirlar.map((_, i) => g.devralinanProjeler?.kalemler[i] ?? g.devralinanProjeler?.baslik ?? null) }
    : await satisProjeleriniKur(db, kullanici.id, {
      firmaId: g.firmaId, projeId: g.projeId, projeAdi: g.projeAdi, belgeAdi: g.musteriSiparisNo ?? no, satirlar: kalemProjeAdlari(g.satirlar),
    }, { baslikProjesi: null, kalemler: new Set() });
  await sorgular.siparisProjeYaz(db, id, projeler.baslik);
  await sorgular.kalemleriYaz(db, id, satirlar.map((s, i) => ({ ...s, projeId: projeler.kalemler[i] ?? null })));
  await siparisProjeleriniBagla(db, id, [projeler.baslik, ...projeler.kalemler], kullanici.id);
  await siparisDegistiBildir(db, { siparisId: id, kullanici });
  // Ayrı "onaya gönder" durumu yok: taslak açılınca onay bekler; tekliften dönüşüm de buradan geçer.
  const sonuc = await siparisAyrintisi(db, id);
  if (!bildirimsiz) await bildirimGonder(db, {
    tur: 'siparisler.onay-bekliyor', kayitNo: no, baslik: `Onay bekleyen sipariş: ${no}`, yol: `/siparisler/${id}`, kaynakKimlik: String(id), haric: kullanici.id,
    alanlar: kuralAlanlari(sonuc), eposta: await siparisEpostaEki(db, kullanici, sonuc),
  });
  return sonuc;
}

export type TaslakSiparisVerisi = {
  firmaId: number;
  termin: string;
  satirlar: { malzemeNo: number; miktar: string; termin?: string | null; aciklama?: string | null }[];
  kdvOrani?: string;
  aciklama?: string | null;
};

// Plan stüdyosundaki acil sipariş (286 b, 287 b): müşteri seçilir; fiyat boş kalır, Siparişler'de girilip onaylanır.
// Firma kartında KDV yok; verilmezse sipariş formunun varsayılanı. Doğrulama uçtakiyle aynı sözleşmeden geçer.
export async function taslakSiparisAc(db: Db, kullanici: Kullanici, g: TaslakSiparisVerisi): Promise<SiparisAyrintisi> {
  const govde = siparisEkleGovdesi.safeParse({
    firmaId: g.firmaId, siparisTarihi: tesisGunu(Date.now()), termin: g.termin, kdvOrani: g.kdvOrani ?? '20', aciklama: g.aciklama ?? null,
    satirlar: g.satirlar.map((s) => ({ ...s, birimFiyat: null })),
  });
  if (!govde.success) {
    const ilk = govde.error.issues[0];
    throw dogrulama(ilk?.message ?? 'Sipariş geçersiz.', ilk?.path.join('.'));
  }
  return siparisEkle(db, kullanici, govde.data);
}

async function kilitle(db: Db, id: number): Promise<SiparisKilidi> {
  const mevcut = await sorgular.siparisKilitle(db, id);
  if (mevcut === null) throw bulunamadi(SIPARIS_YOK);
  return mevcut;
}

export async function siparisGuncelle(
  db: Db, kullanici: Kullanici, id: number, g: SiparisGuncelleVerisi, fiyatYazar = true,
): Promise<SiparisAyrintisi> {
  const fiyatRet = fiyatYazmaReddi(fiyatYazar, g.satirlar) ?? ticariSartReddi(fiyatYazar, g);
  if (fiyatRet !== null) throw yetkiYok(fiyatRet);
  const mevcut = await kilitle(db, id);
  const ret = duzenlemeReddi(mevcut.durum);
  if (ret !== null) throw gecersiz(ret);
  const kayitlilar = await sorgular.kalemler(db, id);
  const onceki = kayitlilar.map((k) => ({
    malzemeNo: k.malzeme_no, miktar: k.miktar, birimFiyat: k.birim_fiyat, termin: k.termin, aciklama: k.aciklama,
  }));
  const birimli = await kalemBirimleriniUygula(db, g.satirlar, new Set(kayitlilar.flatMap((k) => (k.siparis_birimi_id === null ? [] : [k.siparis_birimi_id]))));
  const satirlar = fiyatYazar ? birimli : korunanBirimFiyatlari(kayitlilar, fiyatlariKoru(onceki, birimli));
  // SIP-19 (3254 a): onayı geri alınmış siparişte emre bağlı kalem kilitlidir; yalnız termini değişir.
  const kilitli = await emreBagliKalemler(db, kayitlilar.map((k) => k.id));
  if (kilitli.size > 0) {
    const partiler = await kalemPartileri(db, [...kilitli]);
    const kayitli = kayitlilar.map((k) => ({
      id: k.id, sira: k.sira, malzemeNo: k.malzeme_no, miktar: k.miktar, birimFiyat: k.birim_fiyat, aciklama: k.aciklama,
      partiler: (partiler.get(k.id) ?? []).map((p) => ({ emirTuru: p.emir_turu, adet: p.adet, rotaId: p.rota_id })), karsilama: k.karsilama,
    }));
    const kilit = kilitliKalemReddi(kayitli, kilitli, satirlar);
    if (kilit !== null) throw new UygulamaHatasi('CAKISMA', kilit.mesaj, { alan: kilit.alan });
    const takvim = [...(await kalemTakvimleri(db, [...kilitli])).values()].flat();
    const bagliTakvim = bagliTakvimReddi(takvim, await emreBagliTakvimSatirlari(db, takvim.map((t) => t.id)), satirlar);
    if (bagliTakvim !== null) throw new UygulamaHatasi('CAKISMA', bagliTakvim.mesaj, { alan: bagliTakvim.alan });
  }
  const silinecek = [...(await kalemTakvimleri(db, kayitlilar.flatMap((k) => (kilitli.has(k.id) ? [] : [k.id])))).values()].flat();
  const silinenBagli = silinenBagliTakvimReddi(silinecek, await emreBagliTakvimSatirlari(db, silinecek.map((t) => t.id)), satirlar);
  if (silinenBagli !== null) throw new UygulamaHatasi('CAKISMA', silinenBagli.mesaj, { alan: silinenBagli.alan });
  await firmayiDenetle(db, g.firmaId, mevcut.firma_id);
  const denetli = await kalemleriDenetle(db, { ...g, satirlar }, new Set(kayitlilar.map((k) => k.malzeme_no)),
    new Set([...(await kalemPartileri(db, kayitlilar.map((k) => k.id)))].flatMap(([k, p]) => (p.some((x) => x.emir_turu === 'rework') ? [k] : []))));
  // 4612 a: emre bağlı kalemin projesi değişmez (emir ve maliyet o projededir); müşteri değişince yeni müşteriye proje açılır.
  const kayitliProje = new Map(kayitlilar.map((k) => [k.id, k.proje_id]));
  // Proje gönderilmezse kayıtlı proje kalır; ayrı proje istenirse (proje gönderilmese de) reddedilir, yoksa açılan proje boşa kalırdı.
  g.satirlar.forEach((s, i) => {
    if (s.id === undefined || !kilitli.has(s.id)) return;
    const baska = s.projeId !== undefined && s.projeId !== null && s.projeId !== kayitliProje.get(s.id);
    if (s.ayriProje === true || baska) throw dogrulama(BAGLI_KALEM_PROJESI, `satirlar.${String(i)}.projeId`);
  });
  const ayniMusteri = g.firmaId === mevcut.firma_id;
  // Risk D3 not 3: emre bağlı kalem eski müşterinin projesinde kalırdı; emir ve maliyet iki müşteriye bölünmesin diye müşteri değişmez.
  if (!ayniMusteri && kilitli.size > 0) throw dogrulama(EMIRLI_MUSTERI_DEGISMEZ, 'firmaId');
  const projeler = await satisProjeleriniKur(db, kullanici.id, {
    firmaId: g.firmaId, projeId: g.projeId, projeAdi: g.projeAdi, belgeAdi: g.musteriSiparisNo ?? mevcut.no,
    satirlar: kalemProjeAdlari(g.satirlar.map((s) => (s.id !== undefined && kilitli.has(s.id) ? { ...s, projeId: kayitliProje.get(s.id) ?? null } : s))),
  }, {
    baslikProjesi: ayniMusteri ? mevcut.proje_id : null,
    kalemler: new Set(ayniMusteri ? kayitlilar.flatMap((k) => (k.proje_id === null ? [] : [k.proje_id])) : []),
  });
  const kalemProjeleri = denetli.map((s, i) => (s.id !== undefined && kilitli.has(s.id) ? (kayitliProje.get(s.id) ?? null) : (projeler.kalemler[i] ?? null)));
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.siparisGuncelle(db, id, fiyatYazar ? baslik(g) : { ...baslik(g), ...kayitliTicariSart(mevcut) }, g.surum, kullanici.id),
    varMi: () => sorgular.siparisVarMi(db, id),
    bulunamadiIletisi: SIPARIS_YOK,
  }));
  await sorgular.siparisProjeYaz(db, id, projeler.baslik);
  await sorgular.kalemleriYaz(db, id, denetli.map((s, i) => ({ ...s, projeId: kalemProjeleri[i] ?? null })), kilitli);
  // Bırakılan proje (müşteri değişti, başka proje seçildi): bu siparişin yazdığı bağ kalkar, proje silinen teklifin kuralıyla arşive gider (bağlıysa kalır).
  const birakilan = birakilanProjeler([mevcut.proje_id, ...kayitlilar.map((k) => k.proje_id)], [projeler.baslik, ...kalemProjeleri]);
  await siparisProjeleriniBagla(db, id, [projeler.baslik, ...kalemProjeleri], kullanici.id, birakilan);
  await silinenTeklifProjeleri(db, birakilan, kullanici.id);
  await siparisDegistiBildir(db, { siparisId: id, kullanici });
  return siparisAyrintisi(db, id);
}

const ACANA_HABER = {
  onayla: { tur: 'siparisler.siparis-onaylandi', ad: 'Onaylanan' },
  iptal: { tur: 'siparisler.siparis-iptal-edildi', ad: 'İptal edilen' },
  'geri-al': { tur: 'siparisler.siparis-onayi-geri-alindi', ad: 'Onayı geri alınan' },
} as const;

export async function durumDegistir(
  db: Db, kullanici: Kullanici, id: number, komut: DurumKomutu, g: { surum: number; neden?: string; emirleriIptalEt?: boolean | undefined; projeKodu?: string | undefined; projeId?: number | undefined; altParcaSecimleri?: SiparisOnaylandiOlayi['altParcaSecimleri'] },
): Promise<SiparisAyrintisi & { acilisUyarilari?: string[]; iptalEdilenEmirler?: string[] }> {
  const mevcut = await kilitle(db, id);
  const ret = gecisReddi(mevcut.durum, komut);
  if (ret !== null) throw gecersiz(ret);
  if (komut === 'onayla') {
    const kalemler = await sorgular.kalemler(db, id);
    const eksik = fiyatEksikReddi(kalemler.map((k) => ({ birimFiyat: k.birim_fiyat })));
    if (eksik !== null) throw cakisma(eksik);
    const nolar = kalemler.map((k) => k.malzeme_no);
    const logoTaslaklari = await logoTaslakKartDurumlari(db, nolar);
    const kartlar = logoTaslaklari.size === 0 ? new Map() : await malzemeOzetleri(db, nolar);
    const kart = onayKartReddi(kalemler.map((k) => ({ kod: kartlar.get(k.malzeme_no)?.kod ?? String(k.malzeme_no), logoTaslak: logoTaslaklari.get(k.malzeme_no) ?? null })));
    if (kart !== null) throw cakisma(kart);
  }
  if (komut === 'kapat') {
    const eksik = kapanisReddi(komut, await kapanisEksikleri(db, id), g.neden);
    if (eksik !== null) throw dogrulama(eksik, 'neden');
  }
  if (komut === 'iptal') {
    const satirIdleri = (await sorgular.kalemler(db, id)).map((k) => k.id);
    const bagli = bagliEmirReddi(komut, await bagliEmirler(db, { siparisId: id, satirIdleri })) ?? bagliTalepReddi(komut, await bagliTalepler(db, satirIdleri))
      ?? bagliSevkReddi(komut, mevcut.durum, await bagliSevkler(db, id));
    if (bagli !== null) throw cakisma(bagli);
  }
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    // Gerekçe yalnız iptalde sütuna yazılır; onay geri almanın gerekçesi uç denetim kaydında gövdeyle durur (SIP-19).
    guncelle: () => sorgular.durumYaz(db, id, {
      hedef: gecisHedefi(komut), surum: g.surum, kisiId: kullanici.id, iptalNedeni: komut === 'iptal' ? g.neden ?? null : null,
    }),
    varMi: () => sorgular.siparisVarMi(db, id),
    bulunamadiIletisi: SIPARIS_YOK,
  }));
  // 3478: onay ya da iptalden sonra "onay bekleyen sipariş" işi Gelenler'de ve zilde kalmaz.
  if (komut === 'onayla' || komut === 'iptal') await bildirimKapat(db, {
    tur: 'siparisler.onay-bekliyor', kaynakKimlik: String(id), karar: { sonuc: komut === 'onayla' ? 'onaylandi' : 'geri-cekildi', kisiId: kullanici.id },
  });
  // 4612 a: onayda siparişin ve kalemlerinin projeleri siparişi ana sipariş alır (projesi siparişsizse); emir açılışı bu bağı görür.
  if (komut === 'onayla') await siparisProjeleriniBagla(db, id, await sorgular.siparisProjeIdleri(db, id), kullanici.id);
  const acilisUyarilari: string[] = [];
  if (komut === 'onayla') await siparisOnaylandiBildir(db, { siparisId: id, kullanici, projeKodu: g.projeKodu, projeId: g.projeId, altParcaSecimleri: g.altParcaSecimleri, uyarilar: acilisUyarilari });
  if (komut === 'geri-al') await siparisOnayiGeriAlindiBildir(db, { siparisId: id, kullanici });
  if (komut === 'iptal') await siparisIptalEdildiBildir(db, { siparisId: id, kullanici });
  const iptalEdilenEmirler: string[] = [];
  if (komut === 'kapat' && g.emirleriIptalEt === true) await siparisKapandiBildir(db, { siparisId: id, kullanici, iptalEdilenEmirler });
  await siparisDegistiBildir(db, { siparisId: id, kullanici });
  if (komut === 'onayla') await tahsilatiFinansaYaz(db, kullanici.id, id);
  if (komut === 'iptal' || komut === 'geri-al') await beklenenTahsilatKaldir(db, id);
  const sonuc = await siparisAyrintisi(db, id);
  // 3478, 5046: onay, iptal ve onayın geri alınması siparişi açana haber verilir (kendi kararı değilse); iptal ve geri alma nedeniyle gider.
  const haber = komut === 'kapat' ? null : ACANA_HABER[komut];
  const acan = haber === null ? null : await sorgular.siparisiAcan(db, id);
  if (haber !== null && acan !== null) await bildirimGonder(db, {
    tur: haber.tur, kayitNo: sonuc.no, baslik: `${haber.ad} sipariş: ${sonuc.no}`, metin: kararMetni(null, g.neden), yol: `/siparisler/${id}`, kaynakKimlik: String(id), kisiler: [acan], haric: kullanici.id,
    eposta: await siparisEpostaEki(db, kullanici, sonuc),
  });
  // 3478 Risk N1: onayı geri alınan sipariş yeniden onay bekler; iş onaylayanlara yeniden düşer.
  if (komut === 'geri-al') await bildirimGonder(db, {
    tur: 'siparisler.onay-bekliyor', kayitNo: sonuc.no, baslik: `Onay bekleyen sipariş: ${sonuc.no}`, yol: `/siparisler/${id}`, kaynakKimlik: String(id), haric: kullanici.id, alanlar: kuralAlanlari(sonuc),
    eposta: await siparisEpostaEki(db, kullanici, sonuc),
  });
  return { ...sonuc, ...(acilisUyarilari.length === 0 ? {} : { acilisUyarilari }), ...(iptalEdilenEmirler.length === 0 ? {} : { iptalEdilenEmirler }) };
}

// 4763: açılmış siparişin sonuna kalem eklenir (Logo'da olup eksiği sonradan giderilen satır). Var olan kalemlere dokunulmaz. Onaylı siparişte
// ekleme yeni sürüm yazar ve onaydaki olaylar yalnız eklenen kalemler için koşar: kalemin emri açılır, tahsilat yeni tutarla yazılır.
// Kapanmış ve iptal siparişe eklenmez. Döner: eklenen kalemlerin kimlikleri, verilen sırayla.
export interface EklenecekKalem { malzemeNo: number; miktar: string; birimFiyat: string | null; termin: string | null; aciklama: string | null }
export async function siparisKalemEkle(db: Db, kullanici: Kullanici, id: number, yeniler: readonly EklenecekKalem[], gerekce: string): Promise<number[]> {
  const mevcut = await kilitle(db, id);
  const ret = kalemEklemeReddi(mevcut.durum, mevcut.arsivde);
  if (ret !== null) throw gecersiz(ret);
  const once = await siparisAyrintisi(db, id);
  const onayli = mevcut.durum === 'onayli';
  const fiyatRet = onayli ? fiyatEksikReddi(yeniler) : null;
  if (fiyatRet !== null) throw cakisma(fiyatRet);
  const g = logodanSiparisGovdesi.parse({
    firmaId: once.firmaId, siparisTarihi: once.siparisTarihi, termin: once.termin, paraBirimi: once.paraBirimi, kdvOrani: once.kdvOrani, satirlar: yeniler,
  });
  const denetli = await kalemleriDenetle(db, { ...g, satirlar: await kalemBirimleriniUygula(db, g.satirlar) });
  const tasma = tutarTasmaReddi(once.kdvOrani, [...once.satirlar, ...denetli]);
  if (tasma !== null) throw dogrulama(tasma.mesaj, tasma.alan);
  const projeler = await satisProjeleriniKur(db, kullanici.id, {
    firmaId: once.firmaId, belgeAdi: once.musteriSiparisNo ?? once.no, satirlar: kalemProjeAdlari(g.satirlar),
  }, { baslikProjesi: mevcut.proje_id, kalemler: new Set() });
  if (projeler.baslik !== mevcut.proje_id) await sorgular.siparisProjeYaz(db, id, projeler.baslik);
  await sorgular.kalemleriSonaEkle(db, id, denetli.map((s, i) => ({ ...s, projeId: projeler.kalemler[i] ?? null })));
  await sorgular.surumIlerlet(db, id, kullanici.id);
  await siparisProjeleriniBagla(db, id, [projeler.baslik, ...projeler.kalemler], kullanici.id);
  const eskiler = new Set(once.satirlar.map((k) => k.id));
  const eklenen = (await siparisAyrintisi(db, id)).satirlar.filter((k) => !eskiler.has(k.id));
  if (onayli) {
    await sorgular.revizyonEkle(db, {
      siparisId: id, gerekce, kisiId: kullanici.id, onceki: once,
      degisiklikler: eklenen.map((k) => ({
        alan: 'kalem', kalemSira: k.sira, eski: null, yeni: [k.malzemeKodu, k.miktar, k.birim].filter((x) => x !== null).join(' '), fiyat: false,
      })),
    });
    await siparisOnaylandiBildir(db, { siparisId: id, kullanici, yalnizKalemler: eklenen.map((k) => k.id) });
  }
  await siparisDegistiBildir(db, { siparisId: id, kullanici });
  if (onayli) await tahsilatiFinansaYaz(db, kullanici.id, id);
  return eklenen.map((k) => k.id);
}

// 4763 S5: taslağın boş terminleri Logo'da sonradan girilen tarihle dolar. Onaylı sipariş onaysız değişmez; onda fark olarak gösterilir.
export async function taslakTerminleriDoldur(db: Db, kullanici: Kullanici, id: number, terminler: ReadonlyMap<number, string>): Promise<number[]> {
  const mevcut = await kilitle(db, id);
  if (duzenlemeReddi(mevcut.durum) !== null || mevcut.arsivde) return [];
  const { siparisTarihi } = await siparisAyrintisi(db, id);
  const uygun = new Map([...terminler].filter(([, termin]) => tarihAraligiReddi(tesisGunu(Date.now()), { siparisTarihi, termin, satirlar: [] }) === null));
  const dolan = uygun.size === 0 ? [] : await sorgular.bosTerminleriDoldur(db, id, uygun, kullanici.id);
  if (dolan.length > 0) await siparisDegistiBildir(db, { siparisId: id, kullanici });
  return dolan;
}

// 4763: kaydı açmadan önce firma ve kalemlerin siparişe girip giremeyeceği (siparisEkle'nin aynı kuralları); atmaz, nedeni döner.
export async function siparisRetleri(
  db: Db, firmaId: number | null, kalemler: readonly { malzemeNo: number; miktar: string }[],
): Promise<{ firma: string | null; kalemler: (string | null)[] }> {
  const nolar = kalemler.map((k) => k.malzemeNo);
  const kartlar = await malzemeOzetleri(db, nolar);
  const revizyonlar = await revizyonBilgileri(db, nolar);
  const taslaklar = await logoTaslakKartDurumlari(db, nolar);
  return {
    firma: firmaId === null ? null : firmaReddi(await firmaOzeti(db, firmaId), firmaId, null),
    kalemler: kalemler.map((k) => {
      const kart = kartlar.get(k.malzemeNo) ?? null;
      const r = kalemRevizyonu(k.malzemeNo, revizyonlar.get(k.malzemeNo));
      return malzemeReddi(kart, taslaklar.get(k.malzemeNo) ?? null) ?? miktarReddi(kart?.birim ?? null, k.miktar)
        ?? eskiRevizyonReddi(r === null ? null : { ...r, kod: kart?.kod ?? null }, null, false);
    }),
  };
}

// 3425 a: iptal edilmiş sipariş arşive kalkar ya da geri gelir; durum, iptal nedeni, tahsilat ve emirler değişmez.
export async function siparisArsivle(db: Db, kullanici: Kullanici, id: number, g: { surum: number }, arsivle: boolean): Promise<SiparisAyrintisi> {
  const mevcut = await kilitle(db, id);
  const ret = siparisArsivReddi(mevcut.durum, mevcut.arsivde, arsivle);
  if (ret !== null) throw gecersiz(ret);
  await surumluGuncelle({
    guncelle: () => sorgular.siparisArsivYaz(db, id, { surum: g.surum, kisiId: kullanici.id, arsivle }),
    varMi: () => sorgular.siparisVarMi(db, id),
    bulunamadiIletisi: SIPARIS_YOK,
  });
  await siparisDegistiBildir(db, { siparisId: id, kullanici });
  return siparisAyrintisi(db, id);
}

// SIP-40 (3427-4 a): onaylı sipariş yeni sürümle düzenlenir. Kalem yerinde kalır; fiyat, termin, açıklama, ticari şartlar ve (4895) adet
// değişir. Adet değişince önce emirlere etkisi sorulur; onaylanınca kalem ve emirler aynı işlemde yazılır.
// Fiyatı görmeyenin gövdesi fiyatsızdır: kayıtlı fiyat ve ticari şart kimlikle korunur. Termin bağlı projeye ve başlamamış emre onaydaki
// gibi kayar (olay), tutar beklenen tahsilata yeniden yazılır. Logo'ya gitmiş siparişte sürüm bunu işaretler; Logo'ya yeniden gitmez.
export async function siparisRevizeEt(
  db: Db, kullanici: Kullanici, id: number, g: SiparisRevizyonVerisi, fiyatYazar = true, kaynakSurumNo: number | null = null,
): Promise<SiparisAyrintisi> {
  const fiyatRet = fiyatYazmaReddi(fiyatYazar, g.satirlar) ?? ticariSartReddi(fiyatYazar, g);
  if (fiyatRet !== null) throw yetkiYok(fiyatRet);
  const mevcut = await kilitle(db, id);
  const ret = revizyonReddi(mevcut.durum, mevcut.arsivde);
  if (ret !== null) throw gecersiz(ret);
  // Başkasının değiştirdiği siparişte eski gövdenin adedi değişiklik gibi görünürdü; etki sorulmadan önce denetlenir.
  if (mevcut.surum !== g.surum) throw eskiSurum();
  const once = await siparisAyrintisi(db, id);
  const onceki = revizyonHali(once);
  const kayitliFiyat = new Map(onceki.kalemler.map((k) => [k.id, k.birimFiyat]));
  // 3996 a: sipariş birimli kalemin miktarı ve fiyatı kayıtlı katsayıyla kartın birimine çevrilir; birim değişmez.
  const birimli = revizyonBirimleriniUygula(await sorgular.kalemler(db, id), g.satirlar, fiyatYazar);
  // 4323 a, 4895: onaylı siparişte teslim satırlarının yalnız adedi değişir; takvimli kalemin termini takvimden gelir, yeni sürümde değişmez.
  const takvimliTermin = new Map(once.satirlar.flatMap((k) => ((k.teslimTakvimi ?? []).length === 0 ? [] : [[k.id, k.termin] as const])));
  const birimliTakvim = birimli.map((s, i) => {
    const kayitli = s.id === undefined ? undefined : takvimliTermin.get(s.id);
    if (kayitli === undefined) return s;
    if (s.termin !== null && s.termin !== undefined && s.termin !== kayitli) throw dogrulama(TAKVIM_TERMINI_TAKVIMDEN, `satirlar.${i}.termin`);
    return { ...s, termin: kayitli };
  });
  const fiyatli = fiyatYazar ? birimliTakvim : birimliTakvim.map((s) => ({ ...s, birimFiyat: s.id === undefined ? null : (kayitliFiyat.get(s.id) ?? null) }));
  const baslikYeni = fiyatYazar ? baslik(g) : { ...baslik(g), ...kayitliTicariSart(mevcut) };
  const girdiRet = revizyonGirdiReddi(onceki, { baslik: baslikYeni, kalemler: fiyatli.map((s) => ({ ...s, partiler: null })) });
  if (girdiRet !== null) throw dogrulama(girdiRet.mesaj, girdiRet.alan);
  const adetler = adetDegisimi(once.satirlar, fiyatli);
  if ('mesaj' in adetler) throw dogrulama(adetler.mesaj, adetler.alan);
  const satirlar = fiyatli.map((s, i) => ({ ...s, partiler: adetler.partiler[i] ?? [], teslimTakvimi: adetler.takvimler[i] ?? [] }));
  const girdi = { baslik: baslikYeni, kalemler: satirlar.map((s) => ({ ...s, ...bolumMetinleri(s) })) };
  const degisiklikler = revizyonDegisiklikleri(onceki, girdi);
  if (degisiklikler.length === 0) throw gecersiz(REVIZYON_DEGISIKLIK_YOK);
  const eksik = fiyatEksikReddi(satirlar);
  if (eksik !== null) throw cakisma(eksik);
  const tarih = tarihAraligiReddi(tesisGunu(Date.now()), { ...g, satirlar });
  if (tarih !== null) throw dogrulama(tarih.mesaj, tarih.alan);
  const tasma = tutarTasmaReddi(g.kdvOrani, satirlar);
  if (tasma !== null) throw dogrulama(tasma.mesaj, tasma.alan);
  const emirleriUygula = await adetDegisimiOnayi(db, kullanici, {
    siparis: once, degisenler: adetler.degisenler, satirlar, kdvOrani: g.kdvOrani, adetOnayi: g.adetOnayi, tekliften: kaynakSurumNo !== null,
  });
  await kisitKorumali(KISITLAR, () => surumluGuncelle({
    guncelle: () => sorgular.revizyonBasligiYaz(db, id, baslikYeni, g.surum, kullanici.id),
    varMi: () => sorgular.siparisVarMi(db, id),
    bulunamadiIletisi: SIPARIS_YOK,
  }));
  await sorgular.revizyonKalemleriYaz(db, id, onceki.kalemler.map((k, i) => {
    const s = satirlar[i];
    return {
      id: k.id, miktar: s?.miktar ?? k.miktar, birimMiktari: once.satirlar[i]?.siparisBirimi == null ? null : (g.satirlar[i]?.miktar ?? null),
      birimFiyat: s?.birimFiyat ?? null, birimFiyati: s?.birimFiyati ?? null, termin: s?.termin ?? null, aciklama: s?.aciklama ?? null,
    };
  }));
  await sorgular.partiAdetleriYaz(db, satirlar.flatMap((s) => s.partiler));
  await sorgular.takvimAdetleriYaz(db, satirlar.flatMap((s) => s.teslimTakvimi));
  const emirSonuclari = await emirleriUygula?.({ gerekce: g.gerekce, olayAnahtari: `${String(id)}:${String(g.surum)}` });
  for (const k of once.satirlar) for (const yeni of emirSonuclari?.get(k.id) ?? []) degisiklikler.push({ alan: 'emir', kalemSira: k.sira, eski: null, yeni, fiyat: false });
  degisiklikler.sort((a, b) => (a.kalemSira ?? 0) - (b.kalemSira ?? 0));
  await sorgular.revizyonEkle(db, { siparisId: id, gerekce: g.gerekce, kisiId: kullanici.id, onceki: once, degisiklikler, kaynakSurumNo });
  await siparisRevizeEdildiBildir(db, { siparisId: id, kullanici });
  await siparisDegistiBildir(db, { siparisId: id, kullanici, adediArtanlar: adetler.degisenler.filter((d) => d.yeni > d.eski).map((d) => d.satirId) });
  await tahsilatiFinansaYaz(db, kullanici.id, id);
  return siparisAyrintisi(db, id);
}

// Tek partili ve tek teslimli kalemde miktar satırı yeter.
const bolumMetinleri = (k: { partiler: readonly { emirTuru: EmirTuru; adet: string }[]; teslimTakvimi?: readonly { sira: number; adet: string }[] | undefined }) => ({
  partiler: k.partiler.length > 1 ? partiMetni(k.partiler) : null, takvim: (k.teslimTakvimi ?? []).length > 1 ? takvimMetni(k.teslimTakvimi ?? []) : null,
});
function revizyonHali(s: SiparisAyrintisi): RevizyonHali {
  return {
    baslik: {
      firmaId: s.firmaId, siparisTarihi: s.siparisTarihi, paraBirimi: s.paraBirimi, musteriSiparisNo: s.musteriSiparisNo, termin: s.termin, kdvOrani: s.kdvOrani,
      odemeKosulu: s.odemeKosulu, aciklama: s.aciklama, cezaOraniGun: s.cezaOraniGun, cezaTavaniOrani: s.cezaTavaniOrani, odemeVadesiGun: s.odemeVadesiGun,
    },
    kalemler: s.satirlar.map((k) => ({ id: k.id, sira: k.sira, malzemeNo: k.malzemeNo, miktar: k.miktar, birimFiyat: k.birimFiyat, termin: k.termin, aciklama: k.aciklama, ...bolumMetinleri(k) })),
  };
}

export async function siparisRevizyonlari(db: Db, id: number, fiyatGorur: boolean): Promise<SiparisRevizyonlariCevabi> {
  if (!(await sorgular.siparisVarMi(db, id))) throw bulunamadi(SIPARIS_YOK);
  const satirlar = await sorgular.revizyonlar(db, id);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((r) => r.kisi_id))]);
  return {
    revizyonlar: satirlar.map((r) => {
      const degisiklikler = r.degisiklikler as RevizyonDegisikligi[];
      return {
        revNo: r.rev_no, gerekce: r.gerekce, kisi: adlar.get(r.kisi_id) ?? null, an: r.an, logoGitmisti: r.logo_gitmisti, kaynakSurumNo: r.kaynak_surum_no,
        degisiklikler: fiyatGorur ? degisiklikler : degisiklikler.map(degisiklikFiyatsiz),
      };
    }),
  };
}

// 2132c (karar 2132-1): onaylanan sipariş finansa beklenen tahsilat olarak düşer. Sevk günü sevk planlanana kadar siparişin terminidir;
// vade günü siparişin ödeme vadesi, boşsa firmanın varsayılan vadesi, o da yoksa 0'dır (peşin). Tutarı sıfır olan siparişin tahsilatı yoktur.
// Kapanan sipariş tahsil edilmemiş olabilir: satır kalır, fatura bağlanınca kalanı düşer.
async function tahsilatiFinansaYaz(db: Db, kisiId: number, id: number): Promise<void> {
  const s = await siparisAyrintisi(db, id);
  // 4763: termini boş siparişin sevk günü bilinmez, tahsilat günü uydurulmaz; termin girilince (yeni sürüm) yazılır.
  if (s.genelToplam === null || Number(s.genelToplam) <= 0 || s.termin === null) { await beklenenTahsilatKaldir(db, id); return; }
  const vadeGun = s.odemeVadesiGun ?? (await firmaOzeti(db, s.firmaId))?.vadeGunu ?? 0;
  await beklenenTahsilatYaz(db, kisiId, {
    siparisId: id, siparisNo: s.no, firmaId: s.firmaId, paraBirimi: s.paraBirimi, tutar: s.genelToplam, sevkTarihi: s.termin, sevkKaynagi: 'termin', vadeGun,
  });
}

// SIP-02 seçim tarafında: yalnız aktif ve satılan türdeki kartlar listelenir; kayıt yine malzemeReddi'nden geçer.
// 4515 (2 a): aramada Logo'dan alınmış, onay bekleyen kartlar ilk sayfanın sonuna "onayBekliyor" ile eklenir (sayfalama aktif kartlarındır).
const LOGO_TASLAGI_SINIRI = 10;
export async function malzemeSecenekleri(db: Db, g: { ara: string | null; sayfa: number }): Promise<MalzemeSecenekleriCevabi> {
  const r = await malzemeAra(db, { metin: g.ara, turler: SATILAN_TURLER, yalnizAktif: true, sayfa: g.sayfa });
  const taslaklar = g.ara === null || g.sayfa !== 1 ? [] : await logoTaslakKartAra(db, { metin: g.ara, turler: SATILAN_TURLER, sinir: LOGO_TASLAGI_SINIRI });
  const kartlar = [...r.satirlar, ...taslaklar];
  const nolar = kartlar.map((m) => m.id);
  const ayrintilar = await malzemeSatinAlmaAyrintilari(db, nolar);
  const oranlar = await malzemeYerlilikOranlari(db, nolar);
  const revizyonlar = await revizyonBilgileri(db, nolar);
  const satir = (m: (typeof kartlar)[number], onayBekliyor: boolean) => ({
    no: m.id, kod: m.kod, ad: m.ad, tur: m.tur, birim: m.birim, aciklamalar: ayrintilar.get(m.id)?.aciklamalar ?? [], yerlilikOrani: oranlar.get(m.id) ?? null,
    revizyon: kalemRevizyonu(m.id, revizyonlar.get(m.id)), onayBekliyor,
  });
  const satirlar = r.satirlar.map((m) => satir(m, false));
  // 3438 a: yürürlükteki olmayan revizyon önerilmez; sayfanın sonuna iner, seçilirse gerekçe ister.
  return {
    satirlar: [
      ...satirlar.filter((m) => m.revizyon?.yururlukte !== false), ...satirlar.filter((m) => m.revizyon?.yururlukte === false),
      ...taslaklar.map((m) => satir(m, true)),
    ],
    toplam: r.toplam, sayfa: r.sayfa, sayfaBoyu: r.sayfaBoyu,
  };
}

// 3400-2: teklif kaleminin birim listesi (aktif birimler, Logo karşılığıyla).
export async function birimSecenekleri(db: Db): Promise<BirimSecenekleriCevabi> {
  return { birimler: (await satisBirimleri(db)).map((b) => ({ kod: b.kod, logo: b.logoBirimSeti })) };
}

// --- Başka modüllere (disari.ts) ---

// Siparişe bağlı kayıt açan modül (projeler, 176 a) okuduğu durumla yazar: satır çağıranın işlemi bitene dek kilitli kalır,
// eşzamanlı onay, kapatma ya da iptal bekler.
export async function siparisKilitliAyrinti(db: Db, id: number): Promise<SiparisAyrintisi> {
  await kilitle(db, id);
  return siparisAyrintisi(db, id);
}

// Üretim emri ve sevk satırı sipariş satırına bağlanırken: satırın siparişi, malzemesi, miktarı, termini ve siparişin durumu.
// Plan önceliği (177-179 a) satır tutarını (KDV hariç), para birimini ve siparişin ceza alanlarını da buradan okur; ceza boşsa null.
export interface SiparisSatiriOzeti {
  id: number; siparisId: number; siparisNo: string; siparisDurumu: SiparisDurumu; firmaId: number;
  // Müşterinin kendi sipariş numarası (sevk kolisi etiketi basar); yazılmamışsa null.
  musteriSiparisNo: string | null;
  sira: number; malzemeNo: number; miktar: string;
  // Kalemin, yoksa siparişin termini; Logo'dan terminsiz alınan siparişte null (4763).
  termin: string | null;
  // 225: emrin payı birim fiyat × emir adedidir; fiyat yetkisi çağıranın ucundadır, fiyatsız satırda null.
  birimFiyat: string | null; tutar: string | null; paraBirimi: string; cezaOraniGun: string | null; cezaTavaniOrani: string | null;
  // 205 a: proje maliyeti finansmanı bu vadeden hesaplar, boşsa eksik sayar; plan vadeyi okumaz.
  odemeVadesiGun: number | null;
  // 3244 b: termin kalemin kendisinden mi (elle) yoksa siparişten mi geliyor; zincir bağı bunu okur.
  terminElle: boolean;
  // 3244 b: kalemin partileri; boşsa kalem tek seri partidir (çağıran öyle sayar).
  // 3296-3 a: rotaId partide elle seçilen rota; boşsa çeşidin rotası.
  partiler: { id: number; emirTuru: EmirTuru; adet: string; rotaId: number | null }[];
  // 4323 a: kalemin teslim takvimi, sırasıyla; boşsa kalem tek terminlidir. id emrin siparis_takvim_id bağıdır.
  teslimTakvimi: { id: number; sira: number; adet: string; termin: string }[];
  // 3429-3 F: yalnız "uret" kalemi emir açar.
  karsilama: KarsilamaYolu;
  // 4612 a: kalemin projesi; elle açılan emir başka projedeyse uretim-emirleri uyarır (Risk D3 not 2).
  projeId: number | null;
}

// kisiAdlari kalıbı: satırlar ve başlıklar birer sorgu; boş dizide sorgu yok; olmayan kimlik haritada yok.
async function satirOzetleri(db: Db, kalemler: KalemSatiri[]): Promise<SiparisSatiriOzeti[]> {
  const basliklar = new Map((await sorgular.siparisleriGetir(db, [...new Set(kalemler.map((k) => k.siparis_id))])).map((b) => [b.id, b]));
  const partiler = await kalemPartileri(db, kalemler.map((k) => k.id));
  const takvimler = await kalemTakvimleri(db, kalemler.map((k) => k.id));
  return kalemler.flatMap((k) => {
    const b = basliklar.get(k.siparis_id);
    return b === undefined ? [] : [{
      id: k.id, siparisId: b.id, siparisNo: b.no, siparisDurumu: b.durum, firmaId: b.firma_id, musteriSiparisNo: b.musteri_siparis_no,
      sira: k.sira, malzemeNo: k.malzeme_no, miktar: k.miktar, termin: k.termin ?? b.termin, birimFiyat: k.birim_fiyat,
      tutar: k.tutar, paraBirimi: b.para_birimi, cezaOraniGun: b.gecikme_ceza_orani, cezaTavaniOrani: b.ceza_tavani_orani, odemeVadesiGun: b.odeme_vadesi_gun,
      terminElle: k.termin !== null, partiler: (partiler.get(k.id) ?? []).map((p) => ({ id: p.id, emirTuru: p.emir_turu, adet: p.adet, rotaId: p.rota_id })),
      teslimTakvimi: takvimCevabi(takvimler.get(k.id)),
      karsilama: k.karsilama,
      projeId: k.proje_id,
    }];
  });
}

export async function siparisSatiriOzetleri(db: Db, idler: number[]): Promise<Map<number, SiparisSatiriOzeti>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await satirOzetleri(db, await sorgular.kalemleriGetir(db, tekil))).map((s) => [s.id, s]));
}

// 224: emir açılırken siparişin satırı seçilir; satırlar sıra ile, sipariş yoksa boş dizi.
export async function siparisinSatirOzetleri(db: Db, siparisId: number): Promise<SiparisSatiriOzeti[]> {
  return satirOzetleri(db, await sorgular.kalemler(db, siparisId));
}

// 3429-3 F3: satın almanın ön talep kaynağı; onaylı siparişin "Satın al" kalemleri. Yetki denetlemez; çağıran satın alma okumasını denetler.
export interface SatinAlinacakKalem { siparisSatiriId: number; siparisId: number; siparisNo: string; firmaId: number; malzemeNo: number; miktar: string; termin: string | null }
const emirsizKalem = (k: sorgular.SatinAlinacakKalemSatiri): SatinAlinacakKalem => ({
  siparisSatiriId: k.id, siparisId: k.siparis_id, siparisNo: k.siparis_no, firmaId: k.firma_id, malzemeNo: k.malzeme_no, miktar: k.miktar, termin: k.termin,
});
export async function satinAlinacakKalemler(db: Db): Promise<SatinAlinacakKalem[]> {
  return (await sorgular.satinAlinacakKalemler(db)).map(emirsizKalem);
}
// 3429-3 F4: sevkiyatın emirsiz kalem adayları ("Stoktan" ve "Satın al"); emri olmadığı için sevk siparişe kalemden bağlanır.
// 4323 D4a: takvimli kalemin teslim satırları sırasıyla (takvimsizde boş); sevkiyat adayı satır başınadır.
// 5818: miktar, siparişin göndereceği adettir (sipariş + iadenin yerine gidecek). Üretilen kalem yalnız iadenin yerine gidecek adediyle gelir:
// kalanını emrinin ürünü taşır, bu adet emrin sayacına yazılmaz.
export interface SevkEdilecekKalem extends SatinAlinacakKalem {
  karsilama: KarsilamaYolu;
  takvim: { id: number; adet: string; termin: string }[];
}
export async function sevkEdilecekKalemler(db: Db, idler: readonly number[] | null = null): Promise<SevkEdilecekKalem[]> {
  const hepsi = await sorgular.emirsizKalemler(db, ['stok', 'satin-al', 'uret'], idler);
  const kimlikli = hepsi.map((k) => ({ id: k.id, malzemeNo: k.malzeme_no, miktar: Number(k.miktar) }));
  const adaylar = await yerineAdaylari(db, kimlikli.filter((_, i) => hepsi[i]!.karsilama === 'uret'));
  const iadeler = await kalemIadeleri(db, kimlikli.filter((_, i) => hepsi[i]!.karsilama !== 'uret'));
  const kalemler = hepsi.filter((k) => k.karsilama !== 'uret' || adaylar.has(k.id));
  const takvimler = await kalemTakvimleri(db, kalemler.map((k) => k.id));
  return kalemler.map((k) => {
    const takvim = (takvimler.get(k.id) ?? []).map((t) => ({ id: t.id, adet: t.adet, termin: t.termin }));
    const aday = adaylar.get(k.id);
    const { miktar, takvim: teslimler } = aday === undefined ? iadeEkli({ miktar: k.miktar, takvim }, iadeler.get(k.id))
      : { ...iadeEkli({ miktar: '0', takvim: takvim.map((t) => ({ ...t, adet: '0' })) }, aday.iade), miktar: String(aday.miktar) };
    return { ...emirsizKalem(k), miktar, karsilama: k.karsilama, takvim: teslimler };
  });
}
// 5548: ürün kapasite planının sipariş talebi: üretilecek kalemler ve teslim takvimleri. Emir ve sevk düşülmez, çağıran düşer. Yetki denetlemez.
export interface UretilecekKalem {
  siparisSatiriId: number; malzemeNo: number; miktar: number; termin: string | null; projeId: number | null; takvim: { id: number; adet: number; termin: string }[];
}
export async function uretilecekKalemler(db: Db, kapananProjeler: readonly number[] | null = null): Promise<UretilecekKalem[]> {
  const kalemler = await sorgular.uretilecekKalemler(db, kapananProjeler);
  const takvimler = await kalemTakvimleri(db, kalemler.map((k) => k.id));
  return kalemler.map((k) => ({
    siparisSatiriId: k.id, malzemeNo: k.malzeme_no, miktar: Number(k.miktar), termin: k.termin, projeId: k.proje_id,
    takvim: (takvimler.get(k.id) ?? []).map((t) => ({ id: t.id, adet: Number(t.adet), termin: t.termin })),
  }));
}
// 4323 D4a: takvim satırının kalemi (sevkiyat "takvim:<satır>" adayını açarken); satır yoksa null.
export const takvimSatirininKalemi = sorgular.takvimSatirininKalemi;
export const kalemTakviminiKilitle = sorgular.kalemTakviminiKilitle;

export const siparisOzeti = async (db: Db): Promise<SiparisOzetiCevabi> =>
  sorgular.siparisOzetiSay(db, YAKLASAN_TERMIN_GUN, SIPARIS_OZETI_AY, await denemeIsaretliKimlikler(db, 'siparis'));

export const terminDagilimi = async (db: Db): Promise<TerminDagilimiCevabi> => ({ araliklar: terminAraliklari(await sorgular.terminKalanlari(db, await denemeIsaretliKimlikler(db, 'siparis'))) });

// Takvim (891): termini [baslangic, bitis] içindeki siparişler, firma adıyla. Yetki denetlemez; çağıran siparisler.oku'yu denetler.
// 3478: kademeli uyarı kaynağı (siparisler.onay). VARSAYIM: bekleme açılıştan sayılır; geri alınan onay sayacı baştan başlatmaz.
export async function onayBekleyenSiparisler(db: Db): Promise<{ id: number; no: string; beklemeAni: string; acanId: number }[]> {
  return (await sorgular.onayBekleyenSiparisler(db)).map((s) => ({ id: s.id, no: s.no, beklemeAni: s.olusturma.toISOString(), acanId: s.olusturan_id }));
}
// 3588: kademeli uyarının kayıt sahibi (siparişi açan kişi).
export const siparisAcanlari = sorgular.siparisAcanlari;

export async function takvimKayitlari(db: Db, baslangic: string, bitis: string): Promise<TakvimKaydi[]> {
  const satirlar = await sorgular.takvimSiparisleri(db, baslangic, bitis);
  const adlar = await firmaAdlari(db, satirlar.map((s) => s.firma_id));
  return satirlar.flatMap((s): TakvimKaydi[] => {
    if (s.durum === 'iptal') return [];
    const d = TAKVIM_SIPARIS_DURUMU[s.durum];
    return [{
      kaynak: 'siparis', kimlik: String(s.id), tarih: s.termin, no: s.no, baslik: `Sipariş ${s.no}`,
      ilgili: adlar.get(s.firma_id) ?? null, durum: d.ad, bitti: d.bitti,
    }];
  });
}
