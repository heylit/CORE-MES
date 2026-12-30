import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf, type FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
import {
  belgeMasrafi, belgeTarihi, kalemMalzemeSatirlari, sartnameKagidi, satinAlmaBelgeDosyaAdi, siparisEmriKagidi, teklifTalebiKagidi, type SiparisEmriAyari, type SiparisEmriGirdisi, type TeklifTalebiAyari, type TeklifTalebiGirdisi,
} from '#paylasilan/satin-alma-belgeleri.ts';
import type { SATIN_ALMA_BELGE_TURLERI, SatinAlmaBelgesiKagidiCevabi, TeklifFormuKaydetYazimi, TeklifFormuMetinleri, TeklifFormuTaslagi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import type { KalemBagiCikisi, SartnameEkiCevabi, Talep, TeklifIstekFormuCevabi, TeklifIstekFormuIcerigi } from '#paylasilan/sozlesme/satin-alma.ts';
import { kalemKosulSatirlari, odemeMetni, teklifVadeleri } from '#paylasilan/teklif-kosulu.ts';
import { pdfArkasinaEkle, pdfSayfaSayisi } from '#paylasilan/pdf/pdf-ekle.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { kurumLogosuOku } from '../ayarlar/disari.ts';
import { firmaOzetleri } from '../musteri-tedarikci/disari.ts';
import { kisiIsEpostalari } from '../bildirim/disari.ts';
import { etkinBirimFiyat } from './hesap-kurallar.ts';
import { fiyatGorurMu, ILETILER } from './kurallar.ts';
import { sartnameEki, sartnameOzeti, sartnameyleBirlestir } from './sartname-eki.ts';
import { siparisBelgesiVarMi } from './onayli-teklif-kurallar.ts';
import { talepOku } from './servis.ts';
import { iptalOncesiDurum, talepFormuOku, talepFormuYaz, talepKilitle, teklifIstegiSonTarihiYaz } from './sorgular.ts';
import { formKalemiKilitliMi } from './kurallar.ts';
import { teklifIstekFormu } from './teklif-istek-formu.ts';

// 4425 E5 (Risk k1): e-postaya eklenen satın alma belgesi sunucuda üretilir. İstemci yalnız tür, talep, firma ve sürümü verir; sunucu
// sürümü denetler, fiyat kuralını (Sipariş Emri yalnız fiyat görene) ve "yalnız o tedarikçinin siparişi"ni kendisi uygular. Alanlar
// ve hesap basılan formla aynıdır (`paylasilan/satin-alma-belgeleri.ts`).

export type SatinAlmaBelgeTuru = (typeof SATIN_ALMA_BELGE_TURLERI)[number];
// sartname: Sipariş Emri'nin arkasına Formlar'daki şartname eklensin mi (sipariş başına seçim); verilmezse eklenir.
// firmaId null: firmasız genel Teklif Talep Formu (4532; kayıtlı olmayan tedarikçiye elden verilir). Sipariş Emri her zaman firmalıdır.
export interface SatinAlmaBelgesiIstegi { tur: SatinAlmaBelgeTuru; talepId: string; firmaId: number | null; surum: number | null; sartname?: boolean; taslak?: TeklifFormuTaslagi }
export interface SatinAlmaBelgesi {
  tur: SatinAlmaBelgeTuru;
  talepId: string;
  firmaId: number | null;
  surum: number;
  // Belgenin numarası: Sipariş Emri'nde TMI sipariş no, teklif formunda RFQ no (yoksa talep no).
  no: string;
  dosyaAdi: string;
  pdf: Buffer;
  sha256: string;
  // 4517: belgenin görünen içeriğinin anahtarı (kâğıt modeli ve eklenen şartname). PDF baytları her üretimde değişir (yazı tipi alt
  // kümesinin rastgele adı, oluşturma zamanı); aynı belgenin yeniden üretildiği bununla anlaşılır.
  icerikAnahtari: string;
  // Şablon yer tutucuları için (4425 E4): RFQ no, sipariş no, tedarikçi, son gün; boş olan null.
  degerler: { rfqNo: string | null; siparisNo: string | null; tedarikci: string; sonGun: string | null };
}

// 4763: siparişin Logo'da kalmış (siparişe girmemiş) satır sayısı; Logo tarafı kablolamayla verir (bu modül logoyu ithal etmez).
export type LogodaKalanSatirOkuyucu = (db: Db, siparisId: number) => Promise<number>;
let logodaKalanSatirOkuyucu: LogodaKalanSatirOkuyucu | null = null;
export function logodaKalanSatirOkuyucuKaydet(o: LogodaKalanSatirOkuyucu | null): void { logodaKalanSatirOkuyucu = o; }
export async function logodaKalanSatir(db: Db, siparisId: number): Promise<number> {
  if (logodaKalanSatirOkuyucu === null) throw new Error('Siparişin Logo\'da kalan satırları için kaynak kayıtlı değil (kablolama).');
  return logodaKalanSatirOkuyucu(db, siparisId);
}

export const BELGE_ILETILERI = {
  talepYok: 'Talep bulunamadı.',
  istekYok: 'Bu tedarikçiden teklif istenmemiş.',
  istekKalemsiz: 'Bu tedarikçiden istenen kalem kalmadı; teklif isteğinde kalem seçin.',
  siparisYok: 'Bu tedarikçiye verilmiş sipariş yok; Sipariş Emri sipariş verilince gönderilir.',
  fiyatYok: 'Sipariş Emri fiyat taşır; fiyatı görme yetkiniz yok.',
  firmaYok: 'Sipariş Emri için tedarikçi seçin.',
  genelKalemsiz: 'Talepte kalem yok; genel teklif formu kalemsiz basılmaz.',
  formKilitli: 'Onaydaki, siparişi verilmiş ya da iptal edilmiş talepte teklif formu değişmez.',
} as const;

const sayi = (m: string | null | undefined): number | null => {
  if (m == null || m.trim() === '') return null;
  const n = Number(m.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const LOGO = /^data:image\/(png|jpeg);base64,(.+)$/;
async function logo(db: Db): Promise<BelgeLogosu | null> {
  const m = LOGO.exec((await kurumLogosuOku(db)).logo ?? '');
  // WebP logo PDF'e gömülemez; boş kutu kalır (uydurulmaz).
  return m ? { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Buffer.from(m[2] ?? '', 'base64') } : null;
}
const bant = (i: TeklifIstekFormuIcerigi['teklifTalebi'] | TeklifIstekFormuIcerigi['siparisEmri']) =>
  ({ dokNo: i?.dokNo ?? '', revTarihi: i?.revTarihi ?? '', revNo: i?.revNo ?? '', gizlilik: i?.gizlilik ?? '', uyari: i?.uyari ?? '' });

type AyarMetinleri = Omit<TeklifFormuMetinleri, 'sonTarih'>;
interface BelgeModeli { t: Talep; model: FormKagidi; no: string; degerler: SatinAlmaBelgesi['degerler']; genel: boolean; metinler?: TeklifFormuMetinleri; ayarMetinleri?: AyarMetinleri; formSurum?: number | null }
async function belgeModeli(db: Db, k: Kullanici, istek: SatinAlmaBelgesiIstegi): Promise<BelgeModeli> {
  if (istek.tur === 'siparis-emri' && !fiyatGorurMu(k.islemler)) throw yetkiYok(BELGE_ILETILERI.fiyatYok);
  const t = await talepOku(db, istek.talepId);
  if (t === null) throw bulunamadi(BELGE_ILETILERI.talepYok);
  if (istek.surum !== null && t.surum !== istek.surum) throw eskiSurum();
  const firmaId = istek.firmaId;
  if (firmaId === null && istek.tur !== 'teklif-talebi') throw dogrulama(BELGE_ILETILERI.firmaYok, 'firmaId');
  const firma = firmaId === null ? null : (await firmaOzetleri(db, [firmaId])).get(firmaId) ?? null;
  const form = await teklifIstekFormu(db);
  const kurum = form.kurum;
  const amblem = await logo(db);
  const tedarikci = firma?.ad ?? '';
  const eposta = firma?.ePosta ?? '';
  // Referans formdaki "Cari kodu": firmanın Logo cari kodu, yoksa firma kodu; ikisi de yoksa satır basılmaz.
  const kod = firma?.logoCariKodu || firma?.kod || '';
  let model: FormKagidi;
  let no: string;
  let degerler: SatinAlmaBelgesi['degerler'];
  let metinler: TeklifFormuMetinleri | undefined;
  let ayarMetinleri: AyarMetinleri | undefined;
  let formSurum: number | null | undefined;
  if (istek.tur === 'teklif-talebi') {
    const isteyen = { ad: k.ad, eposta: (await kisiIsEpostalari(db, [k.id])).get(k.id) ?? '' };
    const ham = teklifTalebiGirdisi(t, firmaId, form.icerik, kurum, { ad: tedarikci, eposta, kod }, isteyen);
    // 4551 a: basılan metin sırayla panelde yazılan (kaydedilmemiş), talepte kaydedilen, ayardaki. Firmalı formun son tarihi teklif
    // isteğinden, genel formunki talebin form kaydından. Boş şart satırı basılmaz.
    const kayit = await talepFormuOku(db, t.id);
    ayarMetinleri = { giris: ham.giris, kapanis: ham.kapanis, alt: ham.alt, genelSartlar: form.icerik.teklifTalebi?.genelSartlar ?? [] };
    formSurum = kayit?.surum ?? null;
    const x = istek.taslak ?? {};
    metinler = {
      sonTarih: x.sonTarih ?? (firmaId === null ? kayit?.genelSonTarih ?? '' : ham.sonTarih),
      giris: x.giris ?? kayit?.giris ?? ham.giris, kapanis: x.kapanis ?? kayit?.kapanis ?? ham.kapanis, alt: x.alt ?? kayit?.alt ?? ham.alt,
      genelSartlar: (x.genelSartlar ?? kayit?.genelSartlar ?? ayarMetinleri.genelSartlar).map((m) => m.trim()).filter(Boolean),
    };
    const g = { ...ham, sonTarih: metinler.sonTarih, giris: metinler.giris, kapanis: metinler.kapanis, alt: metinler.alt };
    model = teklifTalebiKagidi(g, { ...bant(form.icerik.teklifTalebi), genelSartlar: metinler.genelSartlar } satisfies TeklifTalebiAyari, amblem);
    no = g.rfqNo ?? g.talepNo;
    degerler = { rfqNo: g.rfqNo, siparisNo: null, tedarikci, sonGun: g.sonTarih || null };
  } else {
    const ayar: SiparisEmriAyari = {
      ...bant(form.icerik.siparisEmri), teslimYeri: form.icerik.siparisEmri?.teslimYeri ?? '', kdvOrani: form.icerik.siparisEmri?.kdvOrani ?? '',
      sartname: form.icerik.siparisEmri?.sartname ?? '', genelSartlar: form.icerik.siparisEmri?.genelSartlar ?? [],
    };
    if (firmaId === null) throw dogrulama(BELGE_ILETILERI.firmaYok, 'firmaId');
    if (!siparisBelgesiVarMi(t.durum, t.durum === 'iptal' ? await iptalOncesiDurum(db, t.id) : null)) throw cakisma(BELGE_ILETILERI.siparisYok);
    const siparisId = firmaninSiparisi(t, firmaId)?.id ?? null;
    const kalan = siparisId === null ? 0 : await logodaKalanSatir(db, siparisId);
    const g: SiparisEmriGirdisi = {
      ...siparisEmriGirdisi(t, firmaId, ayar, { unvan: kurum.unvan, eposta: kurum.eposta }, { ad: tedarikci, eposta, kod }),
      ...(kalan > 0 ? { eksik: `${String(kalan)} satır` } : {}),
    };
    model = siparisEmriKagidi(g, ayar, amblem);
    no = g.siparisNo ?? t.no;
    degerler = { rfqNo: g.rfqNo, siparisNo: g.siparisNo, tedarikci, sonGun: null };
  }
  return { t, model, no, degerler, genel: firmaId === null, ...(metinler ? { metinler } : {}), ...(ayarMetinleri ? { ayarMetinleri } : {}), ...(formSurum !== undefined ? { formSurum } : {}) };
}

export async function satinAlmaBelgesi(db: Db, k: Kullanici, istek: SatinAlmaBelgesiIstegi): Promise<SatinAlmaBelgesi> {
  const { t, model, no, degerler, genel } = await belgeModeli(db, k, istek);
  // 5124: talebin onayı yokken teklif formu firmaya verilecek belge olarak üretilmez; ekrandaki ön izleme açıktır.
  if (istek.tur === 'teklif-talebi' && t.durum === 'talep_onayda') throw cakisma(ILETILER.talepKalkmisOnay);
  const kagit = await satinAlmaFormPdf(model, await formYaziTipleri());
  // Referans 2b: Sipariş Emri'nin arkasında kurumun şartnamesi; e-posta eki ve "Yazdır / PDF" aynı dosyadır. 4581: Formlar'da şartname
  // metni yazılmışsa şartname aynı form düzeninde üretilir (kendi bandı ve sayfa numarası), yüklü PDF yalnız metin boşken eklenir.
  const sartnameli = istek.tur === 'siparis-emri' && istek.sartname !== false;
  const sartnameFormu = sartnameli ? await sartnameFormuModeli(db) : null;
  const pdf = Buffer.from(sartnameli ? await sartnameArkasi(db, kagit, sartnameFormu) : kagit);
  // Şartname metni ya da firma bilgisi değişince de "aynı belge" sayılmaz: anahtar basılan şartname formunu (yoksa yüklü dosyanın özetini) içerir.
  const sartnameAnahtari = sartnameli ? (sartnameFormu ?? await sartnameOzeti(db)) : null;
  const icerikAnahtari = createHash('sha256').update(JSON.stringify({ model, sartname: sartnameAnahtari })).digest('hex');
  return {
    tur: istek.tur, talepId: t.id, firmaId: istek.firmaId, surum: t.surum, no, dosyaAdi: satinAlmaBelgeDosyaAdi(istek.tur, no, genel), pdf,
    sha256: createHash('sha256').update(pdf).digest('hex'), icerikAnahtari, degerler,
  };
}

// Talebin o firmaya verilmiş siparişi.
export function firmaninSiparisi(t: Talep, firmaId: number) {
  const teklifler = new Set(t.teklifler.filter((q) => q.firmaId === firmaId).map((q) => q.id));
  return (t.karar?.siparisler ?? []).find((x) => teklifler.has(x.teklifId));
}

type Kurum = TeklifIstekFormuCevabi['kurum'];

// Teklif formu o firmadan istenen kalemleri taşır (4508; eski istek bütün kalemler); fiyat ve başka firma bilgisi yoktur. Son gün o firmaya
// giden isteğin son günüdür. Kalemi kalmamış seçimli isteğe form ve e-posta gitmez.
// firmaId null (4532): genel form talebin bütün kalemlerini taşır; teklif isteği aranmaz, son gün ve tedarikçi elle yazılır.
export function teklifTalebiGirdisi(t: Talep, firmaId: number | null, icerik: TeklifIstekFormuIcerigi, kurum: Kurum, ted: { ad: string; eposta: string; kod: string }, isteyen: { ad: string; eposta: string }): TeklifTalebiGirdisi {
  const genel = firmaId === null;
  const istek = genel ? null : t.teklifIstekleri.find((x) => x.firmaId === firmaId);
  if (istek === undefined) throw bulunamadi(BELGE_ILETILERI.istekYok);
  const istenen = istek?.kalemIdleri == null ? null : new Set(istek.kalemIdleri);
  const kalemler = t.kalemler.filter((it) => istenen === null || istenen.has(it.id));
  if (kalemler.length === 0) throw cakisma(genel ? BELGE_ILETILERI.genelKalemsiz : BELGE_ILETILERI.istekKalemsiz);
  // 4441 a madde 7: kalemin istenen teslimi formda girilen gün, yoksa kalemin kendi termini, yoksa talebin ihtiyaç tarihi; açıklama kalem altına.
  const form = new Map((t.kalemFormBilgileri ?? []).map((x) => [x.kalemId, x]));
  const termin = new Map((t.kalemTerminleri ?? []).map((x) => [x.kalemId, x.ihtiyacTarihi]));
  // 4550: kalemin kart bilgileri (Açıklama 1-3 ve özellik satırı) ekrandaki kâğıtla aynı metinle; alternatif kartları formda yazılmaz.
  const ozellik = new Map((t.kalemOzellikleri ?? []).map((x) => [x.kalemId, x]));
  const fason = new Map((t.kalemBaglari ?? []).map((x) => [x.kalemId, x.fason]));
  return {
    baslik: icerik.baslik, rfqNo: t.rfqNo ?? null, talepNo: t.no, konu: t.baslik, tarih: tesisGunu(Date.now()),
    sonTarih: istek?.sonTarih ?? '',
    ihtiyac: t.ihtiyacTarihi ?? '',
    tedarikci: { ad: ted.ad, yetkili: '', eposta: ted.eposta, kod: ted.kod },
    isteyen,
    kurum: { unvan: kurum.unvan, antet: [kurum.adres, [kurum.telefon, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi].filter(Boolean) },
    giris: icerik.giris, kapanis: icerik.kapanis, alt: icerik.alt, istenenler: icerik.istenenler, imzalar: [icerik.imza1, icerik.imza2],
    kalemler: kalemler.map((it) => {
      const f = form.get(it.id);
      const teslim = f?.istenenTeslim ?? termin.get(it.id)?.slice(0, 10) ?? null;
      // Teklif isteme metni: fason kalemde yalnız yapılacak işlem (emir no ve fason firması gitmez).
      const fs = fason.get(it.id);
      const islem = fs ? [fs.opNo === null ? '' : `Op ${String(fs.opNo)}`, fs.adim ?? ''].filter(Boolean).join(' ') : '';
      const ek = [...kalemEkleri(t, it.id, null, null), ...(islem ? [`İşlem: ${islem}`] : []),
        ...kalemMalzemeSatirlari(ozellik.get(it.id), it.ad), ...(f?.aciklama ? [f.aciklama] : [])];
      // 4550: kod yerinde kartın stok kodu; kartsız kalemde kalemin kendi tanımı.
      const kartKodu = ozellik.get(it.id)?.kod ?? null;
      return { ad: it.ad, kod: kartKodu ?? it.ozellik, ek: kartKodu && it.ozellik ? [it.ozellik, ...ek] : ek, miktar: sayi(it.miktar), birim: it.birim, ...(teslim === null ? {} : { istenenTeslim: teslim }), ...sartnameli(fs) };
    }),
    ...(genel ? { genel } : {}),
  };
}

const sartnameli = (f: KalemBagiCikisi['fason'] | undefined) => (f?.sartnameler?.length ? { sartnameler: f.sartnameler } : {});
// oz: Sipariş Emri kalem altında kısa özellik satırı basar (gelmezse kartın bugünkü hâli); teklif formu null verir, özellikleri ayrıntısıyla
// ayrı satırda yazar.
function kalemEkleri(t: Talep, kalemId: string, parcaRevizyonu: string | null,
  oz: Pick<NonNullable<Talep['kalemOzellikleri']>[number], 'kalite' | 'durum' | 'islem' | 'olcu'> | null | undefined = t.kalemOzellikleri?.find((x) => x.kalemId === kalemId)): string[] {
  const ozellik = oz ? [oz.kalite, oz.durum, oz.islem ? `işlem ${oz.islem}` : null, oz.olcu].filter((x): x is string => !!x).join(' · ') : '';
  const uygulanan = t.kalemBaglari?.find((x) => x.kalemId === kalemId)?.uygulanan ?? null;
  const parca = uygulanan ? [uygulanan.kod, uygulanan.ad].filter(Boolean).join(' ') : '';
  const rev = parcaRevizyonu ?? uygulanan?.revizyon ?? null;
  return [ozellik, parca ? `Parça: ${parca}${rev ? ` rev. ${rev}` : ''}` : ''].filter((x) => x !== '');
}

// Basılan formla aynı hesap (`satin-alma/merkez/siparis-emri.ts` siparisEmriGirdisi): birim fiyat, sipariş miktarının düştüğü
// kademenin fiyatından (2975) teklif iskontosu düşülmüş nettir; nakliye fiyata dahil değilse, masraf tedarikçiye ödeniyorsa yazılır;
// KDV siparişte seçilen, yoksa finansın o günkü genel oranı, o da yoksa şablondaki. Kalemler yalnız o firmanın siparişindir.
export function siparisEmriGirdisi(t: Talep, firmaId: number, ayar: SiparisEmriAyari, kurum: { unvan: string; eposta: string }, ted: { ad: string; eposta: string; kod?: string }): SiparisEmriGirdisi {
  const teklifler = new Map(t.teklifler.filter((q) => q.firmaId === firmaId).map((q) => [q.id, q]));
  const siparis = (t.karar?.siparisler ?? []).find((s) => teklifler.has(s.teklifId));
  const q = siparis ? teklifler.get(siparis.teklifId) : undefined;
  if (!siparis || !q) throw cakisma(BELGE_ILETILERI.siparisYok);
  const iskonto = (sayi(q.iskontoYuzdesi) ?? 0) / 100;
  const fiyat = new Map(q.fiyatlar.map((f) => [f.kalemId, f]));
  const termin = new Map((t.kalemTerminleri ?? []).map((x) => [x.kalemId, x.ihtiyacTarihi]));
  const nakliye = q.nakliyeDahil ? 0 : sayi(q.nakliye) ?? 0;
  const digerMasraf = belgeMasrafi(sayi(q.digerMasraf), q.baskaMasraf);
  const vadeler = teklifVadeleri(q, new Set(siparis.satirlar.map((s) => s.kalemId)));
  const masrafVar = nakliye > 0 || digerMasraf !== null;
  const vadeFarkli = vadeler.length > 1 || (masrafVar && vadeler[0] !== q.vadeGun);
  const kalemler = siparis.satirlar.map((s) => {
    const it = t.kalemler.find((x) => x.id === s.kalemId);
    const teklifSatiri = fiyat.get(s.kalemId);
    const f = teklifSatiri === undefined ? null : etkinBirimFiyat(teklifSatiri, Number(s.miktar));
    // 5637: kod, ad ve özellik sipariş anındaki kart kopyasındandır; alternatifle verilen satırda kopya alternatif karttır, kalemin istenen
    // malzemeyi anlatan tanımı basılmaz. Kodu olmayan eski kopyada belge verildiği günkü gibi kalır.
    const kopya = t.siparisOzellikleri?.find((x) => x.kalemId === s.kalemId && x.teklifId === siparis.teklifId && x.kod !== undefined);
    const alternatif = kopya !== undefined && s.ikame !== undefined;
    const ad = alternatif ? kopya.ad ?? kopya.kod ?? '' : it?.ad ?? '';
    const kod = [kopya?.kod ?? '', alternatif ? '' : it?.ozellik ?? ''].filter(Boolean).join(' · ');
    return {
      ...sartnameli(t.kalemBaglari?.find((x) => x.kalemId === s.kalemId)?.fason),
      ad, kod, ek: [...kalemEkleri(t, s.kalemId, s.parcaRevizyonu ?? null, kopya), ...kalemKosulSatirlari(q, teklifSatiri, vadeFarkli), s.notlar ?? ''].filter((x) => x.trim() !== ''),
      miktar: sayi(s.miktar), birim: s.birim, net: f === null ? null : f * (1 - (sayi(teklifSatiri?.iskontoYuzdesi ?? null) ?? 0) / 100) * (1 - iskonto),
      teslim: s.beklenenTeslim || siparis.beklenenTeslim || termin.get(s.kalemId) || t.ihtiyacTarihi || '',
    };
  });
  const kdv = sayi(siparis.kdvOrani ?? null) ?? sayi(siparis.genelKdvOrani ?? null) ?? sayi(ayar.kdvOrani);
  const onay = t.onaylar.at(-1);
  const odeme = odemeMetni(sayi(q.avansYuzdesi) ?? 0, q.vadeGun, vadeler, masrafVar);
  return {
    siparisNo: siparis.no ?? null, siparisTarihi: siparis.siparisTarihi ?? '', rfqNo: t.rfqNo ?? null, talepNo: t.no,
    tedarikci: { ad: ted.ad || q.tedarikciAdi, kod: ted.kod ?? '', adres: siparis.tedarikciAdresi ?? '', eposta: ted.eposta },
    veren: { kurum: kurum.unvan, birim: 'Satın Alma', hazirlayan: t.karar?.kararVerenAdi ?? '', eposta: kurum.eposta },
    odeme, paraBirimi: q.paraBirimi, teslimYeri: siparis.teslimYeri || ayar.teslimYeri, not: siparis.tedarikciNotu ?? '',
    kalemler, nakliye: nakliye > 0 ? nakliye : null, digerMasraf, kdvOrani: kdv,
    onaylayan: onay?.sonuc === 'onay' ? { ad: onay.kisiAdi ?? '', tarih: belgeTarihi(tesisGunu(Date.parse(onay.zaman))), saat: tesisSaati(Date.parse(onay.zaman)).slice(11) } : null,
  };
}

// 4581: Formlar'daki şartname metninden şartnamenin kâğıdı; metin boşsa null.
async function sartnameFormuModeli(db: Db): Promise<FormKagidi | null> {
  const f = await teklifIstekFormu(db);
  return sartnameKagidi(f.icerik.sartnameFormu, bant(f.icerik.siparisEmri), await logo(db), f.kurum.unvan);
}
async function sartnameFormuPdf(db: Db): Promise<{ ad: string; pdf: Uint8Array } | null> {
  const m = await sartnameFormuModeli(db);
  return m ? { ad: m.baslik, pdf: await satinAlmaFormPdf(m, await formYaziTipleri()) } : null;
}
async function sartnameArkasi(db: Db, kagit: Uint8Array, m: FormKagidi | null): Promise<Uint8Array> {
  return m ? pdfArkasinaEkle(kagit, await satinAlmaFormPdf(m, await formYaziTipleri())) : sartnameyleBirlestir(db, kagit);
}
/** Sipariş Emri'nin şartnamesi: yüklü dosya ve (metin yazılmışsa) üretilen formun özeti. Form varken basılan odur. */
export async function siparisSartnamesi(db: Db, c?: SartnameEkiCevabi): Promise<SartnameEkiCevabi> {
  const dosya = c ?? await sartnameEki(db);
  const f = await sartnameFormuPdf(db);
  return { ...dosya, form: f ? { ad: f.ad, sayfa: await pdfSayfaSayisi(f.pdf), boyut: f.pdf.length } : null };
}

// 4441 D8: pencerenin kâğıdı PDF'in modelinden çizilir (aynı yetki ve kurallar; sürüm denetimi yok, güncel hâl).
export async function satinAlmaBelgesiKagidi(db: Db, k: Kullanici, istek: SatinAlmaBelgesiIstegi): Promise<SatinAlmaBelgesiKagidiCevabi> {
  const { model: { logo: _logo, ...kagit }, metinler, ayarMetinleri, formSurum } = await belgeModeli(db, k, istek);
  const sm = istek.tur === 'siparis-emri' ? await sartnameFormuModeli(db) : null;
  const sartname = sm === null ? null : (({ logo: _l, ...x }) => x)(sm);
  // PDF'e gömülemeyen logo (WebP) kâğıtta da yoktur.
  const l = (await kurumLogosuOku(db)).logo ?? '';
  return { kagit, sartname, logo: LOGO.test(l) ? l : null, ...(metinler ? { metinler } : {}), ...(ayarMetinleri ? { ayarMetinleri } : {}), ...(formSurum !== undefined ? { formSurum } : {}) };
}

// GET ucu için ikili cevap; içerik bellekteki PDF'tir.
export async function satinAlmaBelgesiDosyasi(db: Db, k: Kullanici, istek: SatinAlmaBelgesiIstegi) {
  const b = await satinAlmaBelgesi(db, k, istek);
  return { tur: 'application/pdf', ad: b.dosyaAdi, boyut: b.pdf.length, akis: async function* () { yield b.pdf; } };
}

// 4551 a: Teklif Talep Formu'nun yan panel kaydı. Talep satırı işlem sonuna kadar kilitlenir, durum aynı işlemde denetlenir (onayda,
// siparişte, iptalde form değişmez). Ayardaki metinle aynı alan boş (NULL) yazılır: ayar değişince talep de izler. Firmalı formun son
// teklif tarihi o firmanın teklif isteğine yazılır (tek kaynak); genel formunki talebin form kaydına. İz: eski kayıt denetim ekine girer.
export async function teklifFormuKaydet(db: Db, k: Kullanici, talepId: string, g: TeklifFormuKaydetYazimi,
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void): Promise<{ formSurum: number }> {
  if (!(await talepKilitle(db, talepId))) throw bulunamadi(BELGE_ILETILERI.talepYok);
  const t = (await talepOku(db, talepId))!;
  if (formKalemiKilitliMi(t.durum)) throw gecersiz(BELGE_ILETILERI.formKilitli);
  if (g.firmaId !== null && !t.teklifIstekleri.some((x) => x.firmaId === g.firmaId)) throw bulunamadi(BELGE_ILETILERI.istekYok);
  const ayar = (await teklifIstekFormu(db)).icerik;
  const eski = await talepFormuOku(db, talepId);
  if ((eski?.surum ?? null) !== g.formSurum) throw eskiSurum();
  const ayni = (m: string | null, a: string) => (m === null || m === a ? null : m);
  const sartlar = g.genelSartlar === null ? null : g.genelSartlar.map((x) => x.trim()).filter(Boolean);
  const ayarSartlari = ayar.teklifTalebi?.genelSartlar ?? [];
  const yeni = {
    giris: ayni(g.giris, ayar.giris), kapanis: ayni(g.kapanis, ayar.kapanis), alt: ayni(g.alt, ayar.alt),
    genelSartlar: sartlar === null || JSON.stringify(sartlar) === JSON.stringify(ayarSartlari) ? null : sartlar,
    genelSonTarih: g.firmaId === null ? (g.sonTarih === undefined ? eski?.genelSonTarih ?? null : g.sonTarih) : eski?.genelSonTarih ?? null,
  };
  // Denetim eki küçük tutulur (512 bayt): eski metnin başı, şart sayısı ve sürüm.
  const bas = (m: string | null | undefined) => (m == null ? null : m.slice(0, 60));
  denetimEki([{ eskiSurum: eski?.surum ?? null, eskiGiris: bas(eski?.giris), eskiKapanis: bas(eski?.kapanis), eskiAlt: bas(eski?.alt),
    eskiSartSayisi: eski?.genelSartlar?.length ?? null, eskiGenelSonTarih: eski?.genelSonTarih ?? null,
    eskiIstekSonTarih: g.firmaId === null ? null : t.teklifIstekleri.find((x) => x.firmaId === g.firmaId)?.sonTarih ?? null }]);
  const r = await talepFormuYaz(db, talepId, g.formSurum, yeni, k.id);
  if (r === null) throw eskiSurum();
  if (g.firmaId !== null && g.sonTarih !== undefined) {
    const simdiki = t.teklifIstekleri.find((x) => x.firmaId === g.firmaId)?.sonTarih ?? null;
    if (simdiki !== g.sonTarih) await teklifIstegiSonTarihiYaz(db, talepId, g.firmaId, g.sonTarih);
  }
  return { formSurum: r.surum };
}
