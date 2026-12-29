import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { RfqFormSablonlari } from './RfqFormSablonlari.tsx';
import { SiparisAyarlari } from './SiparisAyarlari.tsx';
import { SiparisFormuAyari, TeklifFormuAyari } from './TeklifFormuAyari.tsx';

// 3245 d: teklif formu şablonları Sistem Ayarları > Formlar'da düzenlenir; yazma ucu ayarlar.yaz ister.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'teklif-formu', baslik: 'Teklif formu', simge: 'file', sira: 10, islem: 'ayarlar.yaz', bolum: 'form', ekran: TeklifFormuAyari },
  // 4516 a (M2): sipariş formu şablonları; teklif formuyla aynı ekran ve antet.
  { anahtar: 'siparis-formu', baslik: 'Sipariş formu', simge: 'file', sira: 11, islem: 'ayarlar.yaz', bolum: 'form', ekran: SiparisFormuAyari },
  // 3902 madde 3 a: RFQ, ön teknik ve GO/NO-GO form şablonları; yalnız yönetici (ayarlar.yaz) düzenler.
  { anahtar: 'rfq-formlari', baslik: 'RFQ formları', simge: 'clipboard-check', sira: 12, islem: 'ayarlar.yaz', bolum: 'form', ekran: RfqFormSablonlari },
  // 3996 a, 4341: satış birimleri ve ödeme seçenekleri Modül ayarları > Satış siparişleri'nde; yalnız yönetici (ayarlar.yaz) düzenler.
  { anahtar: 'siparisler', baslik: 'Satış siparişleri', simge: 'box', sira: 15, islem: 'ayarlar.yaz', ekran: SiparisAyarlari },
];
