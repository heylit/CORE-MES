import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kokNedenParetosu, otifOzeti, otifSatiri, type OtifAyari, type OtifSatiri } from './otif.ts';

// 4324: kullanıcının tarifi (rapor 10.12.2026, 10 satır) ve dört kuralı. Rapor günü girdidir; saat okunmaz.
const AYAR: OtifAyari = { rapor: '2026-12-10', erkenSinirGun: null };
const satir = (miktar: string, termin: string | null, ...teslimler: [string, string][]): OtifSatiri =>
  ({ miktar, termin, teslimler: teslimler.map(([gun, adet]) => ({ gun, adet })) });
const sonuc = (s: OtifSatiri, ayar: OtifAyari = AYAR) => { const r = otifSatiri(s, ayar); return [r.otd, r.inFull, r.otif]; };

const TARIF: [string, OtifSatiri, string[], number | null][] = [
  ['1001', satir('100', '2026-12-01', ['2026-11-29', '100']), ['evet', 'evet', 'evet'], -2],
  ['1002', satir('250', '2026-12-02', ['2026-12-02', '200']), ['evet', 'hayir', 'hayir'], 0],
  ['1003', satir('50', '2026-12-03', ['2026-12-06', '50']), ['hayir', 'evet', 'hayir'], 3],
  ['1004', satir('120', '2026-12-04', ['2026-12-04', '120']), ['evet', 'evet', 'evet'], 0],
  ['1005', satir('80', '2026-12-05', ['2026-12-08', '60']), ['hayir', 'hayir', 'hayir'], 3],
  ['1006', satir('500', '2026-12-07', ['2026-12-05', '500']), ['evet', 'evet', 'evet'], -2],
  ['1007', satir('40', '2026-12-08', ['2026-12-07', '38']), ['evet', 'hayir', 'hayir'], -1],
  ['1008', satir('15', '2026-12-08'), ['hayir', 'hayir', 'hayir'], 2],
  ['1009', satir('300', '2026-12-09', ['2026-12-09', '300']), ['evet', 'evet', 'evet'], 0],
  ['1010', satir('60', '2026-12-15'), ['beklemede', 'beklemede', 'beklemede'], null],
];

