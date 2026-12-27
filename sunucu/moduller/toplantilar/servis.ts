import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { BildirimTuru } from '#paylasilan/sozlesme/bildirim.ts';
import type { TakvimKaydi } from '#paylasilan/sozlesme/takvim.ts';
import { ILGILI_EN_COK, SABLON_TANIMLARI, TOPLANTI_DURUM_ADLARI } from '#paylasilan/sozlesme/toplantilar.ts';
import type {
  CakismaCevabi,
  AksiyonDurumu, GirdilerCevabi, IlgiliGovdesi, KonuGovdesi, IlgiliKayitTuru, KatilimDurumu, Toplanti, ToplantiIlgiliKaydi, ToplantiAcVerisi, ToplantiDegistirVerisi, ToplantiDurumu, ToplantiKapsami, ToplantiKonusu, ToplantiListesiCevabi, RfqMaddeleriCevabi,
} from '#paylasilan/sozlesme/toplantilar.ts';
import { aramaSade, basDeseni, icindeDeseni, type KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { KAYIT_ARAMA_EN_KISA } from '#paylasilan/sayfa-tanimi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { bildirimGonder, bildirimKapat, epostaGiderMi } from '../bildirim/disari.ts';
import { izleriEkle, kisiAdlari } from '../kisiler/disari.ts';
import { kayitAramaKaynaklari as malzemeKaynaklari, malzemeOzetleri } from '../malzemeler/disari.ts';
import { firmaAra, firmaOzeti } from '../musteri-tedarikci/disari.ts';
import { gorunenGorevIdleri, projeGetir, projeSecenekleri, toplantiAksiyonGorevleri, toplantiAksiyonundanGorevAc, toplantiGoreviAc, toplantiGoreviKapat, toplantiGoreviKilitle } from '../projeler/disari.ts';
import { kayitAramaKaynaklari as siparisKaynaklari, siparisAyrintisi, rfqAra, rfqKonuOzeti, rfqMaddeleri, rfqMaddeYaz, rfqMaddeYetkisi } from '../siparisler/disari.ts';
import { acikEmirler, uretimEmriOzeti } from '../uretim-emirleri/disari.ts';
import { girdileriOku, rfqBloklariniCanliOku } from './girdiler.ts';
import {
  aksiyonDurumuReddi, kendiAksiyonuMu, sorumluBitirmeReddi, EMIR_DURUM_ADI, PROJE_DURUM_ADI, BASKASININ_NOTU, BASLAMADI, GUNDEMDE_YOK, IPTAL_EDILDI, PLANLANMADI, TEK_GUN, TUTANAK_KAPALI, baslamisMi, degisiklikOzeti, goreveCevirmeReddi,
  goruntulerMi, goruntuyuSuz, hazirlikKaynaklari, hazirlikSatirlariniSuz, gorenKisi, oncekiKaynaklari, oncekiSatirlariniSuz, gorevTarihleri, gundemSirasiGecerliMi, hatirlatmaBasligi, ilgiliListesi, katilimciFarki, konuSutunlari, notDegistirirMi, yeniIlgililer, RFQ_DURUM_ADI,
  notYazilirMi, oncekiGun, planlandiMi, tekGunMu, zamanAraligi, gundemRfqReddi, yeniRfqMaddeleri, rfqDegisirMi, rfqYazabilirMi, rfqTutanakNotu,
  RFQ_MADDESI_BAGSIZ, RFQ_MADDESI_DEGISTI, RFQ_MADDESI_YAZILMAZ, RFQ_MADDESI_YOK,
} from './kurallar.ts';
import * as s from './sorgular.ts';
import type { ToplantiSatiri } from './sorgular.ts';

const TOPLANTI_YOK = 'Toplantı bulunamadı.';
const GIZLI_ANA = 'Göremediğiniz ana kayıt değiştirilemez.';
const KONU_SECILMEDI = 'Konu seçin.';
const GIZLI_OTEKI = 'Göremediğiniz ilgili kayıtlar var; konu serbest yapılamaz.';
const AKSIYON_YOK = 'Aksiyon bulunamadı.';
const NOT_YOK = 'Not bulunamadı.';
const KATILIMCI_YOK = 'Bu kişi toplantının katılımcısı değil.';
const RFQ_YOK = 'RFQ bulunamadı.';
const SIPARIS_YOK = 'Sipariş bulunamadı.';
const MALZEME_YOK = 'Malzeme bulunamadı.';
const SIPARIS_DURUM_ADI: Readonly<Record<string, string>> = { taslak: 'Taslak', onayli: 'Onaylı', kapandi: 'Kapandı', iptal: 'İptal' };
const KISITLAR = {
  toplantilar_toplanti_proje: { ileti: 'Proje bulunamadı.', alan: 'konu' },
  toplantilar_toplanti_uretim_emri: { ileti: 'Üretim emri bulunamadı.', alan: 'konu' },
  toplantilar_toplanti_firma: { ileti: 'Firma bulunamadı.', alan: 'konu' },
  toplantilar_toplanti_rfq: { ileti: RFQ_YOK, alan: 'konu' },
  toplantilar_ilgili_proje: { ileti: 'Proje bulunamadı.', alan: 'ilgililer' },
  toplantilar_ilgili_uretim_emri: { ileti: 'Üretim emri bulunamadı.', alan: 'ilgililer' },
  toplantilar_ilgili_firma: { ileti: 'Firma bulunamadı.', alan: 'ilgililer' },
  toplantilar_ilgili_rfq: { ileti: RFQ_YOK, alan: 'ilgililer' },
  toplantilar_ilgili_siparis: { ileti: SIPARIS_YOK, alan: 'ilgililer' },
  toplantilar_ilgili_malzeme: { ileti: MALZEME_YOK, alan: 'ilgililer' },
  toplantilar_toplanti_sure: { ileti: 'Toplantı en çok 24 saat sürer.', alan: 'bitis' },
  toplantilar_katilimci_kisi: { ileti: 'Katılımcı bulunamadı.', alan: 'katilimcilar' },
  toplantilar_aksiyon_sorumlu: { ileti: 'Sorumlu kişi bulunamadı.', alan: 'sorumluKisiId' },
};

const butunuGorurMu = (k: Kullanici): boolean => k.islemler.includes('toplantilar.oku');
const yazarMi = (k: Kullanici): boolean => k.islemler.includes('toplantilar.yaz');
// Göreve çevirme projede görev açmaktır: projenin kendi görev yazma yetkisi de gerekir (3448-5 Risk K1).
// RFQ maddesinin yazma işlemi siparisler/disari'dan metin olarak gelir (RFQ yazarının sözleşmesi).
const islemiVar = (k: Kullanici, islem: string): boolean => (k.islemler as readonly string[]).includes(islem);
const gorevAcarMi = (k: Kullanici): boolean => yazarMi(k) && k.islemler.includes('projeler.gorev-yaz');

// TOP-6: düzenleyen, katılımcı ya da `toplantilar.oku` görür; başkası 403 alır (uç 'oturum', sahiplik 'kendi').
export async function gorunurToplanti(db: Db, k: Kullanici, id: number): Promise<ToplantiSatiri> {
  const t = await s.toplantiGetir(db, id);
  if (t === null) throw bulunamadi(TOPLANTI_YOK);
  if (!goruntulerMi(k, t.duzenleyenKisiId, await s.katiliyorMu(db, id, k.id))) throw yetkiYok();
  return t;
}

// Yazmadan sonra son hali: yetki yazmadan önce denetlendi (kendini katılımcılıktan çıkaran düzenleyici geri alınmaz).
async function yeniden(db: Db, id: number): Promise<ToplantiSatiri> {
  const t = await s.toplantiKilitle(db, id);
  if (t === null) throw bulunamadi(TOPLANTI_YOK);
  return t;
}

// TOP-6 yazmada da geçer: `toplantilar.yaz` görmediği toplantıya yazamaz (yoksa cevaptaki ayrıntı okumayı deler).
export async function kilitli(db: Db, k: Kullanici, id: number): Promise<ToplantiSatiri> {
  const t = await s.toplantiKilitle(db, id);
  if (t === null) throw bulunamadi(TOPLANTI_YOK);
  if (!goruntulerMi(k, t.duzenleyenKisiId, await s.katiliyorMu(db, id, k.id))) throw yetkiYok();
  return t;
}

// 4142: ilgili kaydın okuyana göre özeti. RFQ (siparisler/disari rfqKonuOzeti), sipariş (siparisler.oku) ve malzeme (sayfa.malzemeler)
// okuma işlemine bağlıdır: okuyamayan null alır (kayıt gizli). Proje, üretim emri ve firma bugünkü konu gibi herkese görünür.
const okurMu = (k: Kullanici, islem: string): boolean => (k.islemler as readonly string[]).includes(islem);
async function ilgiliOku(db: Db, k: Kullanici, tur: IlgiliKayitTuru, id: number): Promise<ToplantiKonusu | null> {
  if (tur === 'rfq') {
    const r = await rfqKonuOzeti(db, k, id);
    return r === null ? null : { tur: 'rfq', id: r.id, no: r.no, ad: r.firmaAd === null ? r.konu : `${r.konu} · ${r.firmaAd}`, durum: RFQ_DURUM_ADI[r.durum] ?? r.durum, tarih: null };
  }
  if (tur === 'siparis') {
    if (!okurMu(k, 'siparisler.oku')) return null;
    const sp = await siparisAyrintisi(db, id);
    return { tur, id: sp.id, no: sp.no, ad: sp.firmaAd, durum: SIPARIS_DURUM_ADI[sp.durum] ?? sp.durum, tarih: sp.termin };
  }
  if (tur === 'malzeme') {
    if (!okurMu(k, 'sayfa.malzemeler')) return null;
    const m = (await malzemeOzetleri(db, [id])).get(id);
    return m === undefined ? null : { tur, id: m.id, no: m.kod, ad: m.ad, durum: null, tarih: null };
  }
  if (tur === 'proje') {
    const p = await projeGetir(db, id);
    return p === null ? null : { tur: 'proje', id: p.id, no: p.kod, ad: p.ad, durum: PROJE_DURUM_ADI[p.durum] ?? p.durum, tarih: null };
  }
  if (tur === 'uretim-emri') {
    const e = await uretimEmriOzeti(db, id);
    return e === null ? null : { tur: 'uretim-emri', id: e.id, no: e.emirNo, ad: null, durum: EMIR_DURUM_ADI[e.durum] ?? e.durum, tarih: e.teslim };
  }
  const f = await firmaOzeti(db, id);
  return f === null ? null : { tur: 'firma', id: f.id, no: f.kod, ad: f.ad, durum: f.aktif ? 'Aktif' : 'Pasif', tarih: null };
}

// Ana kayıt (eski konu): okuyamayan ya da serbest konuda null.
async function anaKonu(db: Db, k: Kullanici, toplantiId: number): Promise<ToplantiKonusu | null> {
  const ana = (await s.ilgililer(db, toplantiId)).find((i) => i.ana);
  return ana === undefined ? null : ilgiliOku(db, k, ana.tur, ana.kayitId);
}

// Listede aynı kayıt birçok toplantıda geçer: her kayıt bir kez okunur (önbellek isteğe özeldir, okuyanın yetkisiyle).
type IlgiliOnbellegi = Map<string, Promise<ToplantiKonusu | null>>;
async function ilgilileriKur(db: Db, k: Kullanici, satirlar: readonly s.IlgiliSatiri[], onbellek: IlgiliOnbellegi = new Map()): Promise<ToplantiIlgiliKaydi[]> {
  const sonuc: ToplantiIlgiliKaydi[] = [];
  for (const i of satirlar) {
    const anahtar = `${i.tur}:${String(i.kayitId)}`;
    let okuma = onbellek.get(anahtar);
    if (okuma === undefined) { okuma = ilgiliOku(db, k, i.tur, i.kayitId); onbellek.set(anahtar, okuma); }
    const o = await okuma;
    sonuc.push(o === null ? { tur: i.tur, id: null, no: null, ad: null, durum: null, tarih: null, ana: i.ana } : { ...o, ana: i.ana });
  }
  return sonuc;
}

export async function toplantiListesi(db: Db, k: Kullanici, kapsam: ToplantiKapsami): Promise<ToplantiListesiCevabi> {
  const satirlar = await s.toplantiListesi(db, { kisiId: butunuGorurMu(k) ? null : k.id, gecmis: kapsam === 'gecmis' });
  const adlar = await kisiAdlari(db, satirlar.map((r) => r.duzenleyenKisiId));
  const tumIlgililer = await s.listeIlgilileri(db, satirlar.map((r) => r.id));
  const onbellek: IlgiliOnbellegi = new Map();
  const ilgililer = new Map<number, ToplantiIlgiliKaydi[]>();
  for (const r of satirlar) ilgililer.set(r.id, await ilgilileriKur(db, k, tumIlgililer.filter((i) => i.toplantiId === r.id), onbellek));
  return {
    toplantilar: await izleriEkle(db, satirlar.map((r) => ({
      id: r.id, baslik: r.baslik, tur: r.tur, sablon: r.sablon, baslangic: r.baslangic, bitis: r.bitis, yer: r.yer, durum: r.durum,
      duzenleyen: { id: r.duzenleyenKisiId, ad: adlar.get(r.duzenleyenKisiId) ?? '' },
      konuTuru: r.anaTur ?? 'serbest', ilgililer: ilgililer.get(r.id) ?? [], katilimciSayisi: r.katilimciSayisi, acikAksiyon: r.acikAksiyon,
    })), await s.toplantiIzleri(db, satirlar.map((r) => r.id))),
    izinler: { yaz: yazarMi(k), eposta: yazarMi(k) && await epostaGiderMi(db, 'toplantilar.davet') },
  };
}

async function ayrintiKur(db: Db, k: Kullanici, t: ToplantiSatiri): Promise<Toplanti> {
  const [katilanlar, maddeler, kararlar, aksiyonlar, notlar, ilgililer] = [
    await s.katilimcilar(db, t.id), await s.gundemSatirlari(db, t.id), await s.kararlar(db, t.id), await s.aksiyonlar(db, t.id), await s.notlar(db, t.id),
    await ilgilileriKur(db, k, await s.ilgililer(db, t.id)),
  ];
  const anaKayit = ilgililer.find((i) => i.ana);
  const konu = anaKayit === undefined || anaKayit.id === null ? null
    : { tur: anaKayit.tur, id: anaKayit.id, no: anaKayit.no, ad: anaKayit.ad, durum: anaKayit.durum, tarih: anaKayit.tarih };
  const adlar = await kisiAdlari(db, [
    t.duzenleyenKisiId, ...katilanlar.map((x) => x.kisiId), ...kararlar.map((x) => x.yazanKisiId), ...aksiyonlar.map((x) => x.sorumluKisiId),
    ...notlar.map((x) => x.yazanKisiId),
  ]);
  const ad = (id: number): string => adlar.get(id) ?? '';
  const gorevler = await toplantiAksiyonGorevleri(db, aksiyonlar.map((a) => a.id));
  const gundemMaddeleri = await gundemRfqKur(db, k, t, maddeler, konu);
  return {
    id: t.id, baslik: t.baslik, tur: t.tur, sablon: t.sablon, baslangic: t.baslangic, bitis: t.bitis, yer: t.yer, durum: t.durum, iptalNedeni: t.iptalNedeni,
    duzenleyen: { id: t.duzenleyenKisiId, ad: ad(t.duzenleyenKisiId) }, konuTuru: t.anaTur ?? 'serbest', konu, ilgililer,
    katilimcilar: katilanlar.map((x) => ({ kisiId: x.kisiId, ad: ad(x.kisiId), zorunlu: x.zorunlu, katilim: x.katilim })),
    gundem: maddeler.map((m) => m.metin),
    gundemMaddeleri,
    kararlar: kararlar.map((x) => ({
      id: x.id, metin: x.metin, gundemSira: x.gundemSira, yazan: { id: x.yazanKisiId, ad: ad(x.yazanKisiId) }, yazildi: x.yazildi,
    })),
    notlar: notlar.map((x) => ({
      id: x.id, metin: x.metin, gundemSira: x.gundemSira, yazan: { id: x.yazanKisiId, ad: ad(x.yazanKisiId) }, yazildi: x.yazildi,
      degistirebilir: yazarMi(k) && notDegistirirMi(t.durum, x.yazanKisiId, k.id), surum: x.surum,
    })),
    aksiyonlar: aksiyonlar.map((x) => {
      const gorev = gorevler.get(x.id) ?? null;
      return {
        id: x.id, metin: x.metin, sorumlu: { id: x.sorumluKisiId, ad: ad(x.sorumluKisiId) }, sonTarih: x.sonTarih, gundemSira: x.gundemSira, durum: x.durum,
        gorev: gorev === null ? null : { id: gorev.id, durum: gorev.durum, toplantidanAcilir: gorev.toplantidanAcilir },
        bitirebilir: yazarMi(k) ? t.durum !== 'iptal' && x.durum === 'acik'
          : kendiAksiyonuMu(k.id, x.sorumluKisiId, 'bitti') && sorumluBitirmeReddi(k.id, { toplantiDurumu: t.durum, aksiyonDurumu: x.durum, gorev }) === null,
        surum: x.surum,
      };
    }),
    izinler: { yaz: yazarMi(k), gorevAc: gorevAcarMi(k) },
    surum: t.surum,
  };
}

// TOP-21 (4057 a): RFQ bağlı maddenin güncel hali RFQ'dan okunur; RFQ'yu okuyamayan (konu null) yalnız madde metnini görür.
async function gundemRfqKur(
  db: Db, k: Kullanici, t: ToplantiSatiri, maddeler: readonly s.GundemSatiri[], konu: ToplantiKonusu | null,
): Promise<Toplanti['gundemMaddeleri']> {
  const bagli = maddeler.flatMap((m) => (m.rfqMadde === null ? [] : [m.rfqMadde]));
  const okur = t.rfqId !== null && konu !== null && bagli.length > 0;
  const rfqler = okur && t.rfqId !== null ? await rfqMaddeleri(db, k, t.rfqId, bagli) : [];
  const bul = new Map(bagli.map((a, i) => [a, rfqler[i] ?? null]));
  return maddeler.map((m) => {
    const rfq = m.rfqMadde === null ? null : bul.get(m.rfqMadde) ?? null;
    const islem = m.rfqMadde === null ? null : rfqMaddeYetkisi(m.rfqMadde);
    return {
      sira: m.sira, metin: m.metin, rfqMadde: m.rfqMadde, rfq,
      yazabilir: rfq !== null && rfqYazabilirMi({ yaz: yazarMi(k), rfqIslemi: islem !== null && islemiVar(k, islem), durum: t.durum, yazilir: rfq.yazilir }),
    };
  });
}

export async function toplantiAyrintisi(db: Db, k: Kullanici, id: number): Promise<Toplanti> {
  return ayrintiKur(db, k, await gorunurToplanti(db, k, id));
}

// --- Bildirim (TOP-10): yapan kendisi almaz; e-posta isteğe bağlıdır ve bildirim modülünün ayarına uyar.

async function bildir(
  db: Db, k: Kullanici, tur: BildirimTuru, t: ToplantiSatiri, kisiler: readonly number[], eposta: boolean, zaman = zamanAraligi(t.baslangic, t.bitis),
): Promise<void> {
  const alicilar = kisiler.filter((x) => x !== k.id);
  if (alicilar.length === 0) return;
  const konu = await anaKonu(db, k, t.id);
  const duzenleyen = (await kisiAdlari(db, [t.duzenleyenKisiId])).get(t.duzenleyenKisiId) ?? '';
  await bildirimGonder(db, {
    tur, kayitNo: konu?.no ?? null, baslik: `${t.baslik} (${zaman})`, yol: `/profil/toplantilarim/${String(t.id)}`, kaynakKimlik: String(t.id), kisiler: alicilar, haric: k.id,
    epostaYok: !eposta,
    eposta: { toplanti: { baslik: t.baslik, zamanAraligi: zaman, yer: t.yer, duzenleyen } },
  });
}

// RFQ, sipariş ve malzeme yalnız okuyabilene bağlanır: okuyamayan, olmayan ya da iptal RFQ aynı cevabı alır (varlığı sızmaz; iptal
// RFQ aramada da gelmez, 3904-3). Değiştirmede zaten bağlı kayıt yeniden denetlenmez (okuyamayan düzenleyen başlığı değiştirebilir);
// öteki türlerin varlığını tablo kısıtı denetler.
async function ilgiliDenetle(db: Db, k: Kullanici, yeni: readonly { tur: IlgiliKayitTuru; kayitId: number; ana: boolean }[], ekler: readonly IlgiliGovdesi[]): Promise<void> {
  for (const i of yeni) {
    const alan = i.ana ? 'konu' : `ilgililer.${String(ekler.findIndex((e) => e.tur === i.tur && e.id === i.kayitId))}`;
    if (i.tur === 'rfq') {
      const r = await rfqKonuOzeti(db, k, i.kayitId);
      if (r === null || r.durum === 'iptal') throw dogrulama(RFQ_YOK, alan);
    } else if (i.tur === 'siparis' && !okurMu(k, 'siparisler.oku')) {
      throw dogrulama(SIPARIS_YOK, alan);
    } else if (i.tur === 'malzeme' && (!okurMu(k, 'sayfa.malzemeler') || !(await malzemeOzetleri(db, [i.kayitId])).has(i.kayitId))) {
      throw dogrulama(MALZEME_YOK, alan);
    }
  }
}

// TOP-21 (4057 a): bağlı madde yalnız RFQ konulu toplantıda; yeni bağlanan anahtar okuyanın RFQ'sunda bulunmalı.
async function gundemBaginiDenetle(db: Db, k: Kullanici, g: ToplantiAcVerisi, eski: { rfqId: number | null; baglar: ReadonlySet<string> } | null = null): Promise<void> {
  const ret = gundemRfqReddi(g.konu.tur, g.gundem);
  if (ret !== null) throw dogrulama(ret.ileti, ret.alan);
  if (g.konu.tur !== 'rfq') return;
  const yeni = yeniRfqMaddeleri(g.gundem, eski !== null && eski.rfqId === g.konu.id ? eski.baglar : new Set());
  if (yeni.length === 0) return;
  const bulunan = await rfqMaddeleri(db, k, g.konu.id, yeni);
  const eksik = yeni.find((_, i) => (bulunan[i] ?? null) === null);
  if (eksik !== undefined) throw dogrulama(RFQ_MADDESI_YOK, `gundem.${String(g.gundem.findIndex((m) => m.rfqMadde === eksik))}`);
}

// 4057 a: RFQ'dan seçilen maddeler yeni toplantı formuna; RFQ'yu okuyamayana ya da bilinmeyen maddeye boş (varlığı sızmaz).
export async function rfqGundemMaddeleri(db: Db, k: Kullanici, rfqId: number, anahtarlar: readonly string[]): Promise<RfqMaddeleriCevabi> {
  const tekil = [...new Set(anahtarlar)];
  if (tekil.length === 0) return { maddeler: [] };
  const r = await rfqKonuOzeti(db, k, rfqId);
  if (r === null || r.durum === 'iptal') return { maddeler: [] };
  return { maddeler: (await rfqMaddeleri(db, k, rfqId, tekil)).filter((m) => m !== null) };
}

// 3904-3 (RFQ yazarıyla): RFQ sayfası kendi toplantılarını listeler; kişi yalnız görebildiğini görür (toplantilar.oku hepsini).
export function rfqToplantilari(db: Db, k: Kullanici, rfqId: number): Promise<{ id: number; baslik: string; baslangic: string; durum: ToplantiDurumu }[]> {
  return s.rfqToplantiSatirlari(db, rfqId, butunuGorurMu(k) ? null : k.id);
}

function yaziya(g: ToplantiAcVerisi): s.ToplantiYazisi {
  // Şablon türü belirler (3842 a): şablonlu toplantının türü şablonunkidir.
  const tur = g.sablon === null ? g.tur : SABLON_TANIMLARI[g.sablon].tur;
  return { baslik: g.baslik, tur, sablon: g.sablon, baslangic: g.baslangic, bitis: g.bitis, yer: g.yer, ...konuSutunlari(g.konu) };
}

export async function toplantiAc(db: Db, k: Kullanici, g: ToplantiAcVerisi): Promise<Toplanti> {
  if (!tekGunMu(g.baslangic, g.bitis)) throw dogrulama(TEK_GUN, 'bitis');
  const ilgili = ilgiliListesi(g.konu, g.ilgililer, []);
  await ilgiliDenetle(db, k, ilgili, g.ilgililer);
  await gundemBaginiDenetle(db, k, g);
  const id = await kisitKorumali(KISITLAR, async () => {
    const yeni = await s.toplantiEkle(db, yaziya(g), k.id);
    await s.katilimcilariYaz(db, yeni, g.katilimcilar);
    await s.gundemiYaz(db, yeni, g.gundem);
    await s.ilgilileriYaz(db, yeni, ilgili);
    return yeni;
  });
  const t = await yeniden(db, id);
  await bildir(db, k, 'toplantilar.davet', t, g.katilimcilar.map((x) => x.kisiId), g.epostaGonder);
  return ayrintiKur(db, k, t);
}

export async function toplantiDegistir(db: Db, k: Kullanici, id: number, g: ToplantiDegistirVerisi): Promise<Toplanti> {
  const eski = await kilitli(db, k, id);
  if (!planlandiMi(eski.durum)) throw cakisma(PLANLANMADI);
  if (!tekGunMu(g.baslangic, g.bitis)) throw dogrulama(TEK_GUN, 'bitis');
  const eskiIlgili = await s.ilgililer(db, id);
  // Okuyanın göremediği eski öteki kayıtlar formda yoktur; silinmesin diye korunur (TOP-26).
  const korunan: IlgiliGovdesi[] = [];
  for (const i of eskiIlgili) if (!i.ana && await ilgiliOku(db, k, i.tur, i.kayitId) === null) korunan.push({ tur: i.tur, id: i.kayitId });
  // Göremediği ana kaydı yazar ne kaldırır ne değiştirir: form "gizli" gönderir, ana olduğu gibi kalır (TOP-26).
  const eskiAna = eskiIlgili.find((i) => i.ana);
  const anaGizli = eskiAna !== undefined && await ilgiliOku(db, k, eskiAna.tur, eskiAna.kayitId) === null;
  // Aynı kaydı kimliğiyle göndermek de değişiklik değildir (RFQ sayfasından açılan form kimliği bilir).
  const ayniAna = eskiAna !== undefined && g.konu.tur === eskiAna.tur && g.konu.id === eskiAna.kayitId;
  if (g.konu.tur === 'gizli' && !anaGizli) throw dogrulama(KONU_SECILMEDI, 'konu');
  if (anaGizli && g.konu.tur !== 'gizli' && !ayniAna) throw dogrulama(GIZLI_ANA, 'konu');
  const konu: KonuGovdesi = g.konu.tur !== 'gizli' ? g.konu : { tur: eskiAna!.tur, id: eskiAna!.kayitId };
  const gv = { ...g, konu };
  // Göremediği öteki kayıtlar korunur; konu serbest olursa anasız kalırlardı, toplam da en çok ILGILI_EN_COK'tur.
  if (konu.tur === 'serbest' && korunan.length > 0) throw dogrulama(GIZLI_OTEKI, 'konu');
  const ilgili = ilgiliListesi(konu, g.ilgililer, korunan);
  if (ilgili.length > ILGILI_EN_COK) throw dogrulama(`En çok ${String(ILGILI_EN_COK)} ilgili kayıt olur.`, 'ilgililer');
  await ilgiliDenetle(db, k, yeniIlgililer(ilgili, eskiIlgili), g.ilgililer);
  const eskiBaglar = new Set((await s.gundemSatirlari(db, id)).flatMap((m) => (m.rfqMadde === null ? [] : [m.rfqMadde])));
  await gundemBaginiDenetle(db, k, gv, { rfqId: eski.rfqId, baglar: eskiBaglar });
  const eskiKatilanlar = (await s.katilimcilar(db, id)).map((x) => x.kisiId);
  await kisitKorumali(KISITLAR, async () => {
    await surumluGuncelle({ guncelle: () => s.toplantiGuncelle(db, id, yaziya(gv), g.surum, k.id), varMi: () => s.toplantiVarMi(db, id), bulunamadiIletisi: TOPLANTI_YOK });
    await s.katilimcilariYaz(db, id, g.katilimcilar);
    await s.gundemiYaz(db, id, g.gundem);
    await s.ilgilileriYaz(db, id, ilgili);
  });
  const t = await yeniden(db, id);
  const fark = katilimciFarki(eskiKatilanlar, g.katilimcilar.map((x) => x.kisiId));
  const ozet = degisiklikOzeti(eski, t);
  await bildir(db, k, 'toplantilar.davet', t, fark.eklenen, g.epostaGonder);
  if (ozet.degisenler.length > 0) await bildir(db, k, 'toplantilar.degisti', t, fark.kalan, g.epostaGonder, ozet.zaman);
  await bildir(db, k, 'toplantilar.iptal', t, fark.cikan, g.epostaGonder);
  return ayrintiKur(db, k, t);
}

export async function toplantiIptalEt(db: Db, k: Kullanici, id: number, g: { neden: string; surum: number }): Promise<Toplanti> {
  const eski = await kilitli(db, k, id);
  if (!planlandiMi(eski.durum)) throw cakisma(PLANLANMADI);
  await surumluGuncelle({ guncelle: () => s.toplantiIptal(db, id, g.neden, g.surum, k.id), varMi: () => s.toplantiVarMi(db, id), bulunamadiIletisi: TOPLANTI_YOK });
  const t = await yeniden(db, id);
  await bildir(db, k, 'toplantilar.iptal', t, (await s.katilimcilar(db, id)).map((x) => x.kisiId), true);
  return ayrintiKur(db, k, t);
}

export async function toplantiYapildiIsaretle(db: Db, k: Kullanici, id: number, g: { surum: number }): Promise<Toplanti> {
  const eski = await kilitli(db, k, id);
  if (!planlandiMi(eski.durum)) throw cakisma(PLANLANMADI);
  if (!baslamisMi(eski.baslangic, await s.simdi(db))) throw dogrulama(BASLAMADI);
  await surumluGuncelle({ guncelle: () => s.toplantiYapildi(db, id, g.surum, k.id), varMi: () => s.toplantiVarMi(db, id), bulunamadiIletisi: TOPLANTI_YOK });
  // 3842 a: tutanak kapanınca girdiler o anki haliyle saklanır (kapatanın yetkisiyle; okurken TOP-14 yeniden süzer) ve katılımcılara özet gider.
  if (eski.sablon !== null) {
    const { bloklar } = await girdileriOku(db, k, { id, sablon: eski.sablon, baslangic: eski.baslangic, projeId: eski.projeId, rfqId: eski.rfqId }, true);
    await s.girdiGoruntusuYaz(db, id, bloklar);
  }
  const t = await yeniden(db, id);
  const kararSayisi = (await s.kararlar(db, id)).length;
  const aksiyonSayisi = (await s.aksiyonlar(db, id)).length;
  await bildirimGonder(db, {
    tur: 'toplantilar.tutanak', kayitNo: null, baslik: `${t.baslik}: ${String(kararSayisi)} karar, ${String(aksiyonSayisi)} aksiyon`,
    yol: `/profil/toplantilarim/${String(id)}`, kaynakKimlik: String(id), kisiler: (await s.katilimcilar(db, id)).map((x) => x.kisiId), haric: k.id,
  });
  return ayrintiKur(db, k, t);
}

// 3842 a: sistemden girdiler. Açık toplantıda canlı, kapanmış toplantıda anlık görüntü; şablonsuz toplantıda boş.
export async function toplantiGirdileri(db: Db, k: Kullanici, id: number): Promise<GirdilerCevabi> {
  const t = await gorunurToplanti(db, k, id);
  if (t.sablon === null) return { kaynak: 'yok', alindi: null, gun: null, bloklar: [] };
  if (t.durum !== 'planlandi') {
    const g = await s.girdiGoruntusu(db, id);
    if (g === null) return { kaynak: 'yok', alindi: null, gun: null, bloklar: [] };
    const gorunur = await s.gorunurToplantilar(db, oncekiKaynaklari(g.veri), gorenKisi(k));
    const suzulen = goruntuyuSuz(g.veri, k.islemler);
    const gorevIdleri = hazirlikKaynaklari(suzulen);
    const gorunenGorevler = gorevIdleri.length === 0 ? new Set<number>() : await gorunenGorevIdleri(db, k, gorevIdleri);
    const bloklar = await rfqBloklariniCanliOku(db, k, t.rfqId, suzulen.map((b) => hazirlikSatirlariniSuz(oncekiSatirlariniSuz(b, gorunur), gorunenGorevler)));
    return { kaynak: 'goruntu', alindi: g.alindi, gun: oncekiGun(tesisGunu(Date.parse(t.baslangic))), bloklar };
  }
  const { gun, bloklar } = await girdileriOku(db, k, { id, sablon: t.sablon, baslangic: t.baslangic, projeId: t.projeId, rfqId: t.rfqId }, false);
  return { kaynak: 'canli', alindi: await s.simdi(db), gun, bloklar };
}

async function yazilabilir(db: Db, k: Kullanici, id: number): Promise<ToplantiSatiri> {
  const t = await kilitli(db, k, id);
  if (t.durum === 'iptal') throw cakisma(IPTAL_EDILDI);
  return t;
}

async function gundemSirasiDenetle(db: Db, id: number, sira: number | null): Promise<void> {
  if (!gundemSirasiGecerliMi(sira, (await s.gundem(db, id)).length)) throw dogrulama(GUNDEMDE_YOK, 'gundemSira');
}

export async function kararYaz(db: Db, k: Kullanici, id: number, g: { metin: string; gundemSira: number | null }): Promise<Toplanti> {
  const t = await yazilabilir(db, k, id);
  await gundemSirasiDenetle(db, id, g.gundemSira);
  await s.kararEkle(db, id, g.metin, g.gundemSira, k.id);
  return ayrintiKur(db, k, t);
}

// 3842 a: aksiyon sorumlusuna görev bildirimi gider (yazan kendisiyse gitmez); aksiyon bitince ya da iptal edilince kapanır.
export async function aksiyonYaz(
  db: Db, k: Kullanici, id: number, g: { metin: string; sorumluKisiId: number; sonTarih: string; gundemSira: number | null },
): Promise<Toplanti> {
  const t = await yazilabilir(db, k, id);
  await gundemSirasiDenetle(db, id, g.gundemSira);
  const aksiyonId = await kisitKorumali(KISITLAR, () => s.aksiyonEkle(db, id, g, k.id));
  await bildirimGonder(db, {
    tur: 'toplantilar.aksiyon', kayitNo: null, baslik: hatirlatmaBasligi(g.metin, g.sonTarih), yol: `/profil/toplantilarim/${String(id)}`,
    kaynakKimlik: String(aksiyonId), kisiler: [g.sorumluKisiId], haric: k.id,
  });
  return ayrintiKur(db, k, t);
}

// --- Tutanak notu ve katılım (3842 a, TOP-13)

export async function notYaz(db: Db, k: Kullanici, id: number, g: { metin: string; gundemSira: number | null }): Promise<Toplanti> {
  const t = await kilitli(db, k, id);
  if (!notYazilirMi(t.durum)) throw cakisma(TUTANAK_KAPALI);
  await gundemSirasiDenetle(db, id, g.gundemSira);
  await s.notEkle(db, id, g.metin, g.gundemSira, k.id);
  return ayrintiKur(db, k, t);
}

// TOP-21 (4057 a): toplantıda RFQ alanı yerinde yazılır. RFQ'ya yazma maddenin RFQ işlemini ister (siparisler/disari rfqMaddeYetkisi);
// yazılan aynı işlemde tutanağa o maddenin notu olarak düşer; değişmeyen değer yazılmaz. RFQ sürümü aynı işlemde okunanla
// yazılır: arada başkası yazdıysa 409 (RFQ form kaydı yalnız eklenir).
export async function gundemRfqYaz(db: Db, k: Kullanici, id: number, sira: number, g: { deger: string | null; not: string | null; beklenen: { deger: string | null; not: string | null } }): Promise<Toplanti> {
  const t = await kilitli(db, k, id);
  if (!notYazilirMi(t.durum)) throw cakisma(TUTANAK_KAPALI);
  const madde = (await s.gundemSatirlari(db, id)).find((m) => m.sira === sira);
  if (madde === undefined) throw bulunamadi(GUNDEMDE_YOK);
  if (madde.rfqMadde === null || t.rfqId === null) throw dogrulama(RFQ_MADDESI_BAGSIZ);
  const islem = rfqMaddeYetkisi(madde.rfqMadde);
  if (islem === null || !islemiVar(k, islem) || await rfqKonuOzeti(db, k, t.rfqId) === null) throw yetkiYok();
  const [mevcut] = await rfqMaddeleri(db, k, t.rfqId, [madde.rfqMadde]);
  if (mevcut === undefined || mevcut === null) throw dogrulama(RFQ_MADDESI_YOK);
  if (!mevcut.yazilir) throw cakisma(RFQ_MADDESI_YAZILMAZ);
  if (rfqDegisirMi(mevcut, g.beklenen)) throw cakisma(RFQ_MADDESI_DEGISTI);
  const yeni = { deger: g.deger, not: g.not };
  if (!rfqDegisirMi(mevcut, yeni)) return ayrintiKur(db, k, t);
  await rfqMaddeYaz(db, k, t.rfqId, madde.rfqMadde, { ...yeni, surum: mevcut.surum });
  await s.notEkle(db, id, rfqTutanakNotu({ ...mevcut, ...yeni }), sira, k.id);
  return ayrintiKur(db, k, t);
}

async function degisirNot(db: Db, k: Kullanici, id: number, notId: number): Promise<ToplantiSatiri> {
  const t = await kilitli(db, k, id);
  const n = await s.notKilitle(db, id, notId);
  if (n === null) throw bulunamadi(NOT_YOK);
  if (!notYazilirMi(t.durum)) throw cakisma(TUTANAK_KAPALI);
  if (!notDegistirirMi(t.durum, n.yazanKisiId, k.id)) throw yetkiYok(BASKASININ_NOTU);
  return t;
}

export async function notDegistir(db: Db, k: Kullanici, id: number, notId: number, g: { metin: string; surum: number }): Promise<Toplanti> {
  const t = await degisirNot(db, k, id, notId);
  await surumluGuncelle({
    guncelle: () => s.notGuncelle(db, notId, g.metin, g.surum), varMi: async () => (await s.notKilitle(db, id, notId)) !== null, bulunamadiIletisi: NOT_YOK,
  });
  return ayrintiKur(db, k, t);
}

export async function notuSil(db: Db, k: Kullanici, id: number, notId: number, g: { surum: number }): Promise<Toplanti> {
  const t = await degisirNot(db, k, id, notId);
  await surumluGuncelle({
    guncelle: () => s.notSil(db, notId, g.surum), varMi: async () => (await s.notKilitle(db, id, notId)) !== null, bulunamadiIletisi: NOT_YOK,
  });
  return ayrintiKur(db, k, t);
}

// Katılım toplantı sırasında ve kapandıktan sonra düzeltilebilir; iptal edilen toplantıda yazılmaz.
export async function katilimYaz(db: Db, k: Kullanici, id: number, g: { kisiId: number; katilim: KatilimDurumu | null }): Promise<Toplanti> {
  const t = await yazilabilir(db, k, id);
  if ((await s.katilimYaz(db, id, g.kisiId, g.katilim)) === null) throw dogrulama(KATILIMCI_YOK, 'kisiId');
  return ayrintiKur(db, k, t);
}

async function aksiyonKilitli(db: Db, toplantiId: number, aksiyonId: number): Promise<s.AksiyonSatiri> {
  const a = await s.aksiyonKilitle(db, toplantiId, aksiyonId);
  if (a === null) throw bulunamadi(AKSIYON_YOK);
  return a;
}

export async function aksiyonDurumuYaz(db: Db, k: Kullanici, id: number, aksiyonId: number, g: { durum: AksiyonDurumu; surum: number }): Promise<Toplanti> {
  const t = await kilitli(db, k, id);
  const gorev = await toplantiGoreviKilitle(db, aksiyonId);
  const a = await aksiyonKilitli(db, id, aksiyonId);
  if (!yazarMi(k) && !kendiAksiyonuMu(k.id, a.sorumluKisiId, g.durum)) throw yetkiYok();
  const ret = (yazarMi(k) ? null : sorumluBitirmeReddi(k.id, { toplantiDurumu: t.durum, aksiyonDurumu: a.durum, gorev })) ?? aksiyonDurumuReddi(g.durum, gorev);
  if (ret !== null) throw cakisma(ret);
  await surumluGuncelle({
    guncelle: () => s.aksiyonDurumYaz(db, aksiyonId, g.durum, g.surum),
    varMi: async () => (await s.aksiyonKilitle(db, id, aksiyonId)) !== null, bulunamadiIletisi: AKSIYON_YOK,
  });
  if (g.durum !== 'acik') {
    await toplantiGoreviKapat(db, k.id, aksiyonId, g.durum);
    await aksiyonBildirimleriniKapat(db, aksiyonId);
  } else await toplantiGoreviAc(db, k.id, aksiyonId);
  return ayrintiKur(db, k, t);
}

async function aksiyonBildirimleriniKapat(db: Db, aksiyonId: number): Promise<void> {
  for (const tur of ['toplantilar.aksiyon', 'toplantilar.aksiyon-yaklasti', 'toplantilar.aksiyon-gecikti'] as const) {
    await bildirimKapat(db, { tur, kaynakKimlik: String(aksiyonId) });
  }
}

// TOP-28: aksiyon görevini izler (projeler olayı; sunucu/kablolama/projeler.ts).
export async function aksiyonuGoreveEsitle(db: Db, o: { aksiyonId: number; bitti: boolean }): Promise<void> {
  if ((await s.aksiyonuGoreveEsitle(db, o.aksiyonId, o.bitti)) !== null && o.bitti) await aksiyonBildirimleriniKapat(db, o.aksiyonId);
}

// Görevi 4973'ten önce bitmiş, kendisi açık kalmış aksiyonlar saatlik işte kapanır.
export async function bitenGorevlerinAksiyonlariniKapat(db: Db): Promise<number> {
  const biten = [...await toplantiAksiyonGorevleri(db, await s.acikAksiyonIdleri(db))].filter(([, g]) => g.durum === 'bitti').map(([id]) => id);
  let sayi = 0;
  for (const aksiyonId of biten) {
    // Liste okunduktan sonra görev yeniden açılmış olabilir: durum görev kilidi altında yeniden okunur.
    if ((await toplantiGoreviKilitle(db, aksiyonId))?.durum !== 'bitti') continue;
    await aksiyonuGoreveEsitle(db, { aksiyonId, bitti: true });
    sayi += 1;
  }
  return sayi;
}

// Hatırlatma işi (isler.ts): yarın son tarihli ve gecikmiş açık aksiyonun sorumlusuna birer kez bildirim (3842 a).
export async function aksiyonHatirlatmalari(db: Db, simdi: Date = new Date()): Promise<number> {
  const satirlar = await s.hatirlatilacakAksiyonlar(db, tesisGunu(simdi));
  for (const a of satirlar) {
    await bildirimGonder(db, {
      tur: a.tur === 'gecikti' ? 'toplantilar.aksiyon-gecikti' : 'toplantilar.aksiyon-yaklasti', kayitNo: null, baslik: hatirlatmaBasligi(a.metin, a.sonTarih),
      yol: `/profil/toplantilarim/${String(a.toplantiId)}`, kaynakKimlik: String(a.id), kisiler: [a.sorumluKisiId],
    });
    await s.hatirlatmaIsaretle(db, a.id, a.tur);
  }
  return satirlar.length;
}

// TOP-5, TOP-11: görev projenin görevidir; sorumlusu ve son tarihi aksiyondan gelir.
export async function aksiyonuGorevYap(db: Db, k: Kullanici, id: number, aksiyonId: number, g: { surum: number }): Promise<Toplanti> {
  if (!gorevAcarMi(k)) throw yetkiYok();
  const t = await yazilabilir(db, k, id);
  const a = await aksiyonKilitli(db, id, aksiyonId);
  const gorevVar = (await toplantiAksiyonGorevleri(db, [aksiyonId])).has(aksiyonId);
  const ret = goreveCevirmeReddi({ aksiyonDurumu: a.durum, gorevVar });
  if (ret !== null) throw cakisma(ret);
  await surumluGuncelle({
    guncelle: () => s.aksiyonSurumArtir(db, aksiyonId, g.surum),
    varMi: async () => (await s.aksiyonKilitle(db, id, aksiyonId)) !== null, bulunamadiIletisi: AKSIYON_YOK,
  });
  const bugun = tesisGunu(Date.parse(await s.simdi(db)));
  await toplantiAksiyonundanGorevAc(db, k.id, {
    projeId: t.projeId, aksiyonId, ad: a.metin, sorumluKisiId: a.sorumluKisiId, ...gorevTarihleri(bugun, a.sonTarih),
  });
  return ayrintiKur(db, k, t);
}

// Konu seçici: yalnız açık kayıtlar (aktif proje, açık emir, aktif firma); en çok 20 sonuç.
const KONU_SINIRI = 20;
const iceriyor = (metin: string | null, q: string): boolean => q === '' || (metin ?? '').toLocaleLowerCase('tr').includes(q);
// 4142-1: sipariş ve malzeme, sahibi modülün genel arama kaynağıyla aranır; kaynağın okuma işlemi olmayana boş liste (RFQ gibi).
// Genel arama en az iki harf ister; daha kısa aramada liste boştur.
async function kaynaktanAra(db: Db, k: Kullanici, kaynak: KayitAramaKaynagi<Db> | undefined, q: string) {
  if (kaynak === undefined || !kaynak.yetki.some((i) => k.islemler.includes(i)) || q.length < KAYIT_ARAMA_EN_KISA) return [];
  const bulunan = await kaynak.ara(db, {
    q, sade: aramaSade(q), icindeDeseni: icindeDeseni(q), basDeseni: basDeseni(q), sinir: KONU_SINIRI + 1, kullanici: { id: k.id, islemler: k.islemler },
  });
  return bulunan.map((b) => ({ id: Number(b.anahtar), kod: b.baslik, ad: b.aciklama === null || b.aciklama === '' ? b.baslik : b.aciklama, aktif: true, ust: null }));
}

export async function konuAra(db: Db, k: Kullanici, tur: IlgiliKayitTuru, q: string, id?: number): Promise<{
  sonuclar: { id: number; kod: string; ad: string; aktif: boolean; ust: null }[]; dahaVar: boolean;
}> {
  const aranan = q.toLocaleLowerCase('tr');
  let hepsi: { id: number; kod: string; ad: string; aktif: boolean; ust: null }[];
  if (tur === 'proje') {
    hepsi = (await projeSecenekleri(db)).filter((p) => iceriyor(p.kod, aranan) || iceriyor(p.ad, aranan))
      .map((p) => ({ id: p.id, kod: p.kod, ad: p.ad, aktif: true, ust: null }));
  } else if (tur === 'uretim-emri') {
    hepsi = (await acikEmirler(db)).filter((e) => iceriyor(e.emirNo, aranan))
      .map((e) => ({ id: e.id, kod: e.emirNo, ad: e.emirNo, aktif: true, ust: null }));
  } else if (tur === 'rfq') {
    // RFQ okuyamayana boş liste (rfqAra); iptal RFQ seçilmez. Kimlikle (3904-3, /toplantilar/yeni?rfq=) tek RFQ okunur.
    const bulunan = id === undefined ? await rfqAra(db, k, { metin: q, sinir: KONU_SINIRI + 1 }) : [await rfqKonuOzeti(db, k, id)].filter((r) => r !== null);
    hepsi = bulunan.filter((r) => r.durum !== 'iptal')
      .map((r) => ({ id: r.id, kod: r.no, ad: r.firmaAd === null ? r.konu : `${r.konu} · ${r.firmaAd}`, aktif: true, ust: null }));
  } else if (tur === 'siparis') {
    hepsi = await kaynaktanAra(db, k, siparisKaynaklari.find((x) => x.tur === 'siparis'), q);
  } else if (tur === 'malzeme') {
    hepsi = await kaynaktanAra(db, k, malzemeKaynaklari.find((x) => x.tur === 'malzeme'), q);
  } else {
    hepsi = (await firmaAra(db, { metin: q, sinir: KONU_SINIRI + 1 })).map((f) => ({ id: f.id, kod: f.kod ?? '', ad: f.ad, aktif: true, ust: null }));
  }
  return { sonuclar: hepsi.slice(0, KONU_SINIRI), dahaVar: hepsi.length > KONU_SINIRI };
}

// TOP-30: düzenleyen de sayılır; yeni toplantıda o, kaydeden kişidir. Başkasının toplantısından yalnız ad ve saat döner.
export async function toplantiCakismalari(
  db: Db, k: Kullanici, g: { baslangic: string; bitis: string; yer: string; kisi: readonly number[]; toplanti?: number | undefined },
): Promise<CakismaCevabi> {
  const duzenleyen = g.toplanti === undefined ? k.id : (await s.toplantiGetir(db, g.toplanti))?.duzenleyenKisiId ?? k.id;
  const satirlar = await s.cakismalar(db, { ...g, kisiler: [...new Set([duzenleyen, ...g.kisi])], haric: g.toplanti ?? null });
  const adlar = await kisiAdlari(db, satirlar.flatMap((x) => (x.kisiId === null ? [] : [x.kisiId])));
  return {
    cakismalar: satirlar.map((x) => (x.kisiId === null
      ? { tur: 'yer' as const, ad: x.yer ?? '', baslangic: x.baslangic, bitis: x.bitis }
      : { tur: 'kisi' as const, ad: adlar.get(x.kisiId) ?? '', baslangic: x.baslangic, bitis: x.bitis })),
  };
}

// Takvim kaynağı: tarih toplantının günü, no saat aralığı, ilgili yer. Geçmiş günde "Yapıldı" işaretlenmemiş toplantı gecikmiş görünür.
export async function takvimKayitlari(db: Db, baslangic: string, bitis: string, k: Kullanici): Promise<TakvimKaydi[]> {
  const satirlar = await s.aralikToplantilari(db, baslangic, bitis, butunuGorurMu(k) ? null : k.id);
  return satirlar.map((t) => ({
    kaynak: 'toplanti', kimlik: String(t.id), tarih: tesisGunu(Date.parse(t.baslangic)), no: zamanAraligi(t.baslangic, t.bitis).slice(11),
    baslik: t.baslik, ilgili: t.yer, durum: TOPLANTI_DURUM_ADLARI[t.durum], bitti: t.durum !== 'planlandi',
  }));
}
