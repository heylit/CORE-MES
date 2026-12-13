import type { BelgeBolumu, BelgeLogosu, BelgeModeli } from './pdf/belge-pdf.ts';

// 4425 E5: satın alma belgelerinin (Satınalma Sipariş Emri, Teklif Talep Formu) PDF modeli. Sunucu e-postaya eklenen belgeyi buradan
// üretir; alanlar ve hesap 4418'in basılan formuyla aynıdır (istemcide `satin-alma/merkez/siparis-emri.ts`, `istek-formu.ts`; eşliği
// istemci testi sınar). Değeri olmayan alan boş kalır; sıfır, tarih ya da ad uydurulmaz. Saf: veritabanı, saat ve DOM yok.

export interface BelgeBandi { dokNo: string; revTarihi: string; revNo: string; gizlilik: string; uyari: string }

const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const birimFiyatBicimi = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const miktarBicimi = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
export const tutarMetni = (n: number): string => nf2.format(n);
// Kuruşa yuvarlama: tutar ve KDV kalem başına yuvarlanır (basılan formla aynı).
export const yuvarla2 = (n: number): number => Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
export const paraAdi = (c: string): string => (c === 'TRY' ? 'TL' : c);
// YYYY-MM-DD -> GG.AA.YYYY; boş ya da biçimsiz değer boş.
export const belgeTarihi = (g: string | null | undefined): string => (g && /^\d{4}-\d{2}-\d{2}/.test(g) ? `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}` : '');

function kagitBasligi(ad: string, a: BelgeBandi, logo: BelgeLogosu | null): NonNullable<BelgeModeli['kagitBasligi']> {
  return {
    logo, ad,
    kimlik: [
      { etiket: 'Gizlilik', deger: a.gizlilik }, { etiket: 'Dok. No', deger: a.dokNo },
      { etiket: 'Revizyon Tarihi', deger: a.revTarihi }, { etiket: 'Revizyon No', deger: a.revNo },
    ],
  };
}
const altBilgi = (a: BelgeBandi): string | null => ([a.gizlilik, a.uyari].filter((x) => x.trim() !== '').join(' · ') || null);
const sartlar = (l: readonly string[]): BelgeBolumu[] => (l.length === 0 ? [] : [
  { tur: 'baslik', metin: 'Genel şartlar' }, { tur: 'paragraf', metin: l.map((x, i) => `${String(i + 1)}. ${x}`).join('\n') },
]);

// --- Satınalma Sipariş Emri ----------------------------------------------------------------------------------------------------

export type SiparisEmriAyari = BelgeBandi & { teslimYeri: string; kdvOrani: string; sartname: string; genelSartlar: string[] };
export interface SiparisEmriKalemi {
  ad: string; kod: string; ek: string[]; miktar: number | null; birim: string;
  // İskonto düşülmüş net birim fiyat (sipariş para biriminde); fiyatı olmayan kalemde null.
  net: number | null;
  // YYYY-MM-DD; bilinmiyorsa boş.
  teslim: string;
}
export interface SiparisEmriGirdisi {
  siparisNo: string | null; siparisTarihi: string; rfqNo: string | null; talepNo: string;
  tedarikci: { ad: string; kod: string; eposta: string };
  veren: { kurum: string; birim: string; hazirlayan: string; eposta: string };
  odeme: string; paraBirimi: string; teslimYeri: string; not: string;
  kalemler: SiparisEmriKalemi[];
  // Fiyata dahil değilse nakliye (sipariş para biriminde); yoksa null.
  nakliye: number | null;
  // Yüzde; bilinmiyorsa null (KDV boş kalır).
  kdvOrani: number | null;
  // Son onaylayan; onaysız siparişte null. Tarih ve saat çağıranın İstanbul saatine çevirdiği metindir (saf kalsın diye).
  onaylayan: { ad: string; tarih: string; saat: string } | null;
}
export interface SiparisEmriToplami { satirlar: { tutar: number | null; kdv: number | null }[]; ara: number | null; kdv: number | null; genel: number | null }

