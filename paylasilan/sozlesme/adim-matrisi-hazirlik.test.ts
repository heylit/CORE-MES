import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  gonderilmeyeHazirMi, gunGrubu, hazirlikSayisi, ilkAcikKonu, konuDurumlari, siradakiAdim,
  type HazirlanacakAdim, type SiradakiAdimGirdisi, type SiradakiEmirGirdisi,
} from './adim-matrisi-kurali.ts';

type Hal = HazirlanacakAdim['maddeler'][number]['hal'];
const maddeler = (h: Partial<Record<HazirlanacakAdim['maddeler'][number]['madde'], Hal>>): HazirlanacakAdim['maddeler'] =>
  Object.entries(h).map(([madde, hal]) => ({ madde: madde as HazirlanacakAdim['maddeler'][number]['madde'], hal }));
const HAZIR = { malzeme: 'tamam', cnc: 'tamam', ayna: 'muaf', 'olcu-aleti': 'gerekmez' } as const;

describe('hazırlık konuları (4711)', () => {
  test('tek eksik madde yalnız kendi konusunu açar; elle onaylanan (muaf) hazırdır, gerekmeyen konu sayılmaz', () => {
    const d = konuDurumlari({ maddeler: maddeler({ ...HAZIR, cizim: 'eksik', yayin: 'tamam' }) });
    assert.deepEqual([d.malzeme.hal, d.program.hal, d.baglama.hal, d.kalite.hal, d.terminal.hal], ['hazir', 'eksik', 'hazir', 'gerekmez', 'hazir']);
    assert.deepEqual(d.program.eksikler, ['cizim']);
    assert.equal(ilkAcikKonu(d), 'program');
    assert.deepEqual(hazirlikSayisi(d), { hazir: 3, toplam: 4, eksik: 1 });
  });

  test('denetlenmeyen konu ne hazır ne eksiktir; hiç maddesi olmayan adımda sayı sıfırdır', () => {
    const d = konuDurumlari({ maddeler: maddeler({ malzeme: 'bilinmiyor' }) });
    assert.deepEqual([d.malzeme.hal, d.program.hal], ['bilinmiyor', 'gerekmez']);
    assert.deepEqual(hazirlikSayisi(d), { hazir: 0, toplam: 0, eksik: 0 });
    assert.equal(ilkAcikKonu(d), null);
  });

  test('terminal: başka eksik varken sıradadır ve eksik sayılmaz; yalnız o kalınca gönderilmeye hazırdır', () => {
    const once = konuDurumlari({ maddeler: maddeler({ ...HAZIR, malzeme: 'eksik', yayin: 'eksik' }) });
    assert.equal(once.terminal.hal, 'sirada');
    assert.equal(hazirlikSayisi(once).eksik, 1);
    assert.equal(gonderilmeyeHazirMi(once), false);
    const sonra = konuDurumlari({ maddeler: maddeler({ ...HAZIR, yayin: 'eksik' }) });
    assert.equal(sonra.terminal.hal, 'eksik');
    assert.equal(gonderilmeyeHazirMi(sonra), true);
  });

  test('5363: madde kapalıyken terminal konusu işin yerini söyler, sayıya girmez; alan yoksa sonuç değişmez', () => {
    const kapali = (terminal?: HazirlanacakAdim['terminal'], h: Parameters<typeof maddeler>[0] = HAZIR) => konuDurumlari({ maddeler: maddeler({ ...h, yayin: 'gerekmez' }), terminal });
    assert.deepEqual([kapali().terminal, kapali(null).terminal], [{ hal: 'gerekmez', eksikler: [] }, { hal: 'gerekmez', eksikler: [] }]);
    assert.deepEqual(kapali('gonderilmedi').terminal, { hal: 'eksik', eksikler: ['yayin'], denetimsiz: true });
    assert.deepEqual(kapali('gonderildi').terminal, { hal: 'hazir', eksikler: [], denetimsiz: true });
    assert.equal(kapali('gonderilmedi', { ...HAZIR, malzeme: 'eksik' }).terminal.hal, 'sirada');
    assert.equal(gonderilmeyeHazirMi(kapali('gonderilmedi')), true);
    for (const t of ['gonderilmedi', 'gonderildi', null, undefined] as const) assert.deepEqual(hazirlikSayisi(kapali(t)), { hazir: 3, toplam: 3, eksik: 0 });
    // Madde açıkken hâlini kendisi söyler; terminale gitmeyen adımda hiç sorulmaz.
    const acik = (hal: 'eksik' | 'tamam', terminal?: HazirlanacakAdim['terminal']) => konuDurumlari({ maddeler: maddeler({ ...HAZIR, yayin: hal }), terminal }).terminal;
    assert.deepEqual([acik('eksik', 'gonderildi'), acik('tamam', 'gonderilmedi')], [acik('eksik'), acik('tamam')]);
    assert.deepEqual(acik('eksik', null), { hal: 'gerekmez', eksikler: [] });
  });

  test('eksikle gönderilen iş: terminal hazır, iş hazır değil ve gönderilmeye hazır sayılmaz', () => {
    const d = konuDurumlari({ maddeler: maddeler({ ...HAZIR, cnc: 'eksik', yayin: 'tamam' }) });
    assert.equal(d.terminal.hal, 'hazir');
    assert.equal(ilkAcikKonu(d), 'program');
    assert.equal(gonderilmeyeHazirMi(d), false);
  });

  test('operatörün terminalde işaretlediği talimat gönderilmeyi bekletmez', () => {
    const d = konuDurumlari({ maddeler: maddeler({ ...HAZIR, talimat: 'eksik', 'talimat-okundu': 'eksik', yayin: 'eksik' }) });
    assert.equal(gonderilmeyeHazirMi(d), true);
    assert.deepEqual(hazirlikSayisi(d), { hazir: 3, toplam: 4, eksik: 1 });
  });

  test('hammaddenin talebi ya da siparişi açıksa malzeme bekler; fason talebi ve ikinci eksik bekletmez', () => {
    const hal = (ek: Parameters<typeof maddeler>[0], fason: boolean): string => konuDurumlari({ maddeler: maddeler({ malzeme: 'eksik', yayin: 'eksik', ...ek }), tedarik: [{ fason }] }).malzeme.hal;
    assert.equal(hal({}, false), 'bekliyor');
    assert.equal(hal({}, true), 'eksik');
    assert.equal(hal({ sertifika: 'eksik' }, false), 'eksik');
    assert.equal(konuDurumlari({ maddeler: maddeler({ malzeme: 'eksik', yayin: 'eksik' }), tedarik: [{ fason: false }] }).terminal.hal, 'sirada');
    assert.equal(konuDurumlari({ maddeler: maddeler({ malzeme: 'tamam' }), tedarik: [{ fason: false }] }).malzeme.hal, 'hazir');
  });
});

