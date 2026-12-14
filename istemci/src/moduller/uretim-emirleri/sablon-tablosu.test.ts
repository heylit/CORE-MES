import { describe, expect, it } from 'vitest';
import { gondermeHali, gondermeIsaretle, grupHali, gruplar, gruplariSuz, hal, isaretle, kaydedilecekler, kilitli, oneriYukle, type Madde, type Tur } from './sablon-tablosu.ts';

const tur = (id: number | null, ad: string, ek: Partial<Tur> = {}): Tur => ({
  operasyonTipiId: id, ad, grup: null, surum: null, kisiAdi: null, an: null, gerekce: null, satirlar: [], oneri: null, ...ek,
});
const satir = (madde: string, gerekli: boolean): Tur['satirlar'][number] => ({ madde, gerekli, rolId: null, rolAdi: null, gun: 0 });
const KALITE = { anahtar: 'kalite', ad: 'ORN kalite', gerekmez: ['cnc'] };
const CNC: Madde = { kod: 'cnc', ad: 'CNC kurulumu', durduran: false };
const OLCU: Madde = { kod: 'olcu', ad: 'Ölçü aleti', durduran: false };
const ONAY: Madde = { kod: 'onay', ad: 'İlk parça onayı', durduran: true };
const TAS: Madde = { kod: 'tas', ad: 'Taşlama aparatı', durduran: false, operasyonGruplari: ['taslama'] };

