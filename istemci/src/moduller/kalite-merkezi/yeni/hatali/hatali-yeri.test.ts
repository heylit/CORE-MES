import { describe, expect, it } from 'vitest';
import { ekli, gonderMetni, terminalYerRozeti } from './hatali-yeri.ts';

describe('5349 istasyon adının eki', () => {
  it('sondaki sayı okunuşuyla uyar', () => {
    const y = (ad: string) => ekli(ad, 'yonelme'), d = (ad: string) => ekli(ad, 'ayrilma');
    expect(['Freze 1', 'Freze 2', 'Freze 3', 'Freze 6', 'Freze 9', 'Freze 10', 'Freze 20', 'Freze 40', 'Freze 100', 'Freze 1000'].map(y))
      .toEqual(["Freze 1'e", "Freze 2'ye", "Freze 3'e", "Freze 6'ya", "Freze 9'a", "Freze 10'a", "Freze 20'ye", "Freze 40'a", "Freze 100'e", "Freze 1000'e"]);
    expect(['Freze 1', 'Freze 3', 'Freze 4', 'Freze 40', 'Freze 60'].map(d)).toEqual(["Freze 1'den", "Freze 3'ten", "Freze 4'ten", "Freze 40'tan", "Freze 60'tan"]);
  });
  it('sözcük son ünlüsüyle uyar; eki kesin olmayan ad eksiz yazılır', () => {
    expect(["Taşlama", 'Freze', 'Torna', 'Montaj', 'Kesim', 'ISIL'].map((a) => ekli(a, 'yonelme'))).toEqual(["Taşlama'ya", "Freze'ye", "Torna'ya", "Montaj'a", "Kesim'e", "ISIL'a"]);
    expect(ekli('Montaj', 'ayrilma')).toBe("Montaj'dan");
    expect(['Kalite Bölümü', 'CNC', 'Torna (yedek)', ''].map((a) => ekli(a, 'yonelme'))).toEqual([null, null, null, null]);
    expect([gonderMetni('Freze 2'), gonderMetni('Kalite Bölümü'), gonderMetni(null)]).toEqual(["Freze 2'ye gönder", 'Gönder: Kalite Bölümü', 'Gönder']);
  });
});

it('5349 terminalde alanın adıyla birlikte kalitede olduğu yazar', () => {
  const y = { ad: 'Karantina 1', hedef: null, teslimNo: null, zaman: null, teslim: null };
  expect((['karantinada', 'kalitede', 'yolda', 'istasyonda'] as const).map((durum) => terminalYerRozeti({ ...y, durum }).ad)).toEqual(['Kalitede · Karantina 1', 'Kalitede · Karantina 1', 'Kaliteye yolda', 'İstasyonda']);
  expect(terminalYerRozeti({ ...y, ad: null, durum: 'kalitede' }).ad).toBe('Kalitede');
});
