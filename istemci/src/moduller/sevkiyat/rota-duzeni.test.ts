import { describe, expect, it } from 'vitest';
import { YUK_ORNEKLERI } from '#paylasilan/test-fiksturleri/sevk-yuku-ornekleri.ts';
import { GUN_PLANI } from './test-verisi.ts';
import { yukTepesi, yukuBilinmeyenler } from './rota-duzeni.ts';

const is = (tur: 'teslimat' | 'alim' | 'aktarma', agirlikKilogram: string, paletSayisi: number, nokta: number) => ({
  tur, agirlikKilogram, paletSayisi, durakPaleti: null, alisNoktasiId: tur === 'teslimat' ? null : nokta, birakisNoktasiId: tur === 'alim' ? null : tur === 'aktarma' ? 9 : nokta,
});
const ISLER = new Map([[1, is('teslimat', '150', 1, 1)], [2, is('teslimat', '50.5', 1, 2)], [3, is('alim', '300', 2, 3)], [4, is('aktarma', '80', 1, 4)]]);
const bul = (id: number) => ISLER.get(id);
const TAM = { bilinmeyenKilogram: 0, bilinmeyenPalet: 0 };

describe('yukTepesi (harita paketi yokken yük çubuğu)', () => {
  it('teslimatlar fabrikada yüklenir; tek teslimatlı araç işin ağırlığını gösterir', () => {
    expect(yukTepesi([{ isId: 1, alis: false }], bul)).toEqual({ kilogram: 150, palet: 1, ...TAM });
  });
  it('teslimat bırakılınca düşer, alım eklenir; tepe en yüksek ara yüktür', () => {
    expect(yukTepesi([{ isId: 1, alis: false }, { isId: 2, alis: false }, { isId: 3, alis: true }], bul)).toEqual({ kilogram: 300, palet: 2, ...TAM });
    expect(yukTepesi([{ isId: 3, alis: true }, { isId: 1, alis: false }], bul)).toEqual({ kilogram: 450, palet: 3, ...TAM });
  });
  it('al-bırak alışta eklenir, bırakışta düşer; ara dönüş yeni sefer başlatır', () => {
    expect(yukTepesi([{ isId: 4, alis: true }, { isId: 4, alis: false }], bul)).toEqual({ kilogram: 80, palet: 1, ...TAM });
    expect(yukTepesi([{ isId: 1, alis: false }, { araDonus: true }, { isId: 2, alis: false }], bul)).toEqual({ kilogram: 150, palet: 1, ...TAM });
  });
  it('boş rota ve bilinmeyen iş sıfır yük verir', () => {
    expect(yukTepesi([], bul)).toEqual({ kilogram: 0, palet: 0, ...TAM });
    expect(yukTepesi([{ isId: 99, alis: false }], bul)).toEqual({ kilogram: 0, palet: 0, ...TAM });
  });
  it('sunucunun hesapladığı tepe yükle aynı sonucu verir (örnek plan)', () => {
    const isler = new Map(GUN_PLANI.isler.map((i) => [i.id, i]));
    const rota = GUN_PLANI.rotalar.find((r) => r.hesap !== null)!;
    expect(yukTepesi(rota.ogeler, (id) => isler.get(id))).toEqual({ kilogram: rota.hesap!.enCokKilogram, palet: rota.hesap!.enCokPalet, ...TAM });
  });
  it.each(YUK_ORNEKLERI.map((o) => [o.ad, o] as const))('sunucuyla aynı örnek tablosu (4935): %s', (_ad, o) => {
    const isler = new Map(o.isler.map((i) => [i.id, i]));
    expect(yukTepesi(o.ogeler, (id) => isler.get(id))).toEqual(o.beklenen);
  });
  it('yükü bilinmeyen kalem bir kez sayılır: ağırlığı ile paleti birlikte bilinmese de, al-bırak iki kez uğrasa da', () => {
    const say = (ad: string) => { const o = YUK_ORNEKLERI.find((x) => x.ad === ad)!, isler = new Map(o.isler.map((i) => [i.id, i])); return yukuBilinmeyenler([{ ogeler: o.ogeler }, { ogeler: [] }], (id) => isler.get(id)); };
    expect(say('al-bırak işinin bilinmeyen yükü bir kez sayılır')).toBe(1);
    expect(say('araya fabrikaya dönüş girince sayı düşer')).toBe(2);
    expect(say('durağın paleti kapasiteyi aşıyor')).toBe(2);
    expect(say('hepsi biliniyor')).toBe(0);
  });
});
