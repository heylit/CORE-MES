import { describe, expect, it } from 'vitest';
import { BOS_TASLAK, SAAT_ORNEGI, taslakGovdesi, taslakHatalari, zamanCoz } from './uretim-akisi-giris.ts';

// Sabit an: tarayıcı saat dilimiyle kurulur, karşılaştırma da aynı dilimle.
const SIMDI = new Date(2026, 11, 6, 15, 0, 0, 0);
const yerel = (ay: number, gun: number, saat: number, dk: number, yil = 2026) => new Date(yil, ay, gun, saat, dk).toISOString();

describe('Üretim akışı elle giriş taslağı (4248 E1)', () => {
  it('saat bugün, gün.ay bu yıl, tam tarih olduğu gibi; okunamayan null', () => {
    expect(zamanCoz('08:30', SIMDI)).toBe(yerel(11, 6, 8, 30));
    expect(zamanCoz('05.12 22:15', SIMDI)).toBe(yerel(11, 5, 22, 15));
    expect(zamanCoz('30.11.2026 7.05', SIMDI)).toBe(yerel(10, 30, 7, 5));
    for (const m of ['', '8', '24:00', '12:60', '31.02 08:00', 'dün 08:00']) expect(zamanCoz(m, SIMDI)).toBeNull();
  });

  it('eksik hücreler işaretlenir; hurda varsa neden zorunlu; bitiş ileri ya da başlangıçtan önce olamaz', () => {
    expect(taslakHatalari(BOS_TASLAK, SIMDI)).toEqual({
      emir: 'Emir seçin', adim: 'Adım seçin', ureten: 'Üreteni seçin', baslangic: SAAT_ORNEGI, bitis: SAAT_ORNEGI, saglam: 'Sağlam ya da hurda girin',
    });
    const dolu = { ...BOS_TASLAK, emir: '7', adim: '21', ureten: '3', baslangic: '08:00', bitis: '10:00', saglam: '40' };
    expect(taslakHatalari(dolu, SIMDI)).toEqual({});
    expect(taslakHatalari({ ...dolu, hurda: '2' }, SIMDI)).toEqual({ neden: 'Hurda nedeni seçin' });
    expect(taslakHatalari({ ...dolu, bitis: '07:00' }, SIMDI)).toEqual({ bitis: 'Bitiş başlangıçtan sonra olmalı' });
    expect(taslakHatalari({ ...dolu, bitis: '16:00' }, SIMDI)).toEqual({ bitis: 'Bitiş şu andan ileri olamaz' });
    expect(taslakHatalari({ ...dolu, saglam: '4,5' }, SIMDI)).toEqual({ saglam: 'Tam sayı yazın' });
  });

  it('hatasız taslak sunucu gövdesine çevrilir; hurdasızda neden gitmez', () => {
    const dolu = { ...BOS_TASLAK, emir: '7', adim: '21', ureten: '3', baslangic: '08:00', bitis: '10:00', saglam: '40', neden: '5' };
    expect(taslakGovdesi(dolu, SIMDI)).toEqual({
      emirId: 7,
      govde: { isEmriId: 21, baslangic: yerel(11, 6, 8, 0), bitis: yerel(11, 6, 10, 0), saglam: 40, hurda: 0, hurdaNedeniId: null, operatorId: 3, makineId: null, not: null },
    });
    expect(taslakGovdesi({ ...dolu, hurda: '2' }, SIMDI)?.govde.hurdaNedeniId).toBe(5);
    expect(taslakGovdesi({ ...dolu, makine: '9' }, SIMDI)?.govde.makineId).toBe(9);
    expect(taslakGovdesi({ ...dolu, ureten: '' }, SIMDI)).toBeNull();
  });
});
