import { describe, expect, it } from 'vitest';
import { bekleyenKararla, kararKuyrukta, karariAyir, kayitsizKarar, kuyrukGonderilir } from '../../../../arkon/web/src/data/kuyruk.ts';

// Arkon'un gönderim kuyruğu (arkon/web/src/data/store.ts flush): ortak tablette kişi değişince öteki kişinin öğesi gönderilmez.
describe('Arkon gönderim kuyruğu sahibi', () => {
  it('öğe kuyruğa alan kişinin oturumunda gider', () => {
    expect(kuyrukGonderilir({ uid: '7' }, '7')).toBe(true);
  });
  it('başka kişinin ya da oturumsuz cihazın öğesi gönderilmez, kuyrukta bekler', () => {
    expect(kuyrukGonderilir({ uid: '7' }, '8')).toBe(false);
    expect(kuyrukGonderilir({ uid: '7' }, null)).toBe(false);
    expect(kuyrukGonderilir({ uid: '7' }, undefined)).toBe(false);
  });
  it('sahipsiz (önceki sürümde kuyruğa girmiş) öğe eskisi gibi gider', () => {
    expect(kuyrukGonderilir({}, '8')).toBe(true);
  });
});

// 4724: sonuç belgesinin lot kararı kuyruk öğesinde durur; terminalin ilerleme yazımı aynayı değiştirince karar kaybolmaz.
describe('Arkon gönderim kuyruğunda bekleyen lot kararı', () => {
  const karar = { karar: 'kabul', at: 1 }, kayitli = { ...karar, kayit: { no: 'LOT-DENEME-1' } };
  const oge = (k: unknown, id = 'P1', store = 'results') => ({ op: 'put', store, id, ...(k === undefined ? {} : { karar: k }) });

  it('yalnız sunucuda kaydı olmayan karar ayrılır; belgenin gerisi değişmez', () => {
    expect(kayitsizKarar({ state: 'running', lotKarari: karar })).toBe(karar);
    expect(karariAyir({ state: 'running', lotKarari: karar })).toEqual({ state: 'running' });
    const damgali = { state: 'done', lotKarari: kayitli };
    expect(kayitsizKarar(damgali)).toBeUndefined();
    expect(karariAyir(damgali)).toBe(damgali);
    for (const v of [undefined, null, {}, { lotKarari: null }]) expect(kayitsizKarar(v)).toBeUndefined();
  });
  it('okunan belge kuyruktaki son kararı gösterir; başka belgenin ve deponun kararı karışmaz', () => {
    const son = { karar: 'ret', at: 2 };
    expect(bekleyenKararla({ state: 'done' }, [oge(karar), oge(son), oge(undefined)], 'P1')).toEqual({ state: 'done', lotKarari: son });
    expect(bekleyenKararla({ state: 'done' }, [oge(karar, 'P2'), oge(karar, 'P1', 'requests')], 'P1')).toEqual({ state: 'done' });
  });
  it('aynı karar kuyrukta varsa tanınır; başka anda verilen karar ve başka iş ayrıdır', () => {
    expect(kararKuyrukta([oge(undefined), oge(karar)], 'P1', { ...karar })).toBe(true);
    expect(kararKuyrukta([oge(karar)], 'P1', { ...karar, at: 2 })).toBe(false);
    expect(kararKuyrukta([oge(karar, 'P2'), oge(undefined)], 'P1', karar)).toBe(false);
  });
  it('sunucunun kaydettiği karar kuyruktakiyle değişmez', () => {
    expect(bekleyenKararla({ lotKarari: kayitli }, [oge({ karar: 'ret', at: 2 })], 'P1')).toEqual({ lotKarari: kayitli });
  });
});
