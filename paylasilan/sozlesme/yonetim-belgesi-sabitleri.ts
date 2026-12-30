// 4886 D4a: yönetim belgelerinin zod taşımayan sabitleri ve dosya adı okuma; istemci değer olarak buradan alır.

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

// Numaradaki tür kodu ("X.URT.PR.001"); yalnız öneridir, kişi listede değiştirir.
const TUR_KODLARI: Readonly<Record<string, YonetimBelgesiTuru>> = {
  EK: 'el-kitabi', YD: 'yonetim-dokumani', AS: 'ana-surec', OS: 'organizasyon-semasi', KL: 'kilavuz', PR: 'prosedur', TL: 'talimat', TA: 'talimat', LS: 'liste', PL: 'plan',
  RP: 'rapor', SB: 'sablon', PS: 'proses', IA: 'is-akisi', İA: 'is-akisi', EL: 'el-kitabi', OŞ: 'organizasyon-semasi', ŞB: 'sablon', FR: 'form', DG: 'diger',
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
  const kod = no.split(/[.-]/).findLast((p) => Object.hasOwn(TUR_KODLARI, p));
  return { numara: no, ad: ad === '' ? no : ad, tur: kod === undefined ? null : TUR_KODLARI[kod] ?? null, revNo: rev?.[1] ?? null };
}
