import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LOGODAN_TALEP_SATIR_DURUMLARI, LogodanTalepKaydi } from '#paylasilan/sozlesme/logo.ts';
import type { AlmaKarti } from './logodan-alma-kurallari.ts';

// 4268 (saf): Logo talep fişinin CORE satın alma talebine alınabilirliği. Kalem = CORE kartının Logo kodu (eşlemesi yoksa aynı stok kodu,
// satış almasındaki kural); kart satın alma talebine uygun olmalı (malzeme talebi), birim aynı olmalı. Miktar Logo miktarı eksi karşılanan;
// kalanı olmayan satır alınmaz (eksik sayılmaz). Proje = aynı kodlu etkin CORE projesi; yoksa talep projesiz açılır (bilgi).
// 4667: satır Logo türüyle eşlenir: malzeme satırı (0) malzeme talebine uygun karta, hizmet satırı (4) alınan hizmet kartına bağlanır; aynı kodlu
// başka türde kart uygun değil sayılır. Türü okunamayan (eski yardımcı) ya da malzeme/hizmet olmayan satır alınmaz (malzeme tahmin edilmez).

export interface TalepAlmaBaglami {
  // Logo malzeme kodu -> CORE kartı.
  kartlar: ReadonlyMap<string, AlmaKarti>;
  // CORE kart no -> talebe uygun değilse nedeni (null uygun): malzeme satırı için ve (4667) hizmet satırı için.
  kartReddi: ReadonlyMap<number, string | null>;
  hizmetKartReddi: ReadonlyMap<number, string | null>;
  core: { talepId: string; no: string } | null;
  proje: { id: number; kod: string } | null;
  // 4430: önceki dönemden devredilmiş olabileceği açık CORE talebinin numarası (bilgi; otomatik almada "bekliyor").
  devir?: string | null;
}
export interface TalepAlmaSonucu {
  kayit: LogodanTalepKaydi;
  // Alınabilir fişte açılacak kalemler (Logo satır sırasıyla) ve proje.
  kalemler: { malzemeNo: number; miktar: string; logoSatirRef: number; hizmet: boolean }[] | null;
  projeId: number | null;
  // 4763 (otomatik alma): eksiği olan fişte de CORE'a girebilen kalemler; eksiği giderilince girecek satırlar ve nedenleri. Malzeme ya da
  // hizmet olmayan satır hiç girmeyeceğinden eksik sayılmaz.
  eslesenler: { malzemeNo: number; miktar: string; logoSatirRef: number; hizmet: boolean }[];
  eksikSatir: number;
  eksikNedenleri: string[];
}

export const LOGODAN_TALEP_ILETILERI_KURAL = {
  kodYok: (sira: number) => `${sira}. satırda malzeme kodu yok.`,
  kartYok: (kod: string) => `Malzeme ${kod} CORE'da yok. Önce Logo geçişinden alın.`,
  hizmetKartYok: (kod: string) => `Hizmet ${kod} CORE'da yok. Önce Logo geçişinden alın.`,
  kartUygunDegil: (kod: string, neden: string) => `Malzeme ${kod}: ${neden}`,
  hizmetKartUygunDegil: (kod: string, neden: string) => `Hizmet ${kod}: ${neden}`,
  turOkunamadi: (sira: number) => `${sira}. satırın Logo satır türü okunamadı; Logo yardımcısı güncellenmeli.`,
  turDisi: (sira: number, tur: number) => `${sira}. satır Logo satır türü ${tur}; yalnız malzeme ve hizmet satırı alınır.`,
  birim: (kod: string, logo: string | null, core: string | null) => `Malzeme ${kod}: Logo birimi ${logo ?? '-'}, CORE kartının birimi ${core ?? '-'}; birimler aynı olmalı.`,
  acikSatirYok: 'Fişte alınacak satır yok (hepsi karşılanmış).',
  iptal: 'Talep fişi Logo\'da iptal edilmiş; alınmaz.',
  noYok: 'Talep fişinin Logo numarası yok.',
  projeYok: (kod: string) => `Proje ${kod} CORE'da yok ya da etkin değil; talep projesiz açılır.`,
  kismen: (sira: number, miktar: string, karsilanan: string, kalan: string, birim: string | null) =>
    `${sira}. satır Logo'da ${miktar}${birim === null ? '' : ` ${birim}`} istenmiş, ${karsilanan} karşılanmış; kalan ${kalan} alınır.`,
} as const;

