import { describe, expect, it } from 'vitest';
import { AZAMI_KART_EMRI, isinKartAlani, istasyondakiKartlar, kartDoldu, girdiAdaylari, isEmriIsi, kartEmirleri, kartOkutmaKarari, refakatIsi, sayimKartAlani, sinirMetni, dagilimMetni } from '../../../../arkon/web/src/data/refakat-karti.ts';
import type { RefakatKarti } from '../../../../arkon/web/src/data/refakat-karti.ts';

// Kart #156 (Soru 134): Arkon'da okutma yok; iş, işin altındaki refakat kartından "Aç" ile ya da Malzeme Teslim'den kartla açılır.
const kart = (id: number, uretimEmriId: number, ek: Partial<RefakatKarti> = {}): RefakatKarti => ({
  id, uretimEmriId, etiket: `UE-${String(uretimEmriId).padStart(6, '0')}-P${id}`, lotNo: 'LT-1', malzemeKod: null, malzemeAd: null, birim: null, verilen: '10',
  istasyondaSatirVar: true, sayilan: null, sinir: null, ...ek,
});

describe('refakat kartı listesi', () => {
  it('işin altında yalnız emrin bu istasyonda satırı olan kartları durur; emirsiz işte liste boş', () => {
    const l = [kart(1, 7), kart(2, 7, { istasyondaSatirVar: false }), kart(3, 8), kart(4, 7, { lotNo: null })];
    expect(istasyondakiKartlar(l, 7).map((k) => k.id)).toEqual([1, 4]);
    expect(istasyondakiKartlar(l, null)).toEqual([]);
  });

  it('Soru 132: sınır yumuşaktır; sayılan ya da sınır bilinmiyorsa gösterilmez, dolunca doldu denir', () => {
    expect(sinirMetni({ sayilan: null, sinir: null })).toBeNull();
    expect(sinirMetni({ sayilan: 4, sinir: null })).toBeNull();
    expect(sinirMetni({ sayilan: 4, sinir: 10 })).toBe('4 / 10');
    // 3337-3 a: adetli kartta toplam sabit; dağılım yazılır, adetsiz kartta yazılmaz.
    expect(dagilimMetni({ dagilim: { adet: 30, saglam: 12, hurda: 1, islemde: 17 } })).toBe('Kart 30 · sağlam 12 · hurda 1 · işlemde 17');
    expect(dagilimMetni({ dagilim: { adet: 10, saglam: 1, hurda: 0, kolda: 4, islemde: 5 } })).toBe('Kart 10 · sağlam 1 · hurda 0 · kolda 4 · işlemde 5');
    expect(dagilimMetni({ dagilim: null })).toBeNull();
    expect(dagilimMetni({})).toBeNull();
    expect([kartDoldu({ sayilan: 9, sinir: 10 }), kartDoldu({ sayilan: 10, sinir: 10 }), kartDoldu({ sayilan: 12, sinir: 10 }), kartDoldu({ sayilan: 3, sinir: null })]).toEqual([false, true, true, false]);
  });

  it('sayım satırı kartı taşır; kartsız işte alan yazılmaz', () => {
    expect(sayimKartAlani(37)).toEqual({ refakatPartisiId: 37 });
    for (const k of [null, undefined, 0, -1, 1.5, '37']) expect(sayimKartAlani(k), String(k)).toBeNull();
  });

  it('5511: kartı terminal kendisi bulduysa sayım satırı bunu da taşır; okutulan kartta ve kartsız işte işaret yoktur', () => {
    expect(isinKartAlani({ kart: 37, kartSistemden: true })).toEqual({ refakatPartisiId: 37, kartSistemden: true });
    for (const kartSistemden of [false, undefined, 'true']) expect(isinKartAlani({ kart: 37, kartSistemden })).toEqual({ refakatPartisiId: 37 });
    expect(isinKartAlani({ kart: null, kartSistemden: true })).toBeNull();
  });

  it('sorulacak emirler: bitmemiş işlerin emirleri, tekrarsız ve sıralı, en çok 50', () => {
    expect(kartEmirleri([{ state: 'queued', emirId: 9 }, { state: 'done', emirId: 3 }, { state: 'running', emirId: 9 }, { state: 'queued', emirId: null }, { state: 'paused', emirId: 4 }])).toEqual([4, 9]);
    expect(kartEmirleri(Array.from({ length: 60 }, (_, i) => ({ state: 'queued', emirId: i + 1 }))).length).toBe(AZAMI_KART_EMRI);
  });
});

