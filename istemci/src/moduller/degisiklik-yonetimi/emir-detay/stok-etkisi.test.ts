import { describe, expect, it } from 'vitest';
import type { StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { KararKodu } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { acikUygunsuzluklar, etkiGorunumu, kararOncesi } from './stok-etkisi.ts';

type Uyg = StokEtkisi['uygunsuzluklar'][number];
const ACIK: Uyg = { kimlik: 'ncr-degisiklik-1', no: 'NCR-1', acik: true, sonuc: null, tutuyor: true, ayrilan: '10', birakilan: '0', baskaLot: null };
const BIRAKTI: Uyg = { ...ACIK, acik: false, sonuc: 'Olduğu gibi kullan (müşteri onaylı)', tutuyor: false, birakilan: '10' };
const YENIDEN: Uyg = { ...BIRAKTI, sonuc: 'Yeniden işle', birakilan: '6' }, IKINCI: Uyg = { ...ACIK, kimlik: 'ncr-degisiklik-1-2', no: 'NCR-2' };
const HURDA: Uyg = { ...ACIK, acik: false, sonuc: 'Hurda' };
const etki = (g: Partial<StokEtkisi> = {}): StokEtkisi => ({ birim: 'adet', toplam: '10', ayrilmayan: [], yolda: '0', iadeBekliyor: false, silinen: false, uygunsuzluklar: [], baskaKayitlar: [], ...g });
const HAM = [{ parca: null, miktar: '10' }];
const karar = (stokEtkisi: StokEtkisi | null | undefined, verilenKod: KararKodu | null = 'hurda', hedef: 'stok' | 'partisiz_stok' = 'stok') => ({ hedef, verilenKod, stokEtkisi });
const hucre = (...a: Parameters<typeof karar>) => {
  const g = etkiGorunumu(karar(...a));
  return g && [...g.uygunsuzluklar.map((u) => [u.no, u.durum, u.ayrinti].filter(Boolean).join(', ')), ...g.satirlar];
};

describe('stok kararının hücresi (5411)', () => {
  it('bilgi gelmediyse, bağlı kayıt gerekmiyorsa hiçbir şey yazmaz', () => {
    for (const e of [null, undefined]) expect(hucre(e)).toBeNull();
    for (const kod of ['islem_yok', 'eski_yedek', null] as const) expect(hucre(etki({ ayrilmayan: HAM }), kod)).toBeNull();
  });

  it('açık, bırakılmış ve hurda ile kapanmış kayıt', () => {
    expect(hucre(etki({ uygunsuzluklar: [ACIK] }))).toEqual(['NCR-1, Açık, 10 adet ayrıldı']);
    expect(hucre(etki({ uygunsuzluklar: [ACIK] }), null)).toEqual(['NCR-1, Açık, 10 adet ayrıldı']);
    expect(hucre(etki({ uygunsuzluklar: [HURDA] }))).toEqual(['NCR-1, Kapalı: Hurda, 10 adet ayrıldı']);
    expect(hucre(etki({ uygunsuzluklar: [BIRAKTI], ayrilmayan: HAM }), 'islem_yok')).toEqual(['NCR-1, Kapalı: Olduğu gibi kullan, 10 adet ayrıldı, 10 adet bırakıldı']);
    expect(hucre(etki({ uygunsuzluklar: [BIRAKTI], ayrilmayan: HAM }))).toEqual(['NCR-1, Kapalı: Olduğu gibi kullan, 10 adet ayrıldı, 10 adet bırakıldı', 'Lotta 10 adet daha var, ayrılmadı.']);
  });

  it('sonradan gelen, yoldaki ve başka uygunsuzluğun parçası söylenir', () => {
    expect(hucre(etki({ uygunsuzluklar: [ACIK], ayrilmayan: [{ parca: null, miktar: '2.5' }, { parca: 'OP 10', miktar: '1.25' }], yolda: '4', baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '6' }] })))
      .toEqual(['NCR-1, Açık, 10 adet ayrıldı', 'Lotta 3,75 adet daha var, ayrılmadı.', '4 adet yolda, ayrılmadı.', '6 adet NCR-9 kaydında; o kayıt da Hurda ile kapanmazsa serbest kalır.']);
  });

  it('işlem yok denmiş ama kayıt açık: lotu bırakmanın yolu yazar', () => {
    expect(hucre(etki({ uygunsuzluklar: [ACIK] }), 'islem_yok')).toEqual(['NCR-1, Açık, 10 adet ayrıldı', 'Lotu bırakmak için uygunsuzluğu kapatın.']);
  });

  it('yeniden işlem: açıkken ne yapılacağı, kapanınca yalnız adetler; başka kaydın bıraktığı parça "ayrılmadı" sayılmaz', () => {
    const YAP = 'Parça işlenip kontrolü geçince uygunsuzluğu kapatın.';
    expect(hucre(etki({ uygunsuzluklar: [ACIK] }), 'rework')).toEqual(['NCR-1, Açık, 10 adet ayrıldı', YAP]);
    expect(hucre(etki({ uygunsuzluklar: [ACIK], ayrilmayan: [{ parca: null, miktar: '2' }], toplam: '12', baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '6' }] }), 'rework'))
      .toEqual(['NCR-1, Açık, 10 adet ayrıldı', 'Lotta 2 adet daha var, ayrılmadı.', '6 adet NCR-9 kaydında; ne olacağı o kayıt kapanırken sorulur.', YAP]);
    expect(hucre(etki({ uygunsuzluklar: [YENIDEN], ayrilmayan: [{ parca: null, miktar: '6' }] }), 'rework')).toEqual(['NCR-1, Kapalı: Yeniden işle, 10 adet ayrıldı, 6 adet bırakıldı']);
    expect(hucre(etki({ uygunsuzluklar: [{ ...YENIDEN, ayrilan: '0', birakilan: '0' }], ayrilmayan: HAM }), 'rework')).toEqual(['NCR-1, Kapalı: Yeniden işle, 0 adet ayrıldı']);
    expect(hucre(etki({ ayrilmayan: HAM }), 'rework')).toEqual(['Bu karar stoğa işlenmedi.', 'Lotta ayrılmamış 10 adet var.']);
    expect(hucre(etki(), 'rework', 'partisiz_stok')).toEqual(['Bu karar stoğa işlenmedi.']);
  });

  it('önceki kayıttan kırmızı kalan parça, sonraki kayıt açıkken söylenir; stoktan çıktıysa söylenmez', () => {
    const KALAN = 'NCR-1 kaydından kırmızı kalan parçaya ne olacağı sonraki uygunsuzluk kapanırken sorulur.';
    const e = (g: Partial<StokEtkisi> = {}) => hucre(etki({ uygunsuzluklar: [YENIDEN, { ...IKINCI, ayrilan: '6' }], ...g }), 'beklet')!.includes(KALAN);
    // 10'un 6'sı ikinci kayıtta, 4'ü ilkinden kırmızı.
    expect([e(), e({ toplam: '6' }), e({ yolda: '4' }), e({ baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '4' }] }), e({ uygunsuzluklar: [YENIDEN] }), e({ iadeBekliyor: true })]).toEqual([true, false, false, false, false, false]);
    expect(e({ uygunsuzluklar: [HURDA, { ...IKINCI, ayrilan: '6' }] })).toBe(false);
  });

  it('Hurda ile kapanmış lota yeniden işlem denmiş: lotun neden durduğu yazar; parça stoktan çıktıysa, lotta serbest parça ya da açık kayıt varsa yazmaz', () => {
    const KIRMIZI = 'Lot Hurda ile kapandı, kırmızı kalır.';
    const e = (g: Partial<StokEtkisi> = {}, kod: KararKodu = 'rework') => hucre(etki({ uygunsuzluklar: [HURDA], ...g }), kod)!.includes(KIRMIZI);
    expect(e()).toBe(true);
    expect([e({ toplam: '0' }), e({ ayrilmayan: [{ parca: null, miktar: '4' }], toplam: '14' }), e({ uygunsuzluklar: [HURDA, IKINCI], toplam: '20' }), e({ uygunsuzluklar: [YENIDEN] }), e({ iadeBekliyor: true }), e({}, 'hurda')])
      .toEqual([false, false, false, false, false, false]);
    expect(hucre(etki({ uygunsuzluklar: [{ ...HURDA, sonuc: null }] }), 'rework')).toContain('Lot kapandı, kırmızı kalır.');
  });

  it('kayıtta başka lot yazıyor ya da hiç lot yazmıyor', () => {
    expect(hucre(etki({ uygunsuzluklar: [{ ...ACIK, baskaLot: 'LT-9' }] }))).toEqual(['NCR-1, Açık, 10 adet ayrıldı. Kayıtta LT-9 lotu yazıyor']);
    expect(hucre(etki({ uygunsuzluklar: [{ ...ACIK, baskaLot: '' }] }))).toEqual(['NCR-1, Açık, 10 adet ayrıldı. Kayıtta lot yazmıyor']);
  });

  it('silinmiş, tükenmiş, eski ve lotsuz karar', () => {
    expect(hucre(etki({ silinen: true }), null)).toEqual(['Uygunsuzluk silinmiş.']);
    expect(hucre(etki({ toplam: '0' }))).toEqual(['Bu lotta parça yok. Parça üretilmiş ya da lot numarası değişmiş olabilir, stoktan bakın.']);
    expect(hucre(etki({ ayrilmayan: HAM }))).toEqual(['Bu karar stoğa işlenmedi.', 'Lotta ayrılmamış 10 adet var.']);
    expect(hucre(etki({ uygunsuzluklar: [{ ...ACIK, ayrilan: '0' }] }), 'hurda', 'partisiz_stok')).toEqual(['NCR-1, Açık', 'Lotu olmayan parça ayrılamadı, depoda elle ayırın.']);
    expect(hucre(etki({ uygunsuzluklar: [{ ...ACIK, ayrilan: '0' }], ayrilmayan: HAM, iadeBekliyor: true }))).toEqual(['NCR-1, Açık, 0 adet ayrıldı', 'Lot müşteri iadesi kararını karantinada bekliyor.']);
  });
});

