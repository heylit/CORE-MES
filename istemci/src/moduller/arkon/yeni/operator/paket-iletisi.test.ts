import { describe, expect, it } from 'vitest';
import { kayitIletisiYenilemeIster, paketIletisiYenilemeIster } from './kurallar.ts';

// 3777: başka istasyonun paket iletisinde terminal bütün paketleri yeniden çekmez; paket önceden bu istasyonunsa çeker.
describe('paket iletisinde liste yenileme', () => {
  const bilinen = { 'tmi-ie-1': { machine: 'ORN-M1' }, 'tmi-ie-2': { machine: 'ORN-M2' } };

  it('bu istasyonun paketi listeyi yeniler', () => {
    expect(paketIletisiYenilemeIster('ORN-M1', 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(true);
  });

  it('başka istasyonun yeni paketi listeyi yenilemez', () => {
    expect(paketIletisiYenilemeIster('ORN-M2', 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(false);
    expect(paketIletisiYenilemeIster('ORN-M3', 'tmi-ie-2', 'ORN-M1', bilinen)).toBe(false);
  });

  it('bu istasyondan başka makineye alınan paket listeyi yeniler (eski tablette asılı kalmaz)', () => {
    expect(paketIletisiYenilemeIster('ORN-M2', 'tmi-ie-1', 'ORN-M1', bilinen)).toBe(true);
  });

  it('makinesi olmayan ileti eskisi gibi listeyi yeniler', () => {
    expect(paketIletisiYenilemeIster(undefined, 'tmi-ie-9', 'ORN-M1', bilinen)).toBe(true);
  });
});

// 4214 D2a: sunucunun paket kaydı iletisi ($db pkgs) istasyonlarını taşır; terminal yalnız kendine değen iletide okur.
describe('paket kaydı iletisinde liste yenileme', () => {
  const bilinen = { 'tmi-ie-1': { machine: 'ORN-M1' } };
  const ileti = (ek: Record<string, unknown>) => ({ type: '$db', store: 'pkgs', id: 'tmi-ie-9', ...ek });

  it('istasyonları bu istasyonu içeren ileti okur, içermeyen okumaz', () => {
    expect(kayitIletisiYenilemeIster(ileti({ st: ['ORN-M1', 'ORN-M2'] }), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ st: ['ORN-M2'] }), 'ORN-M1', bilinen)).toBe(false);
  });
  it('istasyonu bilinmeyen ileti ve şu an burada olan paketin iletisi okur', () => {
    expect(kayitIletisiYenilemeIster(ileti({}), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ st: [] }), 'ORN-M1', bilinen)).toBe(true);
    expect(kayitIletisiYenilemeIster(ileti({ id: 'tmi-ie-1', st: ['ORN-M3'] }), 'ORN-M1', bilinen)).toBe(true);
  });
  it('başka depo ya da başka tür okumaz', () => {
    expect(kayitIletisiYenilemeIster({ type: '$db', store: 'results', id: 'x' }, 'ORN-M1', bilinen)).toBe(false);
    expect(kayitIletisiYenilemeIster({ type: 'pkg', store: 'pkgs', id: 'x' }, 'ORN-M1', bilinen)).toBe(false);
  });
});