// Kart #1062 kararı yeniden kullanılır: emrin bu istasyondaki sıradaki bitmemiş işi açılır, başlatılmaz.
// Sunucu bitmiş iş emrinin paketinde planı boş bırakır (data/tmi-plan.ts); planlanmamış iş beklemededir.
const pk = (isEmriId: number, emirId: number, opNo: number, machine: string, plan: { canli: boolean } | null = { canli: true }) =>
  ({ id: `tmi-ie-${isEmriId}`, no: `UE-${String(emirId).padStart(6, '0')}`, machine, status: 'published',
    tmi: { emirId, isEmriId, opNo, plan: plan === null ? null : { ...plan, sira: 1, eslesiyor: true } } });
const is = (p: { no: string }, state = 'queued') => ({ no: p.no, state, pkg: p });

describe('kartla iş açma', () => {
  const a10 = pk(1, 7, 10, 'TZG-04'), a20 = pk(2, 7, 20, 'TZG-04'), b30 = pk(3, 7, 30, 'FRZ-02'), baska = pk(4, 8, 10, 'TZG-04');

  it('emrin bu istasyondaki ilk bitmemiş işi açılır; rotasız emrin paketi de bulunur', () => {
    expect(refakatIsi(7, [is(baska), is(a10, 'done'), is(a20)], [a10, a20, b30, baska])).toEqual({ tur: 'ac', sira: 2 });
    const rotasiz = { id: 'tmi-ue-12', no: 'UE-000012', machine: 'TZG-04', tmi: null };
    expect(refakatIsi(12, [is(baska), is(rotasiz)], [baska, rotasiz])).toEqual({ tur: 'ac', sira: 1 });
  });

  it('bu istasyonda işi yoksa ya da hepsi bittiyse emrin sıradaki adımının istasyonu söylenir', () => {
    expect(refakatIsi(7, [is(baska)], [a10, a20, b30, baska])).toEqual({ tur: 'baska-istasyon', istasyon: 'TZG-04' });
    expect(refakatIsi(7, [is(a10, 'done'), is(a20, 'done')], [a10, a20, b30, baska])).toEqual({ tur: 'baska-istasyon', istasyon: 'FRZ-02' });
  });

  it('bitmiş (planı boş) iş sıradaki adım sayılmaz, planlanmamış iş sayılır', () => {
    const bitti = pk(5, 9, 10, 'TZG-04', null), planlanmadi = pk(6, 9, 20, 'FRZ-02', { canli: false }), son = pk(7, 9, 30, 'TAS-01');
    expect(refakatIsi(9, [], [son, bitti, planlanmadi])).toEqual({ tur: 'baska-istasyon', istasyon: 'FRZ-02' });
  });

  it('emrin hiç işi ya da paketi yoksa emir bulunamadı', () => {
    expect(refakatIsi(99, [is(baska)], [a10, baska])).toEqual({ tur: 'yok' });
  });

  it('4704: istenen iş emri açılır; aynı emrin önceki adımı açılmaz, paylaşılmış iş payıyla bulunur', () => {
    expect(isEmriIsi(2, [is(a10), is(a20)], [a10, a20, b30])).toEqual({ tur: 'ac', sira: 1 });
    const pay = { ...a20, id: 'tmi-ie-2-p5' };
    expect(isEmriIsi(2, [is(a10), is(pay)], [a10, pay])).toEqual({ tur: 'ac', sira: 1 });
    // Kimliği başka işin kimliğiyle başlayan iş (2 ile 21) karışmaz.
    const a21 = pk(21, 7, 40, 'TZG-04');
    expect(isEmriIsi(2, [is(a21)], [a21])).toEqual({ tur: 'yok' });
  });

  it('4704: iş başka istasyondaysa istasyonu söylenir; bittiyse ya da bilinmiyorsa başka adım açılmaz', () => {
    expect(isEmriIsi(3, [is(a10), is(a20)], [a10, a20, b30])).toEqual({ tur: 'baska-istasyon', istasyon: 'FRZ-02' });
    expect(isEmriIsi(1, [is(a10, 'done'), is(a20)], [a10, a20])).toEqual({ tur: 'baska-istasyon', istasyon: null });
    expect(isEmriIsi(99, [is(a10)], [a10])).toEqual({ tur: 'yok' });
  });

  it('karar yalnız okur: girdiler değişmez', () => {
    const isler = [is(a10)], pkler = [a10, b30];
    const once = JSON.stringify([isler, pkler]);
    refakatIsi(7, isler, pkler);
    expect(JSON.stringify([isler, pkler])).toBe(once);
  });
});

