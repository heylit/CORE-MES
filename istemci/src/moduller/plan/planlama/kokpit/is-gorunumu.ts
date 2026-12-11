import type { EmirDurumu } from './kurallar.ts';

// 4395: Kokpit'in Tablo · Gantt ve Tablo · Kanban modları aynı iş satırlarından çizilir. Bir satır bir rota adımıdır (bölünmüş adımın
// her payı ayrı satır); aşama plandan ve sahadan gelir: plansız, sırada, 24 saat içinde başlayacak, üretimde, fasonda, bugün biten.
export type IsAsamasi = 'plansiz' | 'sirada' | 'yakin' | 'uretimde' | 'fason' | 'bitti';
export const ASAMALAR: readonly IsAsamasi[] = ['plansiz', 'sirada', 'yakin', 'uretimde', 'fason', 'bitti'];
export const ASAMA_ADI: Readonly<Record<IsAsamasi, string>> = {
  plansiz: 'Plansız', sirada: 'Sırada', yakin: '24 saatte başlar', uretimde: 'Üretimde', fason: 'Fasonda', bitti: 'Bugün bitti',
};

// Satırın tablo kısmı: Tezgâhlar'da tezgâh, Siparişler'de emir. Satırın sağı iş şerididir: 'kart' plan ya da rota sırasıyla kartlar
// (Tablo · Kanban), 'zaman' zaman eksenli çubuklar (Tablo · Gantt).
export type KarmaTuru = 'tezgah' | 'siparis';
export type SeritTuru = 'kart' | 'zaman';

export interface IsSatiri {
  anahtar: string; isId: string; adimId: string; job: string;
  emirNo: string; urun: string; adet: number; sayilan: number | null;
  siparisNo: string | null; musteri: string | null;
  adimNo: number; adimAd: string;
  tezgah: string | null; tezgahAdi: string | null;
  // Plan saati (Kokpit modelindeki birim); planda yeri yoksa null.
  S: number | null; C: number | null;
  termin: number | null; emirDurumu: EmirDurumu;
  asama: IsAsamasi; kilitli: boolean; fason: boolean;
  // Bölünmüş adımın payı: "2/3".
  pay: string | null;
}
