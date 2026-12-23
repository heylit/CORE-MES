import type { LogodanAlmaKaydi, LogodanProjeKaydi } from '#paylasilan/sozlesme/logo.ts';
import { PROJE_KODU_BICIMI } from '#paylasilan/sozlesme/projeler.ts';
import { DOVIZ_FIYATI_ILETILERI, LOGO_DOVIZ_TURLERI, logoBirimFiyati } from './kurallar.ts';
import { kalanMiktar } from './logodan-talep-alma-kurallari.ts';
import { LOGO_SATIS_ONERI, LOGO_SATIS_SEVK_EDILEBILIR, SATIS_SIPARISI_ILETILERI } from './otomatik-alma/kurallar.ts';
import type { SatisSiparisiIcerigi, SatisSiparisiSatiri } from './satis-siparisi-sozlesmesi.ts';

// 4174 (saf): Logo satış siparişinin CORE'a alınabilirliği. Eşleşme kartın kuralıdır: firma = firmanın Logo cari kodu, kalem = CORE kartının
// Logo kodu (eşlemesi yoksa aynı stok kodu), proje = aynı proje kodu. Firma ve malzeme bu akışta açılmaz. Kapalı ve iptal satır alınmaz;
// 4464 a: Logo'da sevk edilen miktar düşülür, CORE satırı kalan miktardır (satın almadaki gibi); tamamı sevkli satır alınmaz.
// Dövizli siparişte birim fiyat belge dövizindeki Logo fiyatıdır, TL fiyat değil (kurallar.ts logoBirimFiyati).

// onayBekliyor: Logo'dan alınmış, onay bekleyen kart; satış kalemine uyarıyla girer (4515 2 a).
export interface AlmaKarti { no: number; kod: string; ad: string | null; birim: string | null; aktif: boolean; onayBekliyor?: boolean }
export interface AlmaBaglami {
  firma: { id: number; ad: string; aktif: boolean } | null;
  // Logo malzeme kodu -> CORE kartı.
  kartlar: ReadonlyMap<string, AlmaKarti>;
  core: { siparisId: number; no: string } | null;
  proje: { id: number; kod: string; aktif: boolean; firmaId: number | null } | null;
  // Aynı firmada bu müşteri sipariş no'lu CORE siparişi.
  musteriNoKullanan: string | null;
  // 4763: siparişin kendi kurallarının reddi (firma müşteri değil, kart satılmaz, tam sayı ister, eski revizyon); satırda Logo satır kaydıyla.
  retler?: { firma: string | null; satirlar: ReadonlyMap<number, string> };
}

// 4428: Logo kaydının yeri. Satış siparişinin kayıt numarası dönem tablosunda, teklifinki firma tablosunda tekildir (teklifte dönem null).
export interface LogoDonemi { firma: number; donem: number | null }
// CORE'a bağ (giden kutusu satırı): bilindiği yerde firma ve dönem; bilinmiyorsa (4428 öncesi satır) bağ anı.
export interface DonemliBag { firma: number | null; donem: number | null; zaman: Date }

// Bağ bu Logo fişine mi ait. Dönemi bilinen bağ firma ve dönemle karşılaştırılır. Bilinmeyende otomatik almanın bu dönemi ilk gördüğü an
// sınırdır: bağ ondan önceyse eski dönemindir (aynı numara yeni dönemde başka fiştir). Fişin dönemi ya da sınır bilinmiyorsa önceki gibi
// kayıt numarası yeter (kayıp yerine bağlı sayılır; aynada "bagli" satırı görünür).
export function ayniLogoKaydi(bag: DonemliBag, fis: LogoDonemi | null, donemBaslangici: Date | null): boolean {
  if (fis === null) return true;
  if (bag.firma !== null) {
    if (bag.firma !== fis.firma) return false;
    return bag.donem === null || fis.donem === null || bag.donem === fis.donem;
  }
  return donemBaslangici === null || bag.zaman.getTime() >= donemBaslangici.getTime();
}

// 4431 D1: kayıt numarasıyla yazılan istek (kapatma, iptal, grup iptal, karşılama) yalnız bağı yardımcının o anki dönemindeyse gider; yeni
// dönemde aynı numara başka fiştir. Dönem okunamazsa beklenir (yanlış fişe yazmaktansa). Dönem başlangıcından devir penceresi sonra hâlâ
// başka dönemdeyse kayıt devredilmemiştir: istek bırakılır. Zamanı bilinmeyen dönemsiz bağ bu döneme sayılır (donemdekiBaglar ile aynı).
export const BILINMEYEN_ZAMAN = new Date(8.64e15);
export type DonemYazimi = 'yazilir' | 'okunamadi' | 'baska-donem' | 'devredilmedi';
// Risk 4431 U2: dönem değişimini otomatik alma henüz görmediyse (imleçlerde firmanın başka dönemi var, bu dönem yok) başlangıç bilinmez ama
// dönem yenidir: dönemsiz bağ başka dönem sayılır (yanlış fişe yazmaktansa bekler; otomatik alma dönemi görünce başlangıç yazılır).
export function donemYazimi(
  baglar: readonly { firma: number | null; donem: number | null; zaman: Date | null }[], yer: LogoDonemi | null, donemBaslangici: Date | null, simdi: Date,
  gorulmemisDonem = false,
): DonemYazimi {
  if (yer === null) return 'okunamadi';
  const bilinmeyenYeni = gorulmemisDonem && donemBaslangici === null;
  if (baglar.every((b) => (b.firma === null ? !bilinmeyenYeni : true)
    && ayniLogoKaydi({ firma: b.firma, donem: b.donem, zaman: b.zaman ?? BILINMEYEN_ZAMAN }, yer, donemBaslangici))) return 'yazilir';
  return donemBaslangici !== null && simdi.getTime() - donemBaslangici.getTime() > DEVIR_PENCERESI_MS ? 'devredilmedi' : 'baska-donem';
}

