import { describe, expect, it } from 'vitest';
import { IKINCI_MENULER, SAYFALAR, menudeGorunur } from '#paylasilan/sayfalar.ts';
import { IKINCI_MENU_TANIMLARI, menuMaddeleri } from './ikinci-menu.ts';
import { SIMGELER } from '../tasarim/simgeler.ts';
import { IS_AKISLARI, adayGruplari, adimAdaylari, gorunenAkislar, type IsAkisi } from './is-akislari.ts';
import { maddeyiBul } from './hizli-isler.ts';

const AKIS: IsAkisi = { anahtar: 'tedarik', ad: 'Tedarik', simge: 'download', adimlar: [
  { yol: '/satin-alma/talepler', ad: 'Talep', simge: 'list', sayac: 'talepler' },
  { yol: '/satin-alma/onaylar', ad: 'Onay', simge: 'check', sayac: 'onaylar' },
  { yol: '/stok/mal-kabul', ad: 'Mal kabul', simge: 'truck' },
  { yol: '/stok', ad: 'Stok', simge: 'pallet' },
] };
const SAYFA = [{ yol: '/satin-alma' as const }, { yol: '/stok' as const }];
const MENU = [
  { kok: '/satin-alma' as const, sayacUcu: '/satin-alma-menu-sayaclari' as const, gruplar: [{ maddeler: [
    { yol: '/satin-alma/talepler', islem: 'satin-alma.oku' },
    { yol: '/satin-alma/onaylar', islem: 'satin-alma.onayla' },
  ] }] },
  { kok: '/stok' as const, gruplar: [{ maddeler: [{ yol: '/stok/mal-kabul', islem: 'stok.giris' }] }] },
];
const HEPSI = ['satin-alma.oku', 'satin-alma.onayla', 'stok.giris'];

describe('IS_AKISLARI', () => {
  it('uretim akisinda Rota adimi urun ve rota sayfasina gider (3889)', () => {
    const rota = IS_AKISLARI.find((a) => a.anahtar === 'uretim')?.adimlar.find((d) => d.ad === 'Rota');
    const madde = IKINCI_MENU_TANIMLARI.flatMap(menuMaddeleri).find((m) => m.yol === rota?.yol);
    expect(madde?.baslik).toBe('Ürün ve rotalar');
  });

  it('her adim var olan bir sayfa ya da ikinci menu maddesidir, simgesi settedir, sayaci o sayfanin maddesidir', () => {
    for (const akis of IS_AKISLARI) {
      expect(akis.simge in SIMGELER, akis.anahtar).toBe(true);
      for (const a of akis.adimlar) {
        expect(a.simge in SIMGELER, a.yol).toBe(true);
        const sayfa = SAYFALAR.some((s) => s.yol === a.yol);
        expect(sayfa || maddeyiBul(IKINCI_MENULER, a.yol) !== undefined, `kirik adim: ${a.yol}`).toBe(true);
        if (a.sayac !== undefined) {
          const menu = IKINCI_MENU_TANIMLARI.find((m) => a.yol.startsWith(`${m.kok}/`));
          expect(menu?.sayacUcu, `sayac ucu yok: ${a.yol}`).toBeDefined();
          expect(menu !== undefined && menuMaddeleri(menu).some((m) => m.anahtar === a.sayac && m.yol === a.yol), a.yol).toBe(true);
        }
      }
    }
  });

  it('menude gizli sayfayi adim yapmaz', () => {
    const gizli = new Set<string>(SAYFALAR.filter((s) => !menudeGorunur(s)).map((s) => s.yol));
    for (const a of IS_AKISLARI.flatMap((x) => x.adimlar)) expect(gizli.has(a.yol), a.yol).toBe(false);
  });
});

