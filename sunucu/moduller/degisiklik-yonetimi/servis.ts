import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import { sayfaliListe } from '#cekirdek/liste.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { ACILIYET_ADLARI, BELGE_SATIR_ADLARI, EMIR_ASAMASI, EMIR_DURUM_ADLARI, TALEP_ASAMASI, ECN_BILDIRIM_TURLERI, ECN_BOLUMLERI, ECN_BOLUM_ADLARI, ECN_BOLUM_ISLEMLERI, GEREKCEYLE_KAPANIS_IMZASI, KURUL_BILDIRIM_TURLERI, KURUL_BIRIMLERI, KURUL_BIRIM_ADLARI, RET_GEREKCESI_ILETISI, YERINE_GEREKCESI_ILETISI, YERINE_IMZA_ANLAMLARI, IMZA_ANLAMLARI, ecnNo, KARAR_HEDEFI_ADLARI, KARAR_KODU_ADLARI, OGE_TURLERI, SINIF_ADLARI, TALEP_DURUM_ADLARI, KAPANIS_ENGELI, SINIF_GEREKCESI_ILETISI, onerilenSinif, sinifGerekcesiGerekir, geriCekilebilirMi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { YAYINI_IZLENEN_OGELER } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type {
  EtkiAnaliziGovdesi,
  AcikDegisiklik, CcbGovdesi, KurulBirimi, KurulSatiri, TalepDurumu, DegisiklikListeCevabi, DegisiklikSatiri, DegisikliklerSorgusu, EtkiOnizlemeCevabi, OgeAdayi, OgeAdaylariCevabi, EcnBolumu, EcnTeyitGovdesi, EmirCevabi, EmirListeCevabi, EmirlerSorgusu, FaiOnayGovdesi, Gecerlilik, GecmisOlayi, GecmisSatiri,
  GeriGonderGovdesi, GorevKapsami, GorevSatiri, GorevlerimCevabi, HatAsamasi, IzlenebilirlikCevabi, IzlenebilirlikSorgusu, KalemKaydetGovdesi, KapatGovdesi,
  BelgeSatiri, KararGovdesi, KararHedefi, KonfigurasyonCevabi, ParcaRevizyonlariCevabi, MusteriOnayiGovdesi, OgeTuru, OlayListeCevabi, OlaylarSorgusu, ParcaAdaylariCevabi, RaporCevabi, GeriCekGovdesi,
  RaporSorgusu, SeriListeCevabi, SerilerSorgusu, SiniflandirGovdesi, SonUrunlerCevabi, TalepAcGovdesi, TalepCevabi, TalepListeCevabi, TaleplerSorgusu, YayinlaGovdesi,
} from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { kisiAdlari, kisilerinVerilenIslemleri, kisininRolleri, rollerdekiKisiler, rollerVeBayraklari } from '../kisiler/disari.ts';
import { malzemeAra, malzemeOzetleri } from '../malzemeler/disari.ts';
import { malzemelerinParcaCizimleri, malzemeninModelRevizyonlari, malzemeninTeknikResimleri, type ModelRevizyonu } from '../belge-merkezi/disari.ts';
import { durumRevizyonlari as rotaRevizyonlari, revizyonKunyeleri as rotaRevizyonKunyeleri, yururluktekiRevizyonIdleri } from '../rota/disari.ts';
import { revizyonYururlukleri as rotaYururlukleri } from '../rota/disari.ts';
import { siparisSatirlari } from '../satin-alma/disari.ts';
import { malzemePartiBakiyeleri, partiGirisZamanlari } from '../stok/disari.ts';
import { emirNolari as uretimEmriNolari, malzemelerinAcikEmirleri, malzemelerinAcikEmirleriniKilitle, malzemeninSonEmirleri } from '../uretim-emirleri/disari.ts';
import { emirDurumlari } from '../uretim-emirleri/disari.ts';
import type { EtkilenenEmir as UretimdekiEmir } from '../uretim-emirleri/disari.ts';
import {
  MRB_KODU_LISTESI, PARAMETRE_ILETISI, belgeUyumu, benimGorevimMi, eskiRevizyonuBul, ncOgeSurumleri, ogeEksigi, yeniKonfigurasyon, emirAdimiUygunMu, emirGorevleri, emirHatti, emirIlerler, emirKarariOner, etkiAnaliziKur, gorevSuresi,
  asilanKosullar, cevrimIsGunu, ecnBolumOnerisi, ecnTeyitHatasi, kararBolumleri, gerekceyleKapanirMi, ilkParcaTuru, izinliKodlar, kapanisKarari, kapanisKosullari, kararIslemi, kendiTalebiMi, musteriOnayiIstenirMi, siparisKarariOner, stokKarariOner, rotaOgesiEksigi,
  talepAdimiUygunMu, talepGerekmezMi, talepGorevi, talepHatti, topluUygulanirMi, yayinaGonderimEksigi, yeniParcaNoGerekirMi,
} from './kurallar.ts';
import { etkiOzeti, kurulDurumu, kurulGorevleri, kurulHakki, kurulImzaEngeli, kurulSonucu, yayiniIzlenirMi } from './kurallar.ts';
import type { EMIR_ADIMLARI, EtkilenenEmir, EtkiVerisi, GorevAdimi, KurulBirimDurumu, KurulKisisi, OgeDegisikligi, TALEP_ADIMLARI } from './kurallar.ts';
import { kapanisKaniti } from './kapanis-kaniti.ts';
import * as s from './sorgular.ts';
import type { EcnTeyitSatiri, EmirSatiri, GecmisSatiriHam, KararSatiriHam, OgeSatiri, TalepSatiri } from './sorgular.ts';

// Akış: yetkiyi uç verir; burada kilit, sürüm, durum kuralı, yazma, imzalı geçmiş ve iç olay aynı transaction'da. Kişi ve zaman sunucudan.

const TALEP_YOK = 'Değişiklik talebi bulunamadı.';
const EMIR_YOK = 'Değişiklik emri bulunamadı.';
// Talepte seçilebilen parça: üretilen kart (prototipte yalnız aktif ve üretilen parça).
const PARCA_TURLERI = ['mamul', 'yarimamul'] as const;
const SON_KAYIT_SAYISI = 8;

type MalzemeOzeti = { malzemeId: number; kod: string | null; ad: string | null };

async function malzemeOzetHaritasi(db: Db, idler: number[]): Promise<(id: number) => MalzemeOzeti> {
  const harita = await malzemeOzetleri(db, idler);
  return (id) => {
    const o = harita.get(id);
    return { malzemeId: id, kod: o?.kod ?? null, ad: o?.ad ?? null };
  };
}

async function gecmisCevabi(db: Db, satirlar: GecmisSatiriHam[]): Promise<GecmisSatiri[]> {
  const adlar = await kisiAdlari(db, satirlar.map((g) => g.kisiId));
  return satirlar.map((g) => ({
    kisiId: g.kisiId, kisiAdi: adlar.get(g.kisiId) ?? null, zaman: g.zaman, olay: g.olay, imzaAnlami: g.imzaAnlami, aciklama: g.aciklama, ozet: g.ozet,
  }));
}

// İmzalı olayın anlamı sözleşmeden; imzasız olayda null.
function imza(olay: GecmisOlayi): string | null {
  return (IMZA_ANLAMLARI as Partial<Record<GecmisOlayi, string>>)[olay] ?? null;
}

/* ---------------- Talep ---------------- */

export async function talepCevabi(db: Db, id: number, kullanici: Kullanici): Promise<TalepCevabi> {
  const t = await s.talepGetir(db, id);
  if (t === null) throw bulunamadi(TALEP_YOK);
  const kalemler = await s.talepMalzemeleri(db, [id]);
  const gecmis = await s.talepGecmisi(db, id);
  const ozet = await malzemeOzetHaritasi(db, kalemler.map((k) => k.malzemeId));
  const acanAdi = (await kisiAdlari(db, [t.acanKisiId])).get(t.acanKisiId) ?? null;
  const cizimler = await malzemelerinParcaCizimleri(db, kalemler.map((k) => k.malzemeId));
  const yururluktekiCizim = (id: number): string | null => cizimler.get(id)?.revizyonlar.find((r) => r.durum === 'yayinda')?.revKodu ?? null;
  return {
    id: t.id, no: t.no, baslik: t.baslik, aciklama: t.aciklama, onSinif: t.onSinif, sinif: t.sinif, aciliyet: t.aciliyet, durum: t.durum,
    malzemeler: kalemler.map((k) => ({ ...ozet(k.malzemeId), cizimRevizyonu: yururluktekiCizim(k.malzemeId), tasarimOtoritesi: null, sozlesmeKonfigurasyonu: null, kullanimYeri: null })),
    cevaplar: t.cevaplar, etki: t.etki, musteriReferansi: t.musteriReferansi,
    acan: { kisiId: t.acanKisiId, kisiAdi: acanAdi, zaman: t.acilis },
    emirId: await s.talebinEmri(db, id),
    kurul: await kurulCevabi(db, t, kullanici),
    gecmis: await gecmisCevabi(db, gecmis),
    surum: t.surum,
  };
}

export async function talepleriListele(db: Db, q: TaleplerSorgusu): Promise<TalepListeCevabi> {
  const suzgec = { kapsam: q.kapsam, durum: q.durum, sinif: q.sinif, ara: q.ara };
  const liste = await sayfaliListe(q, { say: () => s.talepSay(db, suzgec), satirlar: (dilim) => s.talepListesi(db, suzgec, dilim) });
  const kalemler = await s.talepMalzemeleri(db, liste.satirlar.map((t) => t.id));
  const [ozet, adlar] = [await malzemeOzetHaritasi(db, kalemler.map((k) => k.malzemeId)), await kisiAdlari(db, liste.satirlar.map((t) => t.acanKisiId))];
  return {
    ...liste,
    satirlar: liste.satirlar.map((t) => ({
      id: t.id, no: t.no, baslik: t.baslik, sinif: t.sinif, aciliyet: t.aciliyet, durum: t.durum,
      malzemeler: kalemler.filter((k) => k.talepId === t.id).map((k) => ozet(k.malzemeId)),
      acilis: t.acilis, acanAdi: adlar.get(t.acanKisiId) ?? null, emirNo: t.emirNo,
    })),
  };
}

export async function parcaAdaylari(db: Db, ara: string | undefined): Promise<ParcaAdaylariCevabi> {
  const liste = await malzemeAra(db, { metin: ara ?? null, turler: PARCA_TURLERI, yalnizAktif: true, sayfa: 1, sayfaBoyu: 50 });
  return { parcalar: liste.satirlar.map((m) => ({ malzemeId: m.id, kod: m.kod, ad: m.ad })) };
}

// DY-20: talepteki her parça var olan, aktif, üretilen (mamul ya da yarı mamul) karttır.
async function talepParcalariniDenetle(db: Db, idler: readonly number[]): Promise<void> {
  const ozetler = await malzemeOzetleri(db, [...idler]);
  for (const id of idler) {
    const o = ozetler.get(id);
    if (o === undefined) throw dogrulama('Seçilen parça bulunamadı.', 'malzemeIdleri');
    if (o.onayDurumu !== 'aktif' || !(PARCA_TURLERI as readonly string[]).includes(o.tur)) {
      throw dogrulama(`${o.kod}: değişiklik talebi yalnız aktif mamul veya yarı mamul kartına açılır.`, 'malzemeIdleri');
    }
  }
}

export async function talepAc(db: Db, kullanici: Kullanici, g: TalepAcGovdesi): Promise<TalepCevabi> {
  await talepParcalariniDenetle(db, g.malzemeIdleri);
  const id = await s.talepEkle(db, {
    baslik: g.baslik, aciklama: g.aciklama ?? null, onSinif: g.onSinif ?? null, aciliyet: g.aciliyet, acanKisiId: kullanici.id, malzemeIdleri: g.malzemeIdleri,
  });
  const t = await s.talepGetir(db, id);
  if (t === null) throw new Error('Yazılan talep okunamadı.');
  await s.gecmisEkle(db, { talepId: id, olay: 'talep_gonderildi', kisiId: kullanici.id, imzaAnlami: null, aciklama: null, ozet: 'Talep gönderildi' });
  await s.olayEkle(db, { tur: 'talep_gonderildi', ilgili: null, kayitNo: t.no, alanlar: {
    ...(t.onSinif === null ? {} : { onSinif: SINIF_ADLARI[t.onSinif] }), aciliyet: ACILIYET_ADLARI[t.aciliyet],
  } });
  return talepCevabi(db, id, kullanici);
}

// Kilit, sürüm ve durum sırasıyla: eski sürüm durumdan önce bildirilir.
async function talepAdimi(db: Db, id: number, surum: number, adim: keyof typeof TALEP_ADIMLARI): Promise<TalepSatiri> {
  const t = await s.talepKilitle(db, id);
  if (t === null) throw bulunamadi(TALEP_YOK);
  if (t.surum !== surum) throw eskiSurum();
  if (!talepAdimiUygunMu(adim, t.durum)) throw cakisma(`Talep bu aşamada (${TALEP_DURUM_ADLARI[t.durum]}) bu adıma açık değil.`);
  return t;
}

async function talepYaz(db: Db, t: TalepSatiri, surum: number, y: s.TalepYazimi): Promise<void> {
  await surumluGuncelle({ guncelle: () => s.talepGuncelle(db, t.id, surum, y), varMi: () => s.talepVarMi(db, t.id), bulunamadiIletisi: TALEP_YOK });
}

export async function siniflandir(db: Db, kullanici: Kullanici, id: number, g: SiniflandirGovdesi): Promise<TalepCevabi> {
  const t = await talepAdimi(db, id, g.surum, 'siniflandir');
  if (talepGerekmezMi(g.cevaplar)) throw dogrulama(PARAMETRE_ILETISI, 'cevaplar');
  const farkli = sinifGerekcesiGerekir(g.cevaplar, g.sinif);
  if (farkli && (g.not ?? null) === null) throw dogrulama(SINIF_GEREKCESI_ILETISI, 'not');
  const oneri = onerilenSinif(g.cevaplar);
  await talepYaz(db, t, g.surum, { durum: 'analizde', sinif: g.sinif, aciliyet: g.aciliyet, cevaplar: g.cevaplar });
  await s.gecmisEkle(db, {
    talepId: id, olay: 'siniflandirildi', kisiId: kullanici.id, imzaAnlami: null, aciklama: g.not ?? null,
    ozet: `Sınıflandırıldı: ${SINIF_ADLARI[g.sinif]}, aciliyet ${ACILIYET_ADLARI[g.aciliyet]}`
      + (farkli && oneri !== null && oneri !== 'planlama' ? ` (önerilen ${SINIF_ADLARI[oneri]} yerine)` : ''),
  });
  return talepCevabi(db, id, kullanici);
}

// Talebin parçalarının açık emirleri, stoktaki partileri, yoldaki satırları ve NC programları sahiplerinden okunur.
async function etkiVerisi(db: Db, malzemeIdleri: number[]): Promise<EtkiVerisi> {
  const { emirler, partiler, siparisler } = await etkilenenler(db, malzemeIdleri);
  const ozet = await malzemeOzetHaritasi(db, malzemeIdleri);
  let ncProgramlari: string[] | null = null;
  if (ncProgramCozucusu !== null) {
    ncProgramlari = [];
    for (const m of malzemeIdleri) for (const p of await ncProgramCozucusu(db, m)) if (p.durum !== 'eski') ncProgramlari.push(p.ad);
  }
  return {
    emirler: emirler.map((u) => ({ uretimEmriId: u.id, emirNo: u.emirNo, malzeme: ozet(u.malzemeNo), revizyon: u.parcaRevizyonKodu, adet: u.adet, emir: etkilenenEmir(u, null) })),
    stok: partiler.map((p) => ({ malzeme: ozet(p.malzemeId), revizyon: p.parcaRevizyonu, miktar: p.miktar, lotNo: p.lotNo })),
    siparisler: siparisler.map((x) => ({ siparisNo: x.siparisNo, malzeme: ozet(x.malzemeNo!), kalanMiktar: x.kalanMiktar, birim: x.birim, beklenenTeslim: x.beklenenTeslim })),
    ncProgramlari,
  };
}

export async function etkiAnalizi(db: Db, kullanici: Kullanici, id: number, g: EtkiAnaliziGovdesi): Promise<TalepCevabi> {
  const t = await talepAdimi(db, id, g.surum, 'etkiAnalizi');
  if (t.sinif === null) throw new Error('Analizdeki talebin sınıfı yok.');
  const malzemeler = [...new Set((await s.talepMalzemeleri(db, [id])).map((k) => k.malzemeId))];
  const etki = etkiAnaliziKur(t.sinif, await s.simdi(db), await etkiVerisi(db, malzemeler),
    { maliyetEtkisi: g.maliyetEtkisi, teslimatEtkisi: g.teslimatEtkisi, etkiNotu: g.aciklama ?? null });
  await talepYaz(db, t, g.surum, { durum: 'ccb_bekliyor', etki });
  await s.gecmisEkle(db, {
    talepId: id, olay: 'etki_analizi', kisiId: kullanici.id, imzaAnlami: null, aciklama: g.aciklama ?? null, ozet: etkiOzeti(etki),
  });
  await s.olayEkle(db, { tur: 'etki_analizi', ilgili: null, kayitNo: t.no, alanlar: { fai: etki.fai } });
  await kurulBildirimleriAc(db, t, await talebinKurulu(db, { ...t, durum: 'ccb_bekliyor' }));
  return talepCevabi(db, id, kullanici);
}

/* ---------------- Kurul: dört birim (4952) ---------------- */

async function kurulKisisi(db: Db, kullanici: Kullanici): Promise<KurulKisisi> {
  return { id: kullanici.id, sistemYoneticisi: await yoneticiMi(db, kullanici), islemler: kullanici.islemler };
}

