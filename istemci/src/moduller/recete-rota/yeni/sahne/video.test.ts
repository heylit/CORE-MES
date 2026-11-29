import { afterEach, describe, expect, it, vi } from 'vitest';
import { bosAdim } from '../sartnameler/kurallar.ts';
import { medyaEkle, sesDesteklenirMi, sesliKayitTuru } from './video.ts';

const medya = (i: number, tur: 'resim' | 'video' = 'resim') => ({ ozet: String(i % 10).repeat(64), ad: `m${String(i)}.png`, tur, boyut: 100 });

describe('sahneden alınan resim ve video taslak adımına (3846 1b)', () => {
  it('yalnız seçili adıma eklenir; aynı dosya ikinci kez eklenmez; asıl liste değişmez', () => {
    const adimlar = [bosAdim(), bosAdim()];
    const r = medyaEkle(adimlar, 1, medya(1, 'video'));
    expect(Array.isArray(r) && r.map((a) => a.medya.length)).toEqual([0, 1]);
    expect(adimlar[1]?.medya).toEqual([]);
    const iki = Array.isArray(r) ? medyaEkle(r, 1, medya(1, 'video')) : r;
    expect(Array.isArray(iki) && iki[1]?.medya.length).toBe(1);
  });

  it('adımda beş medya varsa eklenmez; olmayan adım hata verir', () => {
    const dolu = { ...bosAdim(), medya: [1, 2, 3, 4, 5].map((i) => medya(i)) };
    expect(medyaEkle([dolu], 0, medya(6))).toEqual({ hata: 'Bu adımda en çok 5 resim ya da video olur; birini Metin ve kontrol sekmesinden kaldırın.' });
    expect(medyaEkle([dolu], 3, medya(6))).toEqual({ hata: 'Adım talimatta bulunamadı.' });
  });
});

describe('sesli video kopyası (3846)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('ses yalnız H.264 ile AAC kaydedilebiliyorsa ve Web Audio varsa açılır', () => {
    vi.stubGlobal('AudioContext', class {});
    vi.stubGlobal('MediaRecorder', { isTypeSupported: (t: string) => t === 'video/mp4;codecs=avc1,mp4a.40.2' });
    expect(sesliKayitTuru()).toBe('video/mp4;codecs=avc1,mp4a.40.2');
    expect(sesDesteklenirMi()).toBe(true);
    vi.stubGlobal('MediaRecorder', { isTypeSupported: (t: string) => t === 'video/mp4' });
    expect(sesliKayitTuru()).toBeNull();
    expect(sesDesteklenirMi()).toBe(false);
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true });
    vi.stubGlobal('AudioContext', undefined);
    expect(sesDesteklenirMi()).toBe(false);
  });
});