describe('gorunenAkislar', () => {
  it('butun adimlar acikken sirayi 1den verir, ust yolu olan adimi tam isaretler, sayac ucunu yalniz sayacli adima koyar', () => {
    const [g] = gorunenAkislar([AKIS], { sayfalar: SAYFA, menuler: MENU, islemler: HEPSI });
    expect(g?.adimlar.map((a) => [a.sira, a.yol, a.tam, a.sayacUcu ?? null])).toEqual([
      [1, '/satin-alma/talepler', false, '/satin-alma-menu-sayaclari'],
      [2, '/satin-alma/onaylar', false, '/satin-alma-menu-sayaclari'],
      [3, '/stok/mal-kabul', false, null],
      [4, '/stok', true, null],
    ]);
  });

  it('maddesi kisiye kapali adim duser, sira yeniden verilir', () => {
    const [g] = gorunenAkislar([AKIS], { sayfalar: SAYFA, menuler: MENU, islemler: ['satin-alma.oku', 'stok.giris'] });
    expect(g?.adimlar.map((a) => `${String(a.sira)} ${a.ad}`)).toEqual(['1 Talep', '2 Mal kabul', '3 Stok']);
  });

  it('sayfasi kisiye acik olmayan adim duser; acik adimi ikiden az kalan akis hic gorunmez', () => {
    expect(gorunenAkislar([AKIS], { sayfalar: [{ yol: '/satin-alma' }], menuler: MENU, islemler: ['satin-alma.oku'] })).toEqual([]);
    expect(gorunenAkislar([AKIS], { sayfalar: [{ yol: '/stok', menudeGizli: true }, { yol: '/satin-alma' }], menuler: MENU, islemler: HEPSI })[0]?.adimlar.map((a) => a.ad))
      .toEqual(['Talep', 'Onay']);
  });
});

describe('adayGruplari (4312)', () => {
  const satirlar = (arama = '') => adayGruplari(arama).flatMap((g) => [g.sayfa.yol, ...g.altlar.map((x) => x.yol)]);

  it('bos aramada sinir yok: her aday tam bir kez, alt sayfalar ana sayfasinin altinda', () => {
    const yollar = satirlar();
    expect(yollar.length).toBeGreaterThan(8);
    expect([...yollar].sort()).toEqual(adimAdaylari().map((x) => x.yol).sort());
    const siparis = adayGruplari().find((g) => g.sayfa.yol === '/siparisler');
    expect(siparis?.altlar.map((x) => x.yol)).toContain('/siparisler/teklifler');
    expect(siparis?.altlar.some((x) => x.yol === '/siparisler')).toBe(false);
  });

  it('yalniz alt sayfa tutarsa grup yalniz o altlarla gelir; sayfa adi tutarsa butun altlari gelir', () => {
    expect(adayGruplari('teklif').map((g) => [g.sayfa.yol, g.altlar.map((x) => x.baslik)])).toEqual([['/siparisler', ['Teklifler']], ['/satin-alma', ['Teklifler']]]);
    const sevk = adayGruplari('sevkiyat').find((g) => g.sayfa.yol === '/sevkiyat');
    const maddeler = (IKINCI_MENULER.find((m) => m.kok === '/sevkiyat')?.gruplar ?? []).flatMap((g): readonly { yol: string }[] => g.maddeler);
    expect(sevk?.altlar.map((x) => x.yol)).toEqual(maddeler.map((m) => m.yol).filter((y) => y !== '/sevkiyat'));
    expect(adayGruplari('ORN-yok-boyle-sayfa')).toEqual([]);
  });

  it('menude gizli sayfa kendisi sayfa olarak listelenmez; ikinci menusu aday oldugundan sayfanin kendi adiyla grup olur', () => {
    expect(satirlar()).not.toContain('/emirler');
    const eski = adayGruplari().find((g) => g.sayfa.yol === '/rota');
    expect(eski?.sayfa.baslik).toBe('Rota');
    expect(eski?.sayfa.yer).toBe('Ürün ve rotalar');
    expect(new Set(adayGruplari().map((g) => `${g.sayfa.baslik} ${g.sayfa.yer}`)).size).toBe(adayGruplari().length);
  });
});
