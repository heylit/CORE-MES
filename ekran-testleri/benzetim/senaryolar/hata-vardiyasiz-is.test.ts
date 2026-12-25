import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import senaryo from './hata-vardiyasiz-is.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

// Plan başka emrin (kurulumdaki ilk emir) işlerini tutar; `yaz` sıra yazımının cevabı, `yerlesen` taslağa giren iş sayısıdır.
const sunucu = (yaz: (sira: number) => ReturnType<typeof tamam>, yerlesen = 2, ek: Partial<Sahte> = {}): Sahte => ({
  yuruyen: true, ...ek,
  yanit: (c, sira, k) => {
    const isler = k.emirler[0]?.isler.map((x) => ({ uretimEmriId: k.emirler[0]?.id, emirNo: 'E1', opNo: x.opNo, kaynak: { tur: 'makine', id: x.id } })) ?? [];
    if (c.yol === '/api/plan') return tamam({ surum: 1, yerlesmemis: isler });
    if (c.yol === '/api/plan/kuyruklari-yaz') return yaz(sira);
    if (c.yol === '/api/plan?taslak=9') return tamam({ yerlesimler: isler.slice(0, yerlesen) });
    return undefined;
  },
});
const yazildi = tamam({ taslak: 9 });
const bitirmeler = (s: Awaited<ReturnType<typeof sahteKos>>): number => s.cagrilar.filter((c) => JSON.stringify(c.govde ?? null).includes('"done"')).length;

describe('4869: vardiyasız tezgâhta süren iş', () => {
  it('başka emrin iki işi plana girer ve süren iş yerinde kalırsa geçer; vardiya yalnız öteki iş merkezine kurulur', async () => {
    const s = await sahteKos(senaryo, sunucu(() => yazildi));
    assert.deepEqual(s.dusen, []);
    assert.equal(s.cagrilar.filter((c) => c.yol === '/api/vardiyalar').length, 1);
  });
  it('plan yazımı reddedilirse düşer; iş yine de bitirilir', async () => {
    const s = await sahteKos(senaryo, sunucu(() => reddet(409, 'Plan motoru geçersiz sonuç verdi')));
    assert.match(s.dusen.join(), /başka emrin iki işi sıraya yazılır/);
    assert.equal(bitirmeler(s), 1);
  });
  it('eski sürüm yeniden denenir; plana tek iş girerse düşer', async () => {
    const eski = { durum: 409, govde: { ayrinti: { neden: ESKI_SURUM_NEDENI } } };
    assert.deepEqual((await sahteKos(senaryo, sunucu((n) => (n === 1 ? eski : yazildi)))).dusen, []);
    assert.match((await sahteKos(senaryo, sunucu(() => yazildi, 1))).dusen.join(), /planda 1 iş/);
  });
  it('süren iş durdurulmuş ya da malzemesi değişmişse düşer', async () => {
    const s = await sahteKos(senaryo, sunucu(() => yazildi, 2, { is: (_, n): Record<number, Record<string, unknown>> => (n === 1 ? { 10: { durum: 'bekliyor' } } : {}) }));
    assert.match(s.dusen.join(), /çalışıyor kalır.*bekliyor/);
  });
});