// Fiyatı ya da miktarı olmayan kalem varsa toplam null (eksik toplam tam sanılmasın).
export function siparisEmriToplami(g: Pick<SiparisEmriGirdisi, 'kalemler' | 'nakliye' | 'kdvOrani'>): SiparisEmriToplami {
  const kdvi = (t: number | null) => (t === null || g.kdvOrani === null ? null : yuvarla2(t * g.kdvOrani / 100));
  const s = g.kalemler.map((k) => {
    const tutar = k.net === null || k.miktar === null ? null : yuvarla2(k.net * k.miktar);
    return { tutar, kdv: kdvi(tutar) };
  });
  const nak = g.nakliye === null ? null : { tutar: yuvarla2(g.nakliye), kdv: kdvi(yuvarla2(g.nakliye)) };
  const hepsi = nak ? [...s, nak] : s;
  const eksik = hepsi.some((x) => x.tutar === null);
  const ara = eksik ? null : yuvarla2(hepsi.reduce((t, x) => t + (x.tutar ?? 0), 0));
  const kdv = eksik || g.kdvOrani === null ? null : yuvarla2(hepsi.reduce((t, x) => t + (x.kdv ?? 0), 0));
  return { satirlar: s, ara, kdv, genel: ara === null || kdv === null ? null : yuvarla2(ara + kdv) };
}

export const SIPARIS_EMRI_BASLIGI = 'SATINALMA SİPARİŞ EMRİ';
const SIPARIS_GIRISI = 'Aşağıda belirtilen malzeme ve hizmetlerin, yazılı fiyat, miktar ve teslim tarihlerine uygun olarak teslim edilmesini rica ederiz.';

export function siparisEmriModeli(g: SiparisEmriGirdisi, a: SiparisEmriAyari, logo: BelgeLogosu | null): BelgeModeli {
  const t = siparisEmriToplami(g);
  const para = paraAdi(g.paraBirimi);
  const sayi = (n: number | null) => (n === null ? '' : `${tutarMetni(n)} ${para}`);
  const oran = g.kdvOrani === null ? '' : miktarBicimi.format(g.kdvOrani);
  const satirlar = g.kalemler.map((k, i) => [
    String(i + 1),
    [k.ad, k.kod, ...k.ek].filter((x) => x.trim() !== '').join('\n'),
    k.miktar === null ? '' : miktarBicimi.format(k.miktar),
    k.birim.toLocaleUpperCase('tr-TR'),
    k.net === null ? '' : birimFiyatBicimi.format(k.net),
    oran,
    t.satirlar[i]?.tutar == null ? '' : tutarMetni(t.satirlar[i]!.tutar!),
    belgeTarihi(k.teslim),
  ]);
  const on = g.onaylayan;
  return {
    baslik: `Satınalma Sipariş Emri ${g.siparisNo ?? ''}`.trim(),
    kagitBasligi: kagitBasligi(SIPARIS_EMRI_BASLIGI, a, logo),
    bilgiler: [
      { etiket: 'Sipariş no', deger: g.siparisNo ?? 'verilince yazılır' }, { etiket: 'Sipariş tarihi', deger: belgeTarihi(g.siparisTarihi) },
      { etiket: 'Teklif talep no', deger: g.rfqNo ?? g.talepNo }, { etiket: 'Para birimi', deger: para },
      { etiket: 'Tedarikçi', deger: [g.tedarikci.ad, g.tedarikci.kod ? `Cari kodu: ${g.tedarikci.kod}` : '', g.tedarikci.eposta].filter(Boolean).join('\n') },
      { etiket: 'Siparişi veren', deger: [g.veren.kurum, [g.veren.birim, g.veren.hazirlayan].filter(Boolean).join(' · '), g.veren.eposta].filter(Boolean).join('\n') },
      { etiket: 'Ödeme planı', deger: g.odeme }, { etiket: 'Teslim yeri', deger: g.teslimYeri },
    ],
    bolumler: [
      { tur: 'paragraf', metin: SIPARIS_GIRISI },
      {
        tur: 'tablo',
        sutunlar: [
          { baslik: 'No', oran: 0.4 }, { baslik: 'Malzeme / hizmet tanımı ve kodu', oran: 3.2 }, { baslik: 'Miktar', oran: 0.9, hiza: 'sag' },
          { baslik: 'Birim', oran: 0.7 }, { baslik: 'Birim fiyat', oran: 1.1, hiza: 'sag' }, { baslik: 'KDV %', oran: 0.6, hiza: 'sag' },
          { baslik: 'Tutar', oran: 1.2, hiza: 'sag' }, { baslik: 'Teslim tarihi', oran: 1 },
        ],
        satirlar,
        toplamlar: [
          ...(g.nakliye === null ? [] : [{ etiket: 'Nakliye', deger: sayi(yuvarla2(g.nakliye)) }]),
          { etiket: 'Ara toplam', deger: sayi(t.ara) }, { etiket: 'KDV', deger: sayi(t.kdv) }, { etiket: 'Genel toplam', deger: sayi(t.genel) },
        ],
      },
      ...(g.not.trim() === '' ? [] : [{ tur: 'baslik', metin: 'Sipariş notu' } as const, { tur: 'paragraf', metin: g.not } as const]),
      ...(a.sartname.trim() === '' ? [] : [{ tur: 'paragraf', metin: a.sartname } as const]),
      ...sartlar(a.genelSartlar),
    ],
    imzalar: [
      ['Hazırlayan', g.veren.hazirlayan, g.veren.birim].filter(Boolean).join('\n'),
      on ? `Onaylayan\n${on.ad}\n${on.tarih} ${on.saat}` : 'Onaylayan\n—',
      'Tedarikçi teyidi\nKaşe / İmza · 7 gün içinde',
    ],
    altBilgi: altBilgi(a),
  };
}

