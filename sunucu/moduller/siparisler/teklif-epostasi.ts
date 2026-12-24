import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { BELGE_EK_TOPLAM_EN_COK, belgeSablonuDoldur, type BelgeDegerleri } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { TeklifEpostasiGecmisiCevabi, TeklifEpostasiGovdesi, TeklifEpostasiHazirligiCevabi, TeklifEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { belgeEpostasiHazirligi, belgeEpostasiKuyrugaAl, belgeGonderimGecmisi, belgeSablonuIcerigi, belgeTaslagiKur, kisiIsEpostalari } from '../bildirim/disari.ts';
import { dosyaTutamagi } from '../dosya/disari.ts';
import { firmaOzeti } from '../musteri-tedarikci/disari.ts';
import { gecerliliksizMetin, teklifEpostasiCc } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import { kurumBilgisi } from './teklif-formu.ts';
import { ESKI_SURUM_TERMINI_BILINMIYOR, SURUM_ONAYSIZ_GITMEZ } from './teklif-onay-kurallari.ts';
import { onayBekler } from './teklif-servis.ts';

// 4516 a: satış teklifini müşteriye e-postayla gönderme. Kime müşteri kartındaki adresle dolu gelir, pencerede değiştirilebilir; şablon
// Sistem Ayarları > Belge e-postası > Satış teklifi'ndedir. Teklif PDF'i istemcinin ekrandaki formla çizip yüklediği dosyadır; yüklenen
// dosya geçici bir kayda bağlanır (bağlayan içeriği kendisi göndermiş olmalı), okunur ve bağ kaldırılır.

const yuklenenler = dosyaTutamagi('siparisler');
const YUKLENEN_TURLERI = ['pdf', 'png', 'jpeg', 'docx', 'xlsx', 'pptx'] as const;
const TUR = 'satis-teklifi' as const;
const TEKLIF_YOK = 'Teklif bulunamadı.';
// Gönderim geçmişi teklif başınadır (bütün sürümler); satırda sürüm ayrıca yazılır.
const belgeKaydi = (teklifId: number): string => `teklif:${String(teklifId)}`;

// Ortam ayarı eksikliği satış kullanıcısına ayar adıyla değil, kime söyleyeceğiyle yazılır (ad Sistem Ayarları ve satın almada durur).
const satisNedeni = (neden: string | null): string =>
  neden === null ? 'Belge e-postası kapalı.' : neden.includes('TMIV2_') ? 'E-posta gönderimi sunucuda kurulmamış; sistem yöneticisine bildirin.' : neden;

const gunMetni = (iso: string | null): string | null => (iso === null ? null : `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`);

// Gönderilecek sürümün onay engeli. İskonto, indirim ve tutar onayı her sürümde ayrı durur. Termin onayı yalnız son sürümde izlenir: termini onaya
// düşmüş teklifte, son ve kabul edilen dışındaki sürümün termini onaylandı mı bilinmez.
async function onayEngeli(db: Db, teklif: sorgular.TeklifBaslikSatiri, surum: sorgular.TeklifSurumSatiri): Promise<string | null> {
  const son = surum.surum_no === teklif.son_surum_no;
  if (onayBekler(surum) || (son && teklif.durum === 'onay-bekliyor')) return SURUM_ONAYSIZ_GITMEZ;
  if (son || surum.surum_no === teklif.kabul_surumu) return null;
  return (await sorgular.terminOnayaDustuMu(db, teklif.id)) ? ESKI_SURUM_TERMINI_BILINMIYOR : null;
}

async function teklifVeSurum(db: Db, teklifId: number, surumNo: number) {
  const teklif = await sorgular.teklifGetir(db, teklifId);
  if (teklif === null) throw bulunamadi(TEKLIF_YOK);
  const surum = (await sorgular.teklifSurumleri(db, teklifId)).find((v) => v.surum_no === surumNo);
  if (surum === undefined) throw bulunamadi('Teklif sürümü bulunamadı.');
  return { teklif, surum, engel: await onayEngeli(db, teklif, surum) };
}

async function oku(akis: AsyncIterable<Buffer>): Promise<Buffer> {
  const parcalar: Buffer[] = [];
  for await (const p of akis) parcalar.push(p);
  return Buffer.concat(parcalar);
}

export async function teklifEpostasiHazirlik(db: Db, k: Kullanici, teklifId: number, surumNo: number): Promise<TeklifEpostasiHazirligiCevabi> {
  const { teklif, surum, engel: onayRet } = await teklifVeSurum(db, teklifId, surumNo);
  const h = await belgeEpostasiHazirligi(db, k.id);
  const firma = await firmaOzeti(db, teklif.firma_id);
  const sablon = await belgeSablonuIcerigi(db, TUR);
  const d: BelgeDegerleri = {
    '{teklif no}': `${teklif.no} · Sürüm ${String(surum.surum_no)}`, '{müşteri}': firma?.ad ?? null, '{geçerlilik}': gunMetni(surum.gecerlilik),
    '{gönderen}': k.ad, '{kurum}': (await kurumBilgisi(db)).unvan,
  };
  const engel = !islemVarMi(k, 'siparisler.yaz') ? 'Teklifi yalnız satışta yazan kişi gönderir.' : onayRet !== null ? onayRet
    : !h.ozellik.acik ? satisNedeni(h.ozellik.neden) : !h.hesapVar ? 'Önce Profilim > E-posta hesabı\'nda parolanızı girin.' : null;
  return {
    acik: h.ozellik.acik, engel, hesapVar: h.hesapVar, alanAdlari: h.alanAdlari, firma: firma?.ad ?? '', kime: firma?.ePosta?.trim() || null,
    // Konu tek satırdır; yer tutucudan gelen değer satır sonu taşırsa boşluğa döner.
    konu: belgeSablonuDoldur(sablon.konu, d).replace(/[\r\n]+/g, ' ').trim(), metin: belgeSablonuDoldur(surum.gecerlilik === null ? gecerliliksizMetin(sablon.metin) : sablon.metin, d),
    cc: teklifEpostasiCc((await kisiIsEpostalari(db, [k.id])).get(k.id), sablon.cc, h.alanAdlari),
    sablonEkleri: sablon.ekler.map((e) => ({ ozet: e.ozet, ad: e.ad, boyut: e.icerik.length })),
  };
}

type Ek = { ad: string; icerik: Buffer; kaynak: 'belge' | 'sablon' | 'yuklenen' };

// Taslak ve gönderim aynı ekleri aynı kuralla toplar.
async function iletiTopla(db: Db, k: Kullanici, teklifId: number, g: TeklifEpostasiGovdesi) {
  const { teklif, engel } = await teklifVeSurum(db, teklifId, g.surumNo);
  if (teklif.arsiv_an !== null) throw cakisma('Teklif arşivde; e-postası gönderilmez.');
  if (engel !== null) throw gecersiz(engel);
  const firma = await firmaOzeti(db, teklif.firma_id);
  const sablon = await belgeSablonuIcerigi(db, TUR);
  const ekler: Ek[] = [];
  const kayit = `teklif-eposta:${randomUUID()}`;
  const bagla = async (y: { ozet: string; ad: string }, kaynak: 'belge' | 'yuklenen', turler: readonly ('pdf' | (typeof YUKLENEN_TURLERI)[number])[]) => {
    await yuklenenler.dosyaBagla(db, k, { ozet: y.ozet, kayit, ad: y.ad, belgeTuru: null }, { turler, azamiBayt: BELGE_EK_TOPLAM_EN_COK });
    const akis = await yuklenenler.dosyaAkisi(db, kayit, y.ozet);
    if (akis === null) throw dogrulama('Yüklenen dosya okunamadı.', kaynak === 'belge' ? 'belge' : 'yuklenenler');
    ekler.push({ ad: y.ad, icerik: await oku(akis.akis(db)), kaynak });
  };
  try {
    await bagla(g.belge, 'belge', ['pdf']);
    for (const o of new Set(g.sablonEkleri)) {
      const e = sablon.ekler.find((x) => x.ozet === o);
      if (!e) throw dogrulama('Şablon eki bulunamadı; pencereyi yenileyin.', 'sablonEkleri');
      ekler.push({ ad: e.ad, icerik: e.icerik, kaynak: 'sablon' });
    }
    for (const y of g.yuklenenler) await bagla(y, 'yuklenen', YUKLENEN_TURLERI);
  } finally {
    await yuklenenler.bagKaldir(db, kayit, null);
  }
  return { teklif, firma, ekler, pdfOzeti: g.belge.ozet };
}

// "E-posta programında aç": PDF ve seçili ekler taslak dosyasıyla (.eml) gelir. Kuyruğa girmez, kayıt değişmez.
export async function teklifEpostasiTaslagi(db: Db, k: Kullanici, teklifId: number, g: TeklifEpostasiGovdesi): Promise<TeklifEpostasiTaslagiCevabi> {
  const { teklif, firma, ekler } = await iletiTopla(db, k, teklifId, g);
  const eml = await belgeTaslagiKur(db, { kisiId: k.id, firmaAdi: firma?.ad ?? '', kime: g.kime, cc: g.cc, konu: g.konu, metin: g.metin, ekler }, new Date());
  return { ad: `${teklif.no}-S${String(g.surumNo)}.eml`, veri: Buffer.from(eml).toString('base64') };
}

// Sistemden gönderim (4516 a, D2): kişinin kendi hesabıyla belge e-postası kuyruğuna girer; Kime pencerede yazılan tek adrestir
// (ADR 0015 ek 4). Ekler gönderim satırına kopyalanır; geçici bağ kalkar.
export async function teklifEpostasiGonder(db: Db, k: Kullanici, teklifId: number, g: TeklifEpostasiGovdesi): Promise<TeklifEpostasiGecmisiCevabi> {
  if (!islemVarMi(k, 'siparisler.fiyat-oku')) throw yetkiYok();
  const { teklif, firma, ekler, pdfOzeti } = await iletiTopla(db, k, teklifId, g);
  await belgeEpostasiKuyrugaAl(db, {
    kisiId: k.id, belgeTuru: TUR, belgeKaydi: belgeKaydi(teklifId), belgeNo: `${teklif.no} · Sürüm ${String(g.surumNo)}`, belgeSurumu: g.surumNo, pdfOzeti,
    firmaId: teklif.firma_id, firmaAdi: firma?.ad ?? '', kime: g.kime, cc: g.cc, konu: g.konu, metin: g.metin, ekler,
  });
  return teklifEpostasiGecmisi(db, teklifId);
}

export async function teklifEpostasiGecmisi(db: Db, teklifId: number): Promise<TeklifEpostasiGecmisiCevabi> {
  if ((await sorgular.teklifGetir(db, teklifId)) === null) throw bulunamadi(TEKLIF_YOK);
  return { gonderimler: await belgeGonderimGecmisi(db, TUR, belgeKaydi(teklifId)) };
}
