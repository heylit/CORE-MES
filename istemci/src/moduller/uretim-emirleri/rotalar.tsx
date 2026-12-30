import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { EskiAdimDurumu } from './EskiAdresler.tsx';
import { HaftalikRapor } from './HaftalikRapor.tsx';
import { HazirlikSayfasi } from './HazirlikSayfasi.tsx';
import { KapanisOnaylari } from './KapanisOnaylari.tsx';
import { KartsizIzinOnayi } from './KartsizIzinOnayi.tsx';
import { KayitlarSayfasi } from './KayitlarSayfasi.tsx';
import { UretimGirisiSayfasi } from './UretimGirisiSayfasi.tsx';

// Liste ve emir ayrıntısı Reçete ve Rota'nın rotalarındadır (3003 a): açma penceresi ve emrin işlemleri o modülden gelir, bu modül alt
// kattadır (ADR 0006); ekranlar burada, disari.ts'tedir.
export const rotalar: ModulRotasi[] = [
  // 5656: Adım Durumu emir listesindedir; eski adresi oraya, tek emrinki emrin sayfasına, şablonunki Hazırlık listesine gider.
  { yol: '/adim-durumu', ekran: EskiAdimDurumu },
  { yol: '/uretim-emirleri/giris', ekran: UretimGirisiSayfasi },
  // 5425: bütün emirlerin kayıtları.
  { yol: '/uretim-emirleri/kayitlar', ekran: KayitlarSayfasi },
  { yol: '/uretim-emirleri/kapanis', ekran: KapanisOnaylari },
  // 4292, 4627: hazırlık listesi ve şablonu tek sayfada; Üretim Emirleri ikinci menüsünde, Adım Durumu'nu görenler görür.
  { yol: '/uretim-emirleri/hazirlik-listesi', ekran: HazirlikSayfasi },
  { yol: '/uretim-emirleri/haftalik-rapor', ekran: HaftalikRapor },
  // 3771 a: yetkili kartsız başlatma çağrısını bildirimden açar (Adım Durumu'nu açabilen izin verenler).
  { yol: '/adim-durumu/kartsiz-izin/:id', ekran: KartsizIzinOnayi },
];
