import { describe, expect, it } from 'vitest';
import { HAZIRLIK_DURDU } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { fazlaMetni, hedefDoluMu, tekTusDuzeni, type TekTusOgesi } from './kurallar.ts';

// 4294 (M14): hangi durumda hangi tuş çalışır. İş ekranı (is-ekrani.ts) bu kuralı büyük, sık ve seyrek tuşlara dağıtır.
type Kur = Parameters<typeof tekTusDuzeni>[1];
const K: Kur = { beklemede: false, hedefDolu: false, hedefKipi: 'durdur', iyiVar: true, hurdaVar: true, smartesSayim: false };
const ad = (x: TekTusOgesi | null) => (x === null ? null : x.tur === 'durum' ? x.d.etiket : x.tur);
const duzen = (durum: string, ek: Partial<Kur> = {}) => { const d = tekTusDuzeni(durum, { ...K, ...ek }); return { genis: ad(d.genis), alt: d.alt.map(ad), diger: d.diger?.etiket ?? null, yuvarlak: d.yuvarlak }; };

describe('durumun tuşları (M14)', () => {
  it.each([
    ['queued', 'İşi Başlat', ['Hazırlık'], null],
    ['paused', 'Devam Et', ['hurda'], 'İşi bitir'],
    ['running', 'iyi', ['hurda', 'Durdur'], 'İşi bitir'],
    ['setup', 'Üretime Geç', ['hurda', 'Durdur'], null],
    [HAZIRLIK_DURDU, 'Hazırlığa devam', ['Üretime Geç'], null],
    ['stopped', 'Yeniden Başlat', [], 'İşi bitir'],
    ['done', 'Sıradaki İş', [], null],
  ] as const)('%s: geniş tuş %s, Duraklat yok (4649 a)', (durum, genis, alt, diger) => {
    expect(duzen(durum)).toEqual({ genis, alt, diger, yuvarlak: null });
  });
  it('beklemedeki emirde Başlat kapalıdır', () => {
    const x = tekTusDuzeni('queued', { ...K, beklemede: true }).genis;
    expect(x?.tur === 'durum' && x.d.kapali).toBe(true);
  });
  it.each(['queued', 'setup', 'running', 'paused', 'stopped', 'done'])('%s: Sorun bildir vardır (4870)', (durum) => {
    expect(duzen(durum, { cagri: true }).alt).toContain('cagri');
  });
  it('sayım yetkisi olmayan rolde iş sürerken geniş tuş yok, Bitir ayrı gruptadır', () => {
    expect(duzen('running', { iyiVar: false })).toMatchObject({ genis: null, alt: ['hurda', 'Durdur'], diger: 'İşi bitir' });
  });
});

describe('hedef dolunca (T5)', () => {
  it('hedef 0 ise geniş tuş dolan hedeften değil kalmayan parçadan söz eder (4755)', () => {
    const d = duzen('running', { hedefDolu: true, parcaYok: true });
    expect(d.genis).toBe('Parça kalmadı, işi bitir');
    expect(d.alt).not.toContain('iyi');
  });
  it.each([['gec', ['hurda', 'iyi', 'Durdur']], ['durdur', ['hurda', 'Durdur']]] as const)('hedef kipi %s: geniş tuş basılı tutulan Bitir, alt sıra %j', (hedefKipi, alt) => {
    expect(duzen('running', { hedefDolu: true, hedefKipi })).toMatchObject({ genis: 'Hedef doldu, işi bitir', alt });
    const x = tekTusDuzeni('running', { ...K, hedefDolu: true, hedefKipi }).genis;
    expect(x?.tur === 'durum' && x.d.tut).toBe(true);
  });
  it('hedefsiz işte Bitir alt sıradadır ve basılı tutulur', () => {
    const x = tekTusDuzeni('running', { ...K, hedefsiz: true }).alt.find((y) => y.tur === 'durum' && y.d.eylem === 'finish');
    expect(x?.tur === 'durum' && x.d.tut).toBe(true);
  });
  it('SmartES sayımlı işte geniş tuş bilgidir, hedef dolsa da Bitir olmaz (B2)', () => {
    for (const hedefDolu of [false, true]) expect(duzen('running', { smartesSayim: true, iyiVar: false, hedefDolu })).toMatchObject({ genis: 'bilgi', alt: ['hurda', 'İşi bitir', 'Durdur'] });
  });
});

describe('hedef dolu ve fazla giriş (4695)', () => {
  it('hedefsiz iş dolu sayılmaz; hedefe varınca dolar', () => {
    // 4755: CORE iş emrinde hedef 0 bilinen bir sayıdır, işlenecek parça yoktur.
    const core = { tmi: { isEmriId: 7 } } as unknown as NonNullable<Parameters<typeof hedefDoluMu>[0]['pkg']>;
    expect([[0, 0], [0, 1], [3, 0], [3, 3]].map(([target, good]) => hedefDoluMu({ target: target!, good: good!, pkg: core }))).toEqual([true, true, false, true]);
    expect(fazlaMetni(1, 0, true)).toBe('Hedef 0, bu girişle 1 adet fazla olur.');
    expect([[0, 0], [0, 5], [10, 9], [10, 10], [10, 11]].map(([target, good]) => hedefDoluMu({ target: target!, good: good! }))).toEqual([false, false, false, true, true]);
  });
  it('hedefe tam eşit ve hedefsiz giriş uyarmaz, bir fazlası uyarır', () => {
    expect(fazlaMetni(10, 10)).toBeNull();
    expect(fazlaMetni(5, 0)).toBeNull();
    expect(fazlaMetni(11, 10)).toBe('Hedef 10, bu girişle 1 adet fazla olur.');
  });
});