// Dönemin ilk görüldüğü an: her türün imlecinden en erkeni (Logo dönemi şirket çapındadır, VARSAYIM).
export function ilkDonemBaslangici(satirlar: readonly { firma: number; donem: number | null; baslangic: Date | null }[], yer: LogoDonemi): Date | null {
  const t = satirlar.filter((x) => x.firma === yer.firma && (yer.donem === null || x.donem === yer.donem)).flatMap((x) => (x.baslangic === null ? [] : [x.baslangic.getTime()]));
  return t.length === 0 ? null : new Date(Math.min(...t));
}
export function gorulmemisDonemMi(satirlar: readonly { firma: number; donem: number | null }[], yer: LogoDonemi): boolean {
  const firmada = satirlar.filter((x) => x.firma === yer.firma);
  return yer.donem !== null && firmada.length > 0 && !firmada.some((x) => x.donem === yer.donem);
}

// 4430: Logo dönem devrinde teslimi bitmemiş fiş yeni döneme yeni kayıt numarasıyla, eski ya da yeni fiş numarasıyla geçer (Logo Sene Sonu
// Devir; kesin ölçüm değil). Yeni dönemde bağsız görünen fiş, başka dönemde bağlı ve hâlâ açık CORE kaydıyla aynı Logo numarasını (C1) ya da
// aynı açık kalem kümesini (C2; siparişte aynı tedarikçi sorguda) taşıyorsa devir olabilir: alınmaz, "bekliyor". Yanlış pozitif birikmesin
// diye yalnız fiş dönem başlangıcından sonraki pencerede ilk görüldüyse bakılır (Risk 4430-2); sınır bilinmiyorsa kalkan yoktur.
export const DEVIR_PENCERESI_MS = 60 * 24 * 3600_000;
export interface DevirKalemi { malzemeNo: number | null; miktar: string; kalan: string }
export interface DevirAdayi { no: string; logoNo: string | null; bag: DonemliBag; satirlar: readonly DevirKalemi[] }
const numaraBicimi = (n: string | null): string => (n ?? '').trim().toLocaleUpperCase('tr');
const ayniMiktar = (a: string, b: string): boolean => Math.abs(Number(a) - Number(b)) < 1e-9;
// Kalem kümesi sıra bağımsız aynı: her açık satıra aynı malzemeli, miktarı (Logo miktarı ya da kalanı, CORE miktarı ya da kalanı) tutan
// kullanılmamış bir satır düşer. Kodsuz ya da kartsız açık satır eşleşmez.
export function ayniKalemler(fis: readonly DevirKalemi[], core: readonly DevirKalemi[]): boolean {
  const acik = (x: readonly DevirKalemi[]) => x.filter((k) => Number(k.kalan) > 0);
  const f = acik(fis);
  const c = [...acik(core)];
  if (f.length === 0 || f.length !== c.length) return false;
  for (const k of f) {
    if (k.malzemeNo === null) return false;
    const i = c.findIndex((x) => x.malzemeNo === k.malzemeNo
      && [k.miktar, k.kalan].some((m) => ayniMiktar(m, x.miktar) || ayniMiktar(m, x.kalan)));
    if (i < 0) return false;
    c.splice(i, 1);
  }
  return true;
}
const penceredeMi = (ilkGorulme: Date, donemBaslangici: Date): boolean => {
  const fark = ilkGorulme.getTime() - donemBaslangici.getTime();
  return fark >= 0 && fark <= DEVIR_PENCERESI_MS;
};
export function devirAdayi(
  fis: { no: string | null; satirlar: readonly DevirKalemi[]; ilkGorulme: Date }, yer: LogoDonemi, donemBaslangici: Date | null, adaylar: readonly DevirAdayi[],
): DevirAdayi | null {
  if (donemBaslangici === null || !penceredeMi(fis.ilkGorulme, donemBaslangici)) return null;
  const no = numaraBicimi(fis.no);
  return adaylar.find((a) => !ayniLogoKaydi(a.bag, yer, donemBaslangici)
    && ((no !== '' && a.logoNo !== null && numaraBicimi(a.logoNo) === no) || ayniKalemler(fis.satirlar, a.satirlar))) ?? null;
}

