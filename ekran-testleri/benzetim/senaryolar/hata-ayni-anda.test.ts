import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import asil, { kosul } from './hata-ayni-anda.ts';
import { ATOLYE_ROLLERI, hataKos } from '../hata/atolye.ts';
import { birlikte } from '../hata/kilit.ts';
import { reddet, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';
import { senaryo } from '../senaryo.ts';

// Gözcü `kacinci` sorudan başlayarak bekleyen görür.
const kos = (kacinci: number, t: Partial<Sahte> = {}) => {
  let n = 0;
  const gozcu = { emirBekleyeni: () => Promise.resolve((n += 1) >= kacinci) };
  return sahteKos(senaryo({ ad: 'hata-ayni-anda', roller: ATOLYE_ROLLERI, sonAdim: asil.sonAdim as (k: number) => string, kos: (b) => hataKos(b, (a) => kosul(a, gozcu)) }), { yuruyen: true, ...t });
};

describe('Y11: aynı anda iki işlem', () => {
  it('bekleme görülür ve sayılar tutarsa geçer', async () => {
    const s = await kos(1);
    assert.deepEqual(s.dusen, []);
    assert.equal(s.adimlar.filter((x) => x.sonuc === 'denenmedi').length, 0);
  });
  it('bekleme hiç görülmezse geçti değil denenmedi yazılır', async () => {
    const s = await kos(Infinity);
    assert.deepEqual(s.dusen, []);
    assert.equal(s.adimlar.filter((x) => x.sonuc === 'denenmedi' && /bekleme görülmedi/.test(x.ileti ?? '')).length, 4);
  });
  it('sunucu hatası, kaybolan giriş ya da iki kez düşen malzeme düşer', async () => {
    assert.match((await kos(1, { yanit: (c) => (c.yol.endsWith('/elle-hareket') ? reddet(500, 'x') : undefined) })).dusen.join(), /^Y11: sayım önce, elle giriş sonra/);
    assert.match((await kos(1, { bakiye: () => [{ statuId: null, adet: -1 }] })).dusen.join(), /ham 57/);
  });
  it('işler verilen sırayla ve öncekinin bitmesi beklenmeden gönderilir', async () => {
    const iz: string[] = [];
    let ac: () => void = () => undefined;
    const kapi = new Promise<void>((r) => { ac = r; });
    const r = await birlikte({ emirBekleyeni: () => Promise.resolve(true) }, 1, [
      async () => { iz.push('1 gitti'); await kapi; iz.push('1 bitti'); }, () => { iz.push('2 gitti'); ac(); return Promise.resolve(); },
    ]);
    assert.deepEqual([iz, r.bekledi], [['1 gitti', '2 gitti', '1 bitti'], true]);
  });
});
