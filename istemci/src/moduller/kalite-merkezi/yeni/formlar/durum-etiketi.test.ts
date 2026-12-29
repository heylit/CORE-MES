import { describe, expect, it } from 'vitest';
import { durumaGoreTopla, durumAdi, eskiDurumEtiketiMi, formdakiLot, formdaYazilan, lotAlaniVar } from './durum-etiketi.ts';

const kayit = (alanlar: Record<string, string>) => ({
  kod: 'KF-19', dsl: `# Etiket\n${Object.keys(alanlar).join('\n')}`, veri: Object.fromEntries(Object.values(alanlar).map((v, i) => [`0_${i}`, v])),
});

describe('eski ürün durum etiketinin lotu (5412)', () => {
  it.each(['Lot', 'Lot no', 'LOT NO *', 'Lot / seri no', 'Parti / lot no', 'Seri / lot no', 'Parti/lot', 'LotNo', 'Lot-no', 'Lot_no', 'LOTNO'])('"%s" alanı lot numarasıdır', (ad) => {
    expect(formdakiLot(kayit({ 'Parça no': 'ORN-1', [ad]: ' LT-000040 ' }))).toBe('LT-000040');
  });

  it.each(['Lot miktarı', 'Lot büyüklüğü', 'LOT MİKTARI', 'Lot tarihi', 'Lot durumu', 'Lot kontrolü', 'Tedarikçi lot no', 'Lot no (tedarikçi)', 'Pilot no', 'Parti no'])('"%s" alanı lot sayılmaz', (ad) => {
    expect(formdakiLot(kayit({ [ad]: '40' }))).toBeNull();
    expect(formdakiLot(kayit({ [ad]: '40', 'Lot no': 'LT-000040' }))).toBe('LT-000040');
  });

  it('boş alan atlanır; tasarım metni olmayan kayıtta alan adı cevabın anahtarıdır', () => {
    expect(formdakiLot(kayit({ 'Lot no': '  ' }))).toBeNull();
    expect(formdakiLot({ kod: 'KF-19', cevaplar: { Durum: 'RET', 'Lot / seri no': 'LT-000040' } })).toBe('LT-000040');
    expect(formdakiLot({ kod: 'KF-19' })).toBeNull();
    expect([kayit({ 'Lot no': '' }), kayit({ 'Seri no': 'S-1' })].map(lotAlaniVar)).toEqual([true, false]);
  });
});

describe('formda yazılan durum (5412)', () => {
  it('seçim okunur; boş seçim yerine türetilmiş sonuç yazılmaz', () => {
    expect(formdaYazilan(kayit({ 'Durum *': 'KABUL', 'Lot no': 'LT-1' }))).toBe('KABUL');
    expect(formdaYazilan({ ...kayit({ 'Durum *': '', 'Lot no': 'LT-1' }), sonuc: 'Tamamlandı' })).toBeNull();
    expect(formdaYazilan({ kod: 'KF-19', cevaplar: { Durum: 'RET' }, sonuc: 'RET' })).toBe('RET');
    expect(formdaYazilan({ kod: 'KF-19', sonuc: 'KABUL' })).toBe('KABUL');
  });

  it('yalnız KF-19 eski durum etiketidir', () => {
    expect([' KF-19 ', 'KF-08', undefined].map((kod) => eskiDurumEtiketiMi({ kod }))).toEqual([true, false, false]);
  });
});

describe('lotun kalite durumuna göre toplamı (5412)', () => {
  it('aynı durum konumlardan toplanır, eksi düşülür, kesir kaymaz', () => {
    expect(durumaGoreTopla([
      { kaliteDurumu: 'red', miktar: '2' }, { kaliteDurumu: 'serbest', miktar: '10.000' }, { kaliteDurumu: 'serbest', miktar: '-4' },
      { kaliteDurumu: 'sartli', miktar: '0.1' }, { kaliteDurumu: 'sartli', miktar: '0.2' },
    ])).toEqual([{ durum: 'serbest', miktar: '6.000' }, { durum: 'sartli', miktar: '0.300' }, { durum: 'red', miktar: '2.000' }]);
  });

  it('satırsız ve sıfırlanan lotta durum yazılmaz; durumu gelmeyen satır serbest sayılmaz', () => {
    expect(durumaGoreTopla([])).toEqual([]);
    expect(durumaGoreTopla([{ kaliteDurumu: 'serbest', miktar: '4' }, { kaliteDurumu: 'serbest', miktar: '-4' }])).toEqual([]);
    expect(durumaGoreTopla([{ miktar: '3' }])).toEqual([{ durum: null, miktar: '3.000' }]);
  });

  it('adlar basılan etiketteki yazımdır', () => {
    expect((['serbest', 'karar_bekliyor', 'sartli', 'red'] as const).map(durumAdi)).toEqual(['SERBEST', 'KARAR BEKLİYOR', 'ŞARTLI KABUL', 'RED']);
  });
});
