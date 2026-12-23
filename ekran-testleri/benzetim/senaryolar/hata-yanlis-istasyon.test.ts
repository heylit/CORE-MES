import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-yanlis-istasyon.ts';
import { reddet, sahteKos } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const ILETI = ['Bu malzeme etiketi henüz teslim alınmadı; önce teslim alın.', 'Bu malzeme etiketi Freze için; bu istasyona gelen etiketi okutun.', 'Bu malzeme etiketi bu iş emrinin değil.'];
const sunucu = (iletiler: readonly (string | null)[] = ILETI, kontrolde = 0): Sahte => ({
  bakiye: () => [{ ist: 1, statuId: 61, adet: 4 }, ...(kontrolde === 0 ? [] : [{ ist: 2, statuId: 61, adet: kontrolde }])],
  yanit: (c, n) => { const m = iletiler[n - 1]; return c.yol.includes('baslatma-karti') && typeof m === 'string' ? reddet(400, m) : undefined; },
});

describe('Y3: yanlış istasyonun etiketi', () => {
  it('üç yanlış okutma kendi nedeniyle reddedilir ve sayılar değişmez', async () => {
    assert.deepEqual((await sahteKos(senaryo, sunucu())).dusen, []);
  });
  it('yanlış okutma kabul edilirse ya da başka nedenle reddedilirse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu([ILETI[0] ?? '', null]))).dusen.join(), /^frezeye gelen etiket kontrolde okutulur: 200/);
    assert.match((await sahteKos(senaryo, sunucu([ILETI[0] ?? '', ILETI[1] ?? '', 'Yetkiniz yok.']))).dusen.join(), /^başka emrin işinde okutulur: 400/);
  });
  it('parça kontrole geçerse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu(ILETI, 4))).dusen.join(), /kontrol 4/);
  });
});
