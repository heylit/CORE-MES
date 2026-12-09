import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { AdimDurumu } from './AdimDurumu.tsx';
import { HaftalikRapor } from './HaftalikRapor.tsx';
import { HazirlikListesi } from './HazirlikListesi.tsx';
import { KapanisOnaylari } from './KapanisOnaylari.tsx';
import { KartsizIzinOnayi } from './KartsizIzinOnayi.tsx';

// Liste ve emir ayrıntısı Reçete ve Rota'nın rotalarındadır (3003 a): açma penceresi ve emrin işlemleri o modülden gelir, bu modül alt
// kattadır (ADR 0006); ekranlar burada, disari.ts'tedir.
export const rotalar: ModulRotasi[] = [
  // Adım Durumu (2893-5 a): ana menüde ayrı sayfa, ekranı bu modülde.
  { yol: '/adim-durumu', ekran: AdimDurumu },
  { yol: '/uretim-emirleri/kapanis', ekran: KapanisOnaylari },
  // 4292: adım x hazırlık maddesi listesi; Üretim Emirleri ikinci menüsünde, Adım Durumu'nu görenler görür.
  { yol: '/uretim-emirleri/hazirlik-listesi', ekran: HazirlikListesi },
  { yol: '/uretim-emirleri/haftalik-rapor', ekran: HaftalikRapor },
  // 3771 a: yetkili kartsız başlatma çağrısını bildirimden açar (Adım Durumu'nu açabilen izin verenler).
  { yol: '/adim-durumu/kartsiz-izin/:id', ekran: KartsizIzinOnayi },
];