// 4431 D2 (kart a): devir fişi eski CORE kaydına kendiliğinden bağlanır, yalnız tek ve kesin eşleşmede. Fiş pencerede ilk görüldü; Logo numarası
// başka dönemde bağlı TEK açık CORE kaydının numarası (CORE no ya da bilinen Logo no; siparişte tedarikçi süzmesi sorguda); açık satırlar tek
// bire bir eşlemeyle eşleşir: her açık Logo satırına uyan tam bir CORE satırı ve tersi (Risk ek 3). Birden çok geçerli eşleme varsa bağlanmaz.
export interface DevirSatiri extends DevirKalemi { anahtar: string }
export interface SatirEslesmesi { core: string; logo: string }
export function tekSatirEslemesi(fis: readonly DevirSatiri[], core: readonly DevirSatiri[]): SatirEslesmesi[] | null {
  const acik = (x: readonly DevirSatiri[]) => x.filter((k) => Number(k.kalan) > 0);
  const f = acik(fis);
  const c = acik(core);
  if (f.length === 0 || f.length !== c.length) return null;
  const uyar = (l: DevirSatiri, x: DevirSatiri): boolean => l.malzemeNo !== null && l.malzemeNo === x.malzemeNo
    && [l.miktar, l.kalan].some((m) => ayniMiktar(m, x.miktar) || ayniMiktar(m, x.kalan));
  const esleme: SatirEslesmesi[] = [];
  for (const l of f) {
    const u = c.filter((x) => uyar(l, x));
    if (u.length !== 1) return null;
    esleme.push({ core: u[0]!.anahtar, logo: l.anahtar });
  }
  return c.every((x) => f.filter((l) => uyar(l, x)).length === 1) ? esleme : null;
}
export interface DevirBagAdayi { no: string; logoNo: string | null; bag: DonemliBag; satirlar: readonly DevirSatiri[] }
export function devirBagAdayi<T extends DevirBagAdayi>(
  fis: { no: string | null; satirlar: readonly DevirSatiri[]; ilkGorulme: Date }, yer: LogoDonemi, donemBaslangici: Date | null, adaylar: readonly T[],
): { aday: T; esleme: SatirEslesmesi[] } | null {
  if (donemBaslangici === null || !penceredeMi(fis.ilkGorulme, donemBaslangici)) return null;
  const no = numaraBicimi(fis.no);
  if (no === '') return null;
  const uyan = adaylar.filter((a) => !ayniLogoKaydi(a.bag, yer, donemBaslangici) && [a.no, a.logoNo].some((n) => n !== null && numaraBicimi(n) === no));
  if (uyan.length !== 1) return null;
  const esleme = tekSatirEslemesi(fis.satirlar, uyan[0]!.satirlar);
  return esleme === null ? null : { aday: uyan[0]!, esleme };
}

// Fiyatı Logo'da okunamayan kalem fiyatsızdır (null); sıfır uydurulmaz.
export interface AlmaKalemi { malzemeNo: number; miktar: string; birimFiyat: string | null; termin: string | null; aciklama: string | null }
export interface AlmaGovdesi {
  firmaId: number; musteriSiparisNo: string | null; siparisTarihi: string; termin: string | null; paraBirimi: string; kdvOrani: string; aciklama: string;
  satirlar: AlmaKalemi[];
}
export interface AlmaSonucu {
  kayit: LogodanAlmaKaydi;
  // Alınabilir kayıtta CORE siparişinin gövdesi, Logo satır kayıtları (aynı sırada) ve bağlanacak ya da açılacak proje.
  govde: AlmaGovdesi | null;
  satirKayitNolari: number[];
  projeId: number | null;
  projeKodu: string | null;
}

const PARA = Object.fromEntries(Object.entries(LOGO_DOVIZ_TURLERI).map(([k, v]) => [v, k])) as Record<number, string>;
const birimEsit = (a: string | null, b: string | null): boolean =>
  a !== null && b !== null && a.trim().toLocaleUpperCase('tr') === b.trim().toLocaleUpperCase('tr');
const sifirdanBuyuk = (m: string | null): boolean => m !== null && Number(m) > 0;

