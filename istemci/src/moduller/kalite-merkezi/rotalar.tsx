import { lazy, Suspense } from 'react';
import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { KaliteMerkeziYeni } from './yeni/KaliteMerkeziYeni.tsx';
import { KaliteKayitlari } from './yeni/iz/index.tsx';

// 4181 b: kontrol planı Proses menüsünde, PFMEA'nın yanındadır; ekran ve kaydı burada kalır (4099 şartname sayfasıyla aynı yol).
const ProsesKontrolPlani = lazy(async () => ({ default: (await import('./studyo/ProsesKontrolPlani.tsx')).ProsesKontrolPlani }));
function ProsesKontrolPlaniSayfasi() {
  return <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><ProsesKontrolPlani /></Suspense>;
}

// Kök ve ikinci menünün her maddesi (paylasilan/sayfalar/kalite-merkezi.ts) yeni ekrana gider, görünümü adres seçer; tanımsız görünümde
// (eski yer imi `/kalite-merkezi/eski` dahil) ekran "Böyle bir görünüm yok" der. Resim ve modeller yeni stüdyodadır (597 a).
export const rotalar: ModulRotasi[] = [
  { yol: '/kalite-merkezi', ekran: KaliteMerkeziYeni },
  { yol: '/kalite-merkezi/:gorunum', ekran: KaliteMerkeziYeni },
  { yol: '/proses/kontrol-plani', ekran: ProsesKontrolPlaniSayfasi },
  // 5364: Denetim Kaydı menüsünün "Kalite kayıtları" maddesi. Rota burada durur: denetim bu modülü ithal edemez.
  { yol: '/denetim/kalite-kayitlari', ekran: KaliteKayitlari },
];
