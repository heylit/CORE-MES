import { describe, expect, it } from 'vitest';
import type { StokEtkisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import type { KararKodu } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { acikUygunsuzluklar, etkiGorunumu, kararOncesi } from './stok-etkisi.ts';

type Uyg = StokEtkisi['uygunsuzluklar'][number];
const ACIK: Uyg = { kimlik: 'ncr-degisiklik-1', no: 'NCR-1', acik: true, sonuc: null, ayrilan: '10', birakilan: '0', baskaLot: null };
const BIRAKTI: Uyg = { ...ACIK, acik: false, sonuc: 'Olduğu gibi kullan (müşteri onaylı)', birakilan: '10' };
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
    for (const kod of ['rework', 'islem_yok', 'eski_yedek', null] as const) expect(hucre(etki({ ayrilmayan: HAM }), kod)).toBeNull();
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
  const SON = 'Kalite kapatana kadar sevk edilmez, yeni emre verilmez; süren emrin sayımı durmaz.';
  const pencere = (e: StokEtkisi | null | undefined, kod: KararKodu, hedef: 'stok' | 'partisiz_stok' = 'stok') => kararOncesi(karar(e, null, hedef), kod);

  it('bilgi gelmediyse ya da karar stoğa dokunmuyorsa susar', () => {
    expect([pencere(null, 'hurda'), pencere(undefined, 'beklet'), pencere(etki({ ayrilmayan: HAM }), 'islem_yok'), pencere(etki(), 'rework', 'partisiz_stok')]).toEqual([[], [], [], []]);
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
    expect(pencere(etki({ uygunsuzluklar: [ACIK] }), 'rework')).toEqual(['Karar NCR-1 kaydına yazılır, lot ayrılmış kalır. Lotu bırakmak için uygunsuzluğu kapatın.']);
  });

  it('yeniden işlem, tükenmiş lot, iade ve lotsuz stok', () => {
    expect(pencere(etki({ ayrilmayan: HAM }), 'rework')).toEqual(["Lot ayrılmaz; ayırmak için önce Karantinada beklet'i seçin."]);
    expect(pencere(etki({ toplam: '0' }), 'hurda')).toEqual(['Bu lotta parça yok. Parça üretilmiş ya da lot numarası değişmiş olabilir, stoktan bakın.']);
    expect(pencere(etki({ iadeBekliyor: true, ayrilmayan: HAM }), 'hurda')[0]).toBe('Uygunsuzluk açılır. Lot müşteri iadesi kararını zaten karantinada bekliyor.');
    expect(pencere(etki(), 'hurda', 'partisiz_stok')).toEqual(['Uygunsuzluk açılır. Lotu olmayan parça ayrılamaz, depoda elle ayırın.']);
    expect(pencere(etki({ toplam: '0' }), 'hurda', 'partisiz_stok')).toEqual(['Stokta lotsuz parça kalmamış, uygunsuzluk açılmaz.']);
  });

  it('kapatma penceresi açık kayıtları sayar', () => {
    expect(acikUygunsuzluklar([karar(etki({ uygunsuzluklar: [ACIK, HURDA] })), karar(undefined), karar(etki({ uygunsuzluklar: [ACIK] }))])).toBe(2);
  });
});
