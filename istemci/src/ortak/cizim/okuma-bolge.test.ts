import { describe, expect, it } from 'vitest';
import { bolgeCarpanlari, bolgeYonu, kelimeAyikla, olcuOnerileri, yonOnceligi, type MetinOgesi } from './okuma.ts';

// Bölge okumasının yönü (4346 D3). Yazılar uydurmadır.
const DIK = -Math.PI / 2;
const oge = (s: string, x: number, y: number, a: number, conf: number, w = 60, h = 20) => ({ s, x, y, h, a, w, conf });

describe('bölgenin yönü', () => {
  it('dar uzun bölge dikey, geniş alçak bölge yatay, ikisi arası belirsiz', () => {
    expect([bolgeYonu([0, 0, 30, 120]), bolgeYonu([0, 0, 120, 30]), bolgeYonu([0, 0, 60, 80]), bolgeYonu([0, 0, 0, 0])]).toEqual(['dikey', 'yatay', null, null]);
    expect([bolgeYonu([0, 0, 40, 60]), bolgeYonu([0, 0, 40, 61]), bolgeYonu([0, 0, 60, 40]), bolgeYonu([0, 0, 61, 40])]).toEqual([null, 'dikey', null, 'yatay']);
  });
  it('çarpan önce bölgenin kısa kenarından (yazı boyu), sonra eski genel çarpan; sınırlar 0.5-4 ve 1-4, çeyrek adım, aynıysa tek', () => {
    expect(bolgeCarpanlari([0, 0, 141, 238])).toEqual([0.5, 4]);
    expect(bolgeCarpanlari([0, 0, 47, 120])).toEqual([1.5, 4]);
    expect(bolgeCarpanlari([0, 0, 300, 40])).toEqual([1.75, 4]);
    expect(bolgeCarpanlari([0, 0, 10, 12])).toEqual([4]);
    expect(bolgeCarpanlari([0, 0, 2000, 1500])).toEqual([0.5, 1.0]);
  });
  it('yönü tutan okuma puan alır; yön yoksa puan yok', () => {
    const d = oge('1', 0, 0, DIK, 90), y = oge('1', 0, 0, 0, 90), ust = oge('1', 0, 0, Math.PI / 2, 90);
    expect([yonOnceligi('dikey')(d), yonOnceligi('dikey')(ust), yonOnceligi('dikey')(y), yonOnceligi('yatay')(y), yonOnceligi('yatay')(d), yonOnceligi(null)(d)])
      .toEqual([80, 80, 0, 80, 0, 0]);
  });
  it('dikey bölgede dikey okuma, rakamı uzun yatay parça okumasını ezer; yön verilmezse eski seçim (yatay parça) kalır', () => {
    // Dikey "(3.5)" yatay geçişte üst üste kısa rakamlı parçalar olarak okunur; ikisi aynı yeri kaplar.
    const dikey = () => oge('(3.5)', 100, 200, DIK, 70, 60, 20), yatay = () => oge('35110', 82, 200, 0, 75, 40, 60);
    expect(kelimeAyikla([dikey(), yatay()], yonOnceligi('dikey')).map((o) => o.s)).toEqual(['(3.5)']);
    expect(kelimeAyikla([dikey(), yatay()]).map((o) => o.s)).toEqual(['35110']);
  });
});

describe('PDF yorumundan gelen öneri (Risk D2 n1)', () => {
  it('nedeni "PDF yorumu", en çok "kontrol et" düzeyi', () => {
    const y = (font?: string): MetinOgesi => ({ s: 'Ø12 ±0.05', x: 400, y: 300, h: 20, a: 0, w: 110, ...(font ? { font } : {}) });
    const oku = (font?: string) => olcuOnerileri([y(font)], 'm', { w: 1200, h: 800, ink: null, auto: 'low' })[0]!;
    expect([oku().lvl, oku().why]).toEqual(['high', expect.not.stringContaining('PDF yorumu')]);
    expect([oku('yorum').lvl, oku('yorum').on, oku('yorum').why]).toEqual(['mid', false, expect.stringContaining('PDF yorumu')]);
  });
});