describe('emrin sıradaki işi (4711)', () => {
  const adim = (opNo: number, durum: SiradakiAdimGirdisi['durum'] = 'bekliyor', ek: Partial<SiradakiAdimGirdisi> = {}): SiradakiAdimGirdisi =>
    ({ opNo, durum, sistemStatusu: 'diger', beklenen: [], planBaslangic: null, ...ek });
  const op = (adimlar: SiradakiAdimGirdisi[], ek: Partial<SiradakiEmirGirdisi<SiradakiAdimGirdisi>> = {}): number | null =>
    siradakiAdim({ durum: 'planli', adimlar, ...ek })?.opNo ?? null;

  test('biten, süren, iptal edilen ve fasondaki adım atlanır; hepsi öyleyse iş yok', () => {
    assert.equal(op([adim(10, 'tamam'), adim(20, 'calisiyor'), adim(30, 'bekliyor', { beklenen: [2] }), adim(40, 'bekliyor', { beklenen: [2, 3] })]), 30);
    assert.equal(op([adim(10, 'iptal'), adim(20, 'bekliyor', { sistemStatusu: 'fasonda' }), adim(30)]), 30);
    assert.equal(op([adim(10, 'tamam'), adim(20, 'calisiyor')]), null);
    assert.equal(op([]), null);
  });

  test('kapalı ve beklemedeki emrin hazırlanacak işi yok', () => {
    for (const durum of ['bitti', 'iptal'] as const) assert.equal(op([adim(10)], { durum }), null, durum);
    assert.equal(op([adim(10)], { beklemede: true }), null);
    assert.equal(op([adim(10)], { durum: 'basladi', beklemede: false }), 10);
  });

  test('dallı rotada tek iş: önce başlatılabilir olan, sonra planda önce başlayan, sonra küçük OP', () => {
    const dal = (p20: string | null, p30: string | null) => [adim(10, 'calisiyor'), adim(20, 'bekliyor', { planBaslangic: p20 }), adim(30, 'bekliyor', { planBaslangic: p30 })];
    assert.equal(op([adim(20, 'bekliyor', { beklenen: [1], planBaslangic: '2026-12-22T06:00:00Z' }), adim(30)]), 30);
    assert.equal(op(dal('2026-12-23T06:00:00Z', '2026-12-22T06:00:00Z')), 30);
    assert.equal(op(dal(null, '2026-12-22T06:00:00Z')), 30);
    assert.equal(op(dal(null, null)), 20);
  });
});

describe('planlanan başlangıcın günü (4711)', () => {
  // 22.12.2026 salı, atölyede 12:00.
  const SALI = Date.parse('2026-12-22T09:00:00Z');
  const grup = (an: string | null, simdi = SALI): string => { const g = gunGrubu(an, simdi); return g.gecikti ? `${g.grup}, gecikti` : g.grup; };

  test('geçmiş başlangıç bugünün gecikmiş işidir; planı olmayan bugüne konmaz', () => {
    assert.equal(grup('2026-12-20T06:00:00Z'), 'bugun, gecikti');
    assert.equal(grup('2026-12-22T08:59:00Z'), 'bugun, gecikti');
    assert.equal(grup('2026-12-22T09:00:00Z'), 'bugun');
    assert.equal(grup(null), 'planlanmamis');
    assert.equal(gunGrubu(undefined, SALI).grup, 'planlanmamis');
  });

  test('gün sınırı atölyenin gece yarısıdır, UTC günü değil', () => {
    assert.equal(grup('2026-12-22T20:59:00Z'), 'bugun');
    assert.equal(grup('2026-12-22T21:00:00Z'), 'yarin');
    assert.equal(grup('2026-12-22T21:30:00Z', Date.parse('2026-12-22T21:10:00Z')), 'bugun');
  });

  test('hafta pazar günü biter; pazar günü yarın yeni haftadır', () => {
    assert.equal(grup('2026-12-24T06:00:00Z'), 'bu-hafta');
    assert.equal(grup('2026-12-27T20:59:00Z'), 'bu-hafta');
    assert.equal(grup('2026-12-27T21:00:00Z'), 'sonra');
    const PAZAR = Date.parse('2026-12-27T09:00:00Z');
    assert.equal(grup('2026-12-28T06:00:00Z', PAZAR), 'yarin');
    assert.equal(grup('2026-12-29T06:00:00Z', PAZAR), 'sonra');
  });
});