// Logo DEMANDLINE.LINETYPE (4667; yardımcının yazdığı değerler).
export const LOGO_TALEP_SATIRI = { malzeme: 0, hizmet: 4 } as const;
// Satırlardan biri türü okunmamışsa (eski yardımcının içeriği) içerik yeniden okunmalıdır.
export const talepTuruOkunmamisMi = (f: Pick<LogoBelgeIcerigi, 'satirlar'>): boolean => f.satirlar.some((s) => s.satirTuru == null);

const birimEsit = (a: string | null, b: string | null): boolean =>
  a !== null && b !== null && a.trim().toLocaleUpperCase('tr') === b.trim().toLocaleUpperCase('tr');
// Talep kalemi numeric(18,4): kalan dört basamakta yuvarlanır, sondaki sıfırlar atılır.
export function kalanMiktar(miktar: string, karsilanan: string | null): string {
  const k = Math.round((Number(miktar) - Number(karsilanan ?? '0')) * 10000) / 10000;
  return k > 0 ? String(k) : '0';
}

export function logodanTalepDegerlendir(f: LogoBelgeIcerigi, b: TalepAlmaBaglami): TalepAlmaSonucu {
  const eksikler: string[] = [];
  const eksikNedenleri: string[] = [];
  const bilgiler: string[] = [];
  const kalemler: { malzemeNo: number; miktar: string; logoSatirRef: number; hizmet: boolean }[] = [];
  const I = LOGODAN_TALEP_ILETILERI_KURAL;
  const eksik = (neden: string): void => { eksikler.push(neden); eksikNedenleri.push(neden); };
  const satirlar: LogodanTalepKaydi['satirlar'] = f.satirlar.map((s, i) => {
    const sira = i + 1;
    const karsilanan = s.karsilanan !== null && Number(s.karsilanan) > 0 ? s.karsilanan : '0';
    const kalan = kalanMiktar(s.miktar, karsilanan);
    const tur = s.satirTuru ?? null;
    const bilinen = tur === LOGO_TALEP_SATIRI.malzeme || tur === LOGO_TALEP_SATIRI.hizmet;
    const hizmet = tur === LOGO_TALEP_SATIRI.hizmet;
    const kart = s.kod === null || !bilinen ? undefined : b.kartlar.get(s.kod);
    const ortak = {
      logoKayitNo: s.logoKayitNo, logoKodu: s.kod, logoAdi: s.ad, malzemeNo: kart?.no ?? null, malzemeKodu: kart?.kod ?? null, malzemeAdi: kart?.ad ?? null,
      miktar: s.miktar, karsilanan, kalan, birim: s.birim, satirTuru: tur,
    };
    if (kalan === '0') return { ...ortak, durum: 'karsilandi' as const };
    if (tur === null) { eksik(I.turOkunamadi(sira)); return { ...ortak, durum: 'tur-okunamadi' as const }; }
    if (!bilinen) { eksikler.push(I.turDisi(sira, tur)); return { ...ortak, durum: 'tur-disi' as const }; }
    if (s.kod === null) { eksik(I.kodYok(sira)); return { ...ortak, durum: 'kodsuz' as const }; }
    if (kart === undefined) { eksik(hizmet ? I.hizmetKartYok(s.kod) : I.kartYok(s.kod)); return { ...ortak, durum: 'kart-yok' as const }; }
    const red = (hizmet ? b.hizmetKartReddi : b.kartReddi).get(kart.no) ?? null;
    if (red !== null) { eksik(hizmet ? I.hizmetKartUygunDegil(s.kod, red) : I.kartUygunDegil(s.kod, red)); return { ...ortak, durum: 'kart-uygun-degil' as const }; }
    if (!birimEsit(s.birim, kart.birim)) { eksik(I.birim(s.kod, s.birim, kart.birim)); return { ...ortak, durum: 'birim-farkli' as const }; }
    if (karsilanan !== '0') bilgiler.push(I.kismen(sira, s.miktar, karsilanan, kalan, s.birim));
    kalemler.push({ malzemeNo: kart.no, miktar: kalan, logoSatirRef: s.logoKayitNo, hizmet });
    return { ...ortak, durum: 'eslesti' as const };
  });
  const eksikSatir = eksikNedenleri.length;
  if (f.no === null) eksik(I.noYok);
  if (eksikler.length === 0 && kalemler.length === 0) eksikler.push(I.acikSatirYok);
  if (f.projeKodu !== null && b.proje === null) bilgiler.push(I.projeYok(f.projeKodu));
  if (b.devir != null && b.core === null) bilgiler.push(SATIN_ALMA_TALEBI_ILETILERI.devir(b.devir));
  const durum = f.iptal ? 'iptal' : b.core !== null ? 'core' : eksikler.length > 0 ? 'eksikli' : 'alinabilir';
  if (f.iptal) eksikler.unshift(I.iptal);
  const kayit: LogodanTalepKaydi = {
    logoKayitNo: f.logoKayitNo, no: f.no ?? `#${String(f.logoKayitNo)}`, tarih: f.tarih, projeKodu: f.projeKodu, proje: b.proje, durum, core: b.core,
    eksikler, bilgiler, satirlar,
  };
  return {
    kayit, kalemler: durum === 'alinabilir' ? kalemler : null, projeId: durum === 'alinabilir' || durum === 'eksikli' ? (b.proje?.id ?? null) : null,
    eslesenler: kalemler, eksikSatir, eksikNedenleri,
  };
}