describe('OTD, In-Full, OTIF (4324, kullanıcının tarifi)', () => {
  test('tarif: 10 satırın her biri ve oranlar OTD 6/9, In-Full 5/9, OTIF 4/9', () => {
    for (const [no, s, beklenen, sapma] of TARIF) {
      assert.deepEqual(sonuc(s), beklenen, `ORN-SIP-${no}`);
      assert.equal(otifSatiri(s, AYAR).sapmaGun, sapma, `ORN-SIP-${no} sapma`);
    }
    const o = otifOzeti(TARIF.map(([, s]) => otifSatiri(s, AYAR)));
    assert.deepEqual([o.otd.evet, o.otd.payda, o.inFull.evet, o.inFull.payda, o.otif.evet, o.otif.payda], [6, 9, 5, 9, 4, 9]);
    assert.deepEqual([o.degerlendirilen, o.beklemede], [9, 1]);
  });

  test('carpilmaz: OTIF orani satir sayimidir, OTD x In-Full degil (4/9, carpim 3,7/9 olurdu)', () => {
    const o = otifOzeti(TARIF.map(([, s]) => otifSatiri(s, AYAR)));
    assert.equal(o.otif.oran, 4 / 9);
    assert.notEqual(o.otif.oran, (o.otd.oran ?? 0) * (o.inFull.oran ?? 0));
  });

  test('kismi, termin gunu sevk -> OTD Evet, In-Full Hayir (OTD yalniz tarihe bakar)', () => {
    assert.deepEqual(sonuc(satir('250', '2026-12-02', ['2026-12-02', '200'])), ['evet', 'hayir', 'hayir']);
  });

  test('bakiye gec gelir -> son sevk gunu, OTD Hayir, In-Full Evet', () => {
    const r = otifSatiri(satir('250', '2026-12-02', ['2026-12-02', '200'], ['2026-12-05', '50']), AYAR);
    assert.deepEqual([r.fiiliGun, r.otd, r.inFull, r.otif, r.sapmaGun], ['2026-12-05', 'hayir', 'evet', 'hayir', 3]);
  });

  test('son teslim: teslimler sirasiz gelse de fiili gun en gec teslimdir', () => {
    assert.equal(otifSatiri(satir('10', '2026-12-05', ['2026-12-06', '4'], ['2026-12-01', '6']), AYAR).fiiliGun, '2026-12-06');
  });

  test('teslimsiz gecmis: hic teslim yok, termin gecti -> Hayir x3, sapma = rapor - termin', () => {
    const r = otifSatiri(satir('15', '2026-12-01'), AYAR);
    assert.deepEqual([r.otd, r.inFull, r.otif, r.sapmaGun, r.fiiliGun], ['hayir', 'hayir', 'hayir', 9, null]);
  });

  test('beklemede: termin gelmedi, teslim yok -> Beklemede, oranlara girmez; termin gunu raporda da Beklemede', () => {
    assert.deepEqual(sonuc(satir('5', '2026-12-15')), ['beklemede', 'beklemede', 'beklemede']);
    assert.deepEqual(sonuc(satir('5', '2026-12-10')), ['beklemede', 'beklemede', 'beklemede']);
    const o = otifOzeti([otifSatiri(satir('5', '2026-12-15'), AYAR), otifSatiri(satir('5', '2026-12-01', ['2026-12-01', '5']), AYAR)]);
    assert.deepEqual([o.otd.payda, o.otd.oran], [1, 1]);
  });

  test('suruyor (4935): kismi teslim, termin gelmedi ya da bugun -> Beklemede x3, orana girmez; fiili gun ve adet gorunur', () => {
    for (const termin of ['2026-12-15', '2026-12-10']) {
      const r = otifSatiri(satir('10', termin, ['2026-12-09', '4']), AYAR);
      assert.deepEqual(r, { fiiliGun: '2026-12-09', teslimEdilen: '4', otd: 'beklemede', inFull: 'beklemede', otif: 'beklemede', sapmaGun: null, terminYok: false, suruyor: true }, termin);
      assert.deepEqual([otifOzeti([r]).otd.payda, otifOzeti([r]).inFull.payda, otifOzeti([r]).otif.payda, otifOzeti([r]).beklemede], [0, 0, 0, 1]);
    }
  });

  test('suruyor biter: termin gecince kismi satir 4324 tarifiyle olculur; miktar tamamlaninca termin beklenmeden olculur', () => {
    const gecti = otifSatiri(satir('10', '2026-12-09', ['2026-12-08', '4']), AYAR);
    assert.deepEqual([gecti.otd, gecti.inFull, gecti.otif, gecti.sapmaGun, gecti.suruyor], ['evet', 'hayir', 'hayir', -1, false]);
    const tam = otifSatiri(satir('10', '2026-12-15', ['2026-12-08', '4'], ['2026-12-09', '6']), AYAR);
    assert.deepEqual([tam.otd, tam.inFull, tam.otif, tam.suruyor], ['evet', 'evet', 'evet', false]);
  });

  test('suruyor: iade tamamlanmis satiri yeniden acar; erken sinirin disindaki kismi teslim de surer; teslimsiz ve terminsiz satir surmez', () => {
    assert.equal(otifSatiri(satir('10', '2026-12-15', ['2026-12-08', '10'], ['2026-12-09', '-3']), AYAR).suruyor, true);
    assert.deepEqual(sonuc(satir('10', '2026-12-15', ['2026-12-01', '4']), { ...AYAR, erkenSinirGun: 3 }), ['beklemede', 'beklemede', 'beklemede']);
    assert.equal(otifSatiri(satir('10', '2026-12-15'), AYAR).suruyor, false);
    assert.equal(otifSatiri(satir('10', '2026-12-15', ['2026-12-08', '4'], ['2026-12-09', '-4']), AYAR).suruyor, false);
    assert.equal(otifSatiri(satir('10', null, ['2026-12-08', '4']), AYAR).suruyor, false);
  });

  test('fazla teslim: In-Full Evet', () => {
    assert.deepEqual(sonuc(satir('100', '2026-12-05', ['2026-12-05', '105'])), ['evet', 'evet', 'evet']);
  });

  test('terminsiz: olcu disi (Beklemede, terminYok), paydaya girmez', () => {
    const r = otifSatiri(satir('10', null, ['2026-12-01', '10']), AYAR);
    assert.deepEqual([r.otd, r.inFull, r.otif, r.terminYok, r.sapmaGun], ['beklemede', 'beklemede', 'beklemede', true, null]);
    assert.equal(otifOzeti([r]).otd.payda, 0);
  });

  test('net teslim: geri alinan teslim dusulur; hepsi geri alininca teslim yok sayilir', () => {
    const r = otifSatiri(satir('100', '2026-12-05', ['2026-12-04', '100'], ['2026-12-06', '-10']), AYAR);
    assert.deepEqual([r.teslimEdilen, r.inFull, r.fiiliGun], ['90', 'hayir', '2026-12-04']);
    const hepsi = otifSatiri(satir('100', '2026-12-05', ['2026-12-04', '100'], ['2026-12-06', '-100']), AYAR);
    assert.deepEqual([hepsi.fiiliGun, hepsi.otd, hepsi.sapmaGun], [null, 'hayir', 5]);
  });

  test('ondalik miktar: kayan nokta yok (0.1 + 0.2 = 0.3 tam)', () => {
    assert.deepEqual(sonuc(satir('0.3', '2026-12-05', ['2026-12-01', '0.1'], ['2026-12-02', '0.2'])), ['evet', 'evet', 'evet']);
  });

  test('sapma uc kol: tamam gunu var / termin gecti teslim yok / bos', () => {
    assert.equal(otifSatiri(satir('1', '2026-12-05', ['2026-12-07', '1']), AYAR).sapmaGun, 2);
    assert.equal(otifSatiri(satir('1', '2026-12-05'), AYAR).sapmaGun, 5);
    assert.equal(otifSatiri(satir('1', '2026-12-20'), AYAR).sapmaGun, null);
  });

  test('erken: ayar bos -> sinir yok (cok erken teslim Evet)', () => {
    assert.deepEqual(sonuc(satir('1', '2026-12-09', ['2026-11-01', '1'])), ['evet', 'evet', 'evet']);
  });

  test('erken: ayar dolu -> pencere disi erken Hayir, pencere ici ve sinir gunu Evet', () => {
    const ayar = { ...AYAR, erkenSinirGun: 3 };
    assert.deepEqual(sonuc(satir('1', '2026-12-09', ['2026-12-05', '1']), ayar), ['hayir', 'evet', 'hayir']);
    assert.deepEqual(sonuc(satir('1', '2026-12-09', ['2026-12-06', '1']), ayar), ['evet', 'evet', 'evet']);
  });

  test('bos: satir yoksa ya da hepsi Beklemede ise oran null (0 degil)', () => {
    const bos = otifOzeti([]);
    assert.deepEqual([bos.otd.oran, bos.inFull.oran, bos.otif.oran, bos.degerlendirilen], [null, null, null, 0]);
    assert.equal(otifOzeti([otifSatiri(satir('5', '2026-12-15'), AYAR)]).otif.oran, null);
  });
});

describe('kök neden Paretosu (4324 D4)', () => {
  test('yalnız Hayır satırlar; çoktan aza, eşitlikte liste sırası; kök nedensiz Hayır ayrı sayılır', () => {
    const s = (otif: 'evet' | 'hayir' | 'beklemede', kod: 'a' | 'b' | 'c' | null) => ({ otif, kokNeden: kod === null ? null : { kod } });
    const p = kokNedenParetosu([s('hayir', 'c'), s('hayir', 'b'), s('hayir', 'c'), s('hayir', 'a'), s('hayir', null), s('evet', 'a'), s('beklemede', 'b')], ['a', 'b', 'c']);
    assert.deepEqual(p, { nedenler: [{ kod: 'c', sayi: 2 }, { kod: 'a', sayi: 1 }, { kod: 'b', sayi: 1 }], secilmedi: 1 });
    assert.deepEqual(kokNedenParetosu([], ['a']), { nedenler: [], secilmedi: 0 });
  });
});