// Yetkililer yalnız kurul beklerken okunur; kapanmış kurulda imzalar yeter.
async function kurulOku(db: Db, talepler: readonly { id: number; durum: TalepDurumu; acanKisiId: number }[]): Promise<Map<number, KurulBirimDurumu[]>> {
  const imzalar = await s.kurulImzalari(db, talepler.map((t) => t.id));
  const yetkiler = talepler.some((t) => talepAdimiUygunMu('ccb', t.durum)) ? await kisilerinVerilenIslemleri(db) : new Map<number, Islem[]>();
  return new Map(talepler.map((t) => [t.id, kurulDurumu({ ...t, imzalar: imzalar.filter((i) => i.talepId === t.id), yetkiler })]));
}
const talebinKurulu = async (db: Db, t: TalepSatiri): Promise<KurulBirimDurumu[]> => (await kurulOku(db, [t])).get(t.id) ?? [];

async function kurulCevabi(db: Db, t: TalepSatiri, kullanici: Kullanici): Promise<KurulSatiri[] | null> {
  const satirlar = await talebinKurulu(db, t);
  if (!talepAdimiUygunMu('ccb', t.durum) && satirlar.every((x) => x.imza === null)) return null;
  const kisi = await kurulKisisi(db, kullanici);
  const adlar = await kisiAdlari(db, satirlar.flatMap((x) => (x.imza === null ? [] : [x.imza.kisiId])));
  return satirlar.map((x) => ({
    birim: x.birim, hal: x.hal, hakkim: kurulHakki(x, kisi, t.acanKisiId),
    imza: x.imza === null ? null : {
      kisiId: x.imza.kisiId, kisiAdi: adlar.get(x.imza.kisiId) ?? null, zaman: x.imza.zaman, aciklama: x.imza.aciklama, yerine: x.imza.yerine,
    },
  }));
}

const kurulBildirimiKapat = (db: Db, talepId: number, birim: KurulBirimi): Promise<number> =>
  bildirimKapat(db, { tur: KURUL_BILDIRIM_TURLERI[birim], kaynakKimlik: String(talepId) });
async function kurulBildirimleriniKapat(db: Db, talepId: number): Promise<void> {
  for (const b of KURUL_BIRIMLERI) await kurulBildirimiKapat(db, talepId, b);
}

// Alıcı birimin o an imzalayabilen yetkilileridir; yetkilisi yoksa talebi açan dışındaki sistem yöneticileri.
async function kurulBildirimleriAc(db: Db, t: TalepSatiri, satirlar: readonly KurulBirimDurumu[]): Promise<void> {
  const yetkilisiz = satirlar.some((x) => x.hal === 'yetkilisiz');
  const yoneticiler = !yetkilisiz ? [] : (await rollerdekiKisiler(db, (await rollerVeBayraklari(db)).filter((r) => r.yonetici).map((r) => r.id)))
    .filter((id) => !kendiTalebiMi(t.acanKisiId, id));
  for (const x of satirlar) {
    if (x.hal !== 'bekliyor' && x.hal !== 'yetkilisiz') continue;
    const ad = KURUL_BIRIM_ADLARI[x.birim];
    await bildirimGonder(db, {
      tur: KURUL_BILDIRIM_TURLERI[x.birim], kayitNo: t.no, baslik: `${t.no}: ${t.baslik}`,
      metin: x.hal === 'bekliyor' ? `${ad} imzanızı bekliyor.` : `${ad} biriminde yetkili kişi yok; birimin yerine gerekçe yazarak imzalayın.`,
      yol: `/degisiklik-yonetimi/degisiklikler/talepler/${String(t.id)}`, kaynakKimlik: String(t.id),
      yalnizKisiler: true, kisiler: x.hal === 'bekliyor' ? x.yetkililer : yoneticiler,
    });
  }
}

// DY-36: birim imzası. Talep kilitlenir, sonra yetkililer ve imzalar okunur; sürüm istenmez, dört birim aynı anda imzalayabilir.
// Dördüncü onay talebi ilerletir, ilk ret kapatır; verilmiş imza geri alınmaz ve silinmez.
export async function ccbKarari(db: Db, kullanici: Kullanici, id: number, g: CcbGovdesi): Promise<TalepCevabi> {
  const t = await s.talepKilitle(db, id);
  if (t === null) throw bulunamadi(TALEP_YOK);
  if (!talepAdimiUygunMu('ccb', t.durum)) throw cakisma(`Talep bu aşamada (${TALEP_DURUM_ADLARI[t.durum]}) kurul imzasına açık değil.`);
  if (t.sinif === null || t.etki === null) throw new Error('CCB bekleyen talebin sınıfı ya da etki analizi yok.');
  const kurul = await talebinKurulu(db, t);
  const kisi = await kurulKisisi(db, kullanici);
  const engel = kurulImzaEngeli(kurul, g.birim, kisi, t.acanKisiId);
  if (engel !== null) throw engel.tur === 'cakisma' ? cakisma(engel.ileti) : yetkiYok(engel.ileti);
  const yerine = kurul.some((x) => x.birim === g.birim && kurulHakki(x, kisi, t.acanKisiId) === 'yerine');
  const aciklama = g.aciklama ?? null;
  // Gerekçesiz ret izlenemez; ekranın zorunlu alanı tek başına yetmez.
  if (aciklama === null && g.karar === 'ret') throw dogrulama(RET_GEREKCESI_ILETISI, 'aciklama');
  if (aciklama === null && yerine) throw dogrulama(YERINE_GEREKCESI_ILETISI, 'aciklama');
  await s.kurulImzasiEkle(db, id, { birim: g.birim, karar: g.karar, kisiId: kullanici.id, aciklama, yerine });
  const imzalayan = `${KURUL_BIRIM_ADLARI[g.birim]}${yerine ? ' yerine, birimde yetkili yok' : ''}`;
  const anlam = yerine ? YERINE_IMZA_ANLAMLARI[g.karar] : imza(g.karar === 'ret' ? 'ccb_ret' : 'ccb_birim_onayi');
  const sonuc = kurulSonucu(await s.kurulImzalari(db, [id]));
  const gecmis = (olay: GecmisOlayi, ozet: string, imzaAnlami: string | null, not: string | null): Promise<void> =>
    s.gecmisEkle(db, { talepId: id, olay, kisiId: kullanici.id, imzaAnlami, aciklama: not, ozet });
  if (sonuc === 'ret') {
    await talepYaz(db, t, t.surum, { durum: 'reddedildi' });
    await gecmis('ccb_ret', `Kurul reddetti: ${imzalayan}`, anlam, aciklama);
    await s.olayEkle(db, { tur: 'talep_reddedildi', ilgili: null, kayitNo: t.no, alanlar: { birim: KURUL_BIRIM_ADLARI[g.birim], gerekce: aciklama ?? '' } });
    await kurulBildirimleriniKapat(db, id);
    return talepCevabi(db, id, kullanici);
  }
  await gecmis('ccb_birim_onayi', `Kurul onayı: ${imzalayan}`, anlam, aciklama);
  if (sonuc === null) {
    await s.talepSurumArtir(db, id);
    await kurulBildirimiKapat(db, id, g.birim);
    // İmzalayan başka bir birimin de yetkilisiydi: o birimin görevi kalan yetkililere, kalmadıysa sistem yöneticisine geçer.
    const etkilenen = new Set(kurul.filter((x) => x.birim !== g.birim && x.yetkililer.includes(kullanici.id)).map((x) => x.birim));
    if (!yerine && etkilenen.size > 0) {
      for (const b of etkilenen) await kurulBildirimiKapat(db, id, b);
      await kurulBildirimleriAc(db, t, (await talebinKurulu(db, t)).filter((x) => etkilenen.has(x.birim)));
    }
    return talepCevabi(db, id, kullanici);
  }
  const musteri = musteriOnayiIstenirMi(t.sinif, t.etki.musteriOnayiGerekir);
  await talepYaz(db, t, t.surum, { durum: musteri ? 'musteri_onayi_bekliyor' : 'onaylandi' });
  // Sonuç satırı imza değildir: imzalar birim satırlarındadır.
  await gecmis('ccb_onay', `Değişiklik kurulu onayladı: dört birim imzaladı.${musteri ? ' Müşteri onayı gerekiyor.' : ''}`, null, null);
  if (musteri) await s.olayEkle(db, { tur: 'musteri_onayi_istendi', ilgili: null, kayitNo: t.no, alanlar: { sinif: t.sinif } });
  await kurulBildirimleriniKapat(db, id);
  return talepCevabi(db, id, kullanici);
}

// DY-26: açan kişi kararsız talebini gerekçeyle geri çeker; talep kapanır, geçmiş ve olay günlüğü kalır. Yeni işlem yoktur: talep açma işlemi.
export async function geriCek(db: Db, kullanici: Kullanici, id: number, g: GeriCekGovdesi): Promise<TalepCevabi> {
  const t = await s.talepKilitle(db, id);
  if (t === null) throw bulunamadi(TALEP_YOK);
  if (t.surum !== g.surum) throw eskiSurum();
  if (!kendiTalebiMi(t.acanKisiId, kullanici.id)) throw yetkiYok('Talebi yalnız açan kişi geri çekebilir.');
  if (!geriCekilebilirMi(t.durum)) throw cakisma(`Talep bu aşamada (${TALEP_DURUM_ADLARI[t.durum]}) geri çekilemez; kurul kararından sonra geri çekme yoktur.`);
  await talepYaz(db, t, g.surum, { durum: 'geri_cekildi' });
  await s.gecmisEkle(db, { talepId: id, olay: 'geri_cekildi', kisiId: kullanici.id, imzaAnlami: null, aciklama: g.aciklama, ozet: 'Talep geri çekildi' });
  await s.olayEkle(db, { tur: 'talep_geri_cekildi', ilgili: null, kayitNo: t.no, alanlar: { gerekce: g.aciklama } });
  await kurulBildirimleriniKapat(db, id);
  return talepCevabi(db, id, kullanici);
}

export async function musteriOnayi(db: Db, kullanici: Kullanici, id: number, g: MusteriOnayiGovdesi): Promise<TalepCevabi> {
  const t = await talepAdimi(db, id, g.surum, 'musteriOnayi');
  await talepYaz(db, t, g.surum, { durum: 'onaylandi', musteriReferansi: g.referans });
  await s.gecmisEkle(db, {
    talepId: id, olay: 'musteri_onayi', kisiId: kullanici.id, imzaAnlami: imza('musteri_onayi'), aciklama: g.aciklama ?? null,
    ozet: `Müşteri onayı kaydedildi: ${g.referans}`,
  });
  return talepCevabi(db, id, kullanici);
}

