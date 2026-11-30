import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { FormTasarlayici } from './FormTasarlayici.tsx';

// 4016: şirket formlarının şablonları Sistem Ayarları > Formlar'da; yalnız yönetici (formlar.sablon-yaz) tasarlar.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'sirket-formlari', baslik: 'Şirket formları', simge: 'file', sira: 5, islem: 'formlar.sablon-yaz', bolum: 'form', ekran: FormTasarlayici },
];
