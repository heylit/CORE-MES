import type { Hesap } from '../../hesaplar.ts';

// Yan yana görünümün çerçeveleri. Ölçüler en yaygın telefon ve atölye tableti boylarıdır; ekran seçimi rolün ilk işidir.
export interface GorunumCihazi { ad: string; hesap: Hesap; yol: string; en: number; boy: number }

export const CIHAZLAR: readonly GorunumCihazi[] = [
  { ad: 'Operatör telefonu', hesap: 'ornek.operator1', yol: '/uretim-terminali', en: 390, boy: 780 },
  { ad: 'Depocu telefonu', hesap: 'ornek.depo', yol: '/stok', en: 390, boy: 780 },
  { ad: 'Müdür telefonu', hesap: 'ornek.mudur', yol: '/onaylar', en: 360, boy: 740 },
  { ad: 'Tezgah tableti', hesap: 'ornek.operator2', yol: '/uretim-terminali', en: 1024, boy: 768 },
];
