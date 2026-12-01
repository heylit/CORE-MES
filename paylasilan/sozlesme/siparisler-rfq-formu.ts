import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import type { DegerlendirmeBasligi } from './siparisler-rfq.ts';

// ---- 3902: RFQ formları (RFQ gereksinimleri, ön teknik kontrol soruları, GO/NO-GO kriterleri) ----
// Şablon Sistem Ayarları > Formlar'da yönetici tarafından düzenlenir (madde 3 a). Bölümler sabittir; soru, kriter ve ağırlık
// düzenlenir (madde 4 a). GO/NO-GO puanı yalnız öneridir; kararı insan verir (madde 5 a).

export const RFQ_FORM_TURLERI = ['rfq', 'on-teknik', 'go-no-go'] as const;
export const rfqFormTuruSemasi = z.enum(RFQ_FORM_TURLERI);
export type RfqFormTuru = z.output<typeof rfqFormTuruSemasi>;

// Bölüm anahtarları form türüne göre sabit ve sıralıdır; ön teknikte değerlendirme başlıklarıyla aynıdır.
export const RFQ_FORM_BOLUMLERI: Record<RfqFormTuru, readonly string[]> = {
  rfq: ['ticari', 'teknik', 'kalite', 'lojistik'],
  'on-teknik': ['geometri', 'tezgah', 'malzeme', 'fason', 'kalite', 'takim'] satisfies readonly DegerlendirmeBasligi[],
  'go-no-go': ['stratejik', 'teknik', 'ticari', 'risk'],
};

// evet-hayir, metin, secim: RFQ gereksinimi. durum: ön teknik (uygun, risk, engel, yok = uygulanmaz). puan: GO/NO-GO 1-5.
export const SORU_TIPLERI = ['evet-hayir', 'metin', 'secim', 'durum', 'puan'] as const;
export type SoruTipi = (typeof SORU_TIPLERI)[number];
export const RFQ_FORM_TIPLERI: Record<RfqFormTuru, readonly SoruTipi[]> = {
  rfq: ['evet-hayir', 'metin', 'secim'],
  'on-teknik': ['durum'],
  'go-no-go': ['puan'],
};
export const SORU_DURUMLARI = ['uygun', 'risk', 'engel', 'yok'] as const;
export const SORU_EN_COK = 30;
export const SECENEK_EN_COK = 12;

const metin = (azami: number) => z.string().trim().min(1, 'Boş olamaz.').max(azami, `En çok ${azami} karakter.`);
const istege = (azami: number) => z.string().trim().max(azami, `En çok ${azami} karakter.`).nullish().transform((m) => (m ? m : null));

export const formSorusuSemasi = z.object({
  anahtar: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Anahtar küçük harf, rakam ve tire.').max(40, 'En çok 40 karakter.'),
  metin: metin(200),
  ipucu: istege(200),
  tip: z.enum(SORU_TIPLERI),
  secenekler: z.array(metin(60)).max(SECENEK_EN_COK, `En çok ${SECENEK_EN_COK} seçenek.`).prefault([]),
  agirlik: z.number().int().min(1, 'Ağırlık 1-10.').max(10, 'Ağırlık 1-10.').nullish().transform((a) => a ?? null),
});
export const formBolumuSemasi = z.object({
  anahtar: z.string().max(40),
  sorular: z.array(formSorusuSemasi).max(SORU_EN_COK, `Bölümde en çok ${SORU_EN_COK} soru.`),
});
// Eşik yalnız GO/NO-GO'da: ağırlıklı ortalama bu değere ulaşırsa öneri GO.
export const formSablonIcerigiSemasi = z.object({
  bolumler: z.array(formBolumuSemasi).max(8),
  esik: z.string().trim().regex(/^[1-5]([.,]\d{1,2})?$/, 'Eşik 1 ile 5 arasında, en çok 2 ondalık.').transform((e) => e.replace(',', '.'))
    .nullish().transform((e) => e ?? null),
});

export const formSablonKaydetGovdesi = z.object({ icerik: formSablonIcerigiSemasi, ...beklenenSurum });

export const formCevabiSemasi = z.object({
  deger: z.string().trim().max(500, 'En çok 500 karakter.').nullish().transform((d) => (d ? d : null)),
  not: istege(500),
});
// Cevaplar soru anahtarıyla; şablonda olmayan anahtar reddedilir (kural kurallar.ts'te).
export const formYazGovdesi = z.object({
  cevaplar: z.record(z.string().max(40), formCevabiSemasi),
  ...beklenenSurum,
});

