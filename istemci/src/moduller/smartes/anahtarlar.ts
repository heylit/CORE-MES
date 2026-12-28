import type { SmartesEslemeTuru, SmartesGelenAdTuru } from '#paylasilan/sozlesme/smartes.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';

export const anahtarlar = {
  kok: ['smartes'] as const,
  durum: ['smartes', 'durum'] as const,
  eslemeler: (tur: SmartesEslemeTuru) => ['smartes', 'eslemeler', tur] as const,
  makineler: ['smartes', 'makineler'] as const,
  makineBulgulari: ['smartes', 'makine-bulgulari'] as const,
  makine: (kod: string) => ['smartes', 'makineler', kod] as const,
  gelenAdlar: (tur: SmartesGelenAdTuru) => ['smartes', 'gelen-adlar', tur] as const,
  gelenler: ['smartes', 'gelenler'] as const,
  hesaplar: ['smartes', 'hesaplar'] as const,
  ham: (tur: string, id: number) => ['smartes', 'ham', tur, id] as const,
  devreyeListesi: (sayfa: number, ara: string, siralama: Siralama | null) => ['smartes', 'devreye-alma', 'liste', sayfa, ara, siralama] as const,
  devreyeOnizlemesi: (emirId: number, secim: string) => ['smartes', 'devreye-alma', emirId, secim] as const,
  devreyeKayitlari: (emirId: number) => ['smartes', 'devreye-alma', emirId, 'kayitlar'] as const,
  devreyeGeriAlma: (emirId: number) => ['smartes', 'devreye-alma', emirId, 'geri-alma'] as const,
  devreyeKonumlari: (ara: string) => ['smartes', 'devreye-alma', 'konumlar', ara] as const,
  devralma: (emirId: number) => ['smartes', 'devralma', emirId] as const,
  kopma: (emirId: number) => ['smartes', 'devralma', emirId, 'kopar'] as const,
  yonetimKayitlari: (emirId: number) => ['smartes', 'devralma', emirId, 'kayitlar'] as const,
  gecis: ['smartes', 'gecis'] as const,
  onay: (gorunum: 'bekliyor' | 'karar' | 'yazilamayan' | 'cakisan', emir: string | null = null) => ['smartes', 'adet-onaylari', gorunum, emir] as const,
  surenIsler: ['smartes', 'suren-isler'] as const,
  eskiAcik: ['smartes', 'eski-acik'] as const,
  liste: (ad: string, sayfa: number, siralama: Siralama | null = null) => ['smartes', 'liste', ad, sayfa, siralama] as const,
};