// --- Teklif Talep Formu --------------------------------------------------------------------------------------------------------

export type TeklifTalebiAyari = BelgeBandi & { genelSartlar: string[] };
export type IstekAlani = 'TEDARIKCI' | 'YETKILI' | 'TALEP_NO' | 'KONU' | 'IHTIYAC' | 'SON_TARIH' | 'FIRMA';
export type IstekDegerleri = Partial<Record<IstekAlani, string>>;
const ALAN_ADLARI: ReadonlySet<string> = new Set<IstekAlani>(['TEDARIKCI', 'YETKILI', 'TALEP_NO', 'KONU', 'IHTIYAC', 'SON_TARIH', 'FIRMA']);

// Yer tutucuları doldurur; değeri boş alanın geçtiği satır düşer. Tanınmayan yer tutucu olduğu gibi kalır (yazım hatası görünsün).
export function istekMetniDoldur(metin: string, d: IstekDegerleri): string {
  return metin.split('\n').flatMap((satir) => {
    let eksik = false;
    const dolu = satir.replace(/\{([A-Z_]+)\}/g, (tam, ad: string) => {
      if (!ALAN_ADLARI.has(ad)) return tam;
      const v = (d[ad as IstekAlani] ?? '').trim();
      if (v === '') eksik = true;
      return v;
    });
    return eksik ? [] : [dolu];
  }).join('\n');
}

export interface TeklifTalebiKalemi { ad: string; kod: string; ek: string[]; miktar: number | null; birim: string }
export interface TeklifTalebiGirdisi {
  baslik: string; rfqNo: string | null; talepNo: string; konu: string;
  // YYYY-MM-DD; boş olabilir.
  tarih: string; sonTarih: string; ihtiyac: string;
  tedarikci: { ad: string; yetkili: string; eposta: string };
  kurum: { unvan: string; antet: string[] };
  giris: string; kapanis: string; alt: string; istenenler: string[]; imzalar: string[];
  kalemler: TeklifTalebiKalemi[];
}
const TEKLIF_KOSULLARI = ['Para birimi (TL / USD / EUR / Diğer)', 'Ödeme planı / vade', 'Teslim şekli ve yeri', 'Teklif geçerlilik tarihi', 'Garanti / menşe'] as const;

