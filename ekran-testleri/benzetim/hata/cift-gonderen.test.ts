import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { DEPO } from './atolye.ts';
import { ciftGonderen, ciftHukmu, tekKayit } from './cift-gonderen.ts';
import { sahteKos, tamam } from './sahte-sunucu.ts';
import type { Ikinci } from './cift-gonderen.ts';
import type { SenaryoBaglami } from '../senaryo.ts';
import { senaryo } from '../senaryo.ts';

const cift = (ilk: unknown, ikinci: unknown, durum = 200): Ikinci => ({ uc: 'POST /x', ilk: { durum: 200, govde: ilk }, ikinci: { durum, govde: ikinci } });

describe('Y9: aynı istek iki kez', () => {
  it('saklı cevap, ret ve terminalin "eklenmedi"si tek kayıttır; yeni kimlikli 200 ve 500 değildir', () => {
    assert.equal(tekKayit(cift({ id: 5 }, { id: 5 })), true);
    assert.equal(tekKayit(cift({ id: 5 }, { mesaj: 'sürüm eski' }, 409)), true);
    assert.equal(tekKayit(cift({ eklenen: 1 }, { eklenen: 0 })), true);
    assert.equal(tekKayit(cift({ sonuc: 'yazildi' }, { sonuc: 'cakisma' })), true);
    assert.equal(tekKayit(cift({ id: 5 }, { id: 6 })), false);
    assert.equal(tekKayit(cift({ eklenen: 1 }, { eklenen: 1, uyarilar: [] })), false);
    assert.equal(tekKayit(cift({ id: 5 }, {}, 500)), false);
  });
  it('vardiya matrisinde istenen hücre bir kez bulunmalı; başka iş merkezinin araya giren hücresi yeni kayıt sayılmaz', () => {
    const istenen = { isMerkeziId: 1, gun: 2, vardiyaId: 3, acik: true };
    const hucre = { isMerkeziId: 1, gun: 2, vardiyaId: 3 }, baska = { isMerkeziId: 9, gun: 2, vardiyaId: 3 };
    const sonuc = (matris: unknown[]): boolean => tekKayit({ ...cift({ matris: [hucre] }, { matris }), istenen });
    assert.deepEqual([sonuc([hucre, baska]), sonuc([hucre, hucre]), sonuc([baska])], [true, false, false]);
  });
  it('hiç çift istek gitmemişse ya da biri yeni kayıt açmışsa akış geçmez', () => {
    assert.equal(ciftHukmu([]).gecti, false);
    assert.equal(ciftHukmu([cift({ id: 5 }, { id: 5 })]).gecti, true);
    const kotu = ciftHukmu([cift({ id: 5 }, { id: 5 }), cift({ id: 5 }, { id: 6 })]);
    assert.deepEqual([kotu.gecti, kotu.acan.length], [false, 1]);
  });
  it('yazma aynı kimlik ve gövdeyle iki kez, okuma bir kez gider; akış ilk cevapla sürer', async () => {
    const kimlikler: (string | undefined)[] = [];
    let donen: unknown, ikinci: readonly Ikinci[] = [];
    const s = await sahteKos(senaryo({
      ad: 'hata-deneme', roller: [DEPO],
      async kos(b) {
        const izli: SenaryoBaglami = { ...b, rol: (h) => ({ istek: (y, yol, g, sec) => { if (y !== 'GET') kimlikler.push(sec?.kimlik); return b.rol(h).istek(y, yol, g, sec); } }) };
        const c = ciftGonderen(izli);
        donen = await c.baglam.bekle(DEPO, 'yaz', 'POST', '/api/x/7/ac', 200, { a: 1 });
        await c.baglam.bekle(DEPO, 'oku', 'GET', '/api/y', 200);
        ikinci = c.ikinciler;
      },
    }), { yanit: (_, sira) => tamam({ id: sira }) });
    assert.deepEqual(s.cagrilar.map((c) => [c.yontem, c.govde]), [['POST', { a: 1 }], ['POST', { a: 1 }], ['GET', undefined]]);
    assert.ok(kimlikler[0] !== undefined && kimlikler[0] === kimlikler[1]);
    assert.deepEqual(donen, { id: 1 });
    assert.deepEqual(ikinci.map((x) => [x.uc, tekKayit(x)]), [['POST /api/x/:id/ac', false]]);
  });
});
