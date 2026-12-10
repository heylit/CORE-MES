import type { AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { RfqFormSablonlari } from './RfqFormSablonlari.tsx';
import { SiparisAyarlari } from './SiparisAyarlari.tsx';
import { TeklifFormuAyari } from './TeklifFormuAyari.tsx';

// 3245 d: teklif formu şablonları Sistem Ayarları > Formlar'da düzenlenir; yazma ucu ayarlar.yaz ister.
export const ayarEkranlari: AyarEkrani[] = [
  { anahtar: 'teklif-formu', baslik: 'Teklif formu', simge: 'file', sira: 10, islem: 'ayarlar.yaz', bolum: 'form', ekran: TeklifFormuAyari },
  // 3902 madde 3 a: RFQ, ön teknik ve GO/NO-GO form şablonları; yalnız yönetici (ayarlar.yaz) düzenler.
  { anahtar: 'rfq-formlari', baslik: 'RFQ formları', simge: 'clipboard-check', sira: 12, islem: 'ayarlar.yaz', bolum: 'form', ekran: RfqFormSablonlari },
  // 3996 a, 4341: satış birimleri ve ödeme seçenekleri Modül ayarları > Siparişler'de; yalnız yönetici (ayarlar.yaz) düzenler.
  { anahtar: 'siparisler', baslik: 'Siparişler', simge: 'box', sira: 15, islem: 'ayarlar.yaz', ekran: SiparisAyarlari },
];