describe('sablon-tablosu', () => {
  const freze = tur(1, 'ORN freze', { surum: 2, satirlar: [satir('cnc', true), satir('olcu', false), satir('onay', true)] });
  const kalite1 = tur(2, 'ORN ölçüm', { grup: 'kalite', oneri: KALITE });
  const kalite2 = tur(3, 'ORN son kontrol', { grup: 'kalite', oneri: KALITE, surum: 1, satirlar: [satir('cnc', false)] });
  const tas = tur(4, 'ORN taşlama', { grup: 'taslama' });

  it('türleri önerilen liste adıyla gruplar; önerisi olmayan Varsayılan grubundadır', () => {
    expect(gruplar([freze, kalite1, kalite2, tas]).map((g) => [g.ad, g.turler.length])).toEqual([['Varsayılan', 2], ['ORN kalite', 2]]);
  });

  it('arama tür ya da grup adında geçer; grup adı eşleşirse bütün türleri kalır', () => {
    const g = gruplar([freze, kalite1, kalite2]);
    expect(gruplariSuz(g, 'KALİTE').map((x) => x.turler.length)).toEqual([2]);
    expect(gruplariSuz(g, 'son').map((x) => x.turler.map((t) => t.ad))).toEqual([['ORN son kontrol']]);
    expect(gruplariSuz(g, '  ')).toHaveLength(2);
  });

  it('şablonda satırı olmayan madde grubundaysa gerekli, grubu dışındaysa gerekmez', () => {
    expect(hal(CNC, kalite1, {})).toBe(true);
    expect(hal(TAS, kalite1, {})).toBe(false);
    expect(hal(TAS, tas, {})).toBe(true);
    expect(hal(OLCU, freze, {})).toBe(false);
  });

  it('grup kutusu bütün türleri değiştirir; madde geçerli olmayan türe yazılmaz', () => {
    const i = isaretle({}, [freze, kalite1, tas], TAS, true, true);
    expect(Object.keys(i)).toEqual(['4']);
    const j = isaretle({}, [freze, kalite1, kalite2], CNC, false, true);
    expect([freze, kalite1, kalite2].map((t) => hal(CNC, t, j))).toEqual([false, false, false]);
    expect(grupHali(CNC, [freze, kalite1], j)).toBe('hic');
    expect(grupHali(CNC, [freze, kalite1], {})).toBe('hepsi');
    expect(grupHali(TAS, [freze, kalite1], {})).toBeNull();
  });

  it('müdür değilse açık durduran madde kapanmaz, kapalıysa açılabilir', () => {
    expect(kilitli(ONAY, freze, {}, false)).toBe(true);
    expect(kilitli(ONAY, freze, {}, true)).toBe(false);
    const i = isaretle({}, [freze, kalite1], ONAY, false, false);
    expect(hal(ONAY, freze, i)).toBe(true);
    const kapali = tur(5, 'ORN kapalı', { surum: 1, satirlar: [satir('onay', false)] });
    expect(hal(ONAY, kapali, isaretle({}, [kapali], ONAY, true, false))).toBe(true);
  });

  it('önerileni yükle önerisi olan türlerin bütün maddelerini işaretler; durduran müdür değilse açık kalır', () => {
    const i = oneriYukle({}, [freze, kalite1], [CNC, OLCU, ONAY, TAS], false);
    expect(i['1']).toBeUndefined();
    expect(i['2']).toEqual({ cnc: false, olcu: true, onay: true, tas: false });
  });

  it('kaydedilecekler: dokunulmamış tür yazılmaz, şablonu olmayan dokunulmuş tür fark 0 olsa da yazılır, farkı olmayan sürümlü tür yazılmaz', () => {
    const maddeler = [CNC, OLCU, ONAY];
    expect(kaydedilecekler([freze, kalite1], maddeler, {})).toEqual([]);
    expect(kaydedilecekler([freze], maddeler, { 1: { cnc: true } })).toEqual([]);
    const k = kaydedilecekler([freze, kalite1, kalite2], maddeler, { 1: { cnc: false, onay: false }, 2: { cnc: true } });
    expect(k.map((x) => [x.tur.ad, x.fark, x.govde.beklenenSurum])).toEqual([['ORN freze', 2, 2], ['ORN ölçüm', 0, null]]);
    expect(k[0]?.durduranKapanan).toEqual(['onay']);
    expect(k[0]?.govde.satirlar).toEqual([
      { madde: 'cnc', gerekli: false, rolId: null, gun: 0 }, { madde: 'olcu', gerekli: false, rolId: null, gun: 0 }, { madde: 'onay', gerekli: false, rolId: null, gun: 0 },
    ]);
  });

  // 4471: gönderme maddesi üç hâllidir; satırsız tür işin türünün kuralına uyar (gerekli sayılmaz). Hazırlık kaydı gönderme satırlarını düşürmez.
  it('4471: gönderme hâli satırsızken null; değişen tür hazırlık ve gönderme satırlarıyla yazılır; hazırlık değişikliği gönderme satırını korur', () => {
    const maddeler = [CNC, OLCU, ONAY];
    const resimli = tur(5, 'ORN tornalama', { surum: 3, satirlar: [satir('cnc', true), satir('olcu', true), satir('onay', true), satir('gonderme-resim', false)] });
    expect(gondermeHali('gonderme-resim', resimli, {})).toBe(false);
    expect(gondermeHali('gonderme-adim', resimli, {})).toBeNull();
    expect(kaydedilecekler([resimli], maddeler, {}, gondermeIsaretle({}, resimli, 'gonderme-resim', false))).toEqual([]);
    const g = gondermeIsaretle(gondermeIsaretle({}, resimli, 'gonderme-adim', true), resimli, 'gonderme-resim', null);
    expect(gondermeHali('gonderme-resim', resimli, g)).toBeNull();
    const [k] = kaydedilecekler([resimli], maddeler, {}, g);
    expect(k?.fark).toBe(2);
    expect(k?.govde.satirlar.map((x) => [x.madde, x.gerekli])).toEqual([['cnc', true], ['olcu', true], ['onay', true], ['gonderme-adim', true]]);
    const [h] = kaydedilecekler([resimli], maddeler, { 5: { olcu: false } });
    expect(h?.govde.satirlar.map((x) => [x.madde, x.gerekli])).toEqual([['cnc', true], ['olcu', false], ['onay', true], ['gonderme-resim', false]]);
  });
});

