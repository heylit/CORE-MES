import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama, UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { BELGE_EK_TOPLAM_EN_COK, belgeSablonuDoldur, type BelgeDegerleri } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiGonderGovdesi, BelgeEpostasiHazirligiCevabi, BelgeEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { belgeEpostasiHazirligi, belgeEpostasiKuyrugaAl, belgeGonderimGecmisi, belgeSablonuIcerigi, belgeTaslagiKur, kisiIsEpostalari } from '../bildirim/disari.ts';
import { dosyaTutamagi } from '../dosya/disari.ts';
import { firmaOzetleri } from '../musteri-tedarikci/disari.ts';
import { BELGE_ILETILERI, firmaninSiparisi, logodaKalanSatir, satinAlmaBelgesi, siparisSartnamesi, type SatinAlmaBelgesi, type SatinAlmaBelgeTuru } from './belge-pdf.ts';
import { hazirCc } from './kurallar.ts';
import { teklifIstegiGonderildi } from './sorgular.ts';
import { talepCizimiDosyasi, talepCizimleri, talepOku } from './servis.ts';
import { teklifIstekFormu } from './teklif-istek-formu.ts';

// 4425 E6: satın almacı belgeyi (Teklif Talep Formu, Sipariş Emri) sistemden, kendi hesabıyla tedarikçiye gönderir. Kime pencerede
// yazılan tek adrestir, verilmezse firma kartındaki adres (4452); belge PDF'i kayıttan üretilir (E5), şablonun konu, metin, CC ve sabit ekleri gelir; talebin
// çizimleri yalnız o talepten ve çizim okuma kuralıyla (Risk k2), yüklenen dosya yalnız yükleyenin kendi içeriği. Gönderim kuyruğa
// girer; iş kişinin hesabıyla yollar (bildirim modülü, E3).

const belgeKaydi = (talepId: string, firmaId: number) => `${talepId}:${String(firmaId)}`;
const yuklenenler = dosyaTutamagi('satin-alma');
const YUKLENEN_TURLERI = ['pdf', 'png', 'jpeg', 'docx', 'xlsx', 'pptx'] as const;
const YUKLENEN_EN_BUYUK = BELGE_EK_TOPLAM_EN_COK;

// Risk E5b notu: belge üretimi iptali denetlemez; iptal edilmiş talebin ya da iptali Logo'ya istenmiş siparişin belgesi gönderilmez.
const IPTAL_ILETILERI = {
  talep: 'Talep iptal edilmiş; belgesi gönderilemez.',
  siparis: 'Bu siparişin iptali istenmiş; Sipariş Emri gönderilemez.',
} as const;
// 4763: eksik belge tedarikçiye gitmez; kişi önce eksiği giderir (satır siparişe kendiliğinden girer).
export const eksikBelgeEngeli = (n: number): string => `Bu siparişin ${String(n)} satırı Logo'da eksik kaldı; eksiği giderilmeden Sipariş Emri gönderilemez.`;
async function gonderimEngeli(db: Db, tur: SatinAlmaBelgeTuru, talepId: string, firmaId: number): Promise<string | null> {
  const t = await talepOku(db, talepId);
  if (t === null) return null;
  if (t.durum === 'iptal') return IPTAL_ILETILERI.talep;
  if (tur !== 'siparis-emri') return null;
  const siparis = firmaninSiparisi(t, firmaId);
  if (siparis?.logo?.iptalDurumu) return IPTAL_ILETILERI.siparis;
  const kalan = siparis?.id === undefined ? 0 : await logodaKalanSatir(db, siparis.id);
  return kalan > 0 ? eksikBelgeEngeli(kalan) : null;
}

// 4581: Formlar'da şartname metni yazılmışsa üretilen şartname (basılan odur), yoksa yüklü PDF.
async function sartnameOzeti(db: Db): Promise<{ ad: string; sayfa: number; boyut: number } | null> {
  const c = await siparisSartnamesi(db);
  const d = c.form ?? c.dosya;
  return d ? { ad: d.ad, sayfa: d.sayfa, boyut: d.boyut } : null;
}

async function oku(akis: AsyncIterable<Buffer>): Promise<Buffer> {
  const parcalar: Buffer[] = [];
  for await (const p of akis) parcalar.push(p);
  return Buffer.concat(parcalar);
}