describe('karar penceresinin söyledikleri (5411)', () => {
  const SON = 'Kalite kapatana kadar sevk edilmez, yeni emre verilmez; süren emrin sayımı durmaz.', GECEN = 'İşlenip kontrolü geçen adet uygunsuzluk kapanırken yazılır ve serbest kalır.', EMIR = 'İş emri kendiliğinden açılmaz.';
  const pencere = (e: StokEtkisi | null | undefined, kod: KararKodu, hedef: 'stok' | 'partisiz_stok' = 'stok') => kararOncesi(karar(e, null, hedef), kod);

  it('bilgi gelmediyse ya da karar stoğa dokunmuyorsa susar', () => {
    expect([pencere(null, 'hurda'), pencere(undefined, 'beklet'), pencere(etki({ ayrilmayan: HAM }), 'islem_yok'), pencere(etki(), 'islem_yok', 'partisiz_stok')]).toEqual([[], [], [], []]);
  });

  it('hurda ve bekletme: lottaki adet, başka işin işlenmişi ayrı', () => {
    expect(pencere(etki({ ayrilmayan: HAM }), 'hurda')).toEqual(['İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta 10 adet var.', SON]);
    expect(pencere(etki({ ayrilmayan: [...HAM, { parca: 'OP 10', miktar: '6' }], yolda: '3' }), 'beklet'))
      .toEqual(['Lot ayrılır ve uygunsuzluk açılır. Ayrılacak 16 adet: 10 adet işlenmemiş, 6 adet OP 10.', '3 adet yolda; teslim alınınca serbest girer.', SON]);
    expect(pencere(etki({ ayrilmayan: [...HAM, { parca: 'OP 10', miktar: '6' }] }), 'beklet')[0]).toBe('Lot ayrılır ve uygunsuzluk açılır. Lotta 16 adet var: 10 adet işlenmemiş, 6 adet OP 10.');
    expect(pencere(etki({ ayrilmayan: HAM, baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '6' }] }), 'beklet')[0]).toBe('Lot ayrılır ve uygunsuzluk açılır. Ayrılacak 10 adet.');
    expect(pencere(etki({ baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '10' }] }), 'hurda'))
      .toEqual(['İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta ayrılacak parça yok.', '10 adet NCR-9 kaydında; o kayıt da Hurda ile kapanmazsa serbest kalır.', SON]);
  });

  it('bağlı uygunsuzluk açıkken: not, gerekiyorsa yeni kayıt', () => {
    expect(pencere(etki({ uygunsuzluklar: [ACIK] }), 'hurda')).toEqual(['Karar NCR-1 kaydına yazılır, lot ayrılmış kalır.', SON]);
    expect(pencere(etki({ uygunsuzluklar: [ACIK], ayrilmayan: [{ parca: null, miktar: '4' }] }), 'hurda')[0]).toBe('Karar NCR-1 kaydına yazılır. Lotta ayrılmamış 4 adet için yeni uygunsuzluk açılır.');
    expect(pencere(etki({ uygunsuzluklar: [ACIK] }), 'islem_yok')).toEqual(['Karar NCR-1 kaydına yazılır, lot ayrılmış kalır. Lotu bırakmak için uygunsuzluğu kapatın.']);
    expect(pencere(etki({ uygunsuzluklar: [ACIK] }), 'rework')).toEqual(['Karar NCR-1 kaydına yazılır, lot ayrılmış kalır.', SON, GECEN, EMIR]);
  });

  it('yeniden işlem hurda gibi ayırır; adedin ne zaman yazılacağını söyler', () => {
    expect(pencere(etki({ ayrilmayan: HAM, baskaKayitlar: [{ kimlik: 'x', no: 'NCR-9', miktar: '6' }] }), 'rework'))
      .toEqual(['İmzalayınca lot ayrılır ve uygunsuzluk açılır. Ayrılacak 10 adet.', '6 adet NCR-9 kaydında; ne olacağı o kayıt kapanırken sorulur.', SON, GECEN, EMIR]);
    expect(pencere(etki(), 'rework', 'partisiz_stok')).toEqual([`Uygunsuzluk açılır. Lotu olmayan parça ayrılamaz, depoda elle ayırın. ${EMIR}`]);
  });

  it('kapanmış kayıttan sonra: Hurda ile kapandıysa yeni kayıt açılmaz, "Yeniden işle" ile kapandıysa kalan parça söylenir', () => {
    for (const kod of ['hurda', 'rework', 'beklet'] as const) expect(pencere(etki({ uygunsuzluklar: [HURDA] }), kod)).toEqual(['Lot NCR-1 kaydında Hurda ile kapandı, kırmızı kalır; yeni kayıt açılmaz.']);
    expect(pencere(etki({ uygunsuzluklar: [HURDA], ayrilmayan: [{ parca: null, miktar: '4' }], toplam: '14' }), 'hurda')[0]).toBe('İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta 4 adet var.');
    const e = etki({ uygunsuzluklar: [YENIDEN], ayrilmayan: [{ parca: null, miktar: '6' }] });
    expect(pencere(e, 'hurda')).toEqual(['İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta 6 adet var.', 'NCR-1 kaydından kırmızı kalan parça sonradan "Yeniden işle" ile bırakılabilir.', SON]);
    expect(pencere(e, 'rework')).toEqual(['İmzalayınca lot ayrılır ve uygunsuzluk açılır. Lotta 6 adet var.', 'NCR-1 kaydından kırmızı kalan parçaya ne olacağı sonraki uygunsuzluk kapanırken sorulur.', SON, GECEN, EMIR]);
  });

  it('tükenmiş lot, iade ve lotsuz stok', () => {
    expect(pencere(etki({ toplam: '0' }), 'hurda')).toEqual(['Bu lotta parça yok. Parça üretilmiş ya da lot numarası değişmiş olabilir, stoktan bakın.']);
    expect(pencere(etki({ iadeBekliyor: true, ayrilmayan: HAM }), 'hurda')[0]).toBe('Uygunsuzluk açılır. Lot müşteri iadesi kararını zaten karantinada bekliyor.');
    expect(pencere(etki({ iadeBekliyor: true, ayrilmayan: HAM }), 'rework')).not.toContain(GECEN);
    expect(pencere(etki(), 'hurda', 'partisiz_stok')).toEqual(['Uygunsuzluk açılır. Lotu olmayan parça ayrılamaz, depoda elle ayırın.']);
    expect(pencere(etki({ toplam: '0' }), 'hurda', 'partisiz_stok')).toEqual(['Stokta lotsuz parça kalmamış, uygunsuzluk açılmaz.']);
  });

  it('kapatma penceresi açık kayıtları sayar', () => {
    expect(acikUygunsuzluklar([karar(etki({ uygunsuzluklar: [ACIK, HURDA] })), karar(undefined), karar(etki({ uygunsuzluklar: [ACIK] }))])).toBe(2);
  });
});