// 2928 a: okutulan kart işi yalnız belirsizlik yoksa açar; aksi halde aday listesi, emrin burada işi yoksa yalnız teslim.
describe('kart okutma kararı', () => {
  const a10 = pk(1, 7, 10, 'TZG-04'), a20 = pk(2, 7, 20, 'TZG-04'), b30 = pk(3, 7, 30, 'FRZ-02'), baska = pk(4, 8, 10, 'TZG-04');
  const makineli = { acikSira: -1, insanli: false };

  it('tek bitmemiş iş, çalışan başka iş yok, makineli istasyon: iş açılır', () => {
    expect(kartOkutmaKarari(7, [is(baska), is(a10, 'done'), is(a20)], [a10, a20, b30, baska], makineli)).toEqual({ tur: 'ac', sira: 2 });
  });

  it('emrin burada iki bitmemiş işi varsa ilki açılmaz, ikisi de listelenir', () => {
    expect(kartOkutmaKarari(7, [is(a10), is(baska), is(a20)], [a10, a20, b30, baska], makineli)).toEqual({ tur: 'sec', adaylar: [0, 2], neden: 'cok-is' });
  });

  it('başka iş çalışırken iş kendiliğinden açılmaz; çalışan iş listede değildir', () => {
    expect(kartOkutmaKarari(7, [is(baska, 'running'), is(a20)], [a20, baska], makineli)).toEqual({ tur: 'sec', adaylar: [1], neden: 'calisan-is' });
  });

  it('duraklatılmış başka iş belirsizlik sayılmaz', () => {
    expect(kartOkutmaKarari(7, [is(baska, 'paused'), is(a20)], [a20, baska], makineli)).toEqual({ tur: 'ac', sira: 1 });
  });

  it('kartın işi zaten açıksa (çalışıyor olsa da) yine o iş', () => {
    expect(kartOkutmaKarari(7, [is(baska, 'running'), is(a20, 'running')], [a20, baska], { acikSira: 1, insanli: false })).toEqual({ tur: 'ac', sira: 1 });
  });

  it('insanlı istasyonda (montaj) tek eşleşme de tek dokunuşla onaylanır', () => {
    expect(kartOkutmaKarari(7, [is(baska), is(a20)], [a20, baska], { acikSira: -1, insanli: true })).toEqual({ tur: 'sec', adaylar: [1], neden: 'insanli' });
  });

  it('emrin burada işi yoksa kart yalnız teslim alınır, sıradaki adımın istasyonu söylenir', () => {
    expect(kartOkutmaKarari(7, [is(baska)], [a10, a20, b30, baska], makineli)).toEqual({ tur: 'yalniz-teslim', istasyon: 'TZG-04' });
    expect(kartOkutmaKarari(7, [is(a10, 'done'), is(a20, 'done')], [a10, a20, b30, baska], makineli)).toEqual({ tur: 'yalniz-teslim', istasyon: 'FRZ-02' });
  });

  it('montaj tek emirle: aynı emrin iki düğümünün işi montaj masasında açıksa liste gelir, iş seçilmeden açılmaz', () => {
    const dugumA = pk(11, 20, 10, 'MNT-01'), dugumB = pk(12, 20, 20, 'MNT-01'), kok = pk(13, 20, 30, 'MNT-01');
    expect(kartOkutmaKarari(20, [is(dugumA, 'running'), is(dugumB), is(kok)], [dugumA, dugumB, kok], { acikSira: -1, insanli: true }))
      .toEqual({ tur: 'sec', adaylar: [0, 1, 2], neden: 'cok-is' });
  });

  it('montaj ayrı emirlerle: alt parça emrinin montaj masasında işi yoksa kart yalnız teslim alınır, montaj işi açılmaz', () => {
    const altParca = pk(21, 30, 10, 'TZG-04'), montaj = pk(22, 31, 10, 'MNT-01');
    expect(kartOkutmaKarari(30, [is(montaj)], [altParca, montaj], { acikSira: -1, insanli: true })).toEqual({ tur: 'yalniz-teslim', istasyon: 'TZG-04' });
  });

  it('emir bu cihazda hiç bilinmiyorsa yok', () => {
    expect(kartOkutmaKarari(99, [is(baska)], [a10, baska], makineli)).toEqual({ tur: 'yok' });
  });
});

