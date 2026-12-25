import { describe, expect, it } from 'vitest';
import { analizNotlari, dagilim, degerlerinIstatistigi, sinirDisiMi } from './hesap.ts';

describe('ölçüm analizi yardımcıları', () => {
  it('dağılım kutuları bütün ölçümleri sayar ve tolerans dışını işaretler', () => {
    const k = dagilim({ noktalar: [9.8, 10, 10, 10.1, 10.3].map((v) => ({ v })), lo: 9.9, hi: 10.2 });
    expect(k.reduce((a, b) => a + b.adet, 0)).toBe(5);
    expect(k[0]?.disarida).toBe(true);
    expect(k[k.length - 1]?.disarida).toBe(true);
    expect(dagilim({ noktalar: [], lo: 0, hi: 1 })).toEqual([]);
  });

  it('tek taraflı sınırda olmayan sınır aralığı ve tolerans dışını etkilemez', () => {
    const k = dagilim({ noktalar: [9.8, 10, 10.3].map((v) => ({ v })), lo: null, hi: 10.2 });
    expect(k[0]?.a).toBe(9.8);
    expect([k[0]?.disarida, k.at(-1)?.disarida]).toEqual([false, true]);
    expect([sinirDisiMi(9.8, null, 10.2), sinirDisiMi(10.3, null, 10.2), sinirDisiMi(9.8, 9.9, null)]).toEqual([false, true, true]);
  });

  it('değerlendirme eşiği ayardan alır; eşik yoksa yeterli denmez', () => {
    const st = degerlerinIstatistigi([10, 10.01, 9.99, 10]);
    const g = { ppk: 1.5, st, sinirDisi: 0, kirpildi: false };
    expect(analizNotlari({ ...g, durum: 'yeterli', ppkEnAz: 1.33 })).toEqual(['Ppk 1,50, eşik 1,33: yeterli.']);
    expect(analizNotlari({ ...g, durum: 'yetersiz', ppkEnAz: 1.67, sinirDisi: 2, kirpildi: true })).toEqual([
      '2 ölçüm sınır dışında.', 'Ppk 1,50, eşik 1,67: yetersiz. Ortalamayı merkeze alın ya da değişkenliği azaltın.', 'Yalnız son 250 ölçüm hesaba girdi.',
    ]);
    expect(analizNotlari({ ...g, durum: 'esik-yok', ppkEnAz: null })).toEqual(["Ppk eşiği Sistem Ayarları'nda tanımlı değil; yeterli ya da yetersiz denmez."]);
  });
});
