import type { FirmaParcalari } from '../../musteri-tedarikci/disari.ts';
import { KaliteBilgileri } from './KaliteBilgileri.tsx';

// 4524 D3: Kalite Merkezi'nin firma kartı sekmesi (Müşteriler ve Tedarikçiler'de tedarikçi ve iki yönlü firma). main.tsx kurar.
export const KALITE_FIRMA_PARCALARI: Partial<FirmaParcalari> = {
  sekmeler: [{
    anahtar: 'kalite-bilgileri', baslik: 'Kalite bilgileri', simge: 'clipboard-check', sira: 50, turler: ['tedarikci', 'ikisi'],
    gorur: (islemler) => islemler.includes('kalite-merkezi.oku'),
    Ekran: KaliteBilgileri,
  }],
};
