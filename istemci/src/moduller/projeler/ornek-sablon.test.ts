import { describe, expect, it } from 'vitest';
import { APQP_SABLONU, ORNEK_SABLON, type OrnekSatir } from './ornek-sablon.ts';

// Örnekler kayıt değildir ama forma dolup sunucuya gider: sözleşmenin sınırlarını (paylasilan/sozlesme/projeler.ts sablonKalemiGovdesi;
// istemci zod'u değer olarak ithal etmez) ve "önceki görev önce gelir" kuralını burada geçmeli.
const denetle = (satirlar: readonly OrnekSatir[]) => {
  expect(satirlar.length).toBeLessThanOrEqual(100);
  satirlar.forEach((o, i) => {
    const yer = `${String(i)}. satır: ${o.ad}`;
    if (o.onceki !== null) expect(o.onceki, yer).toBeLessThan(i);
    expect(o.ad.length, yer).toBeLessThanOrEqual(200);
    expect(o.asama.length, yer).toBeLessThanOrEqual(80);
    expect(o.adimlar.length, yer).toBeLessThanOrEqual(50);
    expect(o.sureGun >= 1 && o.sureGun <= 365 && Math.abs(o.gun) <= 365, yer).toBe(true);
  });
};

describe('örnek görev şablonları', () => {
  it('talaşlı imalat hazırlığı sözleşme sınırlarında', () => { denetle(ORNEK_SABLON); });
  it('APQP örneği sözleşme sınırlarında; ilk dört fazın son görevi o fazın kapısıdır (3845)', () => {
    denetle(APQP_SABLONU);
    const fazlar = [...new Set(APQP_SABLONU.map((o) => o.asama))];
    expect(fazlar).toHaveLength(5);
    for (const [i, faz] of fazlar.slice(0, 4).entries()) {
      const son = APQP_SABLONU.filter((o) => o.asama === faz).at(-1);
      expect(son?.ad.startsWith(`Kapı ${String(i + 1)} ·`)).toBe(true);
    }
    expect(APQP_SABLONU.every((o) => o.madde === null)).toBe(true);
  });
});
