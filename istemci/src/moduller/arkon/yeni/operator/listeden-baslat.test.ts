import { describe, expect, it } from 'vitest';
import { kartDugmesi } from './listeden-baslat.ts';
import type { Is } from './tipler.ts';

const is = (d: Partial<Is> & { tmi?: object; tur?: string } = {}): Is => {
  const { tmi, tur = 'cnc', ...x } = d;
  return { no: 'UE-ORN-1', op: 'Op 10', part: 'ORN parça', state: 'queued', good: 0, scrap: 0, target: 5, cycle: 30, pkg: { id: 'tmi-ie-1', opType: tur, st: {}, ...(tmi ? { tmi } : {}) }, ...x } as unknown as Is;
};
const K = { uretir: true, istasyonTuru: 'cnc', ekranda: false, bekletmeKilitler: () => true };
const BASLAT = { tur: 'baslat', engel: null }, AC = { tur: 'ac', not: null };

describe('iş kartının düğmesi', () => {
  it.each([
    ['başlamamış', is(), K, BASLAT],
    ['ayar hâlinde', is({ state: 'setup' }), K, BASLAT],
    ['ekrandaki başlamamış iş', is(), { ...K, ekranda: true }, BASLAT],
    ['yalnız sayımı SmartES’ten', is({ tmi: { emirId: 1, sayimKaynagi: 'smartes' } }), K, BASLAT],
    ['bekletme, ayar durduruyor', is({ tmi: { emirId: 1, bekletme: 'Müşteri' }, state: 'setup' }), K, { tur: 'baslat', engel: 'Emir beklemede · Müşteri' }],
    ['bekletme, ayar geçiriyor', is({ tmi: { emirId: 1, bekletme: 'Müşteri' }, state: 'setup' }), { ...K, bekletmeKilitler: () => false }, BASLAT],
    ['çalışıyor', is({ state: 'running' }), K, AC],
    ['duraklamış', is({ state: 'paused' }), K, AC],
    ['duruşta', is({ state: 'stopped' }), K, AC],
    ['ekranda çalışan', is({ state: 'running' }), { ...K, ekranda: true }, null],
    ['biten', is({ state: 'done' }), K, null],
    ['üretim yetkisi yok ya da önizleme', is(), { ...K, uretir: false }, AC],
    ['depo istasyonu', is(), { ...K, istasyonTuru: 'depo' }, AC],
    ['mal kabul ve depo adımı', is({ tur: 'depo' }), K, AC],
    ['kalite istasyonu', is(), { ...K, istasyonTuru: 'kalite' }, AC],
  ])('%s', (_ad, x, k, beklenen) => { expect(kartDugmesi(x, k)).toEqual(beklenen); });
});
