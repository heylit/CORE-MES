// 4213-2: kural geçişinin zod'suz sabitleri (istemci gerekçe penceresi değer olarak ithal eder; şema uretim-emirleri.ts'te).

export const KURAL_GECISI_KURALLARI = ['makine-ayrimi', 'atama-disi', 'cnc-kurulumu'] as const;
export type KuralGecisiKurali = (typeof KURAL_GECISI_KURALLARI)[number];
export const KURAL_GECISI_GEREKCE_EN_AZ = 10;
export const KURAL_GECISI_GEREKCE_EN_COK = 500;
