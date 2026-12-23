import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { DOVIZ_FIYATI_ILETILERI, LOGO_DOVIZ_TURLERI, logoBirimFiyati } from './kurallar.ts';
import type { AlmaKarti } from './logodan-alma-kurallari.ts';
import { kalanMiktar } from './logodan-talep-alma-kurallari.ts';

// 4419 (saf): Logo satın alma siparişinin CORE'a alınabilirliği (senkron ve önizleme aynı kuralı kullanır). Eşleşme kartların kuralıdır:
// tedarikçi = firmanın Logo cari kodu, kalem = CORE kartının Logo kodu. Firma ve kart bu akışta açılmaz. Satıra Logo miktarı eksi Logo'da
// sevk edilen alınır; tamamen sevk edilmiş satır alınmaz.
// 4763: başlığı tam, en az bir satırı tam fiş tam satırlarıyla alınır; eksik satır aynada bekler. Başlığı eksik ya da öneri fiş bütünüyle
// bekler. Hizmet, indirim, masraf ve promosyon satırı bilgidir. Başlık indirimi ve tutmayan toplam siparişin notuna yazılır, alma durmaz.
// Termini olmayan ya da sipariş tarihinden önce olan satır terminsiz alınır; terminler hiç okunamadıysa (yardımcı ayarı) fiş bekler.
// Dövizli fişte birim fiyat belge dövizindeki Logo fiyatıdır (kurallar.ts logoBirimFiyati); toplam denetimi Logo'nun TL tutarlarıyla kalır.

// Logo ORFICHE.STATUS: 1 öneri, 4 sevk edilebilir (VARSAYIM, ölçülmedi; 4422 ile aynı). ORFLINE.LINETYPE: 0 malzeme, 1 promosyon,
// 2 indirim, 3 masraf, 4 hizmet.
export const LOGO_SIPARIS_SEVK_EDILEBILIR = 4;
export const LOGO_SIPARIS_ONERI = 1;
export const LOGO_SATIR_MALZEME = 0;
const SATIR_TURU_ADI: Readonly<Record<number, string>> = Object.freeze({ 1: 'promosyon', 2: 'indirim', 3: 'masraf', 4: 'hizmet' });

// Yardımcı içerik cevabındaki sözleşme dışı iki alan (başlık durumu, satır türü); ortak içerik sözleşmesi bunları taşımaz.
export interface SatinAlmaIcerigi extends LogoBelgeIcerigi {
  durum: number | null;
  satirTurleri: (number | null)[];
}
const tam = (d: unknown): number | null => (typeof d === 'number' && Number.isSafeInteger(d) ? d : null);
export function satinAlmaEkleriniAyikla(g: unknown, belge: LogoBelgeIcerigi | null): SatinAlmaIcerigi | null {
  if (belge === null || g === null || typeof g !== 'object') return null;
  const o = g as Record<string, unknown>;
  const satirlar = Array.isArray(o['lines']) ? (o['lines'] as unknown[]) : [];
  return {
    ...belge, durum: tam(o['status']),
    satirTurleri: belge.satirlar.map((_, i) => { const s = satirlar[i]; return s !== null && typeof s === 'object' ? tam((s as Record<string, unknown>)['lineType']) : null; }),
  };
}

export interface SatinAlmaBaglami {
  firma: { id: number; ad: string; aktif: boolean } | null;
  // Logo malzeme kodu -> CORE kartı.
  kartlar: ReadonlyMap<string, AlmaKarti>;
  // Bu Logo kaydına bağlı CORE siparişi (alınmış ya da CORE'un gönderdiği).
  core: { talepId: string; siparisNo: string; iptal: boolean } | null;
  // Aynı malzemede siparişsiz açık CORE talep kalemleri (bilgi; alma durmaz).
  acikTalepler: readonly { talepId: string; no: string; malzemeKodu: string }[];
}

