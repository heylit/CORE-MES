import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cikisOnerisi, iadeAdediEngeli, iadeEngeli, iadeHedefTuru, malKabulKonumuEngeli, takimTasinabilir, takimYeriMi, teslimAlmaEngeli, ACILIS_SAYIM_DISI_KONUMLAR, AYRILMIS_KONUM_TURLERI, type OneriSatiri } from './kurallar.ts';

// 3613 Takımhane: kişi konumu ve iade durumu kuralları (Risk K1, K3).
describe('takım kuralları (saf)', () => {
  const satir = (konumTur: string, bakiyeId: number): OneriSatiri => ({ bakiyeId, konumId: bakiyeId, konumKod: `K${String(bakiyeId)}`, konumTur, partiId: null, partiEtiketi: null, miktar: '4', ilkGiris: '2026-11-01T00:00:00Z' });

  test('K1: kişide ve istasyonda duran takım çıkış önerisine girmez; yalnız raf gözü önerilir', () => {
    const o = cikisOnerisi([satir('kisi', 1), satir('istasyon', 2), satir('raf_gozu', 3)], '2');
    assert.deepEqual(o.oneriler.map((x) => x.konumId), [3]);
    assert.equal(cikisOnerisi([satir('kisi', 1)], '1').veriYetersiz, true);
  });

  test('K3: kişiye giden teslimi yalnız o kişi alır; gönderen hiçbir durumda alamaz', () => {
    assert.equal(teslimAlmaEngeli(false, { tur: 'kisi', benimMi: true }), null);
    assert.match(teslimAlmaEngeli(false, { tur: 'kisi', benimMi: false }) ?? '', /başka bir kişiye/);
    assert.match(teslimAlmaEngeli(true, { tur: 'kisi', benimMi: true }) ?? '', /Kendi gönderdiğiniz/);
  });

  test('iadenin yerini sonuç belirler: sağlam rafa, bilenecek bileme bekleyene, hurda hurdaya', () => {
    assert.deepEqual([iadeHedefTuru(null), iadeHedefTuru('bileme'), iadeHedefTuru('hurda')], ['raf_gozu', 'bileme_bekler', 'hurda']);
  });

  test('aşınmış ve kırık iade nedensiz ya da sonuçsuz olmaz, sağlamda sonuç seçilmez', () => {
    for (const durum of ['asinmis', 'kirik'] as const) {
      assert.equal(iadeEngeli(durum, null, 'bileme')?.alan, 'neden');
      assert.equal(iadeEngeli(durum, '  ', 'hurda')?.alan, 'neden');
      assert.equal(iadeEngeli(durum, 'Çarpma', null)?.alan, 'sonuc');
      assert.equal(iadeEngeli(durum, 'Çarpma', 'bileme'), null);
      assert.equal(iadeEngeli(durum, 'Çarpma', 'hurda'), null);
    }
    assert.equal(iadeEngeli('saglam', null, null), null);
    assert.equal(iadeEngeli('saglam', null, 'hurda')?.alan, 'sonuc');
  });

  test('hurdadan yalnız Takımhane\'nin gönderip almadığı adet ile bakiyenin küçüğü döner; öteki yerlerde serbest adet taşınır', () => {
    assert.deepEqual([takimTasinabilir('hurda', 5, 2), takimTasinabilir('hurda', 1, 4), takimTasinabilir('hurda', 3, 0), takimTasinabilir('hurda', 3, -1)], [2, 1, 0, 0]);
    assert.deepEqual([takimTasinabilir('bileme_bekler', 3, 0), takimTasinabilir('ara_alan', -1, 0)], [3, 0]);
  });

  test('takım yerlerine Stok, mal kabul ve açılış sayımı yazmaz; stokları kimseye ayrılmaz', () => {
    for (const tur of ['bileme_bekler', 'bilemede'] as const) {
      assert.equal(takimYeriMi(tur), true);
      assert.notEqual(malKabulKonumuEngeli(tur), null);
      assert.ok(ACILIS_SAYIM_DISI_KONUMLAR.includes(tur));
      assert.ok((AYRILMIS_KONUM_TURLERI as readonly string[]).includes(tur));
    }
    assert.equal(takimYeriMi('ara_alan'), false);
  });

  test('iade adedi pozitif ve eldekinden fazla olmaz', () => {
    assert.notEqual(iadeAdediEngeli(0, 5), null);
    assert.notEqual(iadeAdediEngeli(6, 5), null);
    assert.equal(iadeAdediEngeli(5, 5), null);
  });
});
