// 4886 D4a: yönetim belgelerinin zod taşımayan sabitleri ve dosya adı okuma; istemci değer olarak buradan alır.

import { aramaSade } from '../kayit-aramasi.ts';

export const YONETIM_BELGESI_TURLERI = [
  'el-kitabi', 'yonetim-dokumani', 'ana-surec', 'organizasyon-semasi', 'kilavuz', 'prosedur', 'talimat', 'liste', 'plan', 'rapor', 'sablon', 'proses', 'is-akisi',
  'form', 'diger',
] as const;
export type YonetimBelgesiTuru = (typeof YONETIM_BELGESI_TURLERI)[number];
export const YONETIM_BELGESI_TUR_ADLARI: Readonly<Record<YonetimBelgesiTuru, string>> = {
  'el-kitabi': 'El kitabı', 'yonetim-dokumani': 'Yönetim dokümanı', 'ana-surec': 'Ana süreç', 'organizasyon-semasi': 'Organizasyon şeması', kilavuz: 'Kılavuz',
  prosedur: 'Prosedür', talimat: 'Talimat', liste: 'Liste', plan: 'Plan', rapor: 'Rapor', sablon: 'Şablon', proses: 'Proses', 'is-akisi': 'İş akışı',
  form: 'Form', diger: 'Diğer',
};

export const YONETIM_SURUM_DURUMLARI = ['taslak', 'onay-bekliyor', 'yayinda', 'eski'] as const;
export const YONETIM_BELGESI_AZAMI_BAYT = 50 * 1024 * 1024;
// 5680 (ADR 0030 eki): PDF ekranda açılır, Word, Excel ve PowerPoint indirilir. Bir sürümde en çok bir PDF ve bir düzenlenebilir dosya durur.
export const YONETIM_DOSYA_TURLERI = ['pdf', 'docx', 'xlsx', 'pptx'] as const;
export type YonetimDosyaTuru = (typeof YONETIM_DOSYA_TURLERI)[number];
export const YONETIM_DOSYA_TUR_ADLARI: Readonly<Record<YonetimDosyaTuru, string>> = { pdf: 'PDF', docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' };
export const YONETIM_DOSYA_ADI_AZAMI = 120;
export const YONETIM_YUKLEME_SATIRI = 300;

// Şirketin kendi formunu hazırlayan yürürlüğe alır; öteki türlerin sürümünü Genel Müdür Yardımcısı yayımlar (5680 a).
export const dogrudanYururluk = (tur: YonetimBelgesiTuru): boolean => tur === 'form';
// Kâğıtta zaten yürürlükte olduğu beyan edilen prosedür ve talimatın yalnız ilk sürümü onaysız yazılır.
export const kagittanAlinir = (tur: YonetimBelgesiTuru): boolean => tur === 'prosedur' || tur === 'talimat';

// Aynı kod sayılma ölçüsü; veritabanındaki tekil dizinin kuralıdır: harf büyüklüğü, Türkçe harf ve boşluk fark etmez, nokta ve tire eder.
export const numaraAnahtari = (numara: string): string => aramaSade(numara).replaceAll(' ', '');

// Numaradaki tür kodu ("X.URT.PR.001"): yeni numara bununla verilir. Okurken yalnız öneridir, kişi değiştirir.
export const YONETIM_TUR_KODU: Readonly<Record<YonetimBelgesiTuru, string>> = {
  'el-kitabi': 'EL', 'yonetim-dokumani': 'YD', 'ana-surec': 'AS', 'organizasyon-semasi': 'OŞ', kilavuz: 'KL', prosedur: 'PR', talimat: 'TL', liste: 'LS', plan: 'PL', rapor: 'RP',
  sablon: 'ŞB', proses: 'PS', 'is-akisi': 'İA', form: 'FR', diger: 'DG',
};
const TUR_KODLARI: Readonly<Record<string, YonetimBelgesiTuru>> = {
  ...Object.fromEntries(YONETIM_BELGESI_TURLERI.map((t) => [YONETIM_TUR_KODU[t], t])), EK: 'el-kitabi', OS: 'organizasyon-semasi', TA: 'talimat', SB: 'sablon', IA: 'is-akisi',
};
export const koddanTur = (numara: string): YonetimBelgesiTuru | null => {
  const kod = numara.split(/[.-]/).findLast((p) => Object.hasOwn(TUR_KODLARI, p));
  return kod === undefined ? null : TUR_KODLARI[kod] ?? null;
};

export interface DosyaAdiOkumasi { numara: string; ad: string; tur: YonetimBelgesiTuru | null; revNo: string | null }

// Noktalı ya da tireli numara: en az iki parça, sonuncusu rakam. Adı olmayan dosyada ad numaranın kendisidir.
const NUMARA = /^((?:[\p{Lu}\d]{1,8}[.-])+\d{1,5})(?=$|[\s_.-])/u;
const REVIZYON = /[\s_(-]+r(?:ev)?[\s._-]*(\d{1,3}|[A-Z])\)?$/iu;

export function dosyaAdiniOku(dosyaAdi: string): DosyaAdiOkumasi | null {
  const govde = dosyaAdi.replace(/\.[^.]+$/, '').normalize('NFC').trim();
  const no = NUMARA.exec(govde)?.[1];
  if (no === undefined || no.length > 40) return null;
  let kalan = govde.slice(no.length);
  const rev = REVIZYON.exec(kalan);
  if (rev !== null) kalan = kalan.slice(0, rev.index);
  const ad = kalan.replace(/_/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s-]+$/g, '').slice(0, 160);
  return { numara: no, ad: ad === '' ? no : ad, tur: koddanTur(no), revNo: rev?.[1] ?? null };
}