export type SatinAlmaSatirDurumu = 'eslesti' | 'kart-yok' | 'kart-pasif' | 'birim-farkli' | 'kodsuz' | 'fiyatsiz' | 'malzeme-disi' | 'okunamadi' | 'sevk-edildi';
export interface SatinAlmaKalemi { malzemeNo: number; miktar: string; birimFiyat: string; logoSatirRef: number; termin: string | null }
export interface SatinAlmaSatiri {
  logoKayitNo: number; logoKodu: string | null; logoAdi: string | null; malzemeNo: number | null; malzemeKodu: string | null;
  miktar: string; sevk: string; kalan: string; birim: string | null; birimFiyat: string | null; durum: SatinAlmaSatirDurumu;
  // Satır alınamıyorsa nedeni; tam, sevk edilmiş ve bilgi satırında null.
  neden: string | null;
  // Yalnız "eslesti" satırda: siparişe yazılacak kalem.
  kalem: SatinAlmaKalemi | null;
}
export interface SatinAlmaGovdesi {
  firmaId: number; logoKayitNo: number; logoNo: string; tarih: string | null; paraBirimi: string; kur: string | null; projeKodu: string | null;
  satirlar: SatinAlmaKalemi[];
  // Siparişin notuna yazılır (tutar taşımaz; notu fiyat görmeyen de okur).
  notlar: string[];
}
export interface SatinAlmaSonucu {
  // alinabilir: başlık tam, en az bir satır tam (eksik satır olabilir). eksikli: fiş bütünüyle bekler. alinmaz: hepsi sevk edilmiş.
  durum: 'alinabilir' | 'eksikli' | 'alinmaz' | 'core' | 'iptal';
  eksikler: string[];
  eksikSatir: number;
  bilgiler: string[];
  paraBirimi: string | null;
  satirlar: SatinAlmaSatiri[];
  acikTalepler: { talepId: string; no: string; malzemeKodu: string }[];
  govde: SatinAlmaGovdesi | null;
}

export const LOGODAN_SATIN_ALMA_ILETILERI = {
  cariYok: 'Siparişte Logo cari kodu yok.',
  firmaYok: (cari: string) => `Tedarikçi CORE'da yok (Logo cari ${cari}). CORE'a alın ya da CORE'daki firmayla eşleştirin.`,
  firmaPasif: (ad: string) => `Tedarikçi ${ad} CORE'da pasif.`,
  noYok: 'Siparişin Logo fiş numarası yok.',
  tarihYok: 'Siparişin Logo tarihi yok.',
  terminYok: 'Logo\'da teslim tarihi yok ya da sipariş tarihinden önce; termin boş.',
  para: (tur: number) => `Logo döviz türü ${tur} CORE'da karşılıksız (yalnız TL, USD, EUR).`,
  kurYok: (para: string) => `${para} siparişte Logo kuru yok.`,
  durumOkunamadi: 'Logo sipariş durumu okunamadı; Logo yardımcısı güncel olmayabilir.',
  oneri: "Logo'da öneri durumunda; sevk edilebilir yapılınca alınır.",
  durum: (d: number) => `Logo sipariş durumu ${d}; yalnız sevk edilebilir sipariş alınır.`,
  satirTuruOkunamadi: (sira: number) => `${sira}. satırın Logo satır türü okunamadı.`,
  yalnizBilgi: 'Siparişte malzeme satırı yok (yalnız hizmet, indirim ya da masraf satırı).',
  kodYok: (sira: number) => `${sira}. satırda malzeme kodu yok.`,
  kartYok: (kod: string) => `Malzeme ${kod} CORE'da yok. Logo geçişinden alın.`,
  kartPasif: (kod: string) => `Malzeme ${kod} CORE'da aktif değil.`,
  birim: (kod: string, logo: string | null, core: string | null) => `Malzeme ${kod}: Logo birimi ${logo ?? '-'}, CORE kartının birimi ${core ?? '-'}; birimler aynı olmalı.`,
  fiyat: (kod: string) => `Malzeme ${kod}: Logo'da birim fiyat yok.`,
  baslikIndirimi: "Logo'da belge indirimi var; tutarları karşılaştırın.",
  malzemeDisi: (turler: string) => `Logo'da ${turler} satırı var, siparişe girmedi; tutarları karşılaştırın.`,
  toplam: "Satır toplamı Logo'nun net tutarını tutmuyor; tutarları karşılaştırın.",
  acikSatirYok: "Siparişte alınacak satır yok (hepsi Logo'da sevk edilmiş).",
  iptal: "Sipariş Logo'da iptal edilmiş; alınmaz.",
  kismen: (kod: string, miktar: string, sevk: string, kalan: string, birim: string | null) =>
    `${kod}: Logo'da ${miktar}${birim === null ? '' : ` ${birim}`}, ${sevk} sevk edilmiş; kalan ${kalan} alınır.`,
  sevkEdildi: (kod: string) => `${kod} Logo'da tamamen sevk edilmiş; alınmaz.`,
  acikTalep: (kod: string, no: string) => `${kod} ${no} talebinde siparişsiz açık; çift sayılmasın, talebi kapatın.`,
} as const;

