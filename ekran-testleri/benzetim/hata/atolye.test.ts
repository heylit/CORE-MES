import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { ATOLYE_ROLLERI, DEPO, OPERATOR, hataKos } from './atolye.ts';
import type { Atolye } from './atolye.ts';
import { reddet, sahteKos, tamam } from './sahte-sunucu.ts';
import type { Sahte } from './sahte-sunucu.ts';
import { senaryo } from '../senaryo.ts';

const kos = (is: (a: Atolye) => Promise<void>, t: Sahte = {}) => sahteKos(senaryo({ ad: 'hata-deneme', roller: ATOLYE_ROLLERI, kos: (b) => hataKos(b, is) }), t);
const IS = { id: 7, opNo: 10, ist: { id: 1, kod: 'BNZ-T', makineId: 1 } };

describe('hata atölyesi', () => {
  it('istasyonda duranı adede çevirir; artı ve eksi satır birbirini götürse de eksi satır sayılır', async () => {
    const bakiye = [['6', 25, 61], ['6', 7.5, null], ['6', -7.5, null], ['7', 2.5, null]].map(([ist, kg, statuId]) =>
      ({ konumKod: `IST-${String(ist)}`, partiId: 1, statuId, miktar: String(kg), kaliteDurumu: 'serbest' }));
    let okunan: unknown;
    const s = await kos(async (a) => { okunan = await a.duran(5, 'IST-6'); }, { yanit: () => tamam({ bakiyeler: bakiye }) });
    assert.deepEqual([s.dusen, okunan], [[], { ham: 0, islenmis: 10, eksi: 1 }]);
  });
  it('terminal kaydı 200 dönse de reddedilen satır varsa adım düşer ve senaryo durur', async () => {
    let sonrasi = false;
    const s = await kos(async (a) => { await a.say(IS, 3); sonrasi = true; }, { yanit: () => tamam({ eklenen: 1, reddedilen: [{ ileti: 'Malzeme istasyonda yok.' }] }) });
    assert.match(s.dusen.join(), /^OP 10: \+3 sağlam: 200 .*Malzeme istasyonda yok/);
    assert.equal(sonrasi, false);
  });
  it('kurulumda düşen adım yarıda bırakır; senaryonun kendi yanlışı yutulmaz', async () => {
    const s = await kos(async (a) => { await a.tamam(DEPO, 'ilk', 'POST', '/api/x', {}); await a.tamam(OPERATOR, 'ikinci', 'GET', '/api/y'); }, { yanit: () => reddet(500, 'x') });
    assert.deepEqual(s.adimlar.map((x) => [x.adim, x.sonuc]), [['ilk', 'dustu']]);
    const y = await kos(() => Promise.reject(new Error('senaryo yanlışı')));
    assert.match(y.dusen.join(), /senaryo yanlışı/);
  });
});
