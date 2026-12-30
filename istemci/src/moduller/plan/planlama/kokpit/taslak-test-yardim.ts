import { vi } from 'vitest';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import type { TaslakYazici } from './taslak.ts';
import type { Hareket } from './yazma-sirasi.ts';

// Taslak sahtedir: yazılan komutlar toplanır, değerlendirme sabit sonuç döner.
export function sahteTaslak(dataVer: number, ozet: Record<string, unknown> = { wT: 20, late: 0, n: 2 }) {
  const yazilan: TaslakKomutu[] = [];
  const t: TaslakYazici = {
    cevap: null, mesgul: false, diziliyor: false, hata: null,
    yaz: vi.fn((k: TaslakKomutu) => { yazilan.push(k); return Promise.resolve(true); }),
    diz: vi.fn(() => Promise.resolve(true)),
    dizIsler: vi.fn(() => Promise.resolve(true)),
    degerlendir: vi.fn(() => Promise.resolve({
      is: 'ORN-is', cevap: { calismaSurumu: 9, dataVer, baslangic: null, simdi: 0, maliyetGorunur: false, sonuc: { tur: 'plan-uygula' as const, plan: { ozet } } },
    })),
    dizmeyiYaz: vi.fn(() => Promise.resolve(true)), geriAl: vi.fn(() => Promise.resolve(true)), ileriAl: vi.fn(() => Promise.resolve(true)), ileriAdim: 0, vazgec: vi.fn(() => Promise.resolve(true)),
    secimYaz: vi.fn(() => Promise.resolve(true)), yenile: vi.fn(),
    tasi: vi.fn((h: Hareket) => { yazilan.push(h.komut); return Promise.resolve(true); }),
    // Okla bekletme sahtede beklemez: son basışın komutu hemen yazılmış sayılır.
    beklet: vi.fn((_: string, l: readonly Hareket[]) => { yazilan.push(...l.map((h) => h.komut)); }), bekletileniGonder: vi.fn(), sonKapat: vi.fn(),
    sira: { hareketler: [], bekletilen: [], gonderilmemis: 0, geriAliniyor: 0, ileriAliniyor: 0, hesapBasi: null, hesapHatasi: null, son: null },
  };
  return { t, yazilan };
}
