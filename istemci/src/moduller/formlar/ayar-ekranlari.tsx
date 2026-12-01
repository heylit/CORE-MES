import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { BolumAyarlari } from './BolumAyarlari.tsx';
import { FormTasarlayici } from './FormTasarlayici.tsx';

// 4016: şirket formlarının şablonları Sistem Ayarları > Formlar'da; yalnız yönetici (formlar.sablon-yaz) tasarlar.
// 4102: bölümler ve numara öneki aynı işlemle yönetilir.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'sirket-formlari', baslik: 'Şirket formları', simge: 'file', sira: 5, islem: 'formlar.sablon-yaz', bolum: 'form', ekran: FormTasarlayici },
  { anahtar: 'form-bolumleri', baslik: 'Form bölümleri', simge: 'layers', sira: 6, islem: 'formlar.sablon-yaz', bolum: 'form', ekran: BolumAyarlari },
];
