import { SORUN_KISI_EN_COK } from '#paylasilan/sorun-degerleri.ts';
import type { Gorulme } from './kurallar.ts';

// Görülmeler bellekte toplanır, zamanlanmış iş yazar (isler.ts `saglik-sorun`): hata bildirimi isteğin işlemine ve cevabına
// bağlanmaz, istek havuzundan bağlantı istemez. Havuz dolduğu için doğan hata havuzu daha çok doldurmaz.
export const KUYRUK_EN_COK = 200;
export const YAZIM_ARALIGI_MS = 60_000;
export const DERLEME_EN_COK = 20;

export interface BekleyenSorun {
  // En son görülme; metni ve örneği bundan yazılır.
  son: Gorulme;
  kez: number;
  ilkAn: Date;
  sonAn: Date;
  kisiler: Set<number>;
  // Her derlemeden bir görülme, en yeni DERLEME_EN_COK derleme: biri bile çalışan sürümdense sorunun durumu ona göre değişir.
  derlemeler: Gorulme[];
}

export class SorunKuyrugu {
  private readonly bekleyen = new Map<string, BekleyenSorun>();
  private readonly sonYazim = new Map<string, number>();
  private kayip = 0;

  // Her zaman hemen döner ve hata atmaz; dolu kuyrukta yeni sorun düşer ve sayılır.
  ekle(g: Gorulme | null): void {
    if (g === null) return;
    const b = this.bekleyen.get(g.parmakIzi);
    if (b === undefined) {
      if (this.bekleyen.size >= KUYRUK_EN_COK) { this.kayip += 1; return; }
      this.bekleyen.set(g.parmakIzi, { son: g, kez: 1, ilkAn: g.an, sonAn: g.an, kisiler: new Set(g.kisiId === null ? [] : [g.kisiId]), derlemeler: [g] });
      return;
    }
    b.kez += 1;
    if (g.an < b.ilkAn) b.ilkAn = g.an;
    if (g.an >= b.sonAn) { b.sonAn = g.an; b.son = g; }
    if (g.kisiId !== null) kisiEkle(b, g.kisiId);
    derlemeEkle(b, g);
  }

  // Sırası gelenler: ilk görülme hemen, aynı sorunun sonrakileri dakikada bir. Yazılan `yazildi` ile, yazılamayan yerinde kalır.
  siradakiler(simdi: number, hepsi = false): { parmakIzi: string; sorun: BekleyenSorun }[] {
    for (const [p, an] of this.sonYazim) if (simdi - an >= YAZIM_ARALIGI_MS) this.sonYazim.delete(p);
    return [...this.bekleyen].filter(([p]) => hepsi || !this.sonYazim.has(p)).map(([parmakIzi, sorun]) => ({ parmakIzi, sorun }));
  }

  // Yazım sürerken gelen görülme kaybolmaz: yazılan alınır, sonradan gelen yeni kayıtta toplanır.
  al(parmakIzi: string): BekleyenSorun | null {
    const b = this.bekleyen.get(parmakIzi) ?? null;
    this.bekleyen.delete(parmakIzi);
    return b;
  }

  yazildi(parmakIzi: string, simdi: number): void {
    this.sonYazim.set(parmakIzi, simdi);
  }

  // Veritabanına ulaşılamadı: sayılar korunur, arada gelenlerle birleşir.
  geriKoy(parmakIzi: string, b: BekleyenSorun): void {
    const yeni = this.bekleyen.get(parmakIzi);
    if (yeni === undefined) { this.bekleyen.set(parmakIzi, b); return; }
    yeni.kez += b.kez;
    if (b.ilkAn < yeni.ilkAn) yeni.ilkAn = b.ilkAn;
    if (b.sonAn > yeni.sonAn) { yeni.sonAn = b.sonAn; yeni.son = b.son; }
    for (const k of b.kisiler) kisiEkle(yeni, k);
    for (const g of b.derlemeler) derlemeEkle(yeni, g);
  }

  dustu(kez: number): void {
    this.kayip += kez;
  }

  get kaydedilemeyen(): number {
    return this.kayip;
  }
}

const derlemeAnahtari = (g: Gorulme): string => (typeof g.derleme === 'string' ? g.derleme : `sekme:${g.derleme.commit ?? ''}`);

// Veritabanı saatlerce yokken de kayıt sınırlı kalır.
function kisiEkle(b: BekleyenSorun, kisiId: number): void {
  if (b.kisiler.size <= SORUN_KISI_EN_COK) b.kisiler.add(kisiId);
}
function derlemeEkle(b: BekleyenSorun, g: Gorulme): void {
  if (b.derlemeler.some((a) => derlemeAnahtari(a) === derlemeAnahtari(g))) return;
  b.derlemeler.push(g);
  if (b.derlemeler.length <= DERLEME_EN_COK) return;
  // Geri konan kayıt eskidir ama listeye sonradan girer: atılacak olan sırayla değil anıyla bulunur.
  const enEski = b.derlemeler.reduce((a, d) => (d.an < a.an ? d : a));
  b.derlemeler = b.derlemeler.filter((d) => d !== enEski);
}

export const surecKuyrugu = new SorunKuyrugu();
