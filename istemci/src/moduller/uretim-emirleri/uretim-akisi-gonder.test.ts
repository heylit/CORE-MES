import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgHatasi, ApiHatasi } from '../../ortak/veri/api.ts';
import { sunucuKur, OKUYUCU, json } from './test-ortak.tsx';
import { elleKomutGonder, hatadanSonraKimlik, type ElleKomut } from './uretim-akisi-gonder.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const HAREKET: ElleKomut = {
  tur: 'hareket', emirId: 41,
  govde: { isEmriId: 5, baslangic: '2026-01-05T08:00:00.000Z', bitis: '2026-01-05T09:00:00.000Z', saglam: 3, hurda: 0, hurdaNedeniId: null, operatorId: 7, makineId: null, not: null },
};
const DUZELTME: ElleKomut = { tur: 'duzeltme', emirId: 41, govde: { sayimId: 12, adet: 2, hurdaNedeniId: null, neden: 'ORN- yanlis sayim' } };

describe('4269 elle giriş ve düzeltme istek kimliği', () => {
  it('iki komut da istek kimliği başlığıyla gider (uç tekrar korumalı, kimliksiz istek reddedilir)', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'POST /adimli-emirler/41/elle-hareket': () => json(201, { hareketId: 1, uyari: null }),
      'POST /adimli-emirler/41/elle-duzeltme': () => json(201, { hareketId: 2, uyari: null }),
    });
    await elleKomutGonder(HAREKET, 'a1b2c3d4-0000-4000-8000-000000000001');
    await elleKomutGonder(DUZELTME, 'a1b2c3d4-0000-4000-8000-000000000002');
    expect(istekler.map((i) => [i.yol, i.kimlik])).toEqual([
      ['/adimli-emirler/41/elle-hareket', 'a1b2c3d4-0000-4000-8000-000000000001'],
      ['/adimli-emirler/41/elle-duzeltme', 'a1b2c3d4-0000-4000-8000-000000000002'],
    ]);
    expect(istekler[0]!.govde).toEqual(HAREKET.govde);
  });

  it('ağ hatasından sonra aynı taslak aynı kimlikle yeniden gider; sunucu tek hareket yazar', async () => {
    vi.useFakeTimers();
    const yazilan = new Map<string, number>();
    let kopuk = 1;
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, secenek?: RequestInit) => {
      const kimlik = (secenek?.headers as Record<string, string>)['istek-kimligi'] ?? '';
      if (kopuk > 0) { kopuk -= 1; throw new TypeError('Failed to fetch'); }
      if (!yazilan.has(kimlik)) yazilan.set(kimlik, yazilan.size + 1);
      return json(201, { hareketId: yazilan.get(kimlik), uyari: null });
    }));
    const kimlik = 'a1b2c3d4-0000-4000-8000-000000000003';
    const ilk = elleKomutGonder(HAREKET, kimlik);
    await vi.runAllTimersAsync();
    expect((await ilk).hareketId).toBe(1);
    // Kullanıcı yanıtı göremeden Kaydet'e yeniden basar: taslağın kimliği aynıdır.
    expect((await elleKomutGonder(HAREKET, kimlik)).hareketId).toBe(1);
    expect(yazilan.size).toBe(1);
  });

  it('sonucu bilinmeyen hatada kimlik korunur, kesin redde yenilenir', () => {
    const k = 'a1b2c3d4-0000-4000-8000-000000000004';
    expect(hatadanSonraKimlik(new AgHatasi(new Error('x')), k)).toBe(k);
    expect(hatadanSonraKimlik(new ApiHatasi(503, { kod: 'SUNUCU', mesaj: 'x' }), k)).toBe(k);
    const yeni = hatadanSonraKimlik(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x' }), k);
    expect(yeni).not.toBe(k);
    expect(yeni).toMatch(/^[0-9a-f-]{36}$/);
  });
});
