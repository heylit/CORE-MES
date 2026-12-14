import { describe, expect, it } from 'vitest';
import { BOS_SURE, durumBaslangici, durumKaydiGerekir, sunucuSuresiniAl, sureBaslangiciOku } from '../../../../arkon/web/src/data/durum-kaydi.ts';

// Y3 (ikinci tarayıcı turu): her sayfa açılışı etkin işin eski durumunu yeniden gönderiyor, TMI'ye yazılamayanlar listesine ret bırakıyordu.
describe('Arkon durum kaydı', () => {
  it('aynı işin durumu değişince gönderilir', () => {
    expect(durumKaydiGerekir({ no: 'E1', state: 'queued' }, { no: 'E1', state: 'setup' })).toBe(true);
    expect(durumKaydiGerekir({ no: 'E1', state: 'running' }, { no: 'E1', state: 'stopped' })).toBe(true);
  });
  it('yenileme ya da iş değiştirme gönderilmez: başka iş, aynı durum, ilk görüş', () => {
    expect(durumKaydiGerekir({ no: 'E1', state: 'running' }, { no: 'E2', state: 'stopped' })).toBe(false);
    expect(durumKaydiGerekir({ no: 'E2', state: 'paused' }, { no: 'E2', state: 'paused' })).toBe(false);
    expect(durumKaydiGerekir(null, { no: 'E1', state: 'stopped' })).toBe(false);
    expect(durumKaydiGerekir(undefined, { no: 'E1', state: 'paused' })).toBe(false);
  });

  it('T3: süre işin son durum kaydının anından; son kayıt başka durumdaysa (gitmemiş) ya da kayıt yoksa bilinmez', () => {
    const kayitlar = [{ state: 'running', at: 1000 }, { state: 'paused', at: 2000 }, { state: 'running', at: 3000 }];
    expect(durumBaslangici(kayitlar, 'running')).toBe(3000);
    expect(durumBaslangici([...kayitlar].reverse(), 'running')).toBe(3000);
    expect(durumBaslangici(kayitlar, 'paused')).toBeNull();
    expect(durumBaslangici([], 'running')).toBeNull();
    expect(durumBaslangici([{ state: 'running', at: 'dun' }], 'running')).toBeNull();
  });

  it('4479 D1: iş verilince yalnız o işin kaydı sayılır; başka paketin daha yeni kaydı süre olmaz', () => {
    const kayitlar = [{ pkgId: 'P1', orderNo: 'E1', state: 'running', at: 1000 }, { pkgId: 'P2', orderNo: 'E2', state: 'running', at: 5000 }];
    expect(durumBaslangici(kayitlar, 'running', { pkgId: 'P1', orderNo: 'E1' })).toBe(1000);
    expect(durumBaslangici(kayitlar, 'running', { pkgId: null, orderNo: 'E2' })).toBe(5000);
    // Paketsiz iş emir numarasıyla süzülür: başka emrin daha yeni kaydı sayılmaz.
    expect(durumBaslangici(kayitlar, 'running', { pkgId: null, orderNo: 'E1' })).toBe(1000);
    expect(durumBaslangici(kayitlar, 'running', { pkgId: 'P3', orderNo: 'E1' })).toBeNull();
  });

  it('4479 D1: süre yalnız okunduğu işin ve durumun; sunucunun daha eski saati cihazın kendi başlangıcını ezmez', () => {
    const yerel = { anahtar: 'P1', durum: 'running', at: 5000, yerel: true };
    expect(sureBaslangiciOku(yerel, 'P1', 'running')).toBe(5000);
    expect(sureBaslangiciOku(yerel, 'P2', 'running')).toBeNull();
    expect(sureBaslangiciOku(yerel, 'P1', 'paused')).toBeNull();
    expect(sureBaslangiciOku(BOS_SURE, '', '')).toBeNull();
    expect(sunucuSuresiniAl(yerel, { anahtar: 'P1', durum: 'running', at: 1000 })).toBe(yerel);
    expect(sunucuSuresiniAl(yerel, { anahtar: 'P1', durum: 'running', at: 5002 })).toEqual({ anahtar: 'P1', durum: 'running', at: 5002, yerel: false });
    expect(sunucuSuresiniAl(yerel, { anahtar: 'P2', durum: 'running', at: 1000 }).at).toBe(1000);
    expect(sunucuSuresiniAl({ ...yerel, yerel: false }, { anahtar: 'P1', durum: 'running', at: 1000 }).at).toBe(1000);
  });
});