export const LOGODAN_ALMA_ILETILERI = {
  projeVar: (kod: string) => `Proje ${kod} CORE'da var; sipariş bu projeye bağlanır.`,
  projeBaska: (kod: string) => `Proje ${kod} CORE'da var ama kapalı ya da başka firmanın; sipariş için müşterinin yeni projesi açılır (kod otomatik).`,
  projeLogoKoduyla: (kod: string) => `Proje ${kod} CORE'da yok; sipariş için bu Logo koduyla proje açılır.`,
  projeKoduUymaz: (kod: string) => `Logo proje kodu ${kod} CORE biçimine uymuyor; sipariş için müşterinin yeni projesi açılır (kod otomatik).`,
  firmaYok: (cari: string) => `Firma CORE'da yok (Logo cari ${cari}). CORE'a alın ya da CORE'daki firmayla eşleştirin.`,
  cariYok: 'Siparişte Logo cari kodu yok.',
  firmaPasif: (ad: string) => `Firma ${ad} CORE'da pasif.`,
  kartYok: (kod: string) => `Malzeme ${kod} CORE'da yok. Önce Logo geçişinden alın.`,
  kartPasif: (kod: string) => `Malzeme ${kod} CORE'da aktif değil.`,
  kodYok: (sira: number) => `${sira}. satırda malzeme kodu yok.`,
  hizmet: (kod: string) => `${kod} hizmet satırı; CORE siparişi yalnız malzeme kalemi tutar.`,
  birim: (kod: string, logo: string | null, core: string | null) => `Malzeme ${kod}: Logo birimi ${logo ?? '-'}, CORE kartının birimi ${core ?? '-'}; birimler aynı olmalı.`,
  fiyat: (kod: string) => `Malzeme ${kod}: Logo'da birim fiyat yok.`,
  terminOnce: (kod: string) => `Malzeme ${kod}: termin sipariş tarihinden önce; boş alınır.`,
  acikSatirYok: 'Siparişte açık satır yok (hepsi kapalı, iptal ya da sevk edilmiş).',
  sevkEdildi: (kod: string) => `${kod} satırının tamamı Logo'da sevk edilmiş; alınmaz.`,
  kismenSevk: (kod: string, toplam: string, sevk: string, kalan: string, birim: string | null) =>
    `${kod}: Logo'da toplam ${toplam}, sevk ${sevk}${birim === null ? '' : ` ${birim}`}; CORE'a kalan ${kalan} alınır.`,
  terminYok: 'Logo siparişinde termin yok; CORE\'da girilir.',
  para: (tur: number) => `Logo döviz türü ${tur} CORE'da karşılıksız (yalnız TL, USD, EUR).`,
  kdvFarkli: 'Satırların KDV oranı farklı; CORE siparişi tek KDV oranı tutar.',
  kdvYok: 'Logo satırında KDV oranı okunamadı.',
  musteriNo: (no: string, core: string) => `Müşteri sipariş no ${no} bu firmada CORE'da ${core} siparişinde kullanılıyor.`,
  iptal: 'Sipariş Logo\'da iptal edilmiş; alınmaz.',
} as const;

export const paraBirimiBul = (dovizTuru: number | null): string | null => (dovizTuru === null ? 'TRY' : PARA[dovizTuru] ?? null);
// Sipariş tarihinden önceki termin hatalıdır; satırın termini boş kalır, tarih uydurulmaz.
const gecerliTermin = (r: SatisSiparisiSatiri, siparisTarihi: string): string | null => (r.termin !== null && r.termin >= siparisTarihi ? r.termin : null);

// 4763 (saf): ekranda görünen Logo belgesinin para birimi, tutarı, fiyatları ve termini. Ayna kalemi Logo'nun TL fiyatını taşır; dövizli
// belgede alırken yazılacak döviz fiyatı gösterilir, okunamıyorsa boş kalır (TL fiyat döviz diye gösterilmez). termin: açık satırların en
// erkeni; sipariş tarihinden önceki hatalıdır, sayılmaz.
export interface BelgeGosterimi { paraBirimi: string | null; net: string | null; termin: string | null; satirlar: { birimFiyat: string | null; tutar: string | null }[] }
export function belgeGosterimi(s: SatisSiparisiIcerigi): BelgeGosterimi {
  const paraBirimi = paraBirimiBul(s.dovizTuru);
  const termin = s.satirlar.flatMap((r) => (r.iptal || r.kapali ? [] : [gecerliTermin(r, s.tarih)])).filter((t) => t !== null).sort()[0] ?? null;
  if (paraBirimi === 'TRY') return { paraBirimi, net: s.net, termin, satirlar: s.satirlar.map((r) => ({ birimFiyat: r.fiyat, tutar: r.tutar })) };
  return {
    paraBirimi, net: paraBirimi !== null && sifirdanBuyuk(s.dovizNet) ? s.dovizNet : null, termin,
    satirlar: s.satirlar.map((r) => ({ birimFiyat: paraBirimi === null ? null : logoBirimFiyati(paraBirimi, s.dovizTuru, r, s.kur).fiyat, tutar: null })),
  };
}
const almaKalemi = (r: SatisSiparisiSatiri, kart: AlmaKarti, kalan: string, birimFiyat: string | null, termin: string | null): AlmaKalemi => ({
  malzemeNo: kart.no, miktar: kalan, birimFiyat, termin, aciklama: Number(r.sevkEdilen) > 0 ? `Logo'da toplam ${r.miktar}, sevk ${r.sevkEdilen}` : null,
});

// Proje (4612 D4): sipariş her zaman projeyle açılır (4612 a). Logo'daki proje CORE'da aynı müşterinin aktif projesiyse sipariş ona
// bağlanır (taslakta da); CORE'da yoksa ve kod CORE biçimindeyse proje Logo koduyla açılır (Logo kodu korunur); öteki hallerde müşterinin
// yeni projesi otomatik kodla açılır.
function almaProjesi(s: SatisSiparisiIcerigi, b: AlmaBaglami): { projeId: number | null; projeKodu: string | null; bilgi: string | null } {
  const pk = s.proje?.trim().toLocaleUpperCase('tr').replaceAll('İ', 'I') ?? '';
  if (pk === '') return { projeId: null, projeKodu: null, bilgi: null };
  if (b.proje !== null && b.proje.aktif && b.firma !== null && b.proje.firmaId === b.firma.id) {
    return { projeId: b.proje.id, projeKodu: null, bilgi: LOGODAN_ALMA_ILETILERI.projeVar(b.proje.kod) };
  }
  if (b.proje !== null) return { projeId: null, projeKodu: null, bilgi: LOGODAN_ALMA_ILETILERI.projeBaska(b.proje.kod) };
  if (PROJE_KODU_BICIMI.test(pk)) return { projeId: null, projeKodu: pk, bilgi: LOGODAN_ALMA_ILETILERI.projeLogoKoduyla(pk) };
  return { projeId: null, projeKodu: null, bilgi: LOGODAN_ALMA_ILETILERI.projeKoduUymaz(s.proje ?? pk) };
}

