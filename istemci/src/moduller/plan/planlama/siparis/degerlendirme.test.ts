import { describe, expect, it } from 'vitest';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { DEGERLENDIRME_BEKLEME_MS, degerlendirmeBeklemesi, degerlendirmeHatasi, degerlendirmeIste } from './degerlendirme.ts';

describe('sunucu değerlendirmesinin yoklaması', () => {
  it('ilk yoklamalar sık, sonrakiler üst sınırdadır', () => {
    expect([0, 1, 2, 9, 10, 40].map(degerlendirmeBeklemesi)).toEqual([100, 100, 200, 200, DEGERLENDIRME_BEKLEME_MS, DEGERLENDIRME_BEKLEME_MS]);
  });

  it('kısa iş üçüncü yoklamada biter; aradaki iki bekleme 100 ms sürer', async () => {
    const beklenen: number[] = [];
    let okuma = 0, an = 0;
    const cevap = { calismaSurumu: 1, sonuc: { tur: 'plan-uygula' } };
    const r = await degerlendirmeIste(1, { tur: 'plan-uygula', isler: ['*'] } as never, {
      post: () => Promise.resolve({ is: 'x' }) as never,
      get: () => Promise.resolve(++okuma < 3 ? { durum: 'suruyor' } : { durum: 'bitti', cevap }) as never,
      bekle: (ms) => { beklenen.push(ms); an += ms; return Promise.resolve(); },
      simdi: () => an,
    });
    expect(r).toBe(cevap);
    expect(beklenen).toEqual([100, 100]);
  });

  // 4299 a: ekran sunucunun süresi ve 30 sn pay kadar bekler; süre başlatma cevabından gelir. Saat sahte uçtadır.
  const hicBitmeyen = (sureSn?: number) => {
    let an = 0;
    const u = {
      post: () => Promise.resolve(sureSn === undefined ? { is: 'x' } : { is: 'x', sureSn }) as never,
      get: () => Promise.resolve({ durum: 'suruyor' }) as never,
      bekle: (ms: number) => { an += ms; return Promise.resolve(); },
      simdi: () => an,
    };
    return { u, an: () => an };
  };
  it('bekleme sınırı ayarın süresi artı 30 sn; süre gelmezse 120 artı 30 sn', async () => {
    for (const [sureSn, sinir] of [[30, 60_000], [600, 630_000], [undefined, 150_000]] as const) {
      const h = hicBitmeyen(sureSn);
      await expect(degerlendirmeIste(1, { tur: 'plan-kur' } as never, h.u)).rejects.toMatchObject({ durum: 503 });
      expect(h.an()).toBeGreaterThanOrEqual(sinir);
      expect(h.an()).toBeLessThan(sinir + DEGERLENDIRME_BEKLEME_MS + 1);
    }
  });

  it('503 iletisi sunucununki olarak ekrana çıkar; öteki hatalar ekranın metniyle kalır', () => {
    const doldu = "Plan hesabı 30 sn'de bitmedi. Kısıtları azaltın ya da Sistem Ayarları'nda Plan hesap süresini artırın.";
    expect(degerlendirmeHatasi(new ApiHatasi(503, { kod: 'MESGUL', mesaj: doldu }))).toEqual({ metin: doldu, yenile: false });
    const kuyruk = 'Başka bir plan hesabı sürüyor; o bitince yeniden deneyin.';
    expect(degerlendirmeHatasi(new ApiHatasi(503, { kod: 'MESGUL', mesaj: kuyruk })).metin).toBe(kuyruk);
    expect(degerlendirmeHatasi(new Error('ağ')).metin).toBe('Hesap yapılamadı. Biraz sonra yeniden deneyin.');
  });
});
