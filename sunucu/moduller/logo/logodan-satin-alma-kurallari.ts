import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import { sayiMetni } from './belge-icerigi.ts';
import { DOVIZ_FIYATI_ILETILERI, LOGO_DOVIZ_TURLERI, logoBirimFiyati } from './kurallar.ts';
import type { AlmaKarti } from './logodan-alma-kurallari.ts';
import { kalanMiktar } from './logodan-talep-alma-kurallari.ts';

// 4419 (saf): Logo satın alma siparişinin CORE'a alınabilirliği (senkron ve önizleme aynı kuralı kullanır). Eşleşme kartların kuralıdır:
// tedarikçi = firmanın Logo cari kodu, kalem = CORE kartının Logo kodu. Firma ve kart bu akışta açılmaz; eksik olan fiş alınmaz,
// nedenleriyle salt okunur kalır. Satıra Logo miktarı eksi Logo'da sevk edilen alınır; tamamen sevk edilmiş satır alınmaz.
// Yalnız "sevk edilebilir" fiş ve yalnız malzeme satırı alınır; indirim, masraf, promosyon ve hizmet satırı ya da başlık indirimi olan,
// satır toplamı Logo net tutarıyla tutmayan fiş alınmaz (tutar CORE'da Logo'dan farklı görünmesin).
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
export interface SatinAlmaSatiri {
  logoKayitNo: number; logoKodu: string | null; logoAdi: string | null; malzemeNo: number | null; malzemeKodu: string | null;
  miktar: string; sevk: string; kalan: string; birim: string | null; birimFiyat: string | null; durum: SatinAlmaSatirDurumu;
}
export interface SatinAlmaGovdesi {
  firmaId: number; logoKayitNo: number; logoNo: string; tarih: string | null; paraBirimi: string; kur: string | null; projeKodu: string | null;
  satirlar: { malzemeNo: number; miktar: string; birimFiyat: string; logoSatirRef: number }[];
}
export interface SatinAlmaSonucu {
  durum: 'alinabilir' | 'eksikli' | 'core' | 'iptal';
  eksikler: string[];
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
  para: (tur: number) => `Logo döviz türü ${tur} CORE'da karşılıksız (yalnız TL, USD, EUR).`,
  kurYok: (para: string) => `${para} siparişte Logo kuru yok.`,
  durumOkunamadi: 'Logo sipariş durumu okunamadı; Logo yardımcısı güncel olmayabilir.',
  oneri: "Logo'da öneri durumunda; sevk edilebilir yapılınca alınır.",
  durum: (d: number) => `Logo sipariş durumu ${d}; yalnız sevk edilebilir sipariş alınır.`,
  satirTuruOkunamadi: (sira: number) => `${sira}. satırın Logo satır türü okunamadı.`,
  malzemeDisi: (sira: number, tur: string) => `${sira}. satır ${tur} satırı; CORE siparişi yalnız malzeme satırı tutar. Logo'da tutarı satır fiyatına işleyin.`,
  kodYok: (sira: number) => `${sira}. satırda malzeme kodu yok.`,
  kartYok: (kod: string) => `Malzeme ${kod} CORE'da yok. Logo geçişinden alın.`,
  kartPasif: (kod: string) => `Malzeme ${kod} CORE'da aktif değil.`,
  birim: (kod: string, logo: string | null, core: string | null) => `Malzeme ${kod}: Logo birimi ${logo ?? '-'}, CORE kartının birimi ${core ?? '-'}; birimler aynı olmalı.`,
  fiyat: (kod: string) => `Malzeme ${kod}: Logo'da birim fiyat yok.`,
  baslikIndirimi: "Siparişte başlık indirimi var; CORE siparişi indirimi tutmaz. Logo'da indirimi satır fiyatına işleyin.",
  toplam: (satir: string, logo: string) => `Satır toplamı ${satir}, Logo net tutarı (KDV hariç) ${logo}; tutmuyor.`,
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
const paraMetni = (k: number): string => sayiMetni(k / 100) ?? '0';

export function logodanSatinAlmaDegerlendir(f: SatinAlmaIcerigi, b: SatinAlmaBaglami): SatinAlmaSonucu {
  const I = LOGODAN_SATIN_ALMA_ILETILERI;
  const eksikler: string[] = [];
  const bilgiler: string[] = [];
  const alinan: SatinAlmaGovdesi['satirlar'] = [];
  let satirToplami = 0;
  const paraBirimi = f.dovizTuru === null || f.dovizTuru === 0 ? 'TRY' : PARA[f.dovizTuru] ?? null;
  const satirlar = f.satirlar.map((s, i): SatinAlmaSatiri => {
    const sira = i + 1;
    const tur = f.satirTurleri[i] ?? null;
    const kart = s.kod === null ? undefined : b.kartlar.get(s.kod);
    const sevk = s.karsilanan !== null && Number(s.karsilanan) > 0 ? s.karsilanan : '0';
    const kalan = kalanMiktar(s.miktar, sevk);
    const bf = paraBirimi === null ? { fiyat: s.fiyat, eksik: null } : logoBirimFiyati(paraBirimi, f.dovizTuru, s, f.kur);
    const ortak = {
      logoKayitNo: s.logoKayitNo, logoKodu: s.kod, logoAdi: s.ad, malzemeNo: kart?.no ?? null, malzemeKodu: kart?.kod ?? null,
      miktar: s.miktar, sevk, kalan, birim: s.birim, birimFiyat: bf.fiyat,
    };
    if (tur === null) { eksikler.push(I.satirTuruOkunamadi(sira)); return { ...ortak, durum: 'okunamadi' }; }
    if (tur !== LOGO_SATIR_MALZEME) { eksikler.push(I.malzemeDisi(sira, SATIR_TURU_ADI[tur] ?? `tür ${String(tur)}`)); return { ...ortak, durum: 'malzeme-disi' }; }
    if (s.tutar !== null) satirToplami += kurus(s.tutar);
    const kod = s.kod ?? `${String(sira)}. satır`;
    if (kalan === '0') { bilgiler.push(I.sevkEdildi(kod)); return { ...ortak, durum: 'sevk-edildi' }; }
    if (s.kod === null) { eksikler.push(I.kodYok(sira)); return { ...ortak, durum: 'kodsuz' }; }
    if (kart === undefined) { eksikler.push(I.kartYok(s.kod)); return { ...ortak, durum: 'kart-yok' }; }
    if (!kart.aktif) { eksikler.push(I.kartPasif(s.kod)); return { ...ortak, durum: 'kart-pasif' }; }
    if (!birimEsit(s.birim, kart.birim)) { eksikler.push(I.birim(s.kod, s.birim, kart.birim)); return { ...ortak, durum: 'birim-farkli' }; }
    if (bf.eksik !== null) { eksikler.push(DOVIZ_FIYATI_ILETILERI[bf.eksik](s.kod, paraBirimi ?? '')); return { ...ortak, durum: 'fiyatsiz' }; }
    if (bf.fiyat === null || !(Number(bf.fiyat) > 0)) { eksikler.push(I.fiyat(s.kod)); return { ...ortak, durum: 'fiyatsiz' }; }
    if (sevk !== '0') bilgiler.push(I.kismen(s.kod, s.miktar, sevk, kalan, s.birim));
    for (const t of b.acikTalepler) if (t.malzemeKodu === kart.kod) bilgiler.push(I.acikTalep(kart.kod, t.no));
    alinan.push({ malzemeNo: kart.no, miktar: kalan, birimFiyat: bf.fiyat, logoSatirRef: s.logoKayitNo });
    return { ...ortak, durum: 'eslesti' };
  });

  if (f.cariKodu === null) eksikler.unshift(I.cariYok);
  else if (b.firma === null) eksikler.unshift(I.firmaYok(f.cariKodu));
  else if (!b.firma.aktif) eksikler.unshift(I.firmaPasif(b.firma.ad));
  if (f.no === null) eksikler.push(I.noYok);
  if (paraBirimi === null) eksikler.push(I.para(f.dovizTuru ?? 0));
  else if (paraBirimi !== 'TRY' && !(f.kur !== null && Number(f.kur) > 0)) eksikler.push(I.kurYok(paraBirimi));
  if (f.durum === null) eksikler.push(I.durumOkunamadi);
  else if (f.durum === LOGO_SIPARIS_ONERI) eksikler.push(I.oneri);
  else if (f.durum !== LOGO_SIPARIS_SEVK_EDILEBILIR) eksikler.push(I.durum(f.durum));
  if (f.iskonto !== null && kurus(f.iskonto) !== 0) eksikler.push(I.baslikIndirimi);
  // Logo net tutarı KDV dahildir (SqlOkuma.cs notu): KDV hariç = net - KDV. İkisi de okunabiliyorsa satır toplamıyla tutmalı.
  if (f.net !== null && f.kdv !== null) {
    const logo = kurus(f.net) - kurus(f.kdv);
    if (Math.abs(logo - satirToplami) > 1) eksikler.push(I.toplam(paraMetni(satirToplami), paraMetni(logo)));
  }
  if (satirlar.every((s) => s.durum === 'sevk-edildi')) eksikler.push(I.acikSatirYok);

  const acikTalepler = b.acikTalepler.filter((t) => alinan.some((a) => b.kartlar.get(t.malzemeKodu)?.no === a.malzemeNo));
  const durum = b.core !== null ? 'core' : f.iptal ? 'iptal' : eksikler.length > 0 ? 'eksikli' : 'alinabilir';
  if (f.iptal && b.core === null) eksikler.unshift(I.iptal);
  const govde = durum === 'alinabilir' && b.firma !== null && paraBirimi !== null && f.no !== null
    ? { firmaId: b.firma.id, logoKayitNo: f.logoKayitNo, logoNo: f.no, tarih: f.tarih, paraBirimi, kur: paraBirimi === 'TRY' ? null : f.kur, projeKodu: f.projeKodu, satirlar: alinan }
    : null;
  return { durum, eksikler: [...new Set(eksikler)], bilgiler: [...new Set(bilgiler)], paraBirimi, satirlar, acikTalepler, govde };
}

// 4419 S1: otomatik alma (logo-senkron satın alma türü) iletileri ve satır termini.
const KALEM_EKSIGI: Readonly<Record<SatinAlmaSatirDurumu, string | null>> = {
  eslesti: null, 'kart-yok': 'CORE\'da yok', 'kart-pasif': 'Kart pasif', 'birim-farkli': 'Birim farklı', kodsuz: 'Kodsuz', fiyatsiz: 'Fiyat yok',
  'malzeme-disi': 'Malzeme dışı satır', okunamadi: 'Okunamadı', 'sevk-edildi': 'Sevk edilmiş',
};
export const SATIN_ALMA_SIPARISI_ILETILERI = {
  logodaYok: 'Logo\'da bu kayıtla satın alma siparişi bulunamadı.',
  icerikYok: 'Logo içeriği aynada eksik; sonraki turda yeniden okunur.',
  yetkisiz: 'Anahtarı açan kişinin satın alma yazma yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  terminOkunamadi: 'Logo satır terminleri okunamadı (yardımcıda sipariş içeriği kapalı olabilir); sonraki turda yeniden okunur.',
  terminYok: (kod: string) => `${kod}: Logo'da teslim tarihi yok; Logo'da satırın teslim tarihini girin.`,
  terminOnce: (kod: string, termin: string) => `${kod}: Logo teslim tarihi ${termin.split('-').reverse().join('.')} sipariş tarihinden önce.`,
  kalemEksigi: (d: SatinAlmaSatirDurumu | undefined): string | null => (d === undefined ? null : KALEM_EKSIGI[d]),
  // 4430 (Risk 4430-1): ne yapılacağını söyler; satın alma siparişinin elle Logo'dan alınması yoktur.
  devir: (no: string) => `Önceki Logo döneminden devredilmiş olabilir: CORE'da açık sipariş ${no} aynı. Devirse CORE siparişi yeterli; değilse ${no} siparişinin kalanını kapatın ya da iptal edin, fiş ilk görülmesinden sonraki 30 gün içinde sonraki denemede alınır.`,
} as const;

// Alınacak her satırın termini Logo satır teslim tarihidir (ORFLINE.DUEDATE); CORE'da teslim tarihsiz sipariş açılmaz (2433-4 a) ve
// tarih sipariş tarihinden önce olamaz (satin_alma_siparis_beklenen_sonra). Terminler okunamadıysa (null) tek eksik yazılır.
export function satinAlmaTerminleri(
  d: Pick<SatinAlmaSonucu, 'satirlar' | 'govde'>, terminler: Readonly<Record<string, string | null>> | null, tarih: string | null,
): { eksikler: string[]; satirlar: Map<number, string> } {
  const satirlar = new Map<number, string>();
  const alinan = d.satirlar.filter((x) => x.durum === 'eslesti');
  if (alinan.length === 0) return { eksikler: [], satirlar };
  if (terminler === null) return { eksikler: [SATIN_ALMA_SIPARISI_ILETILERI.terminOkunamadi], satirlar };
  const eksikler: string[] = [];
  for (const x of alinan) {
    const kod = x.malzemeKodu ?? x.logoKodu ?? String(x.logoKayitNo);
    const t = terminler[String(x.logoKayitNo)] ?? null;
    if (t === null) eksikler.push(SATIN_ALMA_SIPARISI_ILETILERI.terminYok(kod));
    else if (tarih !== null && t < tarih) eksikler.push(SATIN_ALMA_SIPARISI_ILETILERI.terminOnce(kod, t));
    else satirlar.set(x.logoKayitNo, t);
  }
  return { eksikler, satirlar };
}