export function logodanAlmaDegerlendir(s: SatisSiparisiIcerigi, b: AlmaBaglami, onayliAcilir: boolean): AlmaSonucu {
  const eksikler: string[] = [];
  const bilgiler: string[] = [];
  const paraBirimi = paraBirimiBul(s.dovizTuru);
  const satirlar: LogodanAlmaKaydi['satirlar'] = [];
  const alinan: { r: SatisSiparisiSatiri; kart: AlmaKarti; kalan: string; birimFiyat: string }[] = [];
  for (const [i, r] of s.satirlar.entries()) {
    const kart = r.kod === null ? undefined : b.kartlar.get(r.kod);
    const kod = r.kod ?? `${i + 1}. satır`;
    const kalan = kalanMiktar(r.miktar, r.sevkEdilen);
    const bf = paraBirimi === null ? { fiyat: r.fiyat, eksik: null } : logoBirimFiyati(paraBirimi, s.dovizTuru, r, s.kur);
    let durum: LogodanAlmaKaydi['satirlar'][number]['durum'] = 'eslesti';
    if (r.iptal) durum = 'iptal';
    else if (r.kapali) { durum = 'kapali'; bilgiler.push(`${kod} satırı Logo'da kapalı; alınmaz.`); }
    else if (kalan === '0') { durum = 'sevk-edildi'; bilgiler.push(LOGODAN_ALMA_ILETILERI.sevkEdildi(kod)); }
    else if (r.hizmet) { durum = 'hizmet'; eksikler.push(LOGODAN_ALMA_ILETILERI.hizmet(kod)); }
    else if (r.kod === null) { durum = 'kart-yok'; eksikler.push(LOGODAN_ALMA_ILETILERI.kodYok(i + 1)); }
    else if (kart === undefined) { durum = 'kart-yok'; eksikler.push(LOGODAN_ALMA_ILETILERI.kartYok(r.kod)); }
    else if (!kart.aktif) { durum = 'kart-yok'; eksikler.push(LOGODAN_ALMA_ILETILERI.kartPasif(r.kod)); }
    else if (!birimEsit(r.birim, kart.birim)) { durum = 'birim-farkli'; eksikler.push(LOGODAN_ALMA_ILETILERI.birim(r.kod, r.birim, kart.birim)); }
    else if (bf.eksik !== null) { durum = 'fiyat-yok'; eksikler.push(DOVIZ_FIYATI_ILETILERI[bf.eksik](r.kod, paraBirimi ?? '')); }
    else if (!sifirdanBuyuk(bf.fiyat)) { durum = 'fiyat-yok'; eksikler.push(LOGODAN_ALMA_ILETILERI.fiyat(r.kod)); }
    else {
      if (r.termin !== null && r.termin < s.tarih) bilgiler.push(LOGODAN_ALMA_ILETILERI.terminOnce(r.kod));
      if (Number(r.sevkEdilen) > 0) bilgiler.push(LOGODAN_ALMA_ILETILERI.kismenSevk(r.kod, r.miktar, r.sevkEdilen, kalan, r.birim));
      alinan.push({ r, kart, kalan, birimFiyat: bf.fiyat ?? '0' });
    }
    satirlar.push({
      logoKayitNo: r.logoKayitNo, logoKodu: r.kod, malzemeNo: kart?.no ?? null, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null,
      miktar: r.miktar, birim: r.birim, birimFiyat: bf.fiyat, termin: r.termin, sevkEdilen: r.sevkEdilen, durum,
    });
  }
  if (s.cariKodu === null) eksikler.unshift(LOGODAN_ALMA_ILETILERI.cariYok);
  else if (b.firma === null) eksikler.unshift(LOGODAN_ALMA_ILETILERI.firmaYok(s.cariKodu));
  else if (!b.firma.aktif) eksikler.unshift(LOGODAN_ALMA_ILETILERI.firmaPasif(b.firma.ad));
  if (paraBirimi === null && s.dovizTuru !== null) eksikler.push(LOGODAN_ALMA_ILETILERI.para(s.dovizTuru));
  const acik = s.satirlar.filter((r) => !r.iptal && !r.kapali && kalanMiktar(r.miktar, r.sevkEdilen) !== '0');
  if (acik.length === 0) eksikler.push(LOGODAN_ALMA_ILETILERI.acikSatirYok);
  const termin = alinan.flatMap((x) => gecerliTermin(x.r, s.tarih) ?? []).sort()[0] ?? null;
  if (alinan.length > 0 && termin === null) bilgiler.push(LOGODAN_ALMA_ILETILERI.terminYok);
  const kdvler = [...new Set(alinan.map((x) => x.r.kdvOrani))];
  if (kdvler.length > 1) eksikler.push(LOGODAN_ALMA_ILETILERI.kdvFarkli);
  else if (kdvler.length === 1 && kdvler[0] === null) eksikler.push(LOGODAN_ALMA_ILETILERI.kdvYok);
  if (s.musteriSiparisNo !== null && b.musteriNoKullanan !== null) eksikler.push(LOGODAN_ALMA_ILETILERI.musteriNo(s.musteriSiparisNo, b.musteriNoKullanan));

  const { projeId, projeKodu, bilgi: projeBilgisi } = almaProjesi(s, b);
  if (projeBilgisi !== null) bilgiler.push(projeBilgisi);
  bilgiler.push(onayliAcilir ? 'Sipariş CORE\'da onaylı açılır, rozeti "Logo\'da (elle)".' : 'Sipariş CORE\'da taslak açılır; onaylama yetkisi olan onaylar. Rozeti "Logo\'da (elle)".');

  const durum = b.core !== null ? 'core' : s.iptal ? 'iptal' : eksikler.length > 0 ? 'eksikli' : 'alinabilir';
  if (s.iptal && b.core === null) eksikler.unshift(LOGODAN_ALMA_ILETILERI.iptal);
  const kayit: LogodanAlmaKaydi = {
    logoKayitNo: s.logoKayitNo, no: s.siparisNo, tarih: s.tarih, cariKodu: s.cariKodu, firma: b.firma === null ? null : { id: b.firma.id, ad: b.firma.ad },
    musteriSiparisNo: s.musteriSiparisNo, paraBirimi, net: paraBirimi === 'TRY' ? s.net : s.dovizNet ?? s.net, projeKodu: s.proje, durum, core: b.core,
    eksikler, bilgiler: durum === 'alinabilir' ? bilgiler : [], satirlar,
  };
  if (durum !== 'alinabilir' || b.firma === null || paraBirimi === null) {
    return { kayit, govde: null, satirKayitNolari: [], projeId: null, projeKodu: null };
  }
  const govde: AlmaGovdesi = {
    firmaId: b.firma.id, musteriSiparisNo: s.musteriSiparisNo, siparisTarihi: s.tarih, termin, paraBirimi, kdvOrani: kdvler[0] ?? '0',
    aciklama: `Logo'dan alındı: ${s.siparisNo}.`,
    satirlar: alinan.map(({ r, kart, kalan, birimFiyat }) => almaKalemi(r, kart, kalan, birimFiyat, gecerliTermin(r, s.tarih))),
  };
  return { kayit, govde, satirKayitNolari: alinan.map((x) => x.r.logoKayitNo), projeId, projeKodu };
}

