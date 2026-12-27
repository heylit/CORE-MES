import { EMIR_ASAMASI, TALEP_ASAMASI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { AcikDegisiklik } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';

// Bir değişikliğin yaşamı tek şeritte (3832): talep ve emir durumları aynı yedi aşamaya eşlenir. Müşteri onayı CCB kararından sonra,
// ECO açılmadan önce beklenir: CCB biter, ECO sıradadır ve bilgisinde söylenir; ayrı hücre değildir. Numara şeridin başlığındadır,
// hücrede tekrarlanmaz. Yayın, bölümlere giden değişiklik bildirimidir (ECN, 3832 dilim 2).
export const AKIS_ASAMALARI = ['Talep', 'Değerlendirme', 'Kurul', 'Emir', 'Bildirim', 'Uygulama', 'Kapanış'] as const;

export interface ParcaAkisi {
  degisiklik: AcikDegisiklik;
  sira: number;
  durdu: number | null;
  bilgi: readonly (string | null)[];
  // Şeritte gösterilmeyen öbür açık değişikliklerin sayısı.
  digerleri: number;
}

function akis(d: AcikDegisiklik): Omit<ParcaAkisi, 'degisiklik' | 'digerleri'> {
  const bilgi: (string | null)[] = AKIS_ASAMALARI.map(() => null);
  if (d.tur === 'emir') return { sira: EMIR_ASAMASI[d.durum], durdu: null, bilgi };
  if (d.durum === 'musteri_onayi_bekliyor') bilgi[3] = 'Müşteri onayı';
  const sira = TALEP_ASAMASI[d.durum];
  return { sira, durdu: d.durum === 'reddedildi' || d.durum === 'geri_cekildi' ? sira : null, bilgi };
}

// Parçanın şeridi en ileri giden açık değişikliktir: emir talepten öndedir; aynı türde liste sırası korunur.
export function parcaAkisi(liste: readonly AcikDegisiklik[]): ParcaAkisi | null {
  const secilen = liste.find((d) => d.tur === 'emir') ?? liste[0];
  if (secilen === undefined) return null;
  return { degisiklik: secilen, ...akis(secilen), digerleri: liste.length - 1 };
}