function degerler(b: SatinAlmaBelgesi, k: Kullanici, kurum: string): BelgeDegerleri {
  return {
    '{RFQ no}': b.degerler.rfqNo, '{sipariş no}': b.degerler.siparisNo, '{tedarikçi}': b.degerler.tedarikci,
    '{son gün}': b.degerler.sonGun ? `${b.degerler.sonGun.slice(8, 10)}.${b.degerler.sonGun.slice(5, 7)}.${b.degerler.sonGun.slice(0, 4)}` : null,
    '{gönderen}': k.ad, '{kurum}': kurum,
  };
}

export async function belgeEpostasiHazirlik(db: Db, k: Kullanici, tur: SatinAlmaBelgeTuru, talepId: string, firmaId: number): Promise<BelgeEpostasiHazirligiCevabi> {
  const h = await belgeEpostasiHazirligi(db, k.id);
  const firma = (await firmaOzetleri(db, [firmaId])).get(firmaId) ?? null;
  const kime = firma?.ePosta?.trim() || null;
  let belge: SatinAlmaBelgesi | null = null;
  let belgeEngeli: string | null = null;
  try {
    // Belge boyutu şartnamesizdir; şartname ayrı satırda seçilir (Sipariş Emri).
    belge = await satinAlmaBelgesi(db, k, { tur, talepId, firmaId, surum: null, sartname: false });
  } catch (h2) {
    // Sipariş verilmemiş firma, istenmemiş teklif: pencere nedeni gösterir. Başka hata (yetki, talep yok) olduğu gibi gider.
    if (!(h2 instanceof UygulamaHatasi) || (h2.kod !== 'CAKISMA' && h2.kod !== 'BULUNAMADI') || (h2.kod === 'BULUNAMADI' && h2.message === BELGE_ILETILERI.talepYok)) throw h2;
    belgeEngeli = h2.message;
  }
  const gonderilemez = await gonderimEngeli(db, tur, talepId, firmaId);
  const sablon = await belgeSablonuIcerigi(db, tur);
  const kurum = (await teklifIstekFormu(db)).kurum.unvan;
  const d = belge ? degerler(belge, k, kurum) : {};
  const cizimler = (await talepCizimleri(db, k, talepId)).cizimler;
  const engel = !h.ozellik.acik ? h.ozellik.neden ?? 'Belge e-postası kapalı.'
    : !h.hesapVar ? 'Önce Profilim > E-posta hesabı\'nda parolanızı girin.'
      : gonderilemez ?? belgeEngeli;
  return {
    acik: h.ozellik.acik, engel, hesapVar: h.hesapVar, alanAdlari: h.alanAdlari, firma: firma?.ad ?? '', kime,
    // Konu tek satırdır (E3 kuralı); yer tutucudan gelen değer (firma adı, kişi adı) satır sonu taşırsa boşluğa döner.
    konu: belgeSablonuDoldur(sablon.konu, d).replace(/[\r\n]+/g, ' ').trim(), metin: belgeSablonuDoldur(sablon.metin, d),
    cc: hazirCc((await kisiIsEpostalari(db, [k.id])).get(k.id), sablon.cc, h.alanAdlari),
    belge: belge ? { ad: belge.dosyaAdi, no: belge.no, boyut: belge.pdf.length } : null,
    sartname: tur === 'siparis-emri' ? await sartnameOzeti(db) : null,
    surum: belge?.surum ?? 0,
    sablonEkleri: sablon.ekler.map((e) => ({ ozet: e.ozet, ad: e.ad, boyut: e.icerik.length })),
    talepDosyalari: cizimler.map((c) => ({ ozet: c.ozet, ad: c.ad, boyut: c.boyut })),
  };
}

type Ek = { ad: string; icerik: Buffer; kaynak: 'belge' | 'sablon' | 'talep' | 'yuklenen' };