// 4763 (saf): eksik de olsa alınan Logo satış siparişi. Başlık tamamsa sipariş tam satırlarıyla açılır, eksik satır aynada bekler; başlık
// eksikse ya da tam satır yoksa belge ayrılmış numarayla bütünüyle bekler. Hizmet satırı bilgidir: eksik sayılmaz, kaleme
// dönmez; belge indirimi siparişin açıklamasında tutarsız anılır (açıklamayı fiyat görmeyen de okur); Logo'da kapalı, iptal ya da sevk edilmiş satır alınmaz.
export const EKSIKLI_ALMA_ILETILERI = {
  sevkEdilemez: (durum: number | null) => `Logo'da sevk edilebilir değil (durum ${durum === null ? 'okunamadı' : String(durum)}).`,
  kdvBaska: (kod: string, oran: string | null, baslik: string) =>
    `Malzeme ${kod}: KDV oranı ${oran === null ? 'okunamadı' : `%${oran}`}, siparişinki %${baslik}; CORE siparişi tek KDV oranı tutar.`,
  indirimVar: 'Logo\'da belge indirimi var; tutarları karşılaştırın.',
  yalnizBilgi: 'Siparişte malzeme satırı yok (yalnız hizmet ya da bilgi satırı).',
} as const;
export interface EksikliSatir {
  logoKayitNo: number;
  sonuc: 'tam' | 'eksik' | 'bilgi' | 'alinmaz';
  // Listede kalemin yanındaki kısa ad; tam satırda null.
  etiket: string | null;
  neden: string | null;
  kalem: AlmaKalemi | null;
}
export interface EksikliAlmaSonucu {
  sonuc: 'acilir' | 'bekler' | 'cift-sayim' | 'iptal' | 'alinmaz';
  nedenler: string[];
  satirlar: EksikliSatir[];
  eksikSatir: number;
  // Yalnız "acilir": tam satırların gövdesi ve aynı sırada Logo satır kayıtları.
  govde: AlmaGovdesi | null;
  satirKayitNolari: number[];
  projeId: number | null;
  projeKodu: string | null;
}

const ayniOran = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : Number(a) === Number(b));
// Siparişin KDV oranı: alınabilir satırlarda en çok görülen oran (eşitlikte önce gelen); hiçbirinde okunamadıysa null.
function siparisKdvOrani(oranlar: readonly (string | null)[]): string | null {
  let sonuc: string | null = null;
  let enCok = 0;
  for (const o of oranlar) {
    const n = o === null ? 0 : oranlar.filter((x) => ayniOran(x, o)).length;
    if (n > enCok) [sonuc, enCok] = [o, n];
  }
  return sonuc;
}

