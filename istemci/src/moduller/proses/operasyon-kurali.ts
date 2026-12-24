import {
  ESIKLI_KOSULLAR, DEGERLI_KOSULLAR, KURAL_CEP_ORANI_EN_COK, KURAL_YON_EN_AZ, KURAL_YON_EN_COK, type KuralKosulu,
} from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { BakilmamaNedeni, OperasyonKurali, OperasyonOnerileriCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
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
  cep: 'Cep var',
  'cep-derinlik-orani': 'Derin cep oranı en az',
  kanal: 'Kanal var',
  'cevresel-kanal': 'Çevresel kanal (dönel)',
  'isleme-yonu': 'İşleme yönü en az',
  'serbest-yuzey': 'Serbest yüzey payı en az',
  metin: 'Metinde geçer',
  sertifika: 'Sertifika gereksinimi',
};
export const SEKIL_ILETISI: Readonly<Record<Exclude<OperasyonOnerileriCevabi['sekil'], 'tamam'>, string>> = {
  kartsiz: 'Parça kartı seçilmedi',
  'model-yok': 'Kartta 3B model yok',
  'analiz-bekliyor': 'Model henüz incelenmedi',
  'analiz-hatali': 'Model okunamadı',
  'ozellik-yok': 'Modelin şekilleri tanınamadı',
};
// Model okundu, ama bir kısım kurala bakılamadı (4408). Bakılamayan kural "uymadı" değildir; pencere sayısını ve nedenini söyler.
const BAKILMAMA_ILETISI: Readonly<Record<Exclude<BakilmamaNedeni, 'sekil'>, string>> = {
  'yeniden-okunuyor': 'Model cep ve kanal için yeniden okunuyor',
  okunamadi: 'Bu modelde cep ve kanal okunamadı',
  iges: 'IGES dosyasında serbest yüzey payı bilinmez',
  olcu: 'Cebin ölçüsü okunamadı',
  'duz-yuz-yok': 'Modelde düz yüz tanınmadı; cep ve kanal aranamadı',
};
export const bakilmayanMetni = (b: OperasyonOnerileriCevabi['bakilmayanlar'][number]): string | null =>
  (b.neden === 'sekil' ? null
    : `${BAKILMAMA_ILETISI[b.neden]}: ${String(b.sayi)} kurala bakılamadı.${b.neden === 'yeniden-okunuyor' ? ' Eski modeller sırayla okunur, birkaç saat sürebilir; daha sonra yeniden açın.' : ''}`);
// Eşik alanının adı, birimi ve geçerli sınırı sunucudaki kuralla aynıdır (sınırı aşan kural 400 alır; ekran önceden söyler).
export const ESIK_ETIKETI: Partial<Record<KuralKosulu, string>> = {
  'delik-ld': 'L/D eşiği', 'cep-derinlik-orani': 'Oran eşiği', 'isleme-yonu': 'Yön sayısı', 'serbest-yuzey': 'Alan payı (%)',
};
export const ESIK_IPUCU: Partial<Record<KuralKosulu, string>> = {
  'cep-derinlik-orani': 'Derinlik ÷ köşe radyüsü (28 mm, R4: 7); köşesi keskin cep her eşikte uyar',
  'isleme-yonu': `${String(KURAL_YON_EN_AZ)} ile ${String(KURAL_YON_EN_COK)} arası; delik, cep ve kanal yönlerinden, zıt yön ayrı sayılır`,
  'serbest-yuzey': 'Bazı programlar düz yüzü de serbest yazar; yüzde önerinin nedeninde görünür',
};
export function esikHatasi(kosul: KuralKosulu, esik: number): string | null {
  if (!(esik > 0)) return 'Sıfırdan büyük bir eşik girin.';
  if (kosul === 'isleme-yonu' && (!Number.isInteger(esik) || esik < KURAL_YON_EN_AZ || esik > KURAL_YON_EN_COK)) {
    return `${String(KURAL_YON_EN_AZ)} ile ${String(KURAL_YON_EN_COK)} arasında tam sayı girin.`;
  }
  if (kosul === 'serbest-yuzey' && esik > 100) return 'Yüzde en çok 100 olabilir.';
  if (kosul === 'cep-derinlik-orani' && esik > KURAL_CEP_ORANI_EN_COK) return `Oran en çok ${String(KURAL_CEP_ORANI_EN_COK)} olabilir.`;
  return null;
}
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
    case 'cep': return 'Cep var';
    case 'cep-derinlik-orani': return `Derin cep oranı ≥ ${sayi(k.esik)}`;
    case 'kanal': return 'Kanal var';
    case 'cevresel-kanal': return 'Çevresel kanal var';
    case 'isleme-yonu': return `İşleme yönü ≥ ${sayi(k.esik)}`;
    case 'serbest-yuzey': return `Serbest yüzey ≥ %${sayi(k.esik)}`;
    case 'metin': return `Ham malzeme, şartname ya da notlarda "${k.deger ?? ''}"`;
    case 'sertifika': return `Sertifika: ${SERTIFIKA_ADI[k.deger as OnRotaSertifikasi] ?? k.deger ?? '?'}`;
  }
}
