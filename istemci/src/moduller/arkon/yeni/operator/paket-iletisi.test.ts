import { describe, expect, it } from 'vitest';
import { kayitIletisiYenilemeIster, makineninIsiMi, paketIletisiYenilemeIster, paketleriBirlestir } from './kurallar.ts';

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

describe('4214 D2c makinenin işi', () => {
  it('bağlı makine yoksa ya da işin makinesi boşsa görünür; başka makinenin işi görünmez; saha ataması planın makinesini ezer', () => {
    expect(makineninIsiMi({ mc: 'ORN-M1' }, null)).toBe(true);
    expect(makineninIsiMi({ mc: '' }, 'ORN-M2')).toBe(true);
    expect(makineninIsiMi({ mc: 'ORN-M2' }, 'ORN-M2')).toBe(true);
    expect(makineninIsiMi({ mc: 'ORN-M1' }, 'ORN-M2')).toBe(false);
    const saha = (hedef: string, tur: 'makine' | 'kisi' = 'makine') => ({ mc: 'ORN-M1', tmi: { isEmriId: 1, plan: { canli: true, sira: 1, eslesiyor: true, saha: { tur, id: 1, hedef, neden: 'ariza', aciklama: null, kisi: 'x', zaman: 'x' } } } });
    expect(makineninIsiMi(saha('ORN-M2'), 'ORN-M2')).toBe(true);
    expect(makineninIsiMi(saha('ORN-M2'), 'ORN-M1')).toBe(false);
    expect(makineninIsiMi(saha('ORN-K', 'kisi'), 'ORN-M1')).toBe(true);
    expect(makineninIsiMi(saha('ORN-K', 'kisi'), 'ORN-M2')).toBe(true);
  });
});

describe('4214 D2c terminal listesi', () => {
  const pk = (id: string, mc: string) => ({ id, no: id, machine: 'ORN-IST', mc, status: 'published', version: 1, plan: [], steps: [], files: [] }) as unknown as Parameters<typeof paketleriBirlestir>[1][number];
  it('makineye bağlı cihazda başka makinenin sıradaki işi düşer, başlamış (duraklatılmış) işi kalır', () => {
    const sonuclar = { b: { id: 'b', state: 'paused', good: 0, scrap: 0 } } as unknown as Parameters<typeof paketleriBirlestir>[2];
    const liste = paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('b', 'ORN-M1'), pk('c', 'ORN-M2')], sonuclar, 'ORN-IST', null, null, 'ORN-M2');
    expect(liste.map((x) => x.pkg?.id).sort()).toEqual(['b', 'c']);
    expect(paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('c', 'ORN-M2')], {}, 'ORN-IST', null, null, null).map((x) => x.pkg?.id).sort()).toEqual(['a', 'c']);
  });
  it('Test 2: Planlama ön izlemesinde başka makinenin sıradaki işi de görünür (önizlenen paket süzülmez)', () => {
    expect(paketleriBirlestir([], [pk('a', 'ORN-M1'), pk('c', 'ORN-M2')], {}, 'ORN-IST', 'a', null, 'ORN-M2').map((x) => x.pkg?.id)).toEqual(['a']);
  });
});