// Satırların durumu. `siparisKdv` verilirse (açılmış siparişe satır ekleme) o oran esastır; verilmezse oran satırlardan bulunur.
export function eksikliSatirlar(
  s: SatisSiparisiIcerigi, b: Pick<AlmaBaglami, 'kartlar' | 'retler'>, siparisKdv: string | null = null,
): { satirlar: EksikliSatir[]; kdvOrani: string | null } {
  const paraBirimi = paraBirimiBul(s.dovizTuru);
  const aday = (r: SatisSiparisiSatiri, i: number): Omit<EksikliSatir, 'logoKayitNo'> => {
    const kod = r.kod ?? `${String(i + 1)}. satır`;
    const kalan = kalanMiktar(r.miktar, r.sevkEdilen);
    const alinmaz = (etiket: string, neden: string | null = null) => ({ sonuc: 'alinmaz' as const, etiket, neden, kalem: null });
    const eksik = (etiket: string, neden: string) => ({ sonuc: 'eksik' as const, etiket, neden, kalem: null });
    if (r.iptal) return alinmaz('İptal');
    if (r.kapali) return alinmaz('Logo\'da kapalı');
    if (kalan === '0') return alinmaz('Sevk edilmiş', LOGODAN_ALMA_ILETILERI.sevkEdildi(kod));
    if (r.hizmet) return { sonuc: 'bilgi', etiket: 'Hizmet satırı', neden: null, kalem: null };
    if (r.kod === null) return eksik('CORE\'da yok', LOGODAN_ALMA_ILETILERI.kodYok(i + 1));
    const kart = b.kartlar.get(r.kod);
    if (kart === undefined) return eksik('CORE\'da yok', LOGODAN_ALMA_ILETILERI.kartYok(r.kod));
    if (!kart.aktif && kart.onayBekliyor !== true) return eksik('CORE\'da pasif', LOGODAN_ALMA_ILETILERI.kartPasif(r.kod));
    if (!birimEsit(r.birim, kart.birim)) return eksik('Birim farklı', LOGODAN_ALMA_ILETILERI.birim(r.kod, r.birim, kart.birim));
    const ret = b.retler?.satirlar.get(r.logoKayitNo) ?? null;
    if (ret !== null) return eksik('Siparişe girmez', `Malzeme ${r.kod}: ${ret}`);
    const bf = paraBirimi === null ? null : logoBirimFiyati(paraBirimi, s.dovizTuru, r, s.kur);
    const fiyat = bf !== null && bf.eksik === null && sifirdanBuyuk(bf.fiyat) ? bf.fiyat : null;
    return { sonuc: 'tam', etiket: null, neden: null, kalem: almaKalemi(r, kart, kalan, fiyat, gecerliTermin(r, s.tarih)) };
  };
  const adaylar = s.satirlar.map(aday);
  const kdvOrani = siparisKdv ?? siparisKdvOrani(s.satirlar.flatMap((r, i) => (adaylar[i]!.sonuc === 'tam' ? [r.kdvOrani] : [])));
  return {
    kdvOrani,
    satirlar: s.satirlar.map((r, i) => {
      const a = adaylar[i]!;
      if (a.sonuc !== 'tam' || kdvOrani === null || ayniOran(r.kdvOrani, kdvOrani)) return { logoKayitNo: r.logoKayitNo, ...a };
      return { logoKayitNo: r.logoKayitNo, sonuc: 'eksik', etiket: 'KDV farklı', neden: EKSIKLI_ALMA_ILETILERI.kdvBaska(r.kod ?? '', r.kdvOrani, kdvOrani), kalem: null };
    }),
  };
}

