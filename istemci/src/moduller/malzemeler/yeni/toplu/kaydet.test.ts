import { describe, expect, it } from 'vitest';
import { AgHatasi, ApiHatasi } from '../../../../ortak/veri/api.ts';
import type { KartKaydi } from '../tipler.ts';
import { sirayiKaydet, type KayitGirdisi, type SatirSonucu } from './kaydet.ts';
import { kartlar } from './test-verisi.ts';

const kart = (id: string): KartKaydi => ({ ...kartlar[0]!.kayit, id });
const girdiler = (n: number): KayitGirdisi[] => Array.from({ length: n }, (_, i) => ({ id: `s${String(i)}`, kart: `t${String(i)}`, kayit: kart(`t${String(i)}`) }));
const api = (durum: number, ayrinti?: unknown, mesaj = 'ORN ret') => new ApiHatasi(durum, { kod: 'X', mesaj, ayrinti } as never);

async function kos(n: number, hatalar: Record<string, unknown>, ek: { oku?: (k: string) => KartKaydi | null; dur?: number } = {}) {
  const giden: string[] = []; const sonuc: Record<string, SatirSonucu> = {};
  const r = await sirayiKaydet(girdiler(n), {
    gonder: (k) => { giden.push(k.id!); const h = hatalar[k.id!]; return h ? Promise.reject(h as Error) : Promise.resolve({ kod: `ORN-${k.id!}` }); },
    oku: (k) => Promise.resolve(ek.oku?.(k) ?? null), basladi: () => undefined, bitti: (id, x) => { sonuc[id] = x; }, durdurulduMu: () => ek.dur !== undefined && giden.length >= ek.dur,
  });
  return { r, giden, sonuc };
}

describe('toplu ekleme: kayıt sırası', () => {
  it('K2: bir satırın reddi ötekileri durdurmaz', async () => {
    const x = await kos(3, { t1: api(400) });
    expect(x.r).toEqual({ acilan: 2, reddedilen: 1, durma: null });
    expect([x.sonuc['s0'], x.sonuc['s1']]).toEqual([{ tur: 'acildi', kod: 'ORN-t0' }, { tur: 'ret', ileti: 'ORN ret' }]);
  });
  it.each([401, 403, 408, 429])('K5: %i sırayı durdurur, kalanlar gönderilmez', async (durum) => {
    const x = await kos(3, { t1: api(durum) });
    expect([x.giden, x.r.durma, x.sonuc['s2']]).toEqual([['t0', 't1'], 'ORN ret', undefined]);
  });
  it('K5: ağ kopunca durur ve satır yeniden denenebilir kalır', async () => {
    const x = await kos(3, { t0: new AgHatasi(new TypeError('x')) });
    expect([x.giden, x.sonuc['s0']]).toEqual([['t0'], { tur: 'ret', ileti: 'Cevap gelmedi; yeniden denenince çift kart açılmaz.' }]);
    expect(x.r.durma).toContain('ulaşılamıyor');
  });
  it('K5: 5xx bir satırı atlar, ikincisi durdurur', async () => {
    const x = await kos(4, { t0: api(500), t2: api(503) });
    expect([x.giden, x.r.acilan]).toEqual([['t0', 't1', 't2'], 1]);
  });
  it.each([['sürümlü 409', { stokKodu: 'ORN-9', surum: 1 }], ['S1: ayrıntısız 409', undefined]])('K3: kart yazılmış, cevabı kaybolmuşsa satır kaydedildi olur (%s)', async (_ad, ayrinti) => {
    const x = await kos(1, { t0: api(409, ayrinti) }, { oku: (k) => ({ ...kart(k), com: { ...kart(k).com, kod: 'ORN-9' } }) });
    expect(x.sonuc['s0']).toEqual({ tur: 'acildi', kod: 'ORN-9' });
  });
  it('K4: yazılmış kart tablodakinden farklıysa üstüne yazılmaz, satır söyler', async () => {
    const x = await kos(1, { t0: api(409, { surum: 1 }) }, { oku: (k) => ({ ...kart(k), dims: { d: 51, l: 1000 } }) });
    expect(x.sonuc['s0']).toMatchObject({ tur: 'farkli' });
  });
  it('K6: aynı malzemenin başka kartı varsa sunucunun sözü yazılır; aynı anda açılmışsa da söylenir', async () => {
    expect((await kos(1, { t0: api(409, { kartlar: [] }, 'Bu malzemenin kartı zaten var: ORN-3.') })).sonuc['s0']).toEqual({ tur: 'ret', ileti: 'Bu malzemenin kartı zaten var: ORN-3.' });
    expect((await kos(1, { t0: api(409) })).sonuc['s0']).toEqual({ tur: 'ret', ileti: 'Aynı malzeme az önce açıldı; katalogdan bak.' });
  });
  it('409 sonrası kart okunamazsa sonuç uydurulmaz, sıra durur', async () => {
    const x = await kos(2, { t0: api(409) }, { oku: () => { throw new AgHatasi(new TypeError('x')); } });
    expect([x.giden, x.sonuc['s0']!.tur]).toEqual([['t0'], 'ret']);
  });
  it('Durdur: süren istek biter, sonraki gönderilmez', async () => {
    const x = await kos(3, {}, { dur: 1 });
    expect([x.giden, x.r]).toEqual([['t0'], { acilan: 1, reddedilen: 0, durma: 'Durduruldu.' }]);
  });
});