export async function emirAc(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<EmirCevabi> {
  const t = await talepAdimi(db, id, surum, 'emirAc');
  if (t.sinif === null) throw new Error('Onaylı talebin sınıfı yok.');
  await talepYaz(db, t, surum, { durum: 'emir_acildi' });
  const emirId = await s.emirEkle(db, {
    talepId: id, baslik: t.baslik, sinif: t.sinif, aciliyet: t.aciliyet, musteriReferansi: t.musteriReferansi, koordinatorKisiId: kullanici.id,
  });
  const e = await s.emirGetir(db, emirId);
  if (e === null) throw new Error('Yazılan emir okunamadı.');
  await s.gecmisEkle(db, { talepId: id, olay: 'emir_acildi', kisiId: kullanici.id, imzaAnlami: null, aciklama: null, ozet: `${e.no} açıldı` });
  await s.gecmisEkle(db, { emirId, olay: 'emir_acildi', kisiId: kullanici.id, imzaAnlami: null, aciklama: null, ozet: `Değişiklik emri açıldı. Kaynak: ${t.no}` });
  await s.olayEkle(db, { tur: 'emir_acildi', ilgili: null, kayitNo: e.no, alanlar: { talep: t.no, sinif: e.sinif } });
  return emirCevabi(db, emirId, kullanici);
}

/* ---------------- Emir ---------------- */

function gecerlilikCevabi(e: EmirSatiri, ozet: (id: number) => MalzemeOzeti): EmirCevabi['gecerlilik'] {
  switch (e.gecerlilikTuru) {
    case 'seri':
      if (e.gecerlilikSonUrunId === null || e.gecerlilikIlkSeri === null) throw new Error(`Seri geçerliliği eksik: ${e.no}`);
      return { tur: 'seri', sonUrun: ozet(e.gecerlilikSonUrunId), ilkSeri: e.gecerlilikIlkSeri };
    case 'tarih':
      if (e.gecerlilikTarihi === null) throw new Error(`Tarih geçerliliği eksik: ${e.no}`);
      return { tur: 'tarih', tarih: e.gecerlilikTarihi };
    case 'tum': return { tur: 'tum' };
    case null:
    default: return null;
  }
}

// Yayının geçerliliği; yayınlanmamış emirde null.
function emirGecerliligi(e: EmirSatiri): Gecerlilik | null {
  if (e.gecerlilikTuru === 'tarih' && e.gecerlilikTarihi !== null) return { tur: 'tarih', tarih: e.gecerlilikTarihi };
  if (e.gecerlilikTuru === 'seri' && e.gecerlilikSonUrunId !== null && e.gecerlilikIlkSeri !== null) {
    return { tur: 'seri', sonUrunMalzemeId: e.gecerlilikSonUrunId, ilkSeri: e.gecerlilikIlkSeri };
  }
  return e.gecerlilikTuru === 'tum' ? { tur: 'tum' } : null;
}

// Kapanış koşulları ve kalem başına üretim kanıtı; ekran ve kapatma aynı hesabı kullanır.
async function kapanisDurumu(
  db: Db, e: EmirSatiri,
  g: { kalemler: s.KalemSatiri[]; ogeler: OgeSatiri[]; kararlar: KararSatiriHam[]; fai: { durum: string }[]; teyitler: EcnTeyitSatiri[] },
): Promise<{ kosullar: ReturnType<typeof kapanisKosullari>; kalemKaniti: ReadonlyMap<number, boolean | null> }> {
  const kanit = await kapanisKaniti(db, { yayin: e.yayinZamani, gecerlilik: emirGecerliligi(e), kalemler: g.kalemler, ogeler: g.ogeler, kararlar: g.kararlar });
  return {
    kosullar: kapanisKosullari({
      kaynakBagli: e.kararKaynagiBagli === true,
      bekleyenKarar: g.kararlar.filter((k) => k.verilenKod === null).length,
      bekleyenFai: g.fai.filter((f) => f.durum === 'bekliyor').length,
      bekleyenEcn: ecnBekleyen(g.teyitler),
      uyumsuzSeri: kanit.uyumsuzSeri, yeniRevizyonlaUretim: kanit.yeniRevizyonlaUretim,
    }),
    kalemKaniti: kanit.kalemKaniti,
  };
}

// Değişiklik yayınlandı ama yeni çizimi, modeli ya da rotası kendi sayfasında yayınlanmadı: atölye o güne kadar eskisini görür. Çizimin
// taslaktan çıkmış olması, rotanın bir kez yürürlüğe alınmış olması yeter; sonra gelen revizyon değişikliği taşır.
async function yayinBekleyenler(
  db: Db, e: EmirSatiri, kalemler: readonly s.KalemSatiri[], ogeler: readonly OgeSatiri[], ozet: (id: number) => MalzemeOzeti, etiket: OgeEtiketi,
): Promise<EmirCevabi['yayinBekleyen']> {
  if (!yayiniIzlenirMi(e.durum)) return [];
  const yeniler = ogeler.flatMap((o) => {
    const tur = YAYINI_IZLENEN_OGELER.find((x) => x === o.tur);
    const kalem = kalemler.find((k) => k.id === o.kalemId);
    return tur === undefined || kalem === undefined || o.yeniRevizyonId === null ? [] : [{ tur, kalem, id: o.yeniRevizyonId }];
  });
  const rotalar = await rotaYururlukleri(db, yeniler.filter((o) => o.tur === 'rota').map((o) => o.id));
  const sonuc: EmirCevabi['yayinBekleyen'] = [];
  for (const o of yeniler) {
    const belge = o.tur === 'rota' ? undefined
      : (await (o.tur === 'cizim' ? malzemeninTeknikResimleri : malzemeninModelRevizyonlari)(db, o.kalem.malzemeId)).find((r) => r.revizyonId === o.id);
    const bekler = o.tur === 'rota' ? rotalar.has(o.id) && rotalar.get(o.id)?.yururlugeAlma === null : belge?.durum === 'taslak';
    if (bekler) {
      sonuc.push({
        kalemId: o.kalem.id, malzeme: ozet(o.kalem.malzemeId), tur: o.tur, belgeId: belge?.belgeId ?? null,
        etiket: etiket({ malzemeId: o.kalem.malzemeId, tur: o.tur, revizyonId: o.id }),
      });
    }
  }
  return sonuc;
}

type HedefBagi = Pick<KararSatiriHam, 'hedef' | 'hedefId'>;
async function hedefEtiketleri(db: Db, kararlar: readonly HedefBagi[], ozet: (id: number) => MalzemeOzeti): Promise<(k: HedefBagi) => string | null> {
  const kimlikler = (h: KararHedefi) => kararlar.filter((k) => k.hedef === h).map((k) => k.hedefId);
  const emirEtiketleri = await uretimEmriNolari(db, kimlikler('emir'));
  const partiEtiketleri = await partiGirisZamanlari(db, kimlikler('stok'));
  const siparisEtiketleri = new Map((kimlikler('siparis_satiri').length === 0 ? [] : await siparisSatirlari(db, kimlikler('siparis_satiri'))).map((x) => [x.id, x.siparisNo]));
  return (k) => {
    switch (k.hedef) {
      case 'emir': return emirEtiketleri.get(k.hedefId) ?? null;
      case 'stok': return partiEtiketleri.get(k.hedefId)?.lotNo ?? null;
      case 'siparis_satiri': return siparisEtiketleri.get(k.hedefId) ?? null;
      case 'partisiz_stok': return ozet(k.hedefId).kod;
    }
  };
}

// Kullanıcı verilirse onun gerekçeyle kapatma hakkı hesaplanır (yalnız yönetici); verilmezse yok sayılır.
export async function emirCevabi(db: Db, id: number, kullanici?: Kullanici): Promise<EmirCevabi> {
  const e = await s.emirGetir(db, id);
  if (e === null) throw bulunamadi(EMIR_YOK);
  const kalemler = await s.emirKalemleri(db, id);
  const ogeler = await s.emirOgeleri(db, id);
  const kararlar = await s.emirKararlari(db, id);
  const fai = await s.emirIlkParcalari(db, id);
  const gecmis = await s.emirGecmisi(db, id);
  const teyitler = await s.emirEcnTeyitleri(db, id);
  const ozet = await malzemeOzetHaritasi(db, [...kalemler.map((k) => k.malzemeId), ...(e.gecerlilikSonUrunId === null ? [] : [e.gecerlilikSonUrunId])]);
  const malzemeNo = new Map(kalemler.map((k) => [k.id, k.malzemeId]));
  const etiket = await ogeEtiketleri(db, ogeler.flatMap((o) => [o.eskiRevizyonId, o.yeniRevizyonId].filter((x): x is number => x !== null)
    .map((revizyonId) => ({ malzemeId: malzemeNo.get(o.kalemId) ?? 0, tur: o.tur, revizyonId }))));
  const revizyonBagi = (o: OgeSatiri | undefined, uc: 'eski' | 'yeni') => {
    const revizyonId = (uc === 'eski' ? o?.eskiRevizyonId : o?.yeniRevizyonId) ?? null;
    return o === undefined || revizyonId === null ? null
      : { id: revizyonId, etiket: etiket({ malzemeId: malzemeNo.get(o.kalemId) ?? 0, tur: o.tur, revizyonId, surum: uc === 'eski' ? o.eskiSurum : o.yeniSurum }) };
  };
  const emirDurumu = await emirDurumlari(db, kararlar.filter((k) => k.hedef === 'emir').map((k) => k.hedefId));
  const hedefEtiketi = await hedefEtiketleri(db, kararlar, ozet);
  const adlar = await kisiAdlari(db, [
    e.koordinatorKisiId, ...kararlar.flatMap((k) => k.verenKisiId ?? []), ...fai.flatMap((f) => f.onaylayanKisiId ?? []),
    ...teyitler.flatMap((t) => [t.okuyanKisiId, t.uygulayanKisiId].filter((x): x is number => x !== null)),
  ]);
  const kisi = (kisiId: number, zaman: string) => ({ kisiId, kisiAdi: adlar.get(kisiId) ?? null, zaman });
  const { kosullar, kalemKaniti } = await kapanisDurumu(db, e, { kalemler, ogeler, kararlar, fai, teyitler });
  const gerekceyleKapanir = kullanici !== undefined && e.durum === 'dogrulama' && gerekceyleKapanirMi(kosullar) && await yoneticiMi(db, kullanici);
  return {
    id: e.id, no: e.no, baslik: e.baslik, sinif: e.sinif, durum: e.durum,
    talep: e.talepId === null || e.talepNo === null ? null : { id: e.talepId, no: e.talepNo },
    musteriReferansi: e.musteriReferansi,
    kalemler: kalemler.map((k) => {
      const kendi = ogeler.filter((o) => o.kalemId === k.id);
      const ilk = (tur: OgeTuru) => kendi.find((o) => o.tur === tur);
      return {
        id: k.id, malzeme: ozet(k.malzemeId),
        eskiCizimRevizyonu: revizyonBagi(ilk('cizim'), 'eski'), yeniCizimRevizyonu: revizyonBagi(ilk('cizim'), 'yeni'),
        eskiRotaRevizyonu: revizyonBagi(ilk('rota'), 'eski'), yeniRotaRevizyonu: revizyonBagi(ilk('rota'), 'yeni'),
        eskiYeniyeUyar: k.eskiYeniyeUyar, yeniEskiyeUyar: k.yeniEskiyeUyar,
        yeniParcaNoGerekir: yeniParcaNoGerekirMi(e.sinif, k.eskiYeniyeUyar, k.yeniEskiyeUyar),
        yeniParcaNo: k.yeniParcaNo, yeniParcaAdi: k.yeniParcaAdi, yeniParcaRevizyonu: k.yeniParcaRevizyonu,
        ogeler: kendi.map((o) => ({
          tur: o.tur, eski: revizyonBagi(o, 'eski'), yeni: revizyonBagi(o, 'yeni'), eskiSurum: o.eskiSurum, yeniSurum: o.yeniSurum,
        })),
        ozet: k.ozet,
      };
    }),
    gecerlilik: gecerlilikCevabi(e, ozet),
    kararlar: kararlar.map((k) => ({
      id: k.id, hedef: k.hedef, hedefId: k.hedefId, hedefEtiketi: hedefEtiketi(k), hedefDurumu: k.hedef === 'emir' ? emirDurumu.get(k.hedefId) ?? null : null, onerilenKod: k.onerilenKod, mod: k.mod, gerekce: k.gerekce,
      izinliKodlar: k.izinliKodlar, verilenKod: k.verilenKod,
      veren: k.verenKisiId === null || k.verilme === null ? null : kisi(k.verenKisiId, k.verilme),
      sapmaReferansi: k.sapmaReferansi, not: k.not,
    })),
    yayinBekleyen: await yayinBekleyenler(db, e, kalemler, ogeler, ozet, etiket),
    fai: fai.map((f) => ({
      id: f.id, kalemId: f.kalemId, tur: f.tur, durum: f.durum, kanitVar: kalemKaniti.get(f.kalemId) ?? null,
      onaylayan: f.onaylayanKisiId === null || f.onayZamani === null ? null : kisi(f.onaylayanKisiId, f.onayZamani),
    })),
    kapanisKosullari: kosullar,
    ecn: teyitler.length === 0 ? null : {
      no: ecnNo(e.no),
      teyitler: teyitler.map((t) => ({
        bolum: t.bolum, hal: t.uygulandi !== null ? 'uygulandi' as const : t.okundu !== null ? 'okundu' as const : 'bekliyor' as const,
        okuyan: t.okuyanKisiId === null || t.okundu === null ? null : kisi(t.okuyanKisiId, t.okundu),
        uygulayan: t.uygulayanKisiId === null || t.uygulandi === null ? null : kisi(t.uygulayanKisiId, t.uygulandi),
        aciklama: t.aciklama,
      })),
    },
    ecnOnerisi: ecnBolumOnerisi({ ogeler: ogeler.map((o) => o.tur), kararHedefleri: [] }),
    gerekceyleKapanir,
    hurdaMaliyeti: null, reworkMaliyeti: null,
    koordinator: kisi(e.koordinatorKisiId, e.acilis),
    kapanis: e.kapanis,
    gecmis: await gecmisCevabi(db, gecmis),
    surum: e.surum,
  };
}

export async function emirleriListele(db: Db, q: EmirlerSorgusu): Promise<EmirListeCevabi> {
  const suzgec = { kapsam: q.kapsam, durum: q.durum, sinif: q.sinif, ara: q.ara };
  const liste = await sayfaliListe(q, { say: () => s.emirSay(db, suzgec), satirlar: (dilim) => s.emirListesi(db, suzgec, dilim) });
  const ozet = await malzemeOzetHaritasi(db, liste.satirlar.flatMap((e) => e.gecerlilikSonUrunId ?? []));
  return {
    ...liste,
    satirlar: liste.satirlar.map((e) => ({
      id: e.id, no: e.no, baslik: e.baslik, sinif: e.sinif, durum: e.durum, acilis: e.acilisTarihi, kapanis: e.kapanis,
      gecerlilik: gecerlilikCevabi(e, ozet), bekleyenKarar: e.bekleyenKarar, bekleyenFai: e.bekleyenFai,
    })),
  };
}

// ECN kaydı olmayan emirde (3832 öncesi yayın ya da yayınlanmamış) bekleyen sayısı bilinmez.
function ecnBekleyen(teyitler: readonly EcnTeyitSatiri[]): number | null {
  return teyitler.length === 0 ? null : teyitler.filter((t) => t.uygulandi === null).length;
}

async function emirAdimi(db: Db, id: number, surum: number, adim: keyof typeof EMIR_ADIMLARI): Promise<EmirSatiri> {
  const e = await s.emirKilitle(db, id);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (e.surum !== surum) throw eskiSurum();
  if (!emirAdimiUygunMu(adim, e.durum)) throw cakisma('Değişiklik emri bu aşamada bu adıma açık değil.');
  return e;
}

async function emirYaz(db: Db, e: EmirSatiri, surum: number, y: s.EmirYazimi): Promise<void> {
  await surumluGuncelle({ guncelle: () => s.emirGuncelle(db, e.id, surum, y), varMi: () => s.emirVarMi(db, e.id), bulunamadiIletisi: EMIR_YOK });
}

async function emirGecmisiYaz(db: Db, emirId: number, kisiId: number, olay: GecmisOlayi, ozet: string, aciklama: string | null = null, imzaAnlami = imza(olay)): Promise<void> {
  await s.gecmisEkle(db, { emirId, olay, kisiId, imzaAnlami, aciklama, ozet });
}

export async function taslakAc(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, surum, 'taslakAc');
  await emirYaz(db, e, surum, { durum: 'revizyon_hazirlaniyor' });
  await emirGecmisiYaz(db, id, kullanici.id, 'taslak_acildi', 'Revizyon hazırlığı başladı');
  return emirCevabi(db, id, kullanici);
}

export async function kalemKaydet(db: Db, kullanici: Kullanici, id: number, g: KalemKaydetGovdesi): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'kalemKaydet');
  const prosesMi = e.sinif === 'P1' || e.sinif === 'P2';
  if (prosesMi && (g.yeniParcaNo != null || g.yeniParcaAdi != null)) throw dogrulama('Proses değişikliğinde yeni parça numarası verilmez.', 'yeniParcaNo');
  // 1608 a: proses değişikliği parça revizyonunu değiştirmez, proses sürümünü artırır.
  if (prosesMi && g.yeniParcaRevizyonu != null) throw dogrulama('Proses değişikliğinde parça revizyonu değişmez.', 'yeniParcaRevizyonu');
  const kalem = (await s.emirKalemleri(db, id)).find((k) => k.id === g.kalemId);
  if (kalem === undefined) throw bulunamadi('Kalem bu değişiklik emrinde yok.');
  const mevcut = (await s.sonKonfigurasyon(db, kalem.malzemeId))?.ogeler ?? null;
  const { turler, ogeler } = kalemOgeleri(g, mevcut);
  const eksik = ogeEksigi(ogeler, mevcut);
  if (eksik !== null) throw dogrulama(eksik, 'ogeler');
  const rotaIdleri = ogeler.filter((o) => o.tur === 'rota').flatMap((o) => [o.eskiRevizyonId, o.yeniRevizyonId].filter((x): x is number => x !== null));
  const kunyeler = rotaIdleri.length === 0 ? [] : (await rotaRevizyonKunyeleri(db, rotaIdleri)).revizyonlar;
  const rotaEksigi = rotaOgesiEksigi(ogeler, kunyeler, kalem.malzemeId);
  if (rotaEksigi !== null) throw dogrulama(rotaEksigi, g.ogeler === undefined ? 'yeniRotaRevizyonuId' : 'ogeler');
  const programlar = ogeler.some((o) => o.tur === 'nc-programi') && ncProgramCozucusu !== null
    ? (await ncProgramCozucusu(db, kalem.malzemeId)).map((p) => ({ id: p.id, surum: p.surum, onayli: p.durum === 'onayli', dogrulandi: p.durum === 'dogrulandi' })) : null;
  const tanimlar = ogeler.some((o) => o.tur === 'markalama-tanimi') && markalamaCozucusu !== null
    ? markalamaKunyeleri(await markalamaCozucusu(db, kalem.malzemeId)).map((t) => ({ id: t.id, surum: t.surum })) : null;
  const nc = ncOgeSurumleri(ogeler, programlar, mevcut, tanimlar);
  if ('hata' in nc) throw dogrulama(nc.hata, 'ogeler');
  await s.kalemYaz(db, id, g.kalemId, {
    eskiYeniyeUyar: prosesMi ? null : g.eskiYeniyeUyar, yeniEskiyeUyar: prosesMi ? null : g.yeniEskiyeUyar,
    yeniParcaNo: g.yeniParcaNo ?? null, yeniParcaAdi: g.yeniParcaAdi ?? null, yeniParcaRevizyonu: g.yeniParcaRevizyonu ?? null, ozet: g.ozet ?? '',
  });
  await s.ogeleriYaz(db, g.kalemId, turler, nc.ogeler);
  await emirYaz(db, e, g.surum, { durum: e.durum });
  const ad = (await malzemeOzetHaritasi(db, [kalem.malzemeId]))(kalem.malzemeId).kod;
  await emirGecmisiYaz(db, id, kullanici.id, 'kalem_kaydedildi', `${ad ?? 'Kalem'}: taslak kaydedildi`);
  return emirCevabi(db, id, kullanici);
}

// Öğe listesi verilmişse bütün türler onunla yazılır. Verilmemişse yalnız çizim ve rota yeni alanlardan yazılır (DY-23: eskisi
// konfigürasyondan); boş alan o türde değişiklik yok demektir.
function kalemOgeleri(
  g: KalemKaydetGovdesi, mevcut: readonly { tur: OgeTuru; revizyonId: number }[] | null,
): { turler: readonly OgeTuru[]; ogeler: (OgeDegisikligi & { yeniSurum?: number | null | undefined })[] } {
  if (g.ogeler !== undefined) return { turler: OGE_TURLERI, ogeler: g.ogeler };
  const ogeler: OgeDegisikligi[] = [];
  for (const [tur, yeni] of [['cizim', g.yeniCizimRevizyonuId], ['rota', g.yeniRotaRevizyonuId]] as const) {
    if (yeni === null) continue;
    const eski = eskiRevizyonuBul(mevcut, tur);
    if (eski !== yeni) ogeler.push({ tur, eskiRevizyonId: eski, yeniRevizyonId: yeni });
  }
  return { turler: ['cizim', 'rota'], ogeler };
}

export async function yayinaGonder(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, surum, 'yayinaGonder');
  const kalemler = await s.emirKalemleri(db, id);
  const ozet = await malzemeOzetHaritasi(db, kalemler.map((k) => k.malzemeId));
  const eksik = yayinaGonderimEksigi(e.sinif, kalemler.map((k) => ({
    malzemeAdi: ozet(k.malzemeId).kod ?? `Parça ${k.malzemeId}`, eskiYeniyeUyar: k.eskiYeniyeUyar, yeniEskiyeUyar: k.yeniEskiyeUyar,
    yeniParcaNo: k.yeniParcaNo, ozet: k.ozet,
  })));
  if (eksik !== null) throw dogrulama(eksik);
  await emirYaz(db, e, surum, { durum: 'yayina_hazir' });
  await emirGecmisiYaz(db, id, kullanici.id, 'yayina_gonderildi', 'Revizyonlar yayın onayına gönderildi');
  return emirCevabi(db, id, kullanici);
}

export async function geriGonder(db: Db, kullanici: Kullanici, id: number, g: GeriGonderGovdesi): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'geriGonder');
  await emirYaz(db, e, g.surum, { durum: 'revizyon_hazirlaniyor' });
  await emirGecmisiYaz(db, id, kullanici.id, 'geri_gonderildi', 'Düzeltme için hazırlığa geri gönderildi', g.aciklama);
  return emirCevabi(db, id, kullanici);
}

// Etkilenen emir, stok ve yoldaki malzemeyi sahibi modüller verir. null: kaynak bağlı değil; boş diziler: kaynak bağlı, etkilenen yok.
export interface EtkiKaynagi {
  emirler: { uretimEmriId: number; malzemeId: number; emir: EtkilenenEmir }[];
  // Parti başına (1647); partiId boşsa malzemenin partisiz bakiyesi.
  stok: { partiId: number | null; malzemeId: number }[];
  siparisSatirlari: { siparisSatiriId: number; malzemeId: number }[];
}
export type EtkiCozucusu = (db: Db, g: { malzemeIdleri: number[]; gecerlilik: Gecerlilik }) => Promise<EtkiKaynagi | null>;
export const ETKI_KAYNAGI_BAGLI_DEGIL: EtkiCozucusu = async () => null;

// 1644: üretim emri durumu karar tablosunun diline çevrilir. Taslak henüz serbest bırakılmamış öneridir; planlı emir serbesttir.
// Donmuş bölge ve seri aralığı emirde tutulmuyor, termin kayması hesaplanmıyor (UYUM-BORCU 25): termin null olduğundan emir kararı
// hiçbir zaman otomatik uygulanmaz.
function etkilenenEmir(u: UretimdekiEmir, gecerlilik: Gecerlilik | null): EtkilenenEmir {
  const durum: EtkilenenEmir['durum'] = u.fasonda ? 'fasonda' : u.durum === 'basladi' || u.basladi ? 'uretimde' : u.durum === 'planli' ? 'serbest' : 'planli';
  return {
    durum, basladi: u.basladi, donmus: false, seriAraligi: null,
    sonUrunu: gecerlilik?.tur === 'seri' && gecerlilik.sonUrunMalzemeId === u.malzemeNo,
    baslangic: u.baslangic, terminKayar: null,
  };
}

