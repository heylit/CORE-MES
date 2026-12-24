import type { BeklemeNedeni } from './uretim-emirleri.ts';

// 4319: gecikmenin kök nedeni. Tek liste: gecikme tablosu (bildirim, 4319) ve OTD kök nedeni (4324) bu dosyayı ithal eder,
// kendi listesini tutmaz. Sıra kullanıcının OTD tarifindeki sıradır, sonra eklenenler. Zod taşımaz: istemci de değer olarak ithal eder.
export const GECIKME_NEDENLERI = ['malzeme', 'fason', 'kalite', 'makine', 'planlama', 'musteri', 'muhendislik', 'kapasite', 'diger'] as const;
export type GecikmeNedeni = (typeof GECIKME_NEDENLERI)[number];

export const GECIKME_NEDENI_ADLARI: Record<GecikmeNedeni, string> = {
  malzeme: 'Malzeme tedariği', fason: 'Fason gecikmesi', kalite: 'Kalite / fire', makine: 'Makine arızası, takım ya da aparat',
  planlama: 'Planlama değişikliği', musteri: 'Müşteri değişikliği ya da onayı', muhendislik: 'Mühendislik / çizim', kapasite: 'Kapasite / yoğunluk',
  diger: 'Diğer',
};

// "Diğer" açıklamasız kalırsa Pareto'da neden okunamaz.
export const ACIKLAMA_ISTEYEN_NEDENLER: readonly GecikmeNedeni[] = ['diger'];

export const gecikmeNedeniMi = (d: string): d is GecikmeNedeni => (GECIKME_NEDENLERI as readonly string[]).includes(d);

// Emrin bekleme nedeninden öneri (emir bekleme kaynakları). "Teslim edilmedi" ve "Diğer" bir kök neden söylemez: öneri yok.
const BEKLEMEDEN: Partial<Record<BeklemeNedeni, GecikmeNedeni>> = {
  malzeme: 'malzeme', fason: 'fason', kalite: 'kalite', takim: 'makine', muhendislik: 'muhendislik', musteri: 'musteri', degisiklik: 'muhendislik',
};
export const beklemedenGecikmeNedeni = (b: BeklemeNedeni): GecikmeNedeni | null => BEKLEMEDEN[b] ?? null;