// 2933 a: ayrı emirli montajda alt parçanın kartı, parçayı girdi olarak kullanan montaj işini önerir.
describe('montaj girdisi önerisi', () => {
  const altParca = pk(21, 30, 10, 'TZG-04'), montaj = pk(22, 31, 10, 'MNT-01'), baskaMontaj = pk(23, 32, 10, 'MNT-01');
  const insanli = { acikSira: -1, insanli: true };

  it('parçanın malzemesi yalnız rota girdisi olan işlerle eşleşir', () => {
    expect(girdiAdaylari([501], [{ sira: 0, malzemeIdler: [700, 501] }, { sira: 1, malzemeIdler: [702] }, { sira: 2, malzemeIdler: [501] }])).toEqual([0, 2]);
    expect(girdiAdaylari([], [{ sira: 0, malzemeIdler: [501] }])).toEqual([]);
  });

  it('emrin burada işi yoksa girdi işi önerilir; birden çoksa liste, iş açılmaz', () => {
    expect(kartOkutmaKarari(30, [is(montaj)], [altParca, montaj], { ...insanli, girdiAdaylari: [0] })).toEqual({ tur: 'sec', adaylar: [0], neden: 'montaj-girdisi' });
    expect(kartOkutmaKarari(30, [is(baskaMontaj), is(montaj)], [altParca, montaj, baskaMontaj], { ...insanli, girdiAdaylari: [1, 0, 1] }))
      .toEqual({ tur: 'sec', adaylar: [0, 1], neden: 'montaj-girdisi' });
  });

  it('biten iş ve listede olmayan sıra aday olmaz; aday kalmazsa yalnız teslim', () => {
    expect(kartOkutmaKarari(30, [is(montaj, 'done')], [altParca, montaj], { ...insanli, girdiAdaylari: [0, 5] })).toEqual({ tur: 'yalniz-teslim', istasyon: 'TZG-04' });
  });

  it('kartın kendi emrinin işi buradaysa girdi önerisi devreye girmez', () => {
    expect(kartOkutmaKarari(30, [is(altParca), is(montaj)], [altParca, montaj], { acikSira: -1, insanli: false, girdiAdaylari: [1] })).toEqual({ tur: 'ac', sira: 0 });
  });
});