// 4419 S3 (SENKRON): Logo talep fişinin otomatik alınması. Talepte cari yoktur: çift sayım şüphesi (kesin cevaplar 2) fiş numarasının CORE
// talep numarası olması ya da sonucu bilinmeyen herhangi bir CORE talep gönderimidir.
const TALEP_KALEM_EKSIGI: Readonly<Record<(typeof LOGODAN_TALEP_SATIR_DURUMLARI)[number], string | null>> = {
  eslesti: null, karsilandi: 'Karşılanmış', kodsuz: 'Kodsuz', 'kart-yok': 'CORE\'da yok', 'kart-uygun-degil': 'Talebe uygun değil', 'birim-farkli': 'Birim farklı',
  'tur-okunamadi': 'Logo yardımcısı güncellenmeli', 'tur-disi': 'Malzeme ya da hizmet değil',
};
export const SATIN_ALMA_TALEBI_ILETILERI = {
  logodaYok: 'Logo\'da bu kayıtla talep fişi bulunamadı.',
  icerikYok: 'Logo içeriği aynada eksik; sonraki turda yeniden okunur.',
  yetkisiz: 'Anahtarı açan kişinin satın alma yazma yetkisi yok; anahtarı yetkili biri yeniden açmalı.',
  numaraCoreda: 'Bu numara CORE\'da bir talebin numarası: CORE\'un gönderdiği ama bağlanmamış fiş olabilir. Logo gönderimi sayfasında elle bağlayın.',
  bilinmeyenGonderim: 'Sonucu bilinmeyen bir CORE talep gönderimi var; çift sayılmasın diye gönderimin sonucu bekleniyor.',
  kalemEksigi: (d: (typeof LOGODAN_TALEP_SATIR_DURUMLARI)[number] | undefined): string | null => (d === undefined ? null : TALEP_KALEM_EKSIGI[d]),
  // 4430 (Risk 4430-1): ne yapılacağını söyler; elle alma ("Logo'dan al") açık kalır.
  devir: (no: string) => `Önceki Logo döneminden devredilmiş olabilir: CORE'da açık talep ${no} aynı. Devirse CORE talebi yeterli; değilse ${no} talebini kapatın ya da Talepler'de "Logo'dan al" ile elle alın.`,
} as const;
export function talepBekler(d: { numaraCoreda: boolean; bilinmeyenGonderimVar: boolean }): string[] {
  const I = SATIN_ALMA_TALEBI_ILETILERI;
  return [...(d.numaraCoreda ? [I.numaraCoreda] : []), ...(d.bilinmeyenGonderimVar ? [I.bilinmeyenGonderim] : [])];
}