// Gönderim ve taslak aynı belgeyi, aynı Kime'yi ve aynı ekleri aynı kuralla toplar.
async function iletiTopla(db: Db, k: Kullanici, tur: SatinAlmaBelgeTuru, talepId: string, g: BelgeEpostasiGonderGovdesi) {
  const belge = await satinAlmaBelgesi(db, k, { tur, talepId, firmaId: g.firmaId, surum: g.surum, sartname: g.sartname !== false });
  const gonderilemez = await gonderimEngeli(db, tur, talepId, g.firmaId);
  if (gonderilemez !== null) throw cakisma(gonderilemez);
  const firma = (await firmaOzetleri(db, [g.firmaId])).get(g.firmaId) ?? null;
  const kime = g.kime?.trim() || firma?.ePosta?.trim() || null;
  if (kime === null) throw dogrulama('Kime adresini yazın.', 'kime');
  const sablon = await belgeSablonuIcerigi(db, tur);
  const ekler: Ek[] = [{ ad: belge.dosyaAdi, icerik: belge.pdf, kaynak: 'belge' }];
  for (const o of new Set(g.sablonEkleri)) {
    const e = sablon.ekler.find((x) => x.ozet === o);
    if (!e) throw dogrulama('Şablon eki bulunamadı; pencereyi yenileyin.', 'sablonEkleri');
    ekler.push({ ad: e.ad, icerik: e.icerik, kaynak: 'sablon' });
  }
  if (g.talepDosyalari.length > 0) {
    const cizimler = (await talepCizimleri(db, k, talepId)).cizimler;
    for (const o of new Set(g.talepDosyalari)) {
      const c = cizimler.find((x) => x.ozet === o);
      if (!c) throw dogrulama('Talep dosyası bu talepte yok.', 'talepDosyalari');
      const akis = await talepCizimiDosyasi(db, k, talepId, o);
      ekler.push({ ad: c.ad, icerik: await oku(akis.akis(db)), kaynak: 'talep' });
    }
  }
  if (g.yuklenenler.length > 0) {
    // Yüklenen dosya geçici bir kayda bağlanır (bağlayan içeriği kendisi göndermiş olmalı), okunur ve bağ kaldırılır; içerik gönderim
    // satırına kopyalanmıştır, son sonuçtan sonra silinir (E3).
    const kayit = `belge-eposta:${randomUUID()}`;
    for (const y of g.yuklenenler) {
      await yuklenenler.dosyaBagla(db, k, { ozet: y.ozet, kayit, ad: y.ad, belgeTuru: null }, { turler: YUKLENEN_TURLERI, azamiBayt: YUKLENEN_EN_BUYUK });
      const akis = await yuklenenler.dosyaAkisi(db, kayit, y.ozet);
      if (akis === null) throw dogrulama('Yüklenen dosya okunamadı.', 'yuklenenler');
      ekler.push({ ad: y.ad, icerik: await oku(akis.akis(db)), kaynak: 'yuklenen' });
    }
    await yuklenenler.bagKaldir(db, kayit, null);
  }
  return { belge, firma, kime, ekler };
}

export async function belgeEpostasiGonder(db: Db, k: Kullanici, tur: SatinAlmaBelgeTuru, talepId: string, g: BelgeEpostasiGonderGovdesi): Promise<BelgeEpostasiGecmisiCevabi> {
  const { belge, firma, kime, ekler } = await iletiTopla(db, k, tur, talepId, g);
  await belgeEpostasiKuyrugaAl(db, {
    kisiId: k.id, belgeTuru: tur, belgeKaydi: belgeKaydi(talepId, g.firmaId), belgeNo: belge.no, belgeSurumu: belge.surum, pdfOzeti: belge.sha256,
    firmaId: g.firmaId, firmaAdi: firma?.ad ?? '', kime, cc: g.cc, konu: g.konu, metin: g.metin, ekler,
  });
  if (tur === 'teklif-talebi') await teklifIstegiGonderildi(db, talepId, g.firmaId, tesisGunu(Date.now()));
  return belgeEpostasiGecmisi(db, tur, talepId, g.firmaId);
}

// "E-posta programında aç": mailto ek taşıyamadığı için PDF ve seçili ekler taslak dosyasıyla (.eml) gelir. Kuyruğa girmez, teklif
// "soruldu" işaretlenmez (kişinin gönderip göndermediği bilinmez).
export async function belgeEpostasiTaslagi(db: Db, k: Kullanici, tur: SatinAlmaBelgeTuru, talepId: string, g: BelgeEpostasiGonderGovdesi): Promise<BelgeEpostasiTaslagiCevabi> {
  const { belge, firma, kime, ekler } = await iletiTopla(db, k, tur, talepId, g);
  const eml = await belgeTaslagiKur(db, { kisiId: k.id, firmaAdi: firma?.ad ?? '', kime, cc: g.cc, konu: g.konu, metin: g.metin, ekler }, new Date());
  return { ad: `${belge.dosyaAdi.replace(/\.pdf$/i, '')}.eml`, veri: Buffer.from(eml).toString('base64') };
}

export async function belgeEpostasiGecmisi(db: Db, tur: SatinAlmaBelgeTuru, talepId: string, firmaId: number): Promise<BelgeEpostasiGecmisiCevabi> {
  return { gonderimler: await belgeGonderimGecmisi(db, tur, belgeKaydi(talepId, firmaId)) };
}