export function teklifTalebiModeli(g: TeklifTalebiGirdisi, a: TeklifTalebiAyari, logo: BelgeLogosu | null): BelgeModeli {
  const d: IstekDegerleri = {
    TEDARIKCI: g.tedarikci.ad, YETKILI: g.tedarikci.yetkili || (g.tedarikci.ad ? `${g.tedarikci.ad} yetkilisi` : ''), TALEP_NO: g.talepNo,
    KONU: g.konu, IHTIYAC: belgeTarihi(g.ihtiyac), SON_TARIH: belgeTarihi(g.sonTarih), FIRMA: g.kurum.unvan,
  };
  const giris = istekMetniDoldur(g.giris, d);
  const kapanis = istekMetniDoldur(g.kapanis, d);
  const alt = istekMetniDoldur(g.alt, d);
  const paragraf = (metin: string): BelgeBolumu[] => (metin.trim() === '' ? [] : [{ tur: 'paragraf', metin }]);
  return {
    baslik: `${g.baslik} ${g.rfqNo ?? g.talepNo}`,
    kagitBasligi: kagitBasligi(g.baslik.toLocaleUpperCase('tr-TR'), a, logo),
    bilgiler: [
      { etiket: 'Teklif talep no', deger: g.rfqNo ?? g.talepNo }, { etiket: 'Tarih', deger: belgeTarihi(g.tarih) },
      { etiket: 'Son teklif tarihi', deger: belgeTarihi(g.sonTarih) }, { etiket: 'İstenen teslim', deger: belgeTarihi(g.ihtiyac) },
      { etiket: 'Tedarikçi', deger: [g.tedarikci.ad, g.tedarikci.yetkili ? `Yetkili: ${g.tedarikci.yetkili}` : '', g.tedarikci.eposta].filter(Boolean).join('\n') },
      { etiket: 'Teklifi isteyen', deger: [g.kurum.unvan, ...g.kurum.antet].filter(Boolean).join('\n') },
    ],
    bolumler: [
      ...paragraf(giris),
      {
        tur: 'tablo',
        sutunlar: [
          { baslik: 'No', oran: 0.4 }, { baslik: 'Malzeme / hizmet tanımı ve kodu', oran: 3 }, { baslik: 'Miktar', oran: 0.9, hiza: 'sag' },
          { baslik: 'Birim', oran: 0.7 }, { baslik: 'Birim fiyat', oran: 1 }, { baslik: 'KDV %', oran: 0.6 }, { baslik: 'Teklif edilen termin', oran: 1 },
          { baslik: 'Tutar', oran: 1 },
        ],
        satirlar: g.kalemler.map((k, i) => [
          String(i + 1), [k.ad, k.kod, ...k.ek].filter((x) => x.trim() !== '').join('\n'),
          k.miktar === null ? '' : miktarBicimi.format(k.miktar), k.birim.toLocaleUpperCase('tr-TR'), '', '', '', '',
        ]),
        toplamlar: [{ etiket: 'Ara toplam', deger: '' }, { etiket: 'KDV', deger: '' }, { etiket: 'Genel toplam', deger: '' }],
      },
      { tur: 'paragraf', metin: 'Birim fiyat, KDV, teklif edilen termin ve tutar sütunları tedarikçi tarafından doldurulur.' },
      { tur: 'baslik', metin: 'Teklif koşulları (tedarikçi doldurur)' },
      { tur: 'liste', satirlar: [...TEKLIF_KOSULLARI, ...g.istenenler.map((x) => istekMetniDoldur(x, d))].filter((x) => x.trim() !== '').map((etiket) => ({ etiket, deger: '' })) },
      ...sartlar(a.genelSartlar),
      ...paragraf(kapanis),
      ...paragraf(alt),
    ],
    imzalar: ['Tedarikçi onayı\nAd Soyad / Unvan, Tarih\nKaşe / İmza', ...g.imzalar.filter((x) => x.trim() !== '').map((x) => `${x}\nİmza / tarih`)],
    altBilgi: altBilgi(a),
  };
}

