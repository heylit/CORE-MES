import type { FirmaParcalari } from '../../musteri-tedarikci/disari.ts';
import { OnayVeDegerlendirme } from './OnayVeDegerlendirme.tsx';
import { useKarneKaliteBilgisi } from './karne-kalitesi.tsx';
import { useDegerlendirmeSutunlari, useDegerlendirmeUyarisi } from './sutunlar.tsx';

// 4524 D1-D2: liste sütunları ve tedarikçi değerlendirmesi (4513) firma kartında da; liste Satın alma > Tedarikçiler'de D5'e kadar durur. main.tsx kurar.
export const SATIN_ALMA_FIRMA_PARCALARI: Partial<FirmaParcalari> = {
  sekmeler: [{
    anahtar: 'onay', baslik: 'Onay', simge: 'check', sira: 20, turler: ['tedarikci', 'ikisi'],
    gorur: (islemler) => islemler.includes('kalite-merkezi.tedarikci-gor'),
    Ekran: OnayVeDegerlendirme,
  }],
  sutunlar: [{ anahtar: 'degerlendirme', sira: 10, useSutunlar: useDegerlendirmeSutunlari, useUyari: useDegerlendirmeUyarisi }],
  karne: [{ anahtar: 'kalite', useKalite: useKarneKaliteBilgisi }],
};
