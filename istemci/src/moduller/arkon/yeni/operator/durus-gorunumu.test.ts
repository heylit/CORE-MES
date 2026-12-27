import { describe, expect, it } from 'vitest';
import { DURUS_GRUPLARI, durusGorunumu, durusGruplari } from './durus-gorunumu.ts';

// Sunucunun kurulumda yazdığı kodlar (gocler: durus_nedenleri).
const KODLAR = [...Array.from({ length: 43 }, (_, i) => `D-${String(i + 1).padStart(2, '0')}`), 'IS-DEGISIMI', 'CIHAZ-DEVRI'];

describe('duruş nedeninin görünümü (5342)', () => {
  it('kurulu nedenlerin hiçbiri aynı görünmez ve hepsi bir gruptadır', () => {
    const gorunumler = KODLAR.map((k) => { const { simge, isaret } = durusGorunumu(k, null); return `${simge}+${isaret ?? ''}`; });
    expect(new Set(gorunumler).size).toBe(KODLAR.length);
    expect(gorunumler.filter((x) => x === 'stop+')).toEqual([]);
    expect(durusGruplari(KODLAR.map((code) => ({ code }))).map((x) => [x.id, x.nedenler.length])).toEqual(
      [['malzeme', 6], ['makine', 5], ['takim', 3], ['aparat', 4], ['program', 5], ['kalite', 7], ['temizlik', 4], ['kisi', 6], ['is', 5]]);
  });
  it('yöneticinin seçtiği simge önce gelir ve grubu değiştirmez; tanınmayan simgede kurulu simge kalır', () => {
    expect(durusGorunumu('D-01', 'fire')).toEqual({ grup: 'malzeme', simge: 'fire', isaret: null });
    expect(durusGorunumu('D-01', 'olmayan-simge')).toMatchObject({ grup: 'malzeme', simge: 'depo-rafi' });
  });
  it('sonradan eklenen neden son gruptadır, pasif neden hiçbir grupta değildir', () => {
    const g = durusGruplari([{ code: 'ORN-1' }, { code: 'D-02', active: false }]);
    expect(g.map((x) => [x.id, x.nedenler.map((n) => n.code)])).toEqual([[DURUS_GRUPLARI.at(-1)!.id, ['ORN-1']]]);
  });
});