const PARA = Object.fromEntries(Object.entries(LOGO_DOVIZ_TURLERI).map(([k, v]) => [v, k])) as Record<number, string>;
const birimEsit = (a: string | null, b: string | null): boolean =>
  a !== null && b !== null && a.trim().toLocaleUpperCase('tr') === b.trim().toLocaleUpperCase('tr');
// Kuruş hassasiyetinde karşılaştırma (Logo tutarları iki basamaklı yuvarlanır).
const kurus = (m: string): number => Math.round(Number(m) * 100);
// Karşılıksız dövizde null.
export const satinAlmaParaBirimi = (dovizTuru: number | null): string | null => (dovizTuru === null || dovizTuru === 0 ? 'TRY' : PARA[dovizTuru] ?? null);

// Satırların durumu. Açılmış siparişe satır eklerken de bu kullanılır.
export function satinAlmaSatirlari(
  f: SatinAlmaIcerigi, kartlar: SatinAlmaBaglami['kartlar'], terminler: Readonly<Record<string, string | null>> | null,
): SatinAlmaSatiri[] {
  const I = LOGODAN_SATIN_ALMA_ILETILERI;
  const paraBirimi = satinAlmaParaBirimi(f.dovizTuru);
  return f.satirlar.map((s, i): SatinAlmaSatiri => {
    const sira = i + 1;
    const tur = f.satirTurleri[i] ?? null;
    const kart = s.kod === null ? undefined : kartlar.get(s.kod);
    const sevk = s.karsilanan !== null && Number(s.karsilanan) > 0 ? s.karsilanan : '0';
    const kalan = kalanMiktar(s.miktar, sevk);
    const bf = paraBirimi === null ? { fiyat: s.fiyat, eksik: null } : logoBirimFiyati(paraBirimi, f.dovizTuru, s, f.kur);
    const donus = (durum: SatinAlmaSatirDurumu, neden: string | null = null, kalem: SatinAlmaKalemi | null = null): SatinAlmaSatiri => ({
      logoKayitNo: s.logoKayitNo, logoKodu: s.kod, logoAdi: s.ad, malzemeNo: kart?.no ?? null, malzemeKodu: kart?.kod ?? null,
      miktar: s.miktar, sevk, kalan, birim: s.birim, birimFiyat: bf.fiyat, durum, neden, kalem,
    });
    if (tur === null) return donus('okunamadi', I.satirTuruOkunamadi(sira));
    if (tur !== LOGO_SATIR_MALZEME) return donus('malzeme-disi');
    if (kalan === '0') return donus('sevk-edildi');
    if (s.kod === null) return donus('kodsuz', I.kodYok(sira));
    if (kart === undefined) return donus('kart-yok', I.kartYok(s.kod));
    if (!kart.aktif) return donus('kart-pasif', I.kartPasif(s.kod));
    if (!birimEsit(s.birim, kart.birim)) return donus('birim-farkli', I.birim(s.kod, s.birim, kart.birim));
    if (bf.eksik !== null) return donus('fiyatsiz', DOVIZ_FIYATI_ILETILERI[bf.eksik](s.kod, paraBirimi ?? ''));
    if (bf.fiyat === null || !(Number(bf.fiyat) > 0)) return donus('fiyatsiz', I.fiyat(s.kod));
    const t = terminler?.[String(s.logoKayitNo)] ?? null;
    return donus('eslesti', null, {
      malzemeNo: kart.no, miktar: kalan, birimFiyat: bf.fiyat, logoSatirRef: s.logoKayitNo, termin: t !== null && (f.tarih === null || t >= f.tarih) ? t : null,
    });
  });
}
export const eksikSatirMi = (x: SatinAlmaSatiri): boolean => x.neden !== null;

