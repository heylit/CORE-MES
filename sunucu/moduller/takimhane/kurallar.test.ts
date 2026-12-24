import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { aparatAyirmalari, ozelKalemler, takimKartiMi, aparatUyumu, planKaydiMi, type AparatIstegi, bosDagilim, dagilimToplami, dagilimaEkle, konumGrubu, konumdakiEmirler, stokDurumu, takimKoduMu, toplamaPlani, gonderimKalemleri, istasyondakiAdetler, emirTakimDurumu } from './kurallar.ts';

describe('takimhane kuralları (saf)', () => {
  test('4968: durum eşiği raftan alınabilecek adetle karşılaştırır; hiç sağlam adet yoksa stok yoktur, eşik yoksa durum uydurulmaz', () => {
    const d = (saglam: number, kullanilabilir: number, kritikSeviye: number | null) => stokDurumu({ saglam, kullanilabilir, kritikSeviye });
    assert.equal(d(0, 0, null), 'sifir');
    assert.equal(d(0, 0, 4), 'sifir');
    assert.equal(d(5, 0, 4), 'kritik', 'beşi tezgâhta, raf boş');
    assert.equal(d(5, 0, null), 'esiksiz');
    assert.equal(d(9, 4, 4), 'kritik');
    assert.equal(d(5, 5, 4), 'yeterli');
  });

  test('konum türü gruba döner; hurda ve yolda gruba girmez; boş dağılım null, toplam sıfır uydurmaz', () => {
    assert.deepEqual(['raf_gozu', 'istasyon', 'kisi', 'bileme_bekler', 'bilemede', 'fason', 'ara_alan', 'hurda', 'yolda'].map(konumGrubu),
      ['raf', 'tezgah', 'kisi', 'bekler', 'bileme', 'bileme', 'ara', null, null]);
    const d = bosDagilim();
    assert.equal(d.raf, null);
    dagilimaEkle(d, 'raf', 4); dagilimaEkle(d, 'raf', 1); dagilimaEkle(d, 'kisi', 2); dagilimaEkle(d, 'bekler', 3);
    assert.deepEqual([d.raf, d.kisi, d.tezgah, dagilimToplami(d)], [5, 2, null, 10]);
  });

  test('takım kartı TKM koduyla tanınır', () => {
    assert.equal(takimKoduMu('TKM-000012'), true);
    assert.equal(takimKoduMu(' tkm-1'), true);
    assert.equal(takimKoduMu('CNC-TKM-1'), false);
  });

  test('3762: kütüphaneye bağlı kart da, eski TKM kartı da takımdır', () => {
    assert.equal(takimKartiMi({ kod: 'SRF-00004', kutuphaneKimligi: 'em10' }), true);
    assert.equal(takimKartiMi({ kod: 'TKM-00001', kutuphaneKimligi: null }), true);
    assert.equal(takimKartiMi({ kod: 'SRF-00004', kutuphaneKimligi: null }), false);
  });

  test('3762: CNC kaydının atölye kalemleri okunur; geçersiz kalem ve bozuk kayıt düşer', () => {
    const d = { custom: [{ id: 'c_1', name: 'ORN Freze', shelf: 'tm_end', isTool: true, d: 10 }, { name: 'kimliksiz' }, 'metin'], tools: {} };
    assert.deepEqual(ozelKalemler(d).map((k) => k.id), ['c_1']);
    assert.deepEqual(ozelKalemler(JSON.stringify(d)).map((k) => k.id), ['c_1']);
    assert.deepEqual(ozelKalemler('{bozuk'), []);
    assert.deepEqual(ozelKalemler(null), []);
  });

  describe('aparat ayırma (3651)', () => {
    const saat = (g: number): number => Date.UTC(2026, 10, 26, g);
    const istek = (emirId: number, adet: number, bas: number | null, bit: number | null, o: Partial<AparatIstegi> = {}): AparatIstegi =>
      ({ emirId, kartId: 1, adet, baslangic: bas === null ? null : saat(bas), bitis: bit === null ? null : saat(bit), disarida: 0, yolda: 0, disaridaYeri: null, ...o });

    test('pencereleri örtüşen iki emir rafı paylaşır; sonra başlayan eksik kalır', () => {
      const r = aparatAyirmalari([istek(1, 2, 8, 14), istek(2, 2, 10, 16)], new Map([[1, 3]]));
      assert.deepEqual(r.map((x) => [x.durum, x.ayrilan, x.eksik]), [['ayrildi', 2, 0], ['eksik', 1, 1]]);
    });

    test('zamanda ayrık iki emir aynı adedi yeniden kullanır, birbirini eksik göstermez', () => {
      const r = aparatAyirmalari([istek(1, 3, 8, 12), istek(2, 3, 12, 18)], new Map([[1, 3]]));
      assert.deepEqual(r.map((x) => x.durum), ['ayrildi', 'ayrildi']);
    });

    test('plan yerleştirmemiş istek ayırma sayılmaz ve rafı tutmaz', () => {
      const r = aparatAyirmalari([istek(1, 2, null, null), istek(2, 3, 8, 12)], new Map([[1, 3]]));
      assert.deepEqual(r.map((x) => [x.durum, x.ayrilan]), [['plan-bekliyor', 0], ['ayrildi', 3]]);
    });

    test('çıkmış adet raftan düşmüştür: tamamı çıkmışsa durum yeridir, kısmen çıkmışsa kalan ayrılır', () => {
      const r = aparatAyirmalari([
        istek(1, 2, 8, 12, { disarida: 2, disaridaYeri: 'kisi' }), istek(2, 2, 8, 12, { disarida: 1, disaridaYeri: 'istasyon' }), istek(3, 1, 9, 11, { disarida: 1, disaridaYeri: 'istasyon' }),
      ], new Map([[1, 1]]));
      assert.deepEqual(r.map((x) => [x.durum, x.ayrilan, x.eksik]), [['kisi', 0, 0], ['ayrildi', 1, 0], ['tezgahta', 0, 0]]);
    });

    test('rafta hiç yoksa eksik; yolda olan çıkış kalanı karşılıyorsa durum yolda', () => {
      assert.deepEqual(aparatAyirmalari([istek(1, 2, 8, 12)], new Map()).map((x) => [x.durum, x.eksik]), [['eksik', 2]]);
      assert.equal(aparatAyirmalari([istek(1, 2, 8, 12, { yolda: 2 })], new Map([[1, 2]]))[0]!.durum, 'yolda');
    });

    test('aparat plan saatinden bir günden fazla önce çıkmışsa plan kaymış sayılır; çıkış ya da pencere yoksa uydurulmaz', () => {
      assert.deepEqual([planKaydiMi(saat(0), saat(0) + 25 * 3_600_000), planKaydiMi(saat(0), saat(0) + 3_600_000), planKaydiMi(null, saat(8)), planKaydiMi(saat(0), null)], [true, false, false, false]);
    });

    test('plan kapasitesi stoğu aşarsa işaretlenir; bakımdaki ayrıca not edilir', () => {
      assert.deepEqual([aparatUyumu(4, 3, 0), aparatUyumu(1, 1, 1), aparatUyumu(2, 5, 0)], ['plan-fazla', 'bakimda', 'uyumlu']);
    });
  });

  describe('konumdaki emirler (4090 Yerleşim)', () => {
    const g = (emirId: number | null, adet: number) => ({ emirId, adet });
    test('giren emirler kimlik sırasıyla; emirsiz birim emir yazmaz', () => {
      assert.deepEqual(konumdakiEmirler([g(9, 1), g(8, 1), g(null, 1)], 3), [8, 9]);
    });
    test('emirsiz iade en eski birimden düşer (ilk giren ilk döner)', () => {
      assert.deepEqual(konumdakiEmirler([g(9, 1), g(8, 1), g(null, -1)], 1), [8]);
    });
    test('emirli iade önce kendi emrinden, artanı en eskiden düşer; sonra gelen emirsiz takım iade edilen emri taşımaz', () => {
      assert.deepEqual(konumdakiEmirler([g(9, 1), g(8, 1), g(8, -2), g(null, 1)], 1), []);
      assert.deepEqual(konumdakiEmirler([g(8, 1), g(9, 1), g(9, -1)], 1), [8]);
    });
    test('defter bakiyesi teslimden azsa (teslim dışı tüketim) en eski birim düşer; bakiye yoksa emir yok', () => {
      assert.deepEqual(konumdakiEmirler([g(9, 1), g(8, 1)], 1), [8]);
      assert.deepEqual(konumdakiEmirler([g(9, 1)], 0), []);
      assert.deepEqual(konumdakiEmirler([], 2), []);
    });
  });

  describe('Hazırla toplama planı (4090-5)', () => {
    const gozler = new Map([[1, [{ konumId: 10, kod: 'ORN-A', adet: 4 }, { konumId: 11, kod: 'ORN-B', adet: 1 }]], [2, [{ konumId: 12, kod: 'ORN-C', adet: 1 }]]]);
    test('en dolu gözden başlar; aynı kart ikinci cepte kalandan alır; tezgâhtaki adet toplanmaz; yetmeyen eksik', () => {
      const p = toplamaPlani([
        { kartNo: 1, adet: 3 }, { kartNo: 1, adet: 2 }, { kartNo: 2, adet: 1 }, { kartNo: 2, adet: 2 },
      ], gozler, new Map([[2, { tezgahta: 1, yolda: 0 }]]));
      assert.deepEqual(p.map((x) => [x.gozler.map((g) => `${g.kod}:${String(g.adet)}`), x.eksik, x.durum]), [
        [['ORN-A:3'], 0, 'rafta'], [['ORN-A:1', 'ORN-B:1'], 0, 'rafta'], [[], 0, 'tezgahta'], [['ORN-C:1'], 1, 'eksik'],
      ]);
      assert.equal(gozler.get(1)![0]!.adet, 4, 'girdi değişmez');
      assert.deepEqual(toplamaPlani([{ kartNo: 3, adet: 1 }], gozler, new Map()), [{ gozler: [], eksik: 1, durum: 'eksik' }]);
    });
    test('4958: tezgâhtaki tek takım iki cebe yetmez; bir kısmı tezgâhta ya da yoldaysa yalnız kalanı toplanır', () => {
      const istasyonda = new Map([[1, { tezgahta: 1, yolda: 1 }]]);
      const p = toplamaPlani([{ kartNo: 1, adet: 1 }, { kartNo: 1, adet: 1 }, { kartNo: 1, adet: 1 }], gozler, istasyonda);
      assert.deepEqual(p.map((x) => [x.durum, x.gozler.reduce((t, g) => t + g.adet, 0)]), [['tezgahta', 0], ['yolda', 0], ['rafta', 1]]);
      assert.deepEqual(toplamaPlani([{ kartNo: 1, adet: 4 }], gozler, istasyonda), [{ gozler: [{ konumId: 10, kod: 'ORN-A', adet: 2 }], eksik: 0, durum: 'rafta' }]);
      assert.deepEqual(istasyonda.get(1), { tezgahta: 1, yolda: 1 }, 'girdi değişmez');
    });
    test('4968: istasyondan yola çıkan adet orada sayılmaz; başka emir için gelen sayılmaz', () => {
      const y = (kaynak: number | null, hedef: number | null, emirId: number | null, adet = 1, serbest = true) => ({ malzemeId: 1, kaynakIstasyonId: kaynak, hedefIstasyonId: hedef, emirId, serbest, adet });
      const duran = [{ malzemeId: 1, istasyonId: 5, adet: 3 }, { malzemeId: 1, istasyonId: 6, adet: 9 }];
      assert.deepEqual(istasyondakiAdetler(duran, [y(5, 6, null), y(null, 5, 7), y(null, 5, null), y(null, 5, 8)], 5, 7), new Map([[1, { tezgahta: 2, yolda: 2 }]]));
      assert.deepEqual(istasyondakiAdetler([], [y(5, 6, null, 2)], 5, 7).get(1), { tezgahta: 0, yolda: 0 }, 'eksiye düşmez');
      assert.deepEqual(istasyondakiAdetler(duran, [y(5, 6, null, 1, false), y(null, 5, 7, 1, false)], 5, 7), new Map([[1, { tezgahta: 3, yolda: 0 }]]), 'reddedilen ne düşülür ne sayılır');
    });
    test('4968: emrin tek durumunu en çok iş isteyen satır belirler', () => {
      const s = (durum: 'rafta' | 'yolda' | 'tezgahta' | 'eksik') => ({ durum, eksik: durum === 'eksik' ? 1 : 0, gozler: durum === 'rafta' ? [{ konumId: 1, kod: 'ORN-A', adet: 1 }] : [] });
      assert.deepEqual([
        emirTakimDurumu([], false), emirTakimDurumu([s('rafta'), s('eksik')], true), emirTakimDurumu([s('tezgahta'), s('rafta')], false), emirTakimDurumu([s('rafta')], true),
        emirTakimDurumu([s('tezgahta'), s('yolda')], true), emirTakimDurumu([s('tezgahta')], true),
      ], ['liste-yok', 'eksik', 'toplanacak', 'hazirlandi', 'yolda', 'tezgahta']);
    });
    test('gönderim aynı kart ve gözü tek kalemde toplar', () => {
      assert.deepEqual(gonderimKalemleri([
        { kartNo: 1, gozler: [{ konumId: 10, kod: 'ORN-A', adet: 3 }] }, { kartNo: 1, gozler: [{ konumId: 10, kod: 'ORN-A', adet: 1 }, { konumId: 11, kod: 'ORN-B', adet: 1 }] },
      ]), [{ kartNo: 1, konumId: 10, adet: 4 }, { kartNo: 1, konumId: 11, adet: 1 }]);
    });
  });
});