// Etkilenenler sahiplerinden okunur: malzemenin bitmemiş üretim emirleri, pozitif bakiyeli partileri (partisiz bakiye malzeme başına tek
// hedef) ve açık satın alma sipariş satırları (1647). Bitmiş emrin ürünü stoktadır, ayrıca hedef olmaz. Fason hizmet satırı emrin
// parçasıdır; emir hedefi onu kapsar.
async function etkilenenler(db: Db, malzemeIdleri: number[]) {
  const malzemeler = new Set(malzemeIdleri);
  const emirler = await malzemelerinAcikEmirleri(db, malzemeIdleri);
  const partiler = await malzemePartiBakiyeleri(db, malzemeIdleri);
  const siparisler = (await siparisSatirlari(db)).filter((x) => x.isEmriId === null && x.malzemeNo !== null && malzemeler.has(x.malzemeNo));
  return { emirler, partiler, siparisler };
}
export const KAYNAKLARDAN_ETKI: EtkiCozucusu = async (db, g) => {
  const { emirler, partiler, siparisler } = await etkilenenler(db, g.malzemeIdleri);
  return {
    emirler: emirler.map((u) => ({ uretimEmriId: u.id, malzemeId: u.malzemeNo, emir: etkilenenEmir(u, g.gecerlilik) })),
    stok: partiler.map((p) => ({ partiId: p.partiId, malzemeId: p.malzemeId })),
    siparisSatirlari: siparisler.map((x) => ({ siparisSatiriId: x.id, malzemeId: x.malzemeNo! })),
  };
};

function yayinOzeti(g: Gecerlilik, sonUrunKodu: string | null): string {
  if (g.tur === 'seri') return `${sonUrunKodu ?? 'Son ürün'}, seri ${g.ilkSeri} ve sonrası`;
  if (g.tur === 'tarih') return `${g.tarih} ve sonrası başlayan emirler`;
  return 'Tüm açık emirler, karar tablosuna göre';
}

export async function yayinla(
  db: Db, kullanici: Kullanici, id: number, g: YayinlaGovdesi, etkiCozucusu: EtkiCozucusu = KAYNAKLARDAN_ETKI,
): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'yayinla');
  const gecerlilik = g.gecerlilik;
  let sonUrunKodu: string | null = null;
  if (gecerlilik.tur === 'seri') {
    const son = (await malzemeOzetleri(db, [gecerlilik.sonUrunMalzemeId])).get(gecerlilik.sonUrunMalzemeId);
    if (son === undefined) throw dogrulama('Son ürün bulunamadı.', 'gecerlilik');
    sonUrunKodu = son.kod;
  }
  const kalemler = await s.emirKalemleri(db, id);
  for (const k of kalemler) {
    const tur = ilkParcaTuru(e.sinif, k.yeniParcaNo);
    if (tur !== null) await s.ilkParcaEkle(db, id, k.id, tur);
  }
  const konfigurasyonlar = await konfigurasyonlariYaz(db, e, kalemler, kullanici.id);
  // Emir kilidi beklenirken başlatılan emir "başlamış" okunur; kilitten sonra gelen başlatma yayının kararını görür.
  await malzemelerinAcikEmirleriniKilitle(db, kalemler.map((k) => k.malzemeId));
  const kaynak = await etkiCozucusu(db, { malzemeIdleri: kalemler.map((k) => k.malzemeId), gecerlilik });
  const kararlar = kaynak === null ? [] : await kararlariOner(db, e, kalemler, gecerlilik, kaynak, kullanici.id);
  const bekleyenKarar = kararlar.filter((k) => !k.verildi).length;
  const bekleyenFai = (await s.emirIlkParcalari(db, id)).length;
  // Yayınlayanın seçtiği bölümler esastır; çıkan stok ve sipariş kararlarının bölümü her durumda eklenir (karar o bölümün işidir).
  const hedefler = (await s.emirKararlari(db, id)).map((k) => k.hedef);
  const zorunlu = kararBolumleri(hedefler);
  const secilen = g.ecnBolumleri ?? ecnBolumOnerisi({ ogeler: (await s.emirOgeleri(db, id)).map((o) => o.tur), kararHedefleri: hedefler });
  const ecnBolumleri = ECN_BOLUMLERI.filter((b) => secilen.includes(b) || zorunlu.includes(b));
  await s.ecnTeyitleriAc(db, id, ecnBolumleri);
  await ecnBildirimleriAc(db, e, ecnBolumleri, kullanici.id);
  const durum = emirIlerler('karar', bekleyenKarar === 0, bekleyenFai === 0);
  await emirYaz(db, e, g.surum, {
    durum,
    gecerlilik: {
      tur: gecerlilik.tur, sonUrunId: gecerlilik.tur === 'seri' ? gecerlilik.sonUrunMalzemeId : null,
      ilkSeri: gecerlilik.tur === 'seri' ? gecerlilik.ilkSeri : null, tarih: gecerlilik.tur === 'tarih' ? gecerlilik.tarih : null,
    },
    kararKaynagiBagli: kaynak !== null, yayinlandi: true,
  });
  const ozetMetni = yayinOzeti(gecerlilik, sonUrunKodu);
  // Yayın kayıttır: çizim ve rota revizyonu kendi sayfasında yayınlanır, bekleyeni emir sayfası listeler (yayinBekleyenler).
  await emirGecmisiYaz(db, id, kullanici.id, 'yayinlandi', `Değişiklik yayınlandı. Geçerlilik: ${ozetMetni}. Bildirim ${ecnNo(e.no)}: ${ecnBolumleri.map((b) => ECN_BOLUM_ADLARI[b]).join(', ')}`, g.aciklama ?? null);
  if (kararlar.length > 0 && bekleyenKarar === 0) await emirGecmisiYaz(db, id, kullanici.id, 'kararlar_tamam', 'Bütün etki kararları uygulandı');
  if (durum === 'dogrulama' && bekleyenFai === 0 && kalemler.length > 0) await emirGecmisiYaz(db, id, kullanici.id, 'fai_tamam', 'İlk parça kontrolü gerekmiyor');
  for (const k of kalemler) {
    const c = konfigurasyonlar.get(k.id);
    await s.olayEkle(db, {
      tur: 'revizyon_yayinlandi', ilgili: 'rota', kayitNo: e.no,
      alanlar: {
        malzemeId: String(k.malzemeId), yeniParcaNo: k.yeniParcaNo ?? '',
        ogeler: (c?.degisen ?? []).map((o) => `${o.tur}:${o.eskiRevizyonId ?? '-'}>${o.yeniRevizyonId ?? '-'}`).join(' '),
        parcaRevizyonu: c?.parcaRevizyonu ?? '', prosesSurumu: c === undefined ? '' : String(c.prosesSurumu),
      },
    });
  }
  await s.olayEkle(db, { tur: 'gecerlilik', ilgili: 'plan', kayitNo: e.no, alanlar: { gecerlilik: ozetMetni } });
  if (kararlar.length > 0) {
    await s.olayEkle(db, { tur: 'karar_onerildi', ilgili: 'uretim-emirleri', kayitNo: e.no, alanlar: { toplam: String(kararlar.length), bekleyen: String(bekleyenKarar) } });
  }
  return emirCevabi(db, id, kullanici);
}

// DY-24: yayında her kalemin parçası yeni konfigürasyon alır (öğe değişikliği ya da yeni parça revizyonu varsa). Yeni parça numarası
// alan kalemde kart henüz yok (malzemeler açar, Aşama 2): konfigürasyon yazılmaz. Eski revizyon araya giren yayınla konfigürasyondan
// çıktıysa yayın durur (409); hepsi aynı transaction'da.
async function konfigurasyonlariYaz(
  db: Db, e: EmirSatiri, kalemler: s.KalemSatiri[], kisiId: number,
): Promise<Map<number, { parcaRevizyonu: string | null; prosesSurumu: number; degisen: Omit<OgeSatiri, 'kalemId'>[] }>> {
  const ogeler = await s.emirOgeleri(db, e.id);
  const sonuc = new Map<number, { parcaRevizyonu: string | null; prosesSurumu: number; degisen: Omit<OgeSatiri, 'kalemId'>[] }>();
  const tasarimMi = e.sinif === 'D1' || e.sinif === 'D2';
  for (const k of kalemler) {
    if (k.yeniParcaNo !== null) continue;
    const degisen = ogeler.filter((o) => o.kalemId === k.id).map(({ kalemId: _k, ...o }) => o);
    const onceki = await s.sonKonfigurasyon(db, k.malzemeId);
    const revizyonDegisir = tasarimMi && k.yeniParcaRevizyonu !== null && k.yeniParcaRevizyonu !== (onceki?.parcaRevizyonu ?? null);
    if (degisen.length === 0 && !revizyonDegisir) continue;
    const r = yeniKonfigurasyon(onceki, { ogeler: degisen, yeniParcaRevizyonu: k.yeniParcaRevizyonu, tasarimMi });
    if ('hata' in r) throw cakisma(`${r.hata} Kalemi yürürlükteki konfigürasyona göre yeniden kaydedin.`);
    await s.konfigurasyonEkle(db, {
      malzemeId: k.malzemeId, sira: (onceki?.sira ?? 0) + 1, parcaRevizyonu: r.konfigurasyon.parcaRevizyonu,
      prosesSurumu: r.konfigurasyon.prosesSurumu, kaynak: 'ecn', emirId: e.id, kisiId,
      ogeler: await ogeSurumleri(db, k.malzemeId, r.konfigurasyon.ogeler, onceki?.ogeler ?? [], degisen),
    });
    sonuc.set(k.id, { parcaRevizyonu: r.konfigurasyon.parcaRevizyonu, prosesSurumu: r.konfigurasyon.prosesSurumu, degisen });
  }
  return sonuc;
}

// 3998: NC programı aynı satırda sürümlendiği için öğe kilitlendiği andaki sürümü taşır. Bu ECO'nun değiştirdiği öğe (yeni kimlik
// kalemde) kalemde kaydedilen sürümü alır (ECO'da gözden geçirilen); kayıtlı sürüm yoksa (3998 öncesi kalem) yayın anındaki sürümü.
// Dokunulmayan öğe önceki konfigürasyondaki sürümünü korur (Risk B1). Çözücü bağlı değilse ya da program bulunmazsa sürüm bilinmez
// (null). Öteki türlerde sürüm yoktur.
async function ogeSurumleri(
  db: Db, malzemeId: number, ogeler: readonly { tur: OgeTuru; revizyonId: number }[], onceki: readonly s.KonfigurasyonOgesiSatiri[],
  degisen: readonly { tur: OgeTuru; yeniRevizyonId: number | null; yeniSurum: number | null }[],
): Promise<s.KonfigurasyonOgesiSatiri[]> {
  const kalemdeki = (o: { tur: OgeTuru; revizyonId: number }) => degisen.find((d) => d.tur === o.tur && d.yeniRevizyonId === o.revizyonId);
  const degisti = (o: { tur: OgeTuru; revizyonId: number }) => kalemdeki(o) !== undefined;
  const eskisi = (o: { tur: OgeTuru; revizyonId: number }) => (degisti(o) ? undefined : onceki.find((p) => p.tur === o.tur && p.revizyonId === o.revizyonId));
  const guncelGerekir = ogeler.some((o) => o.tur === 'nc-programi' && eskisi(o) === undefined && kalemdeki(o)?.yeniSurum == null);
  const guncel = guncelGerekir && ncProgramCozucusu !== null ? new Map((await ncProgramCozucusu(db, malzemeId)).map((p) => [p.id, p.surum])) : new Map<number, number>();
  // Markalama tanımı da aynı kimlikle sürümlenir (3998-6-2): kalemdeki sürüm, yoksa tanımın bugünkü sürümü.
  const markalamaGerekir = ogeler.some((o) => o.tur === 'markalama-tanimi' && eskisi(o) === undefined && kalemdeki(o)?.yeniSurum == null);
  const tanimSurumu = markalamaGerekir && markalamaCozucusu !== null
    ? new Map(markalamaKunyeleri(await markalamaCozucusu(db, malzemeId)).map((t) => [t.id, t.surum])) : new Map<number, number>();
  return ogeler.map((o) => {
    const eski = eskisi(o);
    if (eski !== undefined) return { tur: o.tur, revizyonId: o.revizyonId, surum: eski.surum };
    const surum = o.tur === 'nc-programi' ? kalemdeki(o)?.yeniSurum ?? guncel.get(o.revizyonId) ?? null
      : o.tur === 'markalama-tanimi' ? kalemdeki(o)?.yeniSurum ?? tanimSurumu.get(o.revizyonId) ?? null : null;
    return { tur: o.tur, revizyonId: o.revizyonId, surum };
  });
}

// DY-9, DY-10, DY-11: her etkilenen hedefe öneri ve izinli kodlar yazılır; otomatik öneri yayını imzalayanın adıyla hemen uygulanır.
async function kararlariOner(
  db: Db, e: EmirSatiri, kalemler: s.KalemSatiri[], gecerlilik: Gecerlilik, kaynak: EtkiKaynagi, kisiId: number,
): Promise<{ verildi: boolean }[]> {
  const sonuc: { verildi: boolean }[] = [];
  const hedefler: { hedef: KararHedefi; hedefId: number; malzemeId: number; emir: EtkilenenEmir | null }[] = [
    ...kaynak.emirler.map((x) => ({ hedef: 'emir' as const, hedefId: x.uretimEmriId, malzemeId: x.malzemeId, emir: x.emir })),
    ...kaynak.stok.map((x) => (x.partiId === null
      ? { hedef: 'partisiz_stok' as const, hedefId: x.malzemeId, malzemeId: x.malzemeId, emir: null }
      : { hedef: 'stok' as const, hedefId: x.partiId, malzemeId: x.malzemeId, emir: null })),
    ...kaynak.siparisSatirlari.map((x) => ({ hedef: 'siparis_satiri' as const, hedefId: x.siparisSatiriId, malzemeId: x.malzemeId, emir: null })),
  ];
  for (const h of hedefler) {
    const kalem = kalemler.find((k) => k.malzemeId === h.malzemeId);
    const oneri = h.emir !== null ? emirKarariOner(e.sinif, gecerlilik, h.emir)
      : h.hedef === 'siparis_satiri' ? siparisKarariOner(e.sinif) : stokKarariOner(e.sinif);
    const izinli = izinliKodlar(h.hedef, h.emir, kalem?.yeniParcaNo != null);
    // Öneri izinli değilse (ör. bekletme stokta yoktur) otomatik uygulanmaz; liste öneriyi taşır ki karar verilebilsin.
    const kodlar = izinli.includes(oneri.kod) ? izinli : [...izinli, oneri.kod];
    const kararId = await s.kararEkle(db, { emirId: e.id, hedef: h.hedef, hedefId: h.hedefId, onerilenKod: oneri.kod, mod: oneri.mod, gerekce: oneri.gerekce, izinliKodlar: kodlar });
    const otomatik = oneri.mod === 'otomatik' && oneri.kod !== 'beklet';
    if (otomatik) await s.kararVer(db, { emirId: e.id, kararId, kod: oneri.kod, kisiId, sapmaReferansi: null, not: 'Otomatik uygulandı' });
    sonuc.push({ verildi: otomatik });
  }
  return sonuc;
}

async function kararSonrasi(db: Db, e: EmirSatiri, surum: number, kisiId: number): Promise<void> {
  const kararlar = await s.emirKararlari(db, e.id);
  const fai = await s.emirIlkParcalari(db, e.id);
  const kararlarTamam = kararlar.every((k) => k.verilenKod !== null);
  const faiTamam = fai.every((f) => f.durum === 'onaylandi');
  const durum = emirIlerler(e.durum, kararlarTamam, faiTamam);
  await emirYaz(db, e, surum, { durum });
  if (e.durum === 'karar' && durum !== 'karar') await emirGecmisiYaz(db, e.id, kisiId, 'kararlar_tamam', 'Bütün etki kararları uygulandı');
  if (durum === 'dogrulama' && e.durum !== 'dogrulama') {
    await emirGecmisiYaz(db, e.id, kisiId, 'fai_tamam', fai.length > 0 ? 'İlk parça kontrolleri tamamlandı' : 'İlk parça kontrolü gerekmiyor');
  }
}

async function kararOlayi(db: Db, e: EmirSatiri, k: KararSatiriHam, kod: KararGovdesi['kod'], kisiAdi: string): Promise<void> {
  await s.olayEkle(db, {
    // Sipariş satırı kararının ilgilisi satın almadır; olay ilgili listesinde yok (UYUM-BORCU 30): ilgili boş, hedef alanda.
    tur: k.hedef === 'emir' ? 'emir_karari' : 'stok_karari',
    ilgili: k.hedef === 'emir' ? 'uretim-emirleri' : k.hedef === 'siparis_satiri' ? null : 'stok', kayitNo: e.no,
    alanlar: { hedef: k.hedef, hedefId: String(k.hedefId), karar: KARAR_KODU_ADLARI[kod], mod: k.mod, kararVeren: kisiAdi },
  });
  if (kod === 'rework') await s.olayEkle(db, { tur: 'rework_istendi', ilgili: 'kalite-merkezi', kayitNo: e.no, alanlar: { hedef: k.hedef, hedefId: String(k.hedefId) } });
  if (kod === 'eskiyle_tamamla_sapma') await s.olayEkle(db, { tur: 'sapma_acildi', ilgili: 'kalite-merkezi', kayitNo: e.no, alanlar: { hedefId: String(k.hedefId) } });
}