// Fişin tutarını CORE siparişininkinden ayıran durumlar. Logo net tutarı KDV dahildir (SqlOkuma.cs notu): KDV hariç = net - KDV.
function tutarNotlari(f: SatinAlmaIcerigi, satirlar: readonly SatinAlmaSatiri[]): string[] {
  const I = LOGODAN_SATIN_ALMA_ILETILERI;
  const turler = [...new Set(satirlar.flatMap((x, i) => { const t = f.satirTurleri[i] ?? null; return x.durum !== 'malzeme-disi' || t === null ? [] : [SATIR_TURU_ADI[t] ?? `tür ${String(t)}`]; }))];
  const notlar: string[] = [];
  if (f.iskonto !== null && kurus(f.iskonto) !== 0) notlar.push(I.baslikIndirimi);
  if (turler.length > 0) notlar.push(I.malzemeDisi(turler.join(', ')));
  if (notlar.length === 0 && f.net !== null && f.kdv !== null) {
    const toplam = f.satirlar.reduce((t, s) => t + (s.tutar === null ? 0 : kurus(s.tutar)), 0);
    if (Math.abs(kurus(f.net) - kurus(f.kdv) - toplam) > 1) notlar.push(I.toplam);
  }
  return notlar;
}

export function logodanSatinAlmaDegerlendir(
  f: SatinAlmaIcerigi, b: SatinAlmaBaglami, terminler: Readonly<Record<string, string | null>> | null,
): SatinAlmaSonucu {
  const I = LOGODAN_SATIN_ALMA_ILETILERI;
  const paraBirimi = satinAlmaParaBirimi(f.dovizTuru);
  const satirlar = satinAlmaSatirlari(f, b.kartlar, terminler);
  const alinan = satirlar.flatMap((x) => (x.kalem === null ? [] : [x.kalem]));
  const eksikSatir = satirlar.filter(eksikSatirMi).length;
  const bilgiler: string[] = [];
  for (const x of satirlar) {
    const kod = x.logoKodu ?? '';
    if (x.durum === 'sevk-edildi') bilgiler.push(I.sevkEdildi(kod));
    if (x.kalem === null) continue;
    if (x.sevk !== '0') bilgiler.push(I.kismen(kod, x.miktar, x.sevk, x.kalan, x.birim));
    for (const t of b.acikTalepler) if (t.malzemeKodu === x.malzemeKodu) bilgiler.push(I.acikTalep(t.malzemeKodu, t.no));
  }

  const baslik: string[] = [];
  if (f.durum === null) baslik.push(I.durumOkunamadi);
  else if (f.durum === LOGO_SIPARIS_ONERI) baslik.push(I.oneri);
  else if (f.durum !== LOGO_SIPARIS_SEVK_EDILEBILIR) baslik.push(I.durum(f.durum));
  if (f.cariKodu === null) baslik.push(I.cariYok);
  else if (b.firma === null) baslik.push(I.firmaYok(f.cariKodu));
  else if (!b.firma.aktif) baslik.push(I.firmaPasif(b.firma.ad));
  if (f.no === null) baslik.push(I.noYok);
  if (f.tarih === null) baslik.push(I.tarihYok);
  if (paraBirimi === null) baslik.push(I.para(f.dovizTuru ?? 0));
  else if (paraBirimi !== 'TRY' && !(f.kur !== null && Number(f.kur) > 0)) baslik.push(I.kurYok(paraBirimi));
  if (alinan.length > 0 && terminler === null) baslik.push(SATIN_ALMA_SIPARISI_ILETILERI.terminOkunamadi);
  if (alinan.length === 0 && eksikSatir === 0) baslik.push(I.yalnizBilgi);

  const terminYok = terminler !== null && alinan.length > 0 && alinan.every((x) => x.termin === null) ? [I.terminYok] : [];
  const nedenler = [...new Set([...baslik, ...terminYok, ...satirlar.flatMap((x) => x.neden ?? [])])];
  const donus = (durum: SatinAlmaSonucu['durum'], eksikler: string[], govde: SatinAlmaGovdesi | null = null): SatinAlmaSonucu => ({
    durum, eksikler, eksikSatir, bilgiler: [...new Set(bilgiler)], paraBirimi, satirlar,
    acikTalepler: b.acikTalepler.filter((t) => satirlar.some((x) => x.kalem !== null && x.malzemeKodu === t.malzemeKodu)), govde,
  });
  if (b.core !== null) return donus('core', []);
  if (f.iptal) return donus('iptal', [I.iptal]);
  if (satirlar.every((x) => x.durum === 'sevk-edildi')) return donus('alinmaz', [I.acikSatirYok]);
  if (baslik.length > 0 || alinan.length === 0 || b.firma === null || paraBirimi === null || f.no === null) return donus('eksikli', nedenler);
  return donus('alinabilir', nedenler, {
    firmaId: b.firma.id, logoKayitNo: f.logoKayitNo, logoNo: f.no, tarih: f.tarih, paraBirimi, kur: paraBirimi === 'TRY' ? null : f.kur, projeKodu: f.projeKodu,
    satirlar: alinan, notlar: tutarNotlari(f, satirlar),
  });
}

