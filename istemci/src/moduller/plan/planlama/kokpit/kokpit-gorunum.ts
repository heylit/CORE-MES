import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tercihCoz, TERCIH_ANAHTARI as ESKI_SIRA_ANAHTARI } from './plan-sirasi-bakis.ts';

// 4662: Kokpit'in tek seçicisi. Bakış neyin satır olduğunu (emir, sipariş, istasyondaki iş), kip nasıl çizildiğini (tablo, kanban, Gantt) seçer;
// üstte ve Plan sırasında iki ayrı seçici yoktur. Tercih bu tarayıcıda saklanır; eski Plan sırası tercihi (4568) ilk açılışta okunur.
export type KokpitBakisi = 'emir' | 'siparis' | 'istasyon' | 'kaynak';
export type KokpitKipi = 'tablo' | 'kanban' | 'gantt';
export interface KokpitGorunumu { bakis: KokpitBakisi; kip: KokpitKipi }
export const BAKISLAR: readonly (readonly [KokpitBakisi, string, SimgeAdi])[] = [['emir', 'Emirler', 'list'], ['siparis', 'Siparişler', 'box'], ['istasyon', 'İstasyonlar', 'layers'], ['kaynak', 'Makine ve kişi', 'cpu']];
export const KIPLER: readonly (readonly [KokpitKipi, string, SimgeAdi])[] = [['tablo', 'Tablo', 'grid'], ['kanban', 'Kanban', 'kanban'], ['gantt', 'Gantt', 'gantt']];
// Düğmenin ipucundaki sayı o bakışın satırıdır: çalışmadaki açık emirler, sipariş (siparişsiz emir kendi satırı), istasyon ve fasoncu.
export const BAKIS_NOTU: Readonly<Record<KokpitBakisi, string>> = {
  emir: 'Her satır bir üretim emri (planlamadaki açık emirler)', siparis: 'Her satır bir sipariş; siparişsiz emir kendi satırı', istasyon: 'Her istasyonun ve fasoncunun iş kuyruğu',
  kaynak: 'İstasyona göre gruplu; her makinenin ve kişinin kendi kuyruğu',
};
export const KIP_NOTU: Readonly<Record<KokpitKipi, string>> = { tablo: 'Satır satır; elle sıra', kanban: 'Aşama ya da istasyon sütunları', gantt: 'Zaman çizelgesi' };
export const ETKI_BEKLIYOR = 'Önce sıra değişikliğine Uygula ya da Vazgeç deyin';
export const ILK_GORUNUM: KokpitGorunumu = { bakis: 'emir', kip: 'tablo' };
export const GORUNUM_ANAHTARI = 'coremes.kokpit-gorunum';

// Bozuk kayıt ilk görünüme düşer; yeni kayıt yoksa eski Plan sırası tercihi (bakış ve tablo/kanban) alınır.
export function gorunumCoz(ham: string | null, eski: string | null): KokpitGorunumu {
  if (ham) {
    try {
      const v = JSON.parse(ham) as Partial<Record<keyof KokpitGorunumu, unknown>>;
      return { bakis: BAKISLAR.find(([k]) => k === v.bakis)?.[0] ?? ILK_GORUNUM.bakis, kip: KIPLER.find(([k]) => k === v.kip)?.[0] ?? ILK_GORUNUM.kip };
    } catch { return ILK_GORUNUM; }
  }
  return eski ? tercihCoz(eski) : ILK_GORUNUM;
}

export function gorunumOku(): KokpitGorunumu {
  try { return gorunumCoz(localStorage.getItem(GORUNUM_ANAHTARI), localStorage.getItem(ESKI_SIRA_ANAHTARI)); } catch { return ILK_GORUNUM; }
}
export function gorunumYaz(g: KokpitGorunumu): void {
  try { localStorage.setItem(GORUNUM_ANAHTARI, JSON.stringify(g)); } catch { /* saklanamazsa yalnız bu oturumda */ }
}