// `islem` kararı veren uçtur; kural DY-12 doğru ucu seçer, öteki 403 alır.
export async function kararVer(
  db: Db, kullanici: Kullanici, id: number, g: KararGovdesi,
  islem: Extract<Islem, 'degisiklik-yonetimi.karar-ver' | 'degisiklik-yonetimi.mrb-karar'>,
): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'karar');
  const k = (await s.emirKararlari(db, id)).find((x) => x.id === g.kararId);
  if (k === undefined) throw bulunamadi('Karar bu değişiklik emrinde yok.');
  if (k.verilenKod !== null) throw cakisma('Karar zaten verilmiş.');
  if (!k.izinliKodlar.includes(g.kod)) throw dogrulama('Bu karar seçilen hedef için uygulanamaz.', 'kod');
  const gereken = kararIslemi(k.mod, g.kod);
  if (gereken !== islem) {
    throw yetkiYok(gereken === 'degisiklik-yonetimi.mrb-karar'
      ? 'Bu karar uygunsuzluk kararıdır; öyle verilir.'
      : 'Bu karar uygunsuzluk kararı değildir; etki kararı olarak verilir.');
  }
  const aciklama = g.aciklama ?? null;
  const ad = (await hedefEtiketleri(db, [k], await malzemeOzetHaritasi(db, k.hedef === 'partisiz_stok' ? [k.hedefId] : [])))(k);
  const hedef = `${KARAR_HEDEFI_ADLARI[k.hedef]} ${ad ?? '(adı bulunamadı)'}`;
  if (g.kod === 'beklet') {
    await s.kararNotuYaz(db, id, k.id, aciklama === null ? 'Uygunsuzluk kararı için ertelendi' : `Uygunsuzluk kararı için ertelendi: ${aciklama}`);
    await emirYaz(db, e, g.surum, { durum: e.durum });
    await emirGecmisiYaz(db, id, kullanici.id, 'karar_ertelendi', `Karar ertelendi: ${hedef}`, aciklama);
    return emirCevabi(db, id, kullanici);
  }
  await s.kararVer(db, { emirId: id, kararId: k.id, kod: g.kod, kisiId: kullanici.id, sapmaReferansi: g.sapmaReferansi ?? null, not: aciklama });
  const olay = islem === 'degisiklik-yonetimi.mrb-karar' ? 'mrb_karar' : 'karar';
  await emirGecmisiYaz(db, id, kullanici.id, olay, `Karar: ${hedef}, ${KARAR_KODU_ADLARI[g.kod]}`, aciklama);
  await kararOlayi(db, e, k, g.kod, kullanici.ad);
  await kararSonrasi(db, e, g.surum, kullanici.id);
  return emirCevabi(db, id, kullanici);
}

export async function topluKarar(db: Db, kullanici: Kullanici, id: number, surum: number): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, surum, 'karar');
  const uygulanacak = (await s.emirKararlari(db, id)).filter(topluUygulanirMi);
  if (uygulanacak.length === 0) throw cakisma('Toplu onaylanabilecek bekleyen öneri yok.');
  for (const k of uygulanacak) {
    await s.kararVer(db, { emirId: id, kararId: k.id, kod: k.onerilenKod, kisiId: kullanici.id, sapmaReferansi: null, not: null });
    await kararOlayi(db, e, k, k.onerilenKod, kullanici.ad);
  }
  await emirGecmisiYaz(db, id, kullanici.id, 'toplu_karar', `${uygulanacak.length} öneri toplu onaylandı`);
  await kararSonrasi(db, e, surum, kullanici.id);
  return emirCevabi(db, id, kullanici);
}

export async function faiOnayla(db: Db, kullanici: Kullanici, id: number, g: FaiOnayGovdesi): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'faiOnayla');
  const f = (await s.emirIlkParcalari(db, id)).find((x) => x.id === g.faiId);
  if (f === undefined) throw bulunamadi('İlk parça şartı bu değişiklik emrinde yok.');
  if (f.durum === 'onaylandi') throw cakisma('Bu ilk parça zaten onaylı.');
  // Yeni revizyonla üretim kanıtı pencerede gösterilir, onayı durdurmaz; kapanışta koşuldur (DY-32).
  await s.ilkParcaOnayla(db, id, f.id, kullanici.id);
  await emirGecmisiYaz(db, id, kullanici.id, 'fai_onaylandi', `İlk parça onaylandı (${f.tur === 'tam' ? 'tam' : 'kısmi'})`, g.aciklama ?? null);
  await s.olayEkle(db, { tur: 'fai_onaylandi', ilgili: 'kalite-merkezi', kayitNo: e.no, alanlar: { kalemId: String(f.kalemId), tur: f.tur } });
  await kararSonrasi(db, e, g.surum, kullanici.id);
  return emirCevabi(db, id, kullanici);
}

export async function kapat(db: Db, kullanici: Kullanici, id: number, g: KapatGovdesi): Promise<EmirCevabi> {
  const e = await emirAdimi(db, id, g.surum, 'kapat');
  const kararlar = await s.emirKararlari(db, id);
  const fai = await s.emirIlkParcalari(db, id);
  const { kosullar } = await kapanisDurumu(db, e, {
    kalemler: await s.emirKalemleri(db, id), ogeler: await s.emirOgeleri(db, id), kararlar, fai, teyitler: await s.emirEcnTeyitleri(db, id),
  });
  // Kalan engeller ECN teyidi ya da oluşamayacak kanıtsa yönetici gerekçeyle aşar (DY-29); gerekçe sözleşmede zorunludur, kayda geçer.
  const gerekceyle = g.gerekceyle === true;
  const karar = kapanisKarari(kosullar, { gerekceyle, yonetici: gerekceyle && await yoneticiMi(db, kullanici) });
  if (karar === 'engel') throw cakisma(KAPANIS_ENGELI);
  if (karar === 'yetkisiz') throw yetkiYok();
  const asilan = karar === 'asarak_kapanir' ? asilanKosullar(kosullar) : null;
  await emirYaz(db, e, g.surum, { durum: 'kapandi', kapandi: true });
  // Aşılan ECN'nin bekleyen görevi de kapanır: kapanmış ECO'da teyit verilmez (ECN_TEYIT_DURUMLARI).
  for (const t of await s.emirEcnTeyitleri(db, id)) await ecnBildirimiKapat(db, id, t.bolum);
  await emirGecmisiYaz(db, id, kullanici.id, 'kapandi', asilan?.ozet ?? 'Değişiklik emri kapandı', g.aciklama ?? null,
    asilan === null ? undefined : GEREKCEYLE_KAPANIS_IMZASI);
  await s.olayEkle(db, { tur: 'emir_kapandi', ilgili: null, kayitNo: e.no, alanlar: asilan === null ? {} : { dogrulanmayan: asilan.kayit } });
  return emirCevabi(db, id, kullanici);
}

/* ---------------- ECN teyidi (3832) ---------------- */

const yoneticiMi = async (db: Db, kullanici: Kullanici): Promise<boolean> => (await kisininRolleri(db, kullanici.id)).some((r) => r.yonetici);

// Yayından sonra, kapanışa kadar teyit verilir.
const ECN_TEYIT_DURUMLARI = ['karar', 'uygulamada', 'dogrulama'] as const;

// Teyit emri kilitler ama sürüm istemez: beş bölüm aynı anda teyit verir, biri ötekini eskitmesin. Teyit yalnız boş alanı doldurur;
// emrin sürümü yine artar, açık ekranlar yenisini okur.
export async function ecnTeyit(db: Db, kullanici: Kullanici, id: number, g: EcnTeyitGovdesi): Promise<EmirCevabi> {
  if (!kullanici.islemler.includes(ECN_BOLUM_ISLEMLERI[g.bolum])) throw yetkiYok();
  const e = await s.emirKilitle(db, id);
  if (e === null) throw bulunamadi(EMIR_YOK);
  if (!(ECN_TEYIT_DURUMLARI as readonly string[]).includes(e.durum)) throw cakisma('Bölüm teyidi yayından sonra, kapanışa kadar verilir.');
  const t = (await s.emirEcnTeyitleri(db, id)).find((x) => x.bolum === g.bolum);
  if (t === undefined) throw bulunamadi(`${ECN_BOLUM_ADLARI[g.bolum]} bu bildirimin bölümleri arasında yok.`);
  const hata = ecnTeyitHatasi(g.adim, { okundu: t.okundu !== null, uygulandi: t.uygulandi !== null });
  if (hata !== null) throw cakisma(hata);
  const yazildi = g.adim === 'okudum'
    ? await s.ecnOkunduYaz(db, id, g.bolum, kullanici.id, g.aciklama ?? null)
    : await s.ecnUygulandiYaz(db, id, g.bolum, kullanici.id, g.aciklama ?? null);
  if (yazildi === null) throw cakisma('Teyit başka biri tarafından verildi; sayfayı yenileyin.');
  await s.emirSurumArtir(db, id);
  if (g.adim === 'uyguladim') await ecnBildirimiKapat(db, id, g.bolum);
  const ad = ECN_BOLUM_ADLARI[g.bolum];
  await emirGecmisiYaz(db, id, kullanici.id, g.adim === 'okudum' ? 'ecn_okundu' : 'ecn_uygulandi',
    `${ecnNo(e.no)}: ${ad} ${g.adim === 'okudum' ? 'okudu' : 'uyguladı'}`, g.aciklama ?? null);
  return emirCevabi(db, id, kullanici);
}

// 3856: ECN bölümün işini Görevlerim'den başka kişinin bildirimine de düşürür; alıcı bölümün teyit işlemini taşıyandır.
// Okudum demek görevi kapatmaz: iş uygulamadır. Kimlik emrin kimliğidir; tür bölümü taşır.
async function ecnBildirimleriAc(db: Db, e: EmirSatiri, bolumler: readonly EcnBolumu[], yayinlayan: number): Promise<void> {
  for (const b of bolumler) {
    await bildirimGonder(db, {
      tur: ECN_BILDIRIM_TURLERI[b], kayitNo: ecnNo(e.no), baslik: `${ecnNo(e.no)}: ${e.baslik}`,
      metin: `${ECN_BOLUM_ADLARI[b]} değişikliği okuyup uyguladığını teyit edecek.`,
      yol: `/degisiklik-yonetimi/degisiklikler/emirler/${String(e.id)}?sekme=ecn`, kaynakKimlik: String(e.id), haric: yayinlayan,
    });
  }
}
const ecnBildirimiKapat = (db: Db, emirId: number, bolum: EcnBolumu): Promise<number> =>
  bildirimKapat(db, { tur: ECN_BILDIRIM_TURLERI[bolum], kaynakKimlik: String(emirId) });

/* ---------------- Görevlerim ---------------- */

// Talebin bekleyen adımları: kurulda birim başına bir, öteki durumlarda tek adım.
async function talepAdimlariOku(
  db: Db, kullanici: Kullanici, talepler: readonly { id: number; durum: TalepDurumu; acanKisiId: number }[],
): Promise<(t: { id: number; durum: TalepDurumu; acanKisiId: number }) => (GorevAdimi & { benim: boolean })[]> {
  const kuruldakiler = talepler.filter((t) => talepAdimiUygunMu('ccb', t.durum));
  const kurullar = kuruldakiler.length === 0 ? new Map<number, KurulBirimDurumu[]>() : await kurulOku(db, kuruldakiler);
  const kisi = await kurulKisisi(db, kullanici);
  return (t) => {
    const kurul = kurullar.get(t.id);
    if (kurul !== undefined) return kurulGorevleri(kurul, kisi, t.acanKisiId);
    const g = talepGorevi(t.durum);
    return g === null ? [] : [{ ...g, benim: benimGorevimMi(g, kullanici.islemler) }];
  };
}

export async function gorevlerim(db: Db, kullanici: Kullanici, kapsam: GorevKapsami): Promise<GorevlerimCevabi> {
  const bugun = await s.bugun(db);
  const talepler = await s.acikTalepGorevleri(db);
  const emirler = await s.acikEmirGorevleri(db, MRB_KODU_LISTESI);
  // Ekip bütün bekleyen adımlardır; benim, ekibin işlemi ve kendi talebi kuralıyla süzülmüşüdür. İki sayı da her cevapta.
  const ekip: { satir: GorevSatiri; benim: boolean }[] = [];
  const talepAdimlari = await talepAdimlariOku(db, kullanici, talepler);
  for (const t of talepler) {
    for (const g of talepAdimlari(t)) {
      ekip.push({
        satir: { tur: 'talep', id: t.id, no: t.no, baslik: t.baslik, sinif: t.sinif, aciliyet: t.aciliyet, adim: g.adim, islem: g.islem, ...gorevSuresi(t.aciliyet, t.sonAdim ?? bugun, bugun) },
        benim: g.benim,
      });
    }
  }
  for (const e of emirler) {
    for (const g of emirGorevleri(e)) {
      ekip.push({
        satir: { tur: 'emir', id: e.id, no: e.no, baslik: e.baslik, sinif: e.sinif, aciliyet: e.aciliyet, adim: g.adim, islem: g.islem, ...gorevSuresi(e.aciliyet, e.sonAdim ?? bugun, bugun) },
        benim: benimGorevimMi(g, kullanici.islemler),
      });
    }
    for (const b of e.ecnBekleyen) {
      const okundu = e.ecnOkunan.includes(b);
      const g = { adim: `Bildirim, ${ECN_BOLUM_ADLARI[b]}: ${okundu ? 'uyguladım de' : 'okudum de'}`, islem: ECN_BOLUM_ISLEMLERI[b] };
      ekip.push({
        satir: { tur: 'emir', id: e.id, no: e.no, baslik: e.baslik, sinif: e.sinif, aciliyet: e.aciliyet, adim: g.adim, islem: g.islem, ...gorevSuresi(e.aciliyet, e.sonAdim ?? bugun, bugun) },
        benim: benimGorevimMi(g, kullanici.islemler),
      });
    }
  }
  const benimSayisi = ekip.filter((g) => g.benim).length;
  const gorevler = (kapsam === 'ekip' ? ekip : ekip.filter((g) => g.benim)).map((g) => g.satir);
  gorevler.sort((a, b) => (b.yasIsGunu - b.hedefIsGunu) - (a.yasIsGunu - a.hedefIsGunu) || a.no.localeCompare(b.no));
  const sayac = new Map<HatAsamasi, number>();
  for (const a of [...talepler.map((t) => talepHatti(t.durum)), ...emirler.map((e) => emirHatti(e.durum))]) {
    if (a !== null) sayac.set(a, (sayac.get(a) ?? 0) + 1);
  }
  const sonlar = await s.sonGecmis(db, SON_KAYIT_SAYISI);
  const sonSatirlar = await gecmisCevabi(db, sonlar);
  return {
    gorevler,
    hat: (['talep', 'revizyon', 'yayin', 'karar', 'fai', 'kapanis'] as const).map((asama) => ({ asama, adet: sayac.get(asama) ?? 0 })),
    benimSayisi,
    ekipSayisi: ekip.length,
    kapanan90Gun: await s.kapanan90Gun(db),
    ...await s.bekleyenSayilari(db),
    sonKayitlar: sonSatirlar.map((g, i) => {
      const ham = sonlar[i];
      if (ham === undefined) throw new Error('Geçmiş satırı eşlenemedi.');
      return ham.talepId !== null
        ? { ...g, tur: 'talep' as const, id: ham.talepId, kayitNo: ham.kayitNo }
        : { ...g, tur: 'emir' as const, id: ham.emirId ?? 0, kayitNo: ham.kayitNo };
    }),
  };
}

/* ---------------- Değişiklikler listesi, etki önizlemesi, öğe adayları (3908) ---------------- */

// Öğe etiketleri sahibi modülden: rota harfi (rota), çizim revizyon kodu (Belge Merkezi), NC adı ve sürümü (proses çözücüsü). Bağlı olmayan
// türde ve bulunamayan kimlikte null.
type OgeEtiketi = (o: { malzemeId: number; tur: OgeTuru; revizyonId: number | null; surum?: number | null }) => string | null;
async function ogeEtiketleri(db: Db, ogeler: readonly { malzemeId: number; tur: OgeTuru; revizyonId: number }[]): Promise<OgeEtiketi> {
  const rotaIdleri = [...new Set(ogeler.filter((o) => o.tur === 'rota').map((o) => o.revizyonId))];
  const rota = new Map(rotaIdleri.length === 0 ? [] : (await rotaRevizyonKunyeleri(db, rotaIdleri)).revizyonlar.map((k) => [k.id, k.harf]));
  const cizimMalzemeleri = [...new Set(ogeler.filter((o) => o.tur === 'cizim').map((o) => o.malzemeId))];
  const cizimler = cizimMalzemeleri.length === 0 ? new Map() : await malzemelerinParcaCizimleri(db, cizimMalzemeleri);
  const cizim = new Map<number, string>();
  for (const c of cizimler.values()) for (const r of c.revizyonlar) if (r.revKodu !== null) cizim.set(r.revizyonId, r.revKodu);
  // Parça çiziminin yayınlanmış listesinde olmayan (taslak ya da ikinci teknik resim) revizyonun etiketi teknik resimlerden gelir.
  for (const m of new Set(ogeler.filter((o) => o.tur === 'cizim' && !cizim.has(o.revizyonId)).map((o) => o.malzemeId))) {
    for (const r of await malzemeninTeknikResimleri(db, m)) if (!cizim.has(r.revizyonId)) cizim.set(r.revizyonId, r.etiket.replace(/^(Rev|Taslak) /, ''));
  }
  const model = new Map<number, ModelRevizyonu>();
  for (const m of new Set(ogeler.filter((o) => o.tur === 'model-3b').map((o) => o.malzemeId))) {
    for (const r of await malzemeninModelRevizyonlari(db, m)) model.set(r.revizyonId, r);
  }
  const nc = new Map<number, { ad: string; surum: number }>();
  if (ncProgramCozucusu !== null) {
    for (const m of new Set(ogeler.filter((o) => o.tur === 'nc-programi').map((o) => o.malzemeId))) {
      for (const p of await ncProgramCozucusu(db, m)) nc.set(p.id, p);
    }
  }
  const markalama = new Map<number, MarkalamaTanimKunyesi>();
  if (markalamaCozucusu !== null) {
    for (const m of new Set(ogeler.filter((o) => o.tur === 'markalama-tanimi').map((o) => o.malzemeId))) {
      for (const t of markalamaKunyeleri(await markalamaCozucusu(db, m))) markalama.set(t.id, t);
    }
  }
  return (o) => {
    if (o.revizyonId === null) return null;
    if (o.tur === 'rota') return rota.get(o.revizyonId) ?? null;
    if (o.tur === 'cizim') return cizim.get(o.revizyonId) ?? null;
    if (o.tur === 'pfmea') return `PFMEA Rev ${o.revizyonId}`;
    if (o.tur === 'kontrol-plani') return `Kontrol planı Rev ${o.revizyonId}`;
    if (o.tur === 'model-3b') { const r = model.get(o.revizyonId); return r === undefined ? null : `${r.ad} ${r.etiket}`; }
    // Öğenin kayıtlı sürümü varsa o (geçişin iki ucu ayrı görünür), yoksa programın bugünkü sürümü.
    if (o.tur === 'nc-programi') { const p = nc.get(o.revizyonId); return p === undefined ? null : `${p.ad} s${o.surum ?? p.surum}`; }
    if (o.tur === 'markalama-tanimi') { const t = markalama.get(o.revizyonId); return t === undefined ? null : `${t.ad} s${o.surum ?? t.surum}`; }
    return null;
  };
}