export const formSablonuSemasi = z.object({
  tur: rfqFormTuruSemasi,
  icerik: formSablonIcerigiSemasi,
  guncelleyen: z.string().nullable(),
  guncelleme: zamanSemasi.nullable(),
  surum: surumSemasi,
});
export const formSablonlariCevabi = z.object({ sablonlar: z.array(formSablonuSemasi) });

// RFQ'nun formu: son kaydın kopyası (soru metinleri dahil). GO/NO-GO'da ağırlıklı puan ve öneri sunucuda hesaplanır.
export const rfqFormuSemasi = z.object({
  kayitId: z.number().int(),
  sablonSurum: z.number().int(),
  icerik: formSablonIcerigiSemasi,
  cevaplar: z.record(z.string(), z.object({ deger: z.string().nullable(), not: z.string().nullable() })),
  yazan: z.string().nullable(),
  zaman: zamanSemasi,
  puan: z.string().nullable(),
  oneri: z.enum(['go', 'no-go']).nullable(),
});
export const rfqFormlariSemasi = z.object({
  rfq: rfqFormuSemasi.nullable(),
  onTeknik: rfqFormuSemasi.nullable(),
  goNoGo: rfqFormuSemasi.nullable(),
});

export type FormSorusu = z.output<typeof formSorusuSemasi>;
export type FormBolumu = z.output<typeof formBolumuSemasi>;
export type FormSablonIcerigi = z.output<typeof formSablonIcerigiSemasi>;
export type FormSablonKaydetVerisi = z.output<typeof formSablonKaydetGovdesi>;
export type FormSablonKaydetGovdesi = z.input<typeof formSablonKaydetGovdesi>;
export type FormCevabi = z.output<typeof formCevabiSemasi>;
export type FormYazVerisi = z.output<typeof formYazGovdesi>;
export type FormYazGovdesi = z.input<typeof formYazGovdesi>;
export type FormSablonu = z.output<typeof formSablonuSemasi>;
export type FormSablonlariCevabi = z.output<typeof formSablonlariCevabi>;
export type RfqFormu = z.output<typeof rfqFormuSemasi>;
export type RfqFormlari = z.output<typeof rfqFormlariSemasi>;

// ---- 4064 (4057 a): RFQ maddeleri ----
// Toplantı gündemi RFQ'nun tek tek maddelerinden kurulur; madde toplantıda okunur ve yazılır, RFQ'ya yeniden girilmez. Anahtar
// "<form türü>:<soru anahtarı>" (form sorusu), "baslik:<ön teknik başlığı>" ya da "kalem:<kalem kimliği>"dir.
export const RFQ_MADDE_TIPLERI = ['evet-hayir', 'metin', 'secim', 'durum', 'puan', 'baslik', 'kalem'] as const;
export type RfqMaddeTipi = (typeof RFQ_MADDE_TIPLERI)[number];
export const RFQ_MADDE_ANAHTARI_KALIBI = /^(?:(?:rfq|on-teknik|go-no-go):[a-z0-9]+(?:-[a-z0-9]+)*|baslik:(?:geometri|tezgah|malzeme|fason|kalite|takim)|kalem:[1-9][0-9]{0,9})$/;
export const rfqMaddeAnahtariSemasi = z.string().max(60, 'En çok 60 karakter.').regex(RFQ_MADDE_ANAHTARI_KALIBI, 'RFQ madde anahtarı tanınmadı.');
export type RfqMaddeAnahtari = z.output<typeof rfqMaddeAnahtariSemasi>;

// secenekler metin dışındaki her tipte doludur (deger saklanan, ad gösterilen). yazilir: kişinin yetkisi ve RFQ'nun aşaması izin veriyor.
// islem maddeyi yazmak için gereken işlemdir; surum RFQ'nun sürümüdür (yazarken beklenen sürüm olarak geri gelir).
export const rfqMaddesiSemasi = z.object({
  anahtar: z.string(),
  etiket: z.string(),
  bolum: z.string().nullable(),
  tip: z.enum(RFQ_MADDE_TIPLERI),
  secenekler: z.array(z.object({ deger: z.string(), ad: z.string() })),
  deger: z.string().nullable(),
  not: z.string().nullable(),
  islem: z.string(),
  yazilir: z.boolean(),
  surum: surumSemasi,
});
export type RfqMaddesi = z.output<typeof rfqMaddesiSemasi>;

export const rfqMaddeYazGovdesi = z.object({
  deger: z.string().trim().max(500, 'En çok 500 karakter.').nullish().transform((d) => (d ? d : null)),
  not: istege(500),
  ...beklenenSurum,
});
export type RfqMaddeYazVerisi = z.output<typeof rfqMaddeYazGovdesi>;
export type RfqMaddeYazGovdesi = z.input<typeof rfqMaddeYazGovdesi>;
