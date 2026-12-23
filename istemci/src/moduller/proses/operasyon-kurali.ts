import { ESIKLI_KOSULLAR, DEGERLI_KOSULLAR, type KuralKosulu } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { OperasyonKurali, OperasyonOnerileriCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import type { OnRotaSertifikasi } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import { SERTIFIKA_ADI } from './on-rota.ts';

// Özellikten operasyon önerisi (4406, CAPP K2): kuralın okunur cümlesi.

export const KOSUL_ADI: Readonly<Record<KuralKosulu, string>> = {
  tip: 'Parça tipi',
  'delik-ld': 'Delik L/D en az',
  'delik-cap-alti': 'Delik çapı en çok',
  'delik-cap-ustu': 'Delik çapı en az',
  'dis-adayi': 'Diş adayı delik var',
  'ic-radyus-alti': 'İç köşe radyüsü en çok',
  pah: 'Pah var',
  havsa: 'Havşa ya da kademe var',
  metin: 'Metinde geçer',
  sertifika: 'Sertifika gereksinimi',
};
export const SEKIL_ILETISI: Readonly<Record<Exclude<OperasyonOnerileriCevabi['sekil'], 'tamam'>, string>> = {
  kartsiz: 'Parça kartı seçilmedi',
  'model-yok': 'Kartta 3B model yok',
  'analiz-bekliyor': 'Model henüz incelenmedi',
  'analiz-hatali': 'Model okunamadı',
  'ozellik-yok': 'Modelde delik, pah ve radyüs tanınamadı',
};
export const TIP_ADI: Readonly<Record<string, string>> = { donel: 'Dönel', prizmatik: 'Prizmatik', plaka: 'Plaka' };
export const DELIK_TURU_ADI: Readonly<Record<string, string>> = { kor: 'kör delik', gecis: 'geçiş deliği', hepsi: 'delik' };
export const esikliMi = (k: KuralKosulu): boolean => ESIKLI_KOSULLAR.includes(k);
export const degerliMi = (k: KuralKosulu): boolean => DEGERLI_KOSULLAR.includes(k);

const sayi = (x: number | null): string => (x === null ? '?' : String(x).replace('.', ','));

// "Kör delik L/D ≥ 5", "Şartname ya da notlarda 'ısıl işlem'".
export function kosulCumlesi(k: Pick<OperasyonKurali, 'kosul' | 'esik' | 'deger'>): string {
  switch (k.kosul) {
    case 'tip': return `${TIP_ADI[k.deger ?? ''] ?? '?'} parça`;
    case 'delik-ld': {
      const tur = DELIK_TURU_ADI[k.deger ?? 'hepsi'] ?? 'delik';
      return `${tur.charAt(0).toLocaleUpperCase('tr')}${tur.slice(1)} L/D ≥ ${sayi(k.esik)}`;
    }
    case 'delik-cap-alti': return `Delik Ø ≤ ${sayi(k.esik)} mm`;
    case 'delik-cap-ustu': return `Delik Ø ≥ ${sayi(k.esik)} mm`;
    case 'dis-adayi': return 'Diş adayı delik var';
    case 'ic-radyus-alti': return `İç köşe radyüsü ≤ ${sayi(k.esik)} mm`;
    case 'pah': return 'Pah var';
    case 'havsa': return 'Havşa ya da kademe var';
    case 'metin': return `Ham malzeme, şartname ya da notlarda "${k.deger ?? ''}"`;
    case 'sertifika': return `Sertifika: ${SERTIFIKA_ADI[k.deger as OnRotaSertifikasi] ?? k.deger ?? '?'}`;
  }
}