// Kayıt sayısı küçüktür (atölyede yılda yüzler); liste bellekte birleşir, sıralanır ve sayfalanır.
export async function degisiklikler(db: Db, kullanici: Kullanici, q: DegisikliklerSorgusu): Promise<DegisiklikListeCevabi> {
  const bugun = await s.bugun(db);
  const talepler = await s.listeTalepleri(db, q.kapsam, q.ara);
  const emirler = await s.listeEmirleri(db, q.kapsam, q.ara, MRB_KODU_LISTESI);
  const talepKalemleri = await s.talepMalzemeleri(db, talepler.map((t) => t.id));
  const { kalemler, ogeler } = await s.emirlerinKalemOgeleri(db, emirler.map((e) => e.id));
  const ozet = await malzemeOzetHaritasi(db, [
    ...talepKalemleri.map((k) => k.malzemeId), ...kalemler.map((k) => k.malzemeId), ...emirler.flatMap((e) => e.gecerlilikSonUrunId ?? []),
  ]);
  const etiket = await ogeEtiketleri(db, ogeler.flatMap((o) => [o.eskiRevizyonId, o.yeniRevizyonId].filter((x): x is number => x !== null)
    .map((revizyonId) => ({ malzemeId: o.malzemeId, tur: o.tur, revizyonId }))));
  const satirlar: (DegisiklikSatiri & { sonAdim: string })[] = [];
  const talepAdimlari = await talepAdimlariOku(db, kullanici, talepler);
  for (const t of talepler) {
    const adimlar = talepAdimlari(t);
    const g = adimlar.find((x) => x.benim) ?? adimlar[0] ?? null;
    satirlar.push({
      tur: 'talep', id: t.id, no: t.no, ecnNo: null, baslik: t.baslik, sinif: t.sinif, aciliyet: t.aciliyet, durum: t.durum, durumAdi: TALEP_DURUM_ADLARI[t.durum],
      asama: TALEP_ASAMASI[t.durum], durdu: t.durum === 'reddedildi' || t.durum === 'geri_cekildi',
      malzemeler: talepKalemleri.filter((k) => k.talepId === t.id).map((k) => ozet(k.malzemeId)), ogeler: [],
      siradaki: g,
      ...(g === null ? { yasIsGunu: 0, hedefIsGunu: 1, gecikti: false } : gorevSuresi(t.aciliyet, t.sonAdim, bugun)),
      gecerlilik: null, bekleyenKarar: 0, acilis: t.acilisTarihi, sonAdim: t.sonAdim,
    });
  }
  for (const e of emirler) {
    const ecnAdimlari = e.ecnBekleyen.map((b) => ({ adim: `Bildirim, ${ECN_BOLUM_ADLARI[b]}: ${e.ecnOkunan.includes(b) ? 'uyguladım de' : 'okudum de'}`, islem: ECN_BOLUM_ISLEMLERI[b] }));
    const adimlar = [...emirGorevleri(e), ...ecnAdimlari];
    const benimki = adimlar.find((g) => benimGorevimMi(g, kullanici.islemler));
    const g = benimki ?? adimlar[0];
    satirlar.push({
      tur: 'emir', id: e.id, no: e.no, ecnNo: e.ecnVar ? ecnNo(e.no) : null, baslik: e.baslik, sinif: e.sinif, aciliyet: e.aciliyet,
      durum: e.durum, durumAdi: EMIR_DURUM_ADLARI[e.durum], asama: EMIR_ASAMASI[e.durum], durdu: false,
      malzemeler: kalemler.filter((k) => k.emirId === e.id).map((k) => ozet(k.malzemeId)),
      ogeler: ogeler.filter((o) => o.emirId === e.id).map((o) => ({
        tur: o.tur, eski: etiket({ ...o, revizyonId: o.eskiRevizyonId, surum: o.eskiSurum }), yeni: etiket({ ...o, revizyonId: o.yeniRevizyonId, surum: o.yeniSurum }),
      })),
      siradaki: g === undefined ? null : { ...g, benim: benimki !== undefined },
      ...(g === undefined ? { yasIsGunu: 0, hedefIsGunu: 1, gecikti: false } : gorevSuresi(e.aciliyet, e.sonAdim, bugun)),
      gecerlilik: gecerlilikCevabi(e, ozet), bekleyenKarar: e.bekleyenKarar + e.bekleyenMrb, acilis: e.acilisTarihi, sonAdim: e.sonAdim,
    });
  }
  const sayilar = { hepsi: satirlar.length, benim: satirlar.filter((x) => x.siradaki?.benim === true).length, geciken: satirlar.filter((x) => x.gecikti).length };
  const secilen = satirlar
    .filter((x) => (q.suzgec === 'benim' ? x.siradaki?.benim === true : q.suzgec === 'geciken' ? x.gecikti : true))
    .sort((a, b) => b.sonAdim.localeCompare(a.sonAdim) || b.no.localeCompare(a.no));
  const liste = await sayfaliListe(q, { say: async () => secilen.length, satirlar: async (d) => secilen.slice(d.atla, d.atla + d.sinir) });
  return { ...liste, satirlar: liste.satirlar.map(({ sonAdim: _, ...x }) => x), sayilar };
}

// Talep aşamasında etki önizlemesi: yayındaki kaynak okumasının sayıları (bütün açık emirler kapsamıyla). Karar yazılmaz.
export async function etkiOnizleme(db: Db, malzemeIdleri: readonly number[], etkiCozucusu: EtkiCozucusu = KAYNAKLARDAN_ETKI): Promise<EtkiOnizlemeCevabi> {
  const k = await etkiCozucusu(db, { malzemeIdleri: [...new Set(malzemeIdleri)], gecerlilik: { tur: 'tum' } });
  if (k === null) return { uretimEmri: null, stokPartisi: null, siparisSatiri: null };
  return { uretimEmri: k.emirler.length, stokPartisi: k.stok.length, siparisSatiri: k.siparisSatirlari.length };
}

// ECO "Ne değişiyor" seçicisi: revizyonu ayrı kayıt olan türlerin yürürlükteki ve seçilebilen revizyonları. Rota: iptal edilmemiş
// revizyonlar (standart rota); teknik resim: parça çiziminin yayınlanmış revizyonları. NC programı sürümü aynı satırda tutulduğundan
// (proses) eski ve yeni kimlik ayrışmaz; ayrı listede kilitli ve onaylı sürümüyle gelir (3998), öğe sürüm geçişini taşır.
export async function ogeAdaylari(db: Db, malzemeId: number): Promise<OgeAdaylariCevabi> {
  // Eski revizyon parçanın konfigürasyonundan gelir (DY-23, ogeEksigi); konfigürasyon yoksa sahibi modülün yürürlükteki kaydı.
  const konfig = (await s.sonKonfigurasyon(db, malzemeId))?.ogeler ?? null;
  const programlar = ncProgramCozucusu === null ? [] : await ncProgramCozucusu(db, malzemeId);
  const nc = programlar.filter((p) => p.durum !== 'eski' || konfig?.some((o) => o.tur === 'nc-programi' && o.revizyonId === p.id))
    .map((p) => {
      const kilitte = konfig?.find((o) => o.tur === 'nc-programi' && o.revizyonId === p.id);
      return {
        programId: p.id, ad: p.ad, kilitteMi: kilitte !== undefined, kilitli: kilitte?.surum ?? null,
        onayli: p.durum === 'onayli' ? p.surum : null, dogrulanan: p.durum === 'dogrulandi' ? p.surum + 1 : null,
      };
    });
  const yururlukte = (tur: OgeTuru, adaylar: readonly OgeAdayi[], sahibinki: OgeAdayi | null): OgeAdayi | null => {
    if (konfig === null) return sahibinki;
    const o = konfig.find((x) => x.tur === tur);
    if (o === undefined) return null;
    return adaylar.find((a) => a.id === o.revizyonId) ?? { id: o.revizyonId, etiket: `#${o.revizyonId}`, durum: null };
  };
  const rotalar = (await rotaRevizyonlari(db, malzemeId)).filter((r) => r.rotaStandart);
  const rotaAdaylari = rotalar.map((r): OgeAdayi => ({ id: r.id, etiket: `Rev ${r.harf}`, durum: r.durum }));
  // Taslak revizyon da adaydır: yayını ECO kapısından geçer (3908 dilim 2).
  const cizimAdaylari = (await malzemeninTeknikResimleri(db, malzemeId)).map((r): OgeAdayi => ({ id: r.revizyonId, etiket: r.etiket, durum: r.durum }));
  // 3B model (3998-5): parçada birden çok model olabilir (STEP, STL); her model belgesi ayrı satır, kilitteki revizyonu eski olur.
  const modelRevizyonlari = await malzemeninModelRevizyonlari(db, malzemeId);
  const modeller = [...new Set(modelRevizyonlari.map((r) => r.belgeId))].map((belgeId) => {
    const revler = modelRevizyonlari.filter((r) => r.belgeId === belgeId);
    const adaylar = revler.map((r): OgeAdayi => ({ id: r.revizyonId, etiket: r.etiket, durum: r.durum }));
    const kilitte = konfig === null ? adaylar.find((a) => a.durum === 'yayinda')
      : adaylar.find((a) => konfig.some((o) => o.tur === 'model-3b' && o.revizyonId === a.id));
    return { belgeId, ad: revler[0]?.ad ?? `#${belgeId}`, kilitli: kilitte ?? null, adaylar };
  });
  // PFMEA revizyonu Proses'in yayın numarasıdır: yayınlanmışlar ve sıradaki (yayını ECO kapısından geçer, 3998-3).
  const pfmea = pfmeaYayinCozucusu === null ? null : await pfmeaYayinCozucusu(db, malzemeId);
  const pfmeaAdaylari = pfmea === null ? null : yayinAdaylari(pfmea);
  // Kontrol planı da Kalite Merkezi'nin parça başına yayın numarasıyla (3998-4); yayını ECO kapısından geçer.
  const kp = kontrolPlaniCozucusu === null ? null : await kontrolPlaniCozucusu(db, malzemeId);
  const kpAdaylari = kp === null ? null : yayinAdaylari(kp.surumler);
  // Markalama tanımı (3998-6-2): tanım başına satır; kilitteki sürüm, bugünkü sürüm ve kaydedilince alacağı sürüm (kayıt ECO kapısından geçer).
  const markalama = markalamaCozucusu === null ? [] : markalamaKunyeleri(await markalamaCozucusu(db, malzemeId))
    .filter((t) => t.aktif || konfig?.some((o) => o.tur === 'markalama-tanimi' && o.revizyonId === t.id))
    .map((t) => {
      const kilitte = konfig?.find((o) => o.tur === 'markalama-tanimi' && o.revizyonId === t.id);
      return { tanimId: t.id, ad: t.ad, kilitteMi: kilitte !== undefined, kilitli: kilitte?.surum ?? null, guncel: t.surum, sonraki: t.surum + 1 };
    });
  return {
    turler: [
      { tur: 'cizim', yururlukte: yururlukte('cizim', cizimAdaylari, cizimAdaylari.find((a) => a.durum === 'yayinda') ?? null), adaylar: cizimAdaylari },
      { tur: 'rota', yururlukte: yururlukte('rota', rotaAdaylari, rotaAdaylari.find((a) => a.durum === 'yururlukte') ?? null), adaylar: rotaAdaylari },
      ...(pfmeaAdaylari === null ? [] : [{ tur: 'pfmea' as const, yururlukte: yururlukte('pfmea', pfmeaAdaylari, pfmeaAdaylari.find((a) => a.durum === 'yayinda') ?? null), adaylar: pfmeaAdaylari }]),
      ...(kpAdaylari === null ? [] : [{ tur: 'kontrol-plani' as const, yururlukte: yururlukte('kontrol-plani', kpAdaylari, kpAdaylari.find((a) => a.durum === 'yayinda') ?? null), adaylar: kpAdaylari }]),
    ],
    nc,
    modeller,
    markalama,
  };
}

/* ---------------- Konfigürasyon, izlenebilirlik, raporlar, olaylar ---------------- */

export async function sonUrunler(db: Db): Promise<SonUrunlerCevabi> {
  const idler = await s.sonUrunAdaylari(db);
  const ozet = await malzemeOzetHaritasi(db, idler);
  return { sonUrunler: idler.map((id) => ({ ...ozet(id), seriIzlenir: null })) };
}

async function sonUrunOzeti(db: Db, malzemeId: number): Promise<MalzemeOzeti> {
  const o = (await malzemeOzetleri(db, [malzemeId])).get(malzemeId);
  if (o === undefined) throw bulunamadi('Parça bulunamadı.');
  return { malzemeId, kod: o.kod, ad: o.ad };
}

const KONFIGURASYON_EMIR_SINIRI = 20;

// Proses bu modülün üst katındadır (ADR 0006): NC programları kablolama.ts'nin kaydettiği çözücüden okunur; kayıt yoksa null (bağlı değil).
export interface NcProgramKunyesi { id: number; opNo: number; ad: string; surum: number; durum: 'taslak' | 'dogrulandi' | 'onayli' | 'eski' }
export type NcProgramCozucusu = (db: Db, malzemeId: number) => Promise<NcProgramKunyesi[]>;
let ncProgramCozucusu: NcProgramCozucusu | null = null;
// Öncekini döner: sahte çözücü kuran test gerçek bağı geri koyar.
export function ncProgramCozucusuKaydet(c: NcProgramCozucusu | null): NcProgramCozucusu | null {
  const onceki = ncProgramCozucusu;
  ncProgramCozucusu = c;
  return onceki;
}

// PFMEA yayınları da prosesten çözücüyle (3998-3; yeni önce). Kayıt yoksa null (bağlı değil).
export type PfmeaYayinCozucusu = (db: Db, malzemeId: number) => Promise<readonly { revizyon: number; yayin: string }[]>;
let pfmeaYayinCozucusu: PfmeaYayinCozucusu | null = null;
export function pfmeaYayinCozucusuKaydet(c: PfmeaYayinCozucusu | null): PfmeaYayinCozucusu | null {
  const onceki = pfmeaYayinCozucusu;
  pfmeaYayinCozucusu = c;
  return onceki;
}

// Kalite Merkezi'nin kontrol planı yayınları (3998-4; yeni önce) ve yayınlanmamış değişiklik bilgisi. Kayıt yoksa null (bağlı değil).
// Okuyucu yetki denetlemez; çağıran uç kendi okuma yetkisini denetler.
export interface KontrolPlaniYayinlari {
  surumler: readonly { revizyon: number; resimAdi: string; cizimRevizyonu: string | null; yayin: string }[];
  yayinlanmamisDegisiklik: boolean;
}
export type KontrolPlaniCozucusu = (db: Db, malzemeId: number) => Promise<KontrolPlaniYayinlari>;
let kontrolPlaniCozucusu: KontrolPlaniCozucusu | null = null;
export function kontrolPlaniCozucusuKaydet(c: KontrolPlaniCozucusu | null): KontrolPlaniCozucusu | null {
  const onceki = kontrolPlaniCozucusu;
  kontrolPlaniCozucusu = c;
  return onceki;
}

// 3998-6-2: Markalama'nın tanım sürüm defteri (yeni önce; güncel satır tanımın bugünkü sürümü). Bağ yoksa null (bağlı değil).
// Okuyucu yetki denetlemez; çağıran uç kendi okuma yetkisini denetler (Risk 3998-6 N1).
export interface MarkalamaSurumu {
  tanimId: number; surum: number; opNo: number; uretimEmriId: number | null; cizimRevizyonKodu: string | null; aktif: boolean; guncel: boolean;
}
export type MarkalamaCozucusu = (db: Db, malzemeId: number) => Promise<readonly MarkalamaSurumu[]>;
let markalamaCozucusu: MarkalamaCozucusu | null = null;
export function markalamaCozucusuKaydet(c: MarkalamaCozucusu | null): MarkalamaCozucusu | null {
  const onceki = markalamaCozucusu;
  markalamaCozucusu = c;
  return onceki;
}
interface MarkalamaTanimKunyesi { id: number; ad: string; opNo: number; surum: number; aktif: boolean }
// Tanımın bugünkü hâli güncel satırıdır; ad operasyondan ve tanımın kapsamından (emre özel ya da revizyona özel).
function markalamaKunyeleri(surumler: readonly MarkalamaSurumu[]): MarkalamaTanimKunyesi[] {
  return surumler.filter((x) => x.guncel).map((x) => ({
    id: x.tanimId, opNo: x.opNo, surum: x.surum, aktif: x.aktif,
    ad: `Markalama OP${x.opNo}${x.uretimEmriId !== null ? ' (emre özel)' : x.cizimRevizyonKodu !== null ? ` (Rev ${x.cizimRevizyonKodu})` : ''}`,
  }));
}

