import type { QueryCache } from '@tanstack/react-query';
import { api } from './api.ts';
import { DERLEME } from './surum.ts';

// Ekran açılış süresi (4625): rota geçişinden, o rotanın veri isteklerinin hepsi bitene kadar geçen süre. Ölçü yalnız kendi
// sunucumuza gider (saglik modülü); kişi gönderilmez. Gönderim düşerse sessizce atılır, ekran hatası üretmez, yeniden denenmez.
export const EKRAN_ACILIS_YOLU = '/saglik/ekran-acilislari';
export const EN_UZUN_MS = 30_000;
export const TOPLU_EN_COK = 20;
export const GONDERIM_ARALIGI_MS = 60_000;
const KUYRUK_EN_COK = 200;
const ZAMAN_ASIMI_MS = 10_000;

export type Sonuc = 'tamam' | 'hata' | 'terk' | 'zaman-asimi';
export interface Olcu { rota: string; sureMs: number; sonuc: Sonuc; onbellek: boolean }

// Otomatik tarayıcı (ekran testleri, test robotu) ölçü yazmaz: ölçü insan kullanımını gösterir ve "açılışta yazma yok"
// denetleyen ekran testleri bozulmaz.
export function olcuAcik(gezgin: Pick<Navigator, 'webdriver'> | undefined = globalThis.navigator): boolean {
  return gezgin?.webdriver !== true;
}

// Kimlik taşıyan parça ":id" olur; sorgu dizgesi ve parça atılır: aynı ekranın açılışları tek satırda toplanır, adresteki değer sunucuya gitmez.
export function rotaSablonu(yol: string): string {
  const yalin = yol.split(/[?#]/, 1)[0] ?? '/';
  const parcalar = yalin.split('/').map((p) => (/^\d+$/.test(p) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p) ? ':id' : p));
  return (parcalar.join('/') || '/').slice(0, 120);
}

interface Acik { rota: string; baslangic: number; bekleyen: Set<string>; agdan: boolean; hata: boolean }

export interface Olcucu {
  gecis(yol: string): void;
  sorguBasladi(anahtar: string): void;
  sorguBitti(anahtar: string, hata: boolean): void;
  // Geçişten sonraki ilk karede ya da son istek bittikten sonraki karede çağrılır: bekleyen istek yoksa ölçü kapanır.
  kare(): void;
  zamanAsimi(): void;
  bosalt(): Olcu[];
}

// Saf durum makinesi: zaman ve olaylar dışarıdan gelir (test edilebilir). Geçişten önce başlamış istek (arka plan tazelemesi) sayılmaz.
export function olcucuKur(simdi: () => number = () => performance.now()): Olcucu {
  let acik: Acik | null = null;
  const kuyruk: Olcu[] = [];
  const kapat = (sonuc: Sonuc, sure?: number): void => {
    if (acik === null) return;
    const sureMs = Math.min(EN_UZUN_MS, Math.max(0, Math.round(sure ?? simdi() - acik.baslangic)));
    if (kuyruk.length < KUYRUK_EN_COK) kuyruk.push({ rota: acik.rota, sureMs, sonuc, onbellek: !acik.agdan });
    acik = null;
  };
  return {
    gecis(yol) {
      const rota = rotaSablonu(yol);
      if (acik !== null && acik.rota === rota) return;
      kapat('terk');
      acik = { rota, baslangic: simdi(), bekleyen: new Set(), agdan: false, hata: false };
    },
    sorguBasladi(anahtar) {
      if (acik === null) return;
      acik.bekleyen.add(anahtar);
      acik.agdan = true;
    },
    sorguBitti(anahtar, hata) {
      if (acik === null || !acik.bekleyen.delete(anahtar)) return;
      if (hata) acik.hata = true;
    },
    kare() {
      if (acik === null || acik.bekleyen.size > 0) return;
      kapat(acik.hata ? 'hata' : 'tamam');
    },
    zamanAsimi() {
      if (acik !== null && simdi() - acik.baslangic >= EN_UZUN_MS) kapat('zaman-asimi', EN_UZUN_MS);
    },
    bosalt() {
      return kuyruk.splice(0, kuyruk.length);
    },
  };
}

type Gonderici = (olculer: Olcu[]) => Promise<unknown>;
const sunucuyaGonder: Gonderici = (olculer) => api.post(EKRAN_ACILIS_YOLU, { olculer, commit: DERLEME.commit }, { arkaPlan: true, oturumBitirmez: true, zamanAsimiMs: ZAMAN_ASIMI_MS });

export function gonder(olcucu: Olcucu, gonderici: Gonderici = sunucuyaGonder): void {
  const hepsi = olcucu.bosalt();
  for (let i = 0; i < hepsi.length; i += TOPLU_EN_COK) {
    try { void gonderici(hepsi.slice(i, i + TOPLU_EN_COK)).catch(() => undefined); } catch { /* ölçü kaybı kabul */ }
  }
}

// Sorgu önbelleğinin olaylarını ölçücüye bağlar; durduran işlevi döner.
export function onbellegeBagla(olcucu: Olcucu, onbellek: QueryCache, kare: (f: () => void) => void): () => void {
  return onbellek.subscribe((o) => {
    if (o.type !== 'updated') return;
    const { fetchStatus, status } = o.query.state;
    if (o.action.type === 'fetch' && fetchStatus === 'fetching') olcucu.sorguBasladi(o.query.queryHash);
    else if (fetchStatus === 'idle') {
      olcucu.sorguBitti(o.query.queryHash, status === 'error');
      kare(() => { olcucu.kare(); });
    }
  });
}