// 4763 (saf): bekleyen fişin ekranda görünen para birimi, tutarı, fiyatları ve termini. Ayna Logo'nun TL tutarını taşır; dövizli fişte alırken
// yazılacak döviz fiyatı gösterilir, tutar boş kalır (TL tutar döviz diye gösterilmez). termin: açık malzeme satırlarının en erkeni.
export function satinAlmaGosterimi(
  f: SatinAlmaIcerigi, terminler: Readonly<Record<string, string | null>> | null,
): { paraBirimi: string | null; net: string | null; termin: string | null; satirlar: { birimFiyat: string | null; tutar: string | null }[] } {
  const paraBirimi = satinAlmaParaBirimi(f.dovizTuru);
  const tl = paraBirimi === 'TRY';
  const termin = f.satirlar.flatMap((s, i) => {
    if (f.satirTurleri[i] !== LOGO_SATIR_MALZEME || kalanMiktar(s.miktar, s.karsilanan ?? '0') === '0') return [];
    const t = terminler?.[String(s.logoKayitNo)] ?? null;
    return t !== null && (f.tarih === null || t >= f.tarih) ? [t] : [];
  }).sort()[0] ?? null;
  return {
    paraBirimi, net: tl ? f.net : null, termin,
    satirlar: f.satirlar.map((s) => ({ birimFiyat: tl ? s.fiyat : paraBirimi === null ? null : logoBirimFiyati(paraBirimi, f.dovizTuru, s, f.kur).fiyat, tutar: tl ? s.tutar : null })),
  };
}

// 4419 S1: otomatik alma (logo-senkron satın alma türü) iletileri ve satır termini.
const KALEM_EKSIGI: Readonly<Record<SatinAlmaSatirDurumu, string | null>> = {
  eslesti: null, 'kart-yok': 'CORE\'da yok', 'kart-pasif': 'CORE\'da pasif', 'birim-farkli': 'Birim farklı', kodsuz: 'Kodsuz', fiyatsiz: 'Fiyat yok',
  'malzeme-disi': 'Malzeme dışı satır', okunamadi: 'Okunamadı', 'sevk-edildi': 'Sevk edilmiş',
};
export const SATIN_ALMA_SIPARISI_ILETILERI = {
  logodaYok: 'Logo\'da bu kayıtla satın alma siparişi bulunamadı.',
  icerikYok: 'Logo içeriği aynada eksik; sonraki turda yeniden okunur.',
  yetkisiz: 'Anahtarı açan kişinin satın alma yazma yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  terminOkunamadi: 'Logo satır terminleri okunamadı (yardımcıda sipariş içeriği kapalı olabilir); sonraki turda yeniden okunur.',
  kalemEksigi: (d: SatinAlmaSatirDurumu | undefined): string | null => (d === undefined ? null : KALEM_EKSIGI[d]),
  // 4430 (Risk 4430-1): ne yapılacağını söyler; satın alma siparişinin elle Logo'dan alınması yoktur.
  devir: (no: string) => `Önceki Logo döneminden devredilmiş olabilir: CORE'da açık sipariş ${no} aynı. Devirse CORE siparişi yeterli; değilse ${no} siparişinin kalanını kapatın ya da iptal edin, fiş ilk görülmesinden sonraki 30 gün içinde sonraki denemede alınır.`,
} as const;