// Yayın numaralı öğenin adayları: yayınlanmışlar (yeni önce, ilki yürürlükte) ve sıradaki (yayın bekliyor).
function yayinAdaylari(yayinlar: readonly { revizyon: number }[]): OgeAdayi[] {
  const sonraki = (yayinlar[0]?.revizyon ?? 0) + 1;
  return [
    ...yayinlar.map((y, i): OgeAdayi => ({ id: y.revizyon, etiket: `Rev ${y.revizyon}`, durum: i === 0 ? 'yayinda' : 'eski' })),
    { id: sonraki, etiket: `Rev ${sonraki}`, durum: 'yayın bekliyor' },
  ];
}

// Konfigürasyon kaydı bu modülündür (1642); etiketler sahibi modüllerden okunur (3827): çizim Belge Merkezi'nden, rota rotadan, NC programı
// prosesten (çözücüyle). Değişiklik kaydı olmayan parçada da sahibi modüllerin yürürlükteki kayıtlarıyla tek satır kurulur. Kontrol planı, markalama,
// tasarım otoritesi ve parça hali bağlı değil (null).
export async function konfigurasyon(db: Db, malzemeId: number): Promise<KonfigurasyonCevabi> {
  const sonUrun = await sonUrunOzeti(db, malzemeId);
  const acik = await s.malzemeninAcikDegisiklikleri(db, malzemeId);
  const c = await s.sonKonfigurasyon(db, malzemeId);
  const cizim = (await malzemelerinParcaCizimleri(db, [malzemeId])).get(malzemeId) ?? null;
  const yururlukteRota = (await yururluktekiRevizyonIdleri(db, [malzemeId])).get(malzemeId) ?? null;
  const nc = ncProgramCozucusu === null ? null : await ncProgramCozucusu(db, malzemeId);
  const emirler = await malzemeninSonEmirleri(db, malzemeId, KONFIGURASYON_EMIR_SINIRI);
  const rotaIdleri = new Set<number>();
  if (yururlukteRota !== null) rotaIdleri.add(yururlukteRota);
  for (const e of emirler) if (e.kaynakRotaRevizyonId !== null) rotaIdleri.add(e.kaynakRotaRevizyonId);
  for (const o of c?.ogeler ?? []) if (o.tur === 'rota') rotaIdleri.add(o.revizyonId);
  const kunyeler = (await rotaRevizyonKunyeleri(db, [...rotaIdleri])).revizyonlar;
  const rotaHarfi = new Map(kunyeler.map((k) => [k.id, k.harf]));
  const rotaYururlugu = new Map(kunyeler.map((k) => [k.id, k.yururlukteId]));
  const cizimKodu = new Map((cizim?.revizyonlar ?? []).map((r) => [r.revizyonId, r.revKodu]));
  const yayindakiCizim = cizim?.revizyonlar.find((r) => r.durum === 'yayinda') ?? null;
  // NC programı aynı satırda sürümlenir (proses): etiket onaylanan sürümü değil bugünkünü söyler; sürüm emre sabitlenince (dilim 2) değişir.
  const ncEtiketi = new Map((nc ?? []).map((p) => [p.id, `${p.ad} (güncel s${p.surum})`]));
  const etiket = (tur: OgeTuru, id: number): string | null =>
    tur === 'rota' ? rotaHarfi.get(id) ?? null
      : tur === 'cizim' ? cizimKodu.get(id) ?? null
        : tur === 'nc-programi' ? ncEtiketi.get(id) ?? null : null;
  const ortak = {
    malzeme: sonUrun,
    cizimRevizyonu: yayindakiCizim?.revKodu ?? null,
    rotaRevizyonu: yururlukteRota === null ? null : rotaHarfi.get(yururlukteRota) ?? null,
    ncProgramlari: nc === null ? null : nc.map((p) => `OP${p.opNo} ${p.ad} s${p.surum}`),
    tasarimOtoritesi: null, durum: null,
  };
  const baseline = c !== null
    ? [{ ...ortak, parcaRevizyonu: c.parcaRevizyonu, prosesSurumu: c.prosesSurumu, ogeler: c.ogeler.map((o) => ({ tur: o.tur, revizyonId: o.revizyonId, etiket: etiket(o.tur, o.revizyonId) })), degisiklikNo: c.emirNo, yururluk: c.zaman }]
    : yayindakiCizim === null && yururlukteRota === null && (nc ?? []).length === 0 ? []
      : [{ ...ortak, parcaRevizyonu: null, prosesSurumu: null, ogeler: [], degisiklikNo: null, yururluk: null }];
  return {
    sonUrun,
    baseline,
    acikDegisiklikler: acik.map((a) => a as AcikDegisiklik),
    seriler: null,
    revizyonStogu: null,
    gecerlilikler: await s.seriGecerlilikleri(db, malzemeId),
    aileIpligi: null,
    revizyonGecmisi: (await s.konfigurasyonGecmisi(db, malzemeId)).map(({ ecnToplam, ecnUygulandi, ...g }) => ({
      ...g, ecn: ecnToplam === 0 ? null : { uygulandi: ecnUygulandi, toplam: ecnToplam },
    })),
    emirler: emirler.map((e) => ({
      id: e.id, emirNo: e.emirNo, durum: e.durum, adet: e.adet, cizimRevizyonu: e.parcaRevizyonKodu,
      rotaRevizyonu: e.kaynakRotaRevizyonId === null ? null : rotaHarfi.get(e.kaynakRotaRevizyonId) ?? null,
      rotaYururlukte: e.kaynakRotaRevizyonId === null ? null : rotaYururlugu.get(e.kaynakRotaRevizyonId) === e.kaynakRotaRevizyonId,
    })),
  };
}

// 3998: parçanın belge revizyonları tek tabloda. Kaynaklar sahibi modüllerin disari'sından: teknik resim Belge Merkezi, rota (Standart)
// Rota, 3B model Belge Merkezi (model başına satır), NC programı ve PFMEA yayınları Proses çözücüleri, kontrol planı yayınları Kalite Merkezi
// çözücüsü. Öteki türler sahibi bağlayana dek "bağlı değil" (null; sıfır ya da uydurma revizyon yok).
const BAGLI_OLMAYAN_BELGELER: readonly { tur: BelgeSatiri['tur']; kaynak: string }[] = [
  { tur: 'islem-sartnamesi', kaynak: 'Rota' },
];
const ROTA_BEKLEYEN = new Set(['taslak', 'onay_bekliyor', 'onayli']);
const NC_BEKLEYEN: Readonly<Record<string, string>> = { taslak: 'taslak', dogrulandi: 'doğrulandı' };

interface BelgeKaynaklari {
  cizim: Awaited<ReturnType<typeof malzemeninTeknikResimleri>>;
  model: ModelRevizyonu[];
  rota: { id: number; harf: string; durum: string }[];
  nc: NcProgramKunyesi[] | null;
  pfmea: readonly { revizyon: number; yayin: string }[] | null;
  kontrolPlani: KontrolPlaniYayinlari | null;
  markalama: MarkalamaTanimKunyesi[] | null;
}
async function belgeKaynaklari(db: Db, malzemeId: number): Promise<BelgeKaynaklari> {
  return {
    cizim: await malzemeninTeknikResimleri(db, malzemeId),
    model: await malzemeninModelRevizyonlari(db, malzemeId),
    rota: (await rotaRevizyonlari(db, malzemeId)).filter((r) => r.rotaStandart).map((r) => ({ id: r.id, harf: r.harf, durum: r.durum })),
    nc: ncProgramCozucusu === null ? null : await ncProgramCozucusu(db, malzemeId),
    pfmea: pfmeaYayinCozucusu === null ? null : await pfmeaYayinCozucusu(db, malzemeId),
    kontrolPlani: kontrolPlaniCozucusu === null ? null : await kontrolPlaniCozucusu(db, malzemeId),
    markalama: markalamaCozucusu === null ? null : markalamaKunyeleri(await markalamaCozucusu(db, malzemeId)),
  };
}

const surumEtiketi = (surum: number | null): string => (surum === null ? 'sürüm bilinmiyor' : `s${surum}`);
const birlesik = (etiketler: readonly string[]): string | null => (etiketler.length === 0 ? null : etiketler.join(', '));

function ogeEtiketi(k: BelgeKaynaklari, o: s.KonfigurasyonOgesiSatiri): { anahtar: string; etiket: string } {
  if (o.tur === 'cizim') return { anahtar: 'cizim', etiket: k.cizim.find((r) => r.revizyonId === o.revizyonId)?.etiket ?? `#${o.revizyonId}` };
  if (o.tur === 'rota') {
    const r = k.rota.find((x) => x.id === o.revizyonId);
    return { anahtar: 'rota', etiket: r === undefined ? `#${o.revizyonId}` : `Rev ${r.harf}` };
  }
  if (o.tur === 'nc-programi') return { anahtar: `nc-programi:${o.revizyonId}`, etiket: surumEtiketi(o.surum) };
  if (o.tur === 'markalama-tanimi') return { anahtar: `markalama-tanimi:${o.revizyonId}`, etiket: surumEtiketi(o.surum) };
  if (o.tur === 'pfmea') return { anahtar: 'pfmea', etiket: `Rev ${o.revizyonId}` };
  if (o.tur === 'kontrol-plani') return { anahtar: 'kontrol-plani', etiket: `Rev ${o.revizyonId}` };
  if (o.tur === 'model-3b') {
    const r = k.model.find((x) => x.revizyonId === o.revizyonId);
    return r === undefined ? { anahtar: `model-3b:#${o.revizyonId}`, etiket: `#${o.revizyonId}` } : { anahtar: `model-3b:${r.belgeId}`, etiket: r.etiket };
  }
  return { anahtar: o.tur, etiket: `#${o.revizyonId}` };
}

function belgeSatirlari(k: BelgeKaynaklari, kilit: s.KonfigurasyonSatiri | null): BelgeSatiri[] {
  const kilitVar = kilit !== null;
  const kilitli = (tur: OgeTuru, id?: number) => (kilit?.ogeler ?? []).filter((o) => o.tur === tur && (id === undefined || o.revizyonId === id));
  const satirlar: BelgeSatiri[] = [];
  const cizimKilit = kilitli('cizim');
  const yayinda = k.cizim.filter((r) => r.durum === 'yayinda');
  satirlar.push({
    anahtar: 'cizim', tur: 'cizim', ad: BELGE_SATIR_ADLARI.cizim, kaynakModul: 'Belge Merkezi', bagli: true,
    kilitli: birlesik(cizimKilit.map((o) => ogeEtiketi(k, o).etiket)), yururlukte: birlesik(yayinda.map((r) => r.etiket)),
    bekleyenler: k.cizim.filter((r) => r.durum === 'taslak').map((r) => `${r.etiket} taslak`),
    durum: belgeUyumu({ bagli: true, kilitVar, surumlu: false, kilitli: cizimKilit, yururlukte: yayinda.map((r) => ({ revizyonId: r.revizyonId, surum: null })) }),
  });
  const rotaKilit = kilitli('rota');
  const rotaYur = k.rota.filter((r) => r.durum === 'yururlukte');
  satirlar.push({
    anahtar: 'rota', tur: 'rota', ad: BELGE_SATIR_ADLARI.rota, kaynakModul: 'Rota', bagli: true,
    kilitli: birlesik(rotaKilit.map((o) => ogeEtiketi(k, o).etiket)), yururlukte: birlesik(rotaYur.map((r) => `Rev ${r.harf}`)),
    bekleyenler: k.rota.filter((r) => ROTA_BEKLEYEN.has(r.durum)).map((r) => `Rev ${r.harf} ${r.durum === 'taslak' ? 'taslak' : 'onayda'}`),
    durum: belgeUyumu({ bagli: true, kilitVar, surumlu: false, kilitli: rotaKilit, yururlukte: rotaYur.map((r) => ({ revizyonId: r.id, surum: null })) }),
  });
  const modelBelgeleri = [...new Set(k.model.map((r) => r.belgeId))];
  for (const belgeId of modelBelgeleri) {
    const revler = k.model.filter((r) => r.belgeId === belgeId);
    const kil = kilitli('model-3b').filter((o) => revler.some((r) => r.revizyonId === o.revizyonId));
    const yur = revler.filter((r) => r.durum === 'yayinda');
    satirlar.push({
      anahtar: `model-3b:${belgeId}`, tur: 'model-3b', ad: `3B model ${revler[0]?.ad ?? ''}`.trim(), kaynakModul: 'Belge Merkezi', bagli: true,
      kilitli: birlesik(kil.map((o) => ogeEtiketi(k, o).etiket)), yururlukte: birlesik(yur.map((r) => r.etiket)),
      bekleyenler: revler.filter((r) => r.durum === 'taslak').map((r) => r.etiket),
      durum: belgeUyumu({ bagli: true, kilitVar, surumlu: false, kilitli: kil, yururlukte: yur.map((r) => ({ revizyonId: r.revizyonId, surum: null })) }),
    });
  }
  // Kilitte olup Belge Merkezi'nde artık görünmeyen model revizyonu (belge bağı kaldırıldı): satırı kalır, bugünü yoktur.
  for (const o of kilitli('model-3b').filter((x) => !k.model.some((r) => r.revizyonId === x.revizyonId))) {
    satirlar.push({
      anahtar: `model-3b:#${o.revizyonId}`, tur: 'model-3b', ad: BELGE_SATIR_ADLARI['model-3b'], kaynakModul: 'Belge Merkezi', bagli: true,
      kilitli: `#${o.revizyonId}`, yururlukte: null, bekleyenler: [], durum: 'sapma',
    });
  }
  if (modelBelgeleri.length === 0 && kilitli('model-3b').length === 0) {
    satirlar.push({ anahtar: 'model-3b', tur: 'model-3b', ad: BELGE_SATIR_ADLARI['model-3b'], kaynakModul: 'Belge Merkezi', bagli: true, kilitli: null, yururlukte: null, bekleyenler: [], durum: kilitVar ? 'uyumlu' : 'kilitsiz' });
  }
  if (k.nc === null) {
    satirlar.push({ anahtar: 'nc-programi', tur: 'nc-programi', ad: BELGE_SATIR_ADLARI['nc-programi'], kaynakModul: 'Proses', bagli: false, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'bagli_degil' });
  } else {
    const nc = k.nc;
    const idler = [...new Set([...nc.filter((p) => p.durum !== 'eski').map((p) => p.id), ...kilitli('nc-programi').map((o) => o.revizyonId)])];
    for (const id of idler) {
      const p = nc.find((x) => x.id === id);
      const kil = kilitli('nc-programi', id);
      const yur = p !== undefined && p.durum === 'onayli' ? [{ revizyonId: id, surum: p.surum }] : [];
      satirlar.push({
        anahtar: `nc-programi:${id}`, tur: 'nc-programi', ad: p === undefined ? `NC programı #${id}` : `NC OP${p.opNo} ${p.ad}`, kaynakModul: 'Proses', bagli: true,
        kilitli: birlesik(kil.map((o) => surumEtiketi(o.surum))), yururlukte: birlesik(yur.map((y) => surumEtiketi(y.surum))),
        bekleyenler: p !== undefined && NC_BEKLEYEN[p.durum] !== undefined ? [`s${p.surum} ${NC_BEKLEYEN[p.durum]}`] : [],
        durum: belgeUyumu({ bagli: true, kilitVar, surumlu: true, kilitli: kil, yururlukte: yur }),
      });
    }
    if (idler.length === 0) {
      satirlar.push({ anahtar: 'nc-programi', tur: 'nc-programi', ad: BELGE_SATIR_ADLARI['nc-programi'], kaynakModul: 'Proses', bagli: true, kilitli: null, yururlukte: null, bekleyenler: [], durum: kilitVar ? 'uyumlu' : 'kilitsiz' });
    }
  }
  if (k.pfmea === null) {
    satirlar.push({ anahtar: 'pfmea', tur: 'pfmea', ad: BELGE_SATIR_ADLARI.pfmea, kaynakModul: 'Proses', bagli: false, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'bagli_degil' });
  } else {
    const pfmeaKilit = kilitli('pfmea');
    const son = k.pfmea[0];
    satirlar.push({
      anahtar: 'pfmea', tur: 'pfmea', ad: BELGE_SATIR_ADLARI.pfmea, kaynakModul: 'Proses', bagli: true,
      kilitli: birlesik(pfmeaKilit.map((o) => ogeEtiketi(k, o).etiket)), yururlukte: son === undefined ? null : `Rev ${son.revizyon}`, bekleyenler: [],
      durum: belgeUyumu({ bagli: true, kilitVar, surumlu: false, kilitli: pfmeaKilit, yururlukte: son === undefined ? [] : [{ revizyonId: son.revizyon, surum: null }] }),
    });
  }
  if (k.kontrolPlani === null) {
    satirlar.push({ anahtar: 'kontrol-plani', tur: 'kontrol-plani', ad: BELGE_SATIR_ADLARI['kontrol-plani'], kaynakModul: 'Kalite Merkezi', bagli: false, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'bagli_degil' });
  } else {
    const kpKilit = kilitli('kontrol-plani');
    const son = k.kontrolPlani.surumler[0];
    // Kalite Merkezi'nde yayınlanmamış plan değişikliği bekleyen sayılır (yayını ECO kapısından geçer).
    satirlar.push({
      anahtar: 'kontrol-plani', tur: 'kontrol-plani', ad: BELGE_SATIR_ADLARI['kontrol-plani'], kaynakModul: 'Kalite Merkezi', bagli: true,
      kilitli: birlesik(kpKilit.map((o) => ogeEtiketi(k, o).etiket)), yururlukte: son === undefined ? null : `Rev ${son.revizyon}`,
      bekleyenler: k.kontrolPlani.yayinlanmamisDegisiklik ? ['yayınlanmamış değişiklik'] : [],
      durum: belgeUyumu({ bagli: true, kilitVar, surumlu: false, kilitli: kpKilit, yururlukte: son === undefined ? [] : [{ revizyonId: son.revizyon, surum: null }] }),
    });
  }
  // Markalama tanımı (3998-6-2): NC gibi tanım başına satır ve sürüm; pasif tanım yalnız kilitteyse görünür.
  if (k.markalama === null) {
    satirlar.push({ anahtar: 'markalama-tanimi', tur: 'markalama-tanimi', ad: BELGE_SATIR_ADLARI['markalama-tanimi'], kaynakModul: 'Markalama', bagli: false, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'bagli_degil' });
  } else {
    const tanimlar = k.markalama;
    const idler = [...new Set([...tanimlar.filter((t) => t.aktif).map((t) => t.id), ...kilitli('markalama-tanimi').map((o) => o.revizyonId)])];
    for (const id of idler) {
      const t = tanimlar.find((x) => x.id === id);
      const kil = kilitli('markalama-tanimi', id);
      const yur = t !== undefined && t.aktif ? [{ revizyonId: id, surum: t.surum }] : [];
      satirlar.push({
        anahtar: `markalama-tanimi:${id}`, tur: 'markalama-tanimi', ad: t === undefined ? `Markalama tanımı #${id}` : t.ad, kaynakModul: 'Markalama', bagli: true,
        kilitli: birlesik(kil.map((o) => surumEtiketi(o.surum))), yururlukte: birlesik(yur.map((y) => surumEtiketi(y.surum))),
        bekleyenler: t !== undefined && !t.aktif ? ['pasif'] : [],
        durum: belgeUyumu({ bagli: true, kilitVar, surumlu: true, kilitli: kil, yururlukte: yur }),
      });
    }
    if (idler.length === 0) {
      satirlar.push({ anahtar: 'markalama-tanimi', tur: 'markalama-tanimi', ad: BELGE_SATIR_ADLARI['markalama-tanimi'], kaynakModul: 'Markalama', bagli: true, kilitli: null, yururlukte: null, bekleyenler: [], durum: kilitVar ? 'uyumlu' : 'kilitsiz' });
    }
  }
  for (const b of BAGLI_OLMAYAN_BELGELER) {
    satirlar.push({ anahtar: b.tur, tur: b.tur, ad: BELGE_SATIR_ADLARI[b.tur], kaynakModul: b.kaynak, bagli: false, kilitli: null, yururlukte: null, bekleyenler: [], durum: 'bagli_degil' });
  }
  return satirlar;
}

