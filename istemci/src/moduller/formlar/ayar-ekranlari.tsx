import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { BolumAyarlari } from './BolumAyarlari.tsx';
import { SirketFormlari } from './SirketFormlari.tsx';

// Şirket formları tek yerde, Formlar sayfasında durur (4886); buradaki sekme oraya götürür.
// 4102: bölümler ve numara öneki yalnız yöneticide (formlar.ayar-yaz).
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'sirket-formlari', baslik: 'Şirket formları', simge: 'file', sira: 5, islem: 'formlar.sablon-yaz', bolum: 'form', ekran: SirketFormlari },
  { anahtar: 'form-bolumleri', baslik: 'Form bölümleri', simge: 'layers', sira: 6, islem: 'formlar.ayar-yaz', bolum: 'form', ekran: BolumAyarlari },
];