export function eksikliAlmaDegerlendir(s: SatisSiparisiIcerigi, b: AlmaBaglami): EksikliAlmaSonucu {
  const { satirlar, kdvOrani } = eksikliSatirlar(s, b);
  const tam = satirlar.flatMap((x) => (x.kalem === null ? [] : [{ ref: x.logoKayitNo, kalem: x.kalem }]));
  const eksik = satirlar.filter((x) => x.sonuc === 'eksik');
  const satirNedenleri = eksik.flatMap((x) => (x.neden === null ? [] : [x.neden]));
  const donus = (sonuc: EksikliAlmaSonucu['sonuc'], nedenler: string[]): EksikliAlmaSonucu =>
    ({ sonuc, nedenler, satirlar, eksikSatir: eksik.length, govde: null, satirKayitNolari: [], projeId: null, projeKodu: null });
  if (s.iptal) return donus('iptal', [LOGODAN_ALMA_ILETILERI.iptal]);
  if (satirlar.every((x) => x.sonuc === 'alinmaz')) return donus('alinmaz', [LOGODAN_ALMA_ILETILERI.acikSatirYok]);
  if (b.firma !== null && s.musteriSiparisNo !== null && b.musteriNoKullanan !== null) {
    return donus('cift-sayim', [LOGODAN_ALMA_ILETILERI.musteriNo(s.musteriSiparisNo, b.musteriNoKullanan)]);
  }
  const paraBirimi = paraBirimiBul(s.dovizTuru);
  const termin = tam.flatMap((x) => (x.kalem.termin === null ? [] : [x.kalem.termin])).sort()[0] ?? null;
  const baslik: string[] = [];
  if (s.durum === LOGO_SATIS_ONERI) baslik.push(SATIS_SIPARISI_ILETILERI.oneri);
  else if (s.durum !== LOGO_SATIS_SEVK_EDILEBILIR) baslik.push(EKSIKLI_ALMA_ILETILERI.sevkEdilemez(s.durum));
  if (s.cariKodu === null) baslik.push(LOGODAN_ALMA_ILETILERI.cariYok);
  else if (b.firma === null) baslik.push(LOGODAN_ALMA_ILETILERI.firmaYok(s.cariKodu));
  else if (!b.firma.aktif) baslik.push(LOGODAN_ALMA_ILETILERI.firmaPasif(b.firma.ad));
  else if (b.retler?.firma != null) baslik.push(`${b.firma.ad}: ${b.retler.firma}`);
  if (paraBirimi === null && s.dovizTuru !== null) baslik.push(LOGODAN_ALMA_ILETILERI.para(s.dovizTuru));
  if (tam.length > 0 && kdvOrani === null) baslik.push(LOGODAN_ALMA_ILETILERI.kdvYok);
  if (tam.length === 0 && eksik.length === 0) baslik.push(EKSIKLI_ALMA_ILETILERI.yalnizBilgi);
  // Termini olmayan sipariş beklemez, termini boş açılır; belge başka nedenle bekliyorsa eksiği de yazılır.
  const nedenler = [...baslik, ...(tam.length > 0 && termin === null ? [LOGODAN_ALMA_ILETILERI.terminYok] : []), ...satirNedenleri];
  if (baslik.length > 0 || b.firma === null || paraBirimi === null || kdvOrani === null) return donus('bekler', nedenler);
  const { projeId, projeKodu } = almaProjesi(s, b);
  return {
    ...donus('acilir', nedenler), satirKayitNolari: tam.map((x) => x.ref), projeId, projeKodu,
    govde: {
      firmaId: b.firma.id, musteriSiparisNo: s.musteriSiparisNo, siparisTarihi: s.tarih, termin, paraBirimi, kdvOrani,
      aciklama: [`Logo'dan alındı: ${s.siparisNo}.`, ...(s.iskonto !== null && sifirdanBuyuk(s.iskonto) ? [EKSIKLI_ALMA_ILETILERI.indirimVar] : [])].join(' '),
      satirlar: tam.map((x) => x.kalem),
    },
  };
}

// 4174 dilim 2 (karar a), 4612 D4: Logo projesinin CORE'a alınabilirliği. Proje siparişsiz de açılır (4612 a, PRJ-10 kalktı): firması Logo
// carisinin CORE firması, yoksa CORE'a alınmış siparişinin firması; ikisi de yoksa alınmaz. Onaylı siparişi varsa o siparişle de açılabilir.
// Aynı kodlu CORE projesi varsa açılmaz, yalnız bağlanır. Kod CORE biçimine çevrilir.
export const projeKoduCoreBicimi = (kod: string): string => kod.trim().toLocaleUpperCase('tr').replaceAll('İ', 'I');
export const LOGODAN_PROJE_ILETILERI = {
  kodUymaz: (kod: string) => `Logo proje kodu ${kod} CORE biçimine uymuyor (yalnız A-Z, rakam, nokta, alt çizgi ve tire; en çok 24).`,
  iptal: 'Proje Logo\'da iptal ya da pasif; alınmaz.',
  firmaYok: 'Logo projesinin carisi CORE\'da yok ve CORE\'a alınmış siparişi de yok. Önce firmayı ya da siparişini CORE\'a alın.',
};
export interface ProjeAlmaBaglami {
  core: { projeId: number; ad: string | null } | null;
  ayniKodlu: { projeId: number; kod: string; ad: string } | null;
  siparisler: LogodanProjeKaydi['siparisler'];
  // Logo carisinin CORE firması (yoksa null).
  cariFirmaId: number | null;
}
export function logodanProjeDegerlendir(
  b: { logoKayitNo: number; kod: string; ad: string | null; cariKodu: string | null; iptal: boolean }, x: ProjeAlmaBaglami,
): LogodanProjeKaydi {
  const kod = projeKoduCoreBicimi(b.kod);
  const ortak = { logoKayitNo: b.logoKayitNo, kod, ad: (b.ad ?? '').trim() || kod, cariKodu: b.cariKodu, siparisler: x.siparisler };
  if (x.core !== null) return { ...ortak, durum: 'core', core: x.core, bagla: null, eksikler: [] };
  if (x.ayniKodlu !== null) return { ...ortak, durum: 'bagla', core: null, bagla: x.ayniKodlu, eksikler: [] };
  const eksikler: string[] = [];
  if (b.iptal) eksikler.push(LOGODAN_PROJE_ILETILERI.iptal);
  if (!PROJE_KODU_BICIMI.test(kod)) eksikler.push(LOGODAN_PROJE_ILETILERI.kodUymaz(b.kod));
  if (x.siparisler.length === 0 && x.cariFirmaId === null) eksikler.push(LOGODAN_PROJE_ILETILERI.firmaYok);
  return { ...ortak, durum: eksikler.length === 0 ? 'alinabilir' : 'eksikli', core: null, bagla: null, eksikler };
}
