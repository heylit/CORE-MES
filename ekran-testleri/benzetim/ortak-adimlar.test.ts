import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { gkkBekleyenleri, girisKontroluKabul } from './ortak-adimlar.ts';
import type { SenaryoBaglami } from './senaryo.ts';

const kayit = (malKabulSatirId: number, malKabulNo: string): Record<string, unknown> => ({ malKabulSatirId, malKabulNo, miktar: '4.000' });

describe('giriş kontrolü', () => {
  it('yalnız kendi mal kabulünün satırları seçilir; bozuk cevap sessizce boş sayılmaz', () => {
    assert.deepEqual(gkkBekleyenleri({ kayitlar: [kayit(1, 'MK-1'), kayit(2, 'MK-2')] }, 'MK-2'), [{ satirId: 2, miktar: '4.000' }]);
    assert.throws(() => gkkBekleyenleri({}, 'MK-1'), /kayitlar/);
    assert.throws(() => gkkBekleyenleri({ kayitlar: [{ malKabulNo: 'MK-1' }] }, 'MK-1'), /satır kimliği/);
  });

  it('her satır tam miktarla kabul edilir; kabul düşerse durur', async () => {
    const yollar: string[] = [];
    const baglam = (dusen: string | null): SenaryoBaglami => ({
      bekle: (rol: string, _ad: string, _y: string, yol: string, _d: number, govde?: unknown) => {
        yollar.push(`${rol} ${yol} ${JSON.stringify(govde) ?? ''}`.trim());
        if (yol === dusen) return Promise.resolve(null);
        return Promise.resolve(yol.endsWith('/bekleyenler') ? { kayitlar: [kayit(1, 'MK-1'), kayit(2, 'MK-1')] } : {});
      },
    }) as unknown as SenaryoBaglami;
    assert.equal(await girisKontroluKabul(baglam(null), { belge: { no: 'MK-1' } }), true);
    assert.deepEqual(yollar.slice(1), [1, 2].map((n) => `ornek.kalite /api/kalite-merkezi/giris/${String(n)}/gkk {"kabul":"4.000","hatali":"0"}`));
    assert.equal(await girisKontroluKabul(baglam('/api/kalite-merkezi/giris/1/gkk'), { belge: { no: 'MK-1' } }), false);
    await assert.rejects(girisKontroluKabul(baglam(null), {}), /belge\.no/);
  });
});