// İlk kilidin içeriği: sahibi modüllerde bugün yürürlükte olanlar (taslak girmez); NC'de yalnız onaylı programlar, sürümüyle.
function yururluktekiOgeler(k: BelgeKaynaklari): s.KonfigurasyonOgesiSatiri[] {
  return [
    ...k.cizim.filter((r) => r.durum === 'yayinda').map((r) => ({ tur: 'cizim' as const, revizyonId: r.revizyonId, surum: null })),
    ...k.rota.filter((r) => r.durum === 'yururlukte').map((r) => ({ tur: 'rota' as const, revizyonId: r.id, surum: null })),
    ...k.model.filter((r) => r.durum === 'yayinda').map((r) => ({ tur: 'model-3b' as const, revizyonId: r.revizyonId, surum: null })),
    ...(k.nc ?? []).filter((p) => p.durum === 'onayli').map((p) => ({ tur: 'nc-programi' as const, revizyonId: p.id, surum: p.surum })),
    ...(k.pfmea ?? []).slice(0, 1).map((y) => ({ tur: 'pfmea' as const, revizyonId: y.revizyon, surum: null })),
    ...(k.kontrolPlani?.surumler ?? []).slice(0, 1).map((y) => ({ tur: 'kontrol-plani' as const, revizyonId: y.revizyon, surum: null })),
    ...(k.markalama ?? []).filter((t) => t.aktif).map((t) => ({ tur: 'markalama-tanimi' as const, revizyonId: t.id, surum: t.surum })),
  ];
}

const kilitOzeti = (c: s.KonfigurasyonSatiri) => ({ sira: c.sira, kaynak: c.kaynak, emirId: c.emirId, degisiklikNo: c.emirNo, zaman: c.zaman });

export async function parcaRevizyonlari(db: Db, malzemeId: number): Promise<ParcaRevizyonlariCevabi> {
  const malzeme = await sonUrunOzeti(db, malzemeId);
  const k = await belgeKaynaklari(db, malzemeId);
  const tumu = await s.konfigurasyonlar(db, malzemeId);
  const kilit = tumu[0] ?? null;
  return {
    malzeme,
    kilit: kilit === null ? null : kilitOzeti(kilit),
    satirlar: belgeSatirlari(k, kilit),
    gecmis: tumu.map((c) => ({ ...kilitOzeti(c), ogeler: c.ogeler.map((o) => ogeEtiketi(k, o)) })),
    ilkKilitYapilabilir: kilit === null && yururluktekiOgeler(k).length > 0,
  };
}

// 3998 b: ECO'su olmayan parçada bir kez elle kilit (sıra 1). Sonraki konfigürasyon yalnız ECO yayınıyla; sapma ECO açtırır.
// Parça revizyonu yayındaki parça çiziminin kodudur (emre kopyalanan kodla aynı kaynak, 3755); yoksa boş.
export async function ilkKilit(db: Db, kullanici: Kullanici, malzemeId: number): Promise<ParcaRevizyonlariCevabi> {
  await sonUrunOzeti(db, malzemeId);
  if (await s.sonKonfigurasyon(db, malzemeId) !== null) throw cakisma('Parçanın kilitli konfigürasyonu var; değişiklik yalnız değişiklik emriyle yapılır.');
  const ogeler = yururluktekiOgeler(await belgeKaynaklari(db, malzemeId));
  if (ogeler.length === 0) throw cakisma('Kilitlenecek yürürlükte belge yok: önce teknik resmi yayınlayın, rotayı ya da NC programını yürürlüğe alın.');
  const cizim = (await malzemelerinParcaCizimleri(db, [malzemeId])).get(malzemeId);
  const parcaRevizyonu = cizim?.revizyonlar.find((r) => r.durum === 'yayinda')?.revKodu ?? null;
  await s.konfigurasyonEkle(db, { malzemeId, sira: 1, parcaRevizyonu, prosesSurumu: 1, kaynak: 'ilk_kilit', emirId: null, kisiId: kullanici.id, ogeler });
  return parcaRevizyonlari(db, malzemeId);
}

// Seri kaydı (markalama) bağlı değil: uyum bilinmiyor, iplik null. Sapmalar son ürünün emirlerinden; hangi serileri kapsadığı bilinmez.
export async function izlenebilirlik(db: Db, q: IzlenebilirlikSorgusu): Promise<IzlenebilirlikCevabi> {
  const sonUrun = await sonUrunOzeti(db, q.sonUrunMalzemeId);
  const sapmalar = await s.sonUrunSapmalari(db, q.sonUrunMalzemeId);
  return {
    sonUrun, seriNo: q.seriNo, uyum: 'bilinmiyor', modSeviyesi: null, emirRevizyonu: null, not: null, iplik: null,
    soyAgaci: { bilesenler: null, operasyonlar: null },
    sapmalar: sapmalar.map((x) => ({ ...x, kapsam: null, kalem: null, revizyon: null, emirNo: null, bitis: null })),
  };
}

// Seri kaydı (markalama) bağlı değil: satır yok, toplam bilinmiyor (null). Bağlamada sahibi modülün listesinden gelir.
export function seriler(q: SerilerSorgusu): Promise<SeriListeCevabi> {
  return sayfaliListe(q, { satirlar: () => Promise.resolve([]) });
}

export async function raporlar(db: Db, q: RaporSorgusu): Promise<RaporCevabi> {
  const varsayilan = await s.oncekiYil(db);
  const baslangic = q.baslangic ?? varsayilan.baslangic;
  const bitis = q.bitis ?? varsayilan.bitis;
  if (baslangic > bitis) throw dogrulama('Başlangıç bitişten sonra olamaz.', 'baslangic');
  return {
    cevrim: (await s.kapananEmirler(db, baslangic, bitis)).map(({ musteriBeklemeBaslangici: b, musteriBeklemeBitisi: e, ...c }) => ({
      ...c, isGunu: cevrimIsGunu(c.acilis, c.kapanis, b !== null && e !== null ? { baslangic: b, bitis: e } : null),
    })),
    kararDagilimi: await s.kararDagilimi(db, baslangic, bitis),
    // Rota revizyon geçmişi recete-rota'dadır; bağlanana kadar null (1176 a).
    rotaOlgunlugu: null,
    maliyetler: (await s.emirNolari(db, baslangic, bitis)).map((e) => ({ emirNo: e.emirNo, hurda: null, rework: null })),
    hurdaMaliyeti: null,
    reworkMaliyeti: null,
    engellenenNcDenemesi: null,
  };
}

export function olaylar(db: Db, q: OlaylarSorgusu): Promise<OlayListeCevabi> {
  const suzgec = { ilgili: q.ilgili, tur: q.tur, ara: q.ara };
  return sayfaliListe(q, { say: () => s.olaySay(db, suzgec), satirlar: (dilim) => s.olayListesi(db, suzgec, dilim) });
}

/* ---------------- ECO kapısı (3908, dilim 2) ---------------- */

// Rota ve teknik resim sahibi modülde yürürlüğe girerken sorulur; bağı kablolama.ts kurar (bu modül onları ithal ettiğinden).
// Parçanın ilk revizyonu (önceki yürürlükte yok) serbesttir. Yayına girmiş bir ECO'nun öğesi olmayan revizyon geçer ve iç olay günlüğüne
// "ECO'suz yürürlük" yazılır. Engel yetkiye bağlı değildir: yayın yetkisinin bir role verilmesi işi durdurmaz (4952).
// taslakta: engelde hata yerine false döner, revizyon taslak kalır (malzeme kartından eklenen teknik resim, 3937-1 a).
export interface EcoKapisiGirdisi { tur: 'rota' | 'cizim'; malzemeId: number; revizyonId: number; etiket: string; ilk: boolean; taslakta?: boolean }
export type EcoKapisi = (db: Db, g: EcoKapisiGirdisi) => Promise<boolean>;
const OGE_ADI = { rota: 'rota', cizim: 'teknik resim' } as const;

// Engel sorusu ayrıdır: kapı ondan kurulur, bugün hiçbir belge türünde durdurmaz.
const durdurmaz = (): Promise<boolean> => Promise.resolve(false);
export const ecoKapisiKur = (durdurur: (db: Db) => Promise<boolean>): EcoKapisi => async (db, g) => {
  if (g.ilk) return true;
  if (await s.yayindakiEcoOgesiVarMi(db, { tur: g.tur, malzemeId: g.malzemeId, revizyonId: g.revizyonId })) return true;
  if (await durdurur(db)) {
    if (g.taslakta === true) return false;
    // Alanı yok: rota ve çizim ekranı iletiyi genel hata olarak gösterir.
    throw dogrulama(`Bu ${OGE_ADI[g.tur]} revizyonu yayına alınmış bir değişiklik emrinde yok; önce Değişiklik Yönetimi'nde değişiklik emri açıp yayına alın.`);
  }
  await s.olayEkle(db, { tur: 'kayitsiz_yururluk', ilgili: g.tur === 'rota' ? 'rota' : 'belge-merkezi', kayitNo: g.etiket, alanlar: { malzemeId: String(g.malzemeId), revizyonId: String(g.revizyonId) } });
  return true;
};

export const ecoKapisi: EcoKapisi = ecoKapisiKur(durdurmaz);

// 3998-3: Proses'in NC onayı ve PFMEA yayını. Karar parçanın kilitli konfigürasyonuna dayanır, 'ilk' bilgisine değil (Risk N1: geçmişte
// onaylanıp sürüm kaydı olmayan program 'ilk' gelir): öğe kilitte yoksa (parça kilitsiz ya da program/PFMEA henüz konfigürasyonda değil)
// serbesttir, sonra ECO ile girer. Kilitteyse yayına alınmış bir ECO bu programın bu sürümünü (PFMEA'da bu yayın numarasını) getirmelidir.
// Getirmiyorsa bugün geçer, günlüğe yazar (4952).
export interface ProsesKapisiGirdisi { tur: 'nc' | 'pfmea'; malzemeId: number; revizyonId: number; surum: number | null; etiket: string; ilk: boolean }
export type ProsesKapisi = (db: Db, g: ProsesKapisiGirdisi) => Promise<boolean>;
export const prosesKapisiKur = (durdurur: (db: Db) => Promise<boolean>): ProsesKapisi => async (db, g) => {
  const tur = g.tur === 'nc' ? 'nc-programi' as const : 'pfmea' as const;
  const kilit = await s.sonKonfigurasyon(db, g.malzemeId);
  if (kilit === null || !kilit.ogeler.some((o) => o.tur === tur && (tur === 'pfmea' || o.revizyonId === g.revizyonId))) return true;
  if (await s.yayindakiEcoOgesiVarMi(db, { tur, malzemeId: g.malzemeId, revizyonId: g.revizyonId, yeniSurum: tur === 'nc-programi' ? g.surum : null })) return true;
  if (await durdurur(db)) return false;
  await s.olayEkle(db, {
    tur: 'kayitsiz_yururluk', ilgili: 'proses', kayitNo: g.etiket,
    alanlar: { malzemeId: String(g.malzemeId), revizyonId: String(g.revizyonId), ...(g.surum === null ? {} : { surum: String(g.surum) }) },
  });
  return true;
};
export const prosesKapisi: ProsesKapisi = prosesKapisiKur(durdurmaz);

// 3998-4: Kalite Merkezi'nin kontrol planı yayını. Proses kapısıyla aynı karar: parçanın kilidinde kontrol planı yoksa serbest (sonra ECO ile
// girer); varsa yayına alınmış bir ECO bu yayın numarasını getirmelidir. Kalite'nin 'ilk' bilgisine bakılmaz (Risk N1).
// Girdi Kalite Merkezi'nin KontrolPlaniKapisiGirdisi'yle yapıca aynıdır (resimId burada kullanılmaz: revizyon parça başınadır).
export interface KontrolPlaniKapisiGirdisi { malzemeId: number; resimId: number; revizyon: number; etiket: string; ilk: boolean }
export type KontrolPlaniKapisi = (db: Db, g: KontrolPlaniKapisiGirdisi) => Promise<boolean>;
export const kontrolPlaniKapisiKur = (durdurur: (db: Db) => Promise<boolean>): KontrolPlaniKapisi => async (db, g) => {
  const kilit = await s.sonKonfigurasyon(db, g.malzemeId);
  if (kilit === null || !kilit.ogeler.some((o) => o.tur === 'kontrol-plani')) return true;
  if (await s.yayindakiEcoOgesiVarMi(db, { tur: 'kontrol-plani', malzemeId: g.malzemeId, revizyonId: g.revizyon })) return true;
  if (await durdurur(db)) return false;
  await s.olayEkle(db, {
    tur: 'kayitsiz_yururluk', ilgili: 'kalite-merkezi', kayitNo: g.etiket,
    alanlar: { malzemeId: String(g.malzemeId), revizyonId: String(g.revizyon), resimId: String(g.resimId) },
  });
  return true;
};
export const kontrolPlaniKapisi: KontrolPlaniKapisi = kontrolPlaniKapisiKur(durdurmaz);

// 3998-6-2: Markalama tanımının var olan tanımı yeniden yazması. Proses kapısıyla aynı karar: tanım parçanın kilidinde yoksa serbest (sonra
// ECO ile girer); kilitteyse yayına alınmış bir ECO bu tanımın bu sürümünü getirmelidir. Markalama'nın 'ilk' bilgisine bakılmaz (Risk N1).
// Girdi Markalama'nın MarkalamaEcoKapisiGirdisi'yle yapıca aynıdır.
export interface MarkalamaKapisiGirdisi { malzemeId: number; tanimId: number; surum: number; etiket: string; ilk: boolean }
export type MarkalamaKapisi = (db: Db, g: MarkalamaKapisiGirdisi) => Promise<boolean>;
export const markalamaKapisiKur = (durdurur: (db: Db) => Promise<boolean>): MarkalamaKapisi => async (db, g) => {
  const kilit = await s.sonKonfigurasyon(db, g.malzemeId);
  if (kilit === null || !kilit.ogeler.some((o) => o.tur === 'markalama-tanimi' && o.revizyonId === g.tanimId)) return true;
  if (await s.yayindakiEcoOgesiVarMi(db, { tur: 'markalama-tanimi', malzemeId: g.malzemeId, revizyonId: g.tanimId, yeniSurum: g.surum })) return true;
  if (await durdurur(db)) return false;
  await s.olayEkle(db, {
    tur: 'kayitsiz_yururluk', ilgili: 'markalama', kayitNo: g.etiket,
    alanlar: { malzemeId: String(g.malzemeId), revizyonId: String(g.tanimId), surum: String(g.surum) },
  });
  return true;
};
export const markalamaKapisi: MarkalamaKapisi = markalamaKapisiKur(durdurmaz);
