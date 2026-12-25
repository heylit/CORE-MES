import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TAKVIM_TOPLAMI_TUTMUYOR } from '#paylasilan/teslim-takvimi.ts';
import { MIKTAR_TAM_SAYI, PARTI_TOPLAMI_TUTMUYOR } from './kurallar.ts';
import {
  ayirmaNotu, TAKVIM_ADEDI_GEREKLI, TAKVIM_SABIT, takvimMetni, takvimSevkAltReddi, talepNotu,
  acikSevkNotu, ADET_COK_BUYUK, adetDegisimi, FATURA_ALTI, faturaAltReddi, genelToplamKurus, PARTI_ADEDI_GEREKLI, PARTI_SABIT, partiMetni, sevkAltReddi, type KayitliAdetKalemi,
} from './siparis-adedi-kurallar.ts';

const kalem = (ek: Partial<KayitliAdetKalemi> = {}): KayitliAdetKalemi => ({
  id: 5, sira: 1, malzemeNo: 31, miktar: '20.000', birim: 'adet', karsilama: 'uret', partiler: [], teslimTakvimi: [], proje: null, ...ek,
});
const degisen = (r: ReturnType<typeof adetDegisimi>) => { assert.ok('degisenler' in r, JSON.stringify(r)); return r; };

describe('SIP-79 (4895) sipariş adedi kuralları (saf)', () => {
  test('partisiz kalem tek seri partidir; aynı sayının başka yazılışı değişiklik değildir', () => {
    assert.deepEqual(degisen(adetDegisimi([kalem()], [{ miktar: '20' }])).degisenler, []);
    assert.deepEqual(degisen(adetDegisimi([kalem({ proje: { id: 9 } })], [{ miktar: '30', partiler: [] }])).degisenler, [{
      i: 0, satirId: 5, sira: 1, malzemeNo: 31, birim: 'adet', karsilama: 'uret', projeId: 9, eski: 20, yeni: 30, partiler: [{ partiId: null, emirTuru: 'seri', eski: 20, yeni: 30, rotaId: null }], takvim: [],
    }]);
  });

  test('partili kalemde yalnız adet değişir; tür, rota ve sayı sabittir, toplam kaleme eşittir; tek parti kalemi izler', () => {
    const p = [{ id: 1, emirTuru: 'fai' as const, adet: '10.000', rotaId: null }, { id: 2, emirTuru: 'seri' as const, adet: '90.000', rotaId: 4 }];
    const k = kalem({ miktar: '100.000', partiler: p });
    const yeni = [{ emirTuru: 'fai' as const, adet: '10' }, { emirTuru: 'seri' as const, adet: '100', rotaId: 4 }];
    const r = degisen(adetDegisimi([k], [{ miktar: '110', partiler: yeni }]));
    assert.deepEqual(r.degisenler[0]?.partiler, [{ partiId: 1, emirTuru: 'fai', eski: 10, yeni: 10, rotaId: null }, { partiId: 2, emirTuru: 'seri', eski: 90, yeni: 100, rotaId: 4 }]);
    assert.deepEqual(r.partiler, [[{ ...p[0]!, adet: '10' }, { ...p[1]!, adet: '100' }]]);
    assert.deepEqual(adetDegisimi([k], [{ miktar: '110' }]), { mesaj: PARTI_ADEDI_GEREKLI, alan: 'satirlar.0.partiler' });
    assert.deepEqual(adetDegisimi([k], [{ miktar: '120', partiler: yeni }]), { mesaj: PARTI_TOPLAMI_TUTMUYOR, alan: 'satirlar.0.partiler' });
    for (const partiler of [[], yeni.slice(0, 1), [yeni[0]!, { ...yeni[1]!, rotaId: null }], [yeni[0]!, { ...yeni[1]!, emirTuru: 'numune' as const }]]) {
      assert.deepEqual(adetDegisimi([k], [{ miktar: '110', partiler }]), { mesaj: PARTI_SABIT, alan: 'satirlar.0.partiler' }, JSON.stringify(partiler));
    }
    // Toplam aynı kalsa da partiler arasında kayan adet değişikliktir.
    assert.equal(degisen(adetDegisimi([k], [{ miktar: '100', partiler: [{ emirTuru: 'fai', adet: '20' }, { emirTuru: 'seri', adet: '80', rotaId: 4 }] }])).degisenler.length, 1);
    const tekParti = kalem({ partiler: [{ id: 3, emirTuru: 'fai', adet: '20.000', rotaId: null }] });
    for (const partiler of [undefined, [{ emirTuru: 'fai' as const, adet: '20' }]]) {
      assert.deepEqual(degisen(adetDegisimi([tekParti], [{ miktar: '30', partiler }])).degisenler[0]?.partiler, [{ partiId: 3, emirTuru: 'fai', eski: 20, yeni: 30, rotaId: null }]);
    }
  });

  test('takvimli kalemde yalnız satır adedi değişir; satır, sıra ve termin sabittir, toplam kaleme eşittir; tek satır kalemi izler', () => {
    const t = [{ id: 7, sira: 1, adet: '5.000', termin: '2027-01-10' }, { id: 8, sira: 2, adet: '15.000', termin: '2027-01-20' }];
    const k = kalem({ teslimTakvimi: t });
    const yeni = [{ id: 7, adet: '5', termin: '2027-01-10' }, { id: 8, adet: '25', termin: '2027-01-20' }];
    const r = degisen(adetDegisimi([k], [{ miktar: '30', teslimTakvimi: yeni }]));
    assert.deepEqual(r.degisenler[0]?.takvim, [{ takvimId: 7, sira: 1, termin: '2027-01-10', eski: 5, yeni: 5 }, { takvimId: 8, sira: 2, termin: '2027-01-20', eski: 15, yeni: 25 }]);
    assert.deepEqual(r.takvimler, [[{ ...t[0]!, adet: '5' }, { ...t[1]!, adet: '25' }]]);
    assert.deepEqual(adetDegisimi([k], [{ miktar: '30' }]), { mesaj: TAKVIM_ADEDI_GEREKLI, alan: 'satirlar.0.teslimTakvimi' });
    assert.deepEqual(degisen(adetDegisimi([k], [{ miktar: '20' }])).degisenler, [], 'takvim gönderilmezse dokunulmaz');
    assert.deepEqual(adetDegisimi([k], [{ miktar: '31', teslimTakvimi: yeni }]), { mesaj: TAKVIM_TOPLAMI_TUTMUYOR, alan: 'satirlar.0.teslimTakvimi' });
    assert.deepEqual(adetDegisimi([k], [{ miktar: '30', teslimTakvimi: [{ ...yeni[0]!, adet: '4.5' }, { ...yeni[1]!, adet: '25.5' }] }]), { mesaj: MIKTAR_TAM_SAYI, alan: 'satirlar.0.teslimTakvimi.0.adet' });
    for (const teslimTakvimi of [[], yeni.slice(0, 1), [yeni[1]!, yeni[0]!], [yeni[0]!, { ...yeni[1]!, termin: '2027-01-21' }], [yeni[0]!, { adet: '25', termin: '2027-01-20' }]]) {
      assert.deepEqual(adetDegisimi([k], [{ miktar: '30', teslimTakvimi }]), { mesaj: TAKVIM_SABIT, alan: 'satirlar.0.teslimTakvimi' }, JSON.stringify(teslimTakvimi));
    }
    const kayan = degisen(adetDegisimi([k], [{ miktar: '20', teslimTakvimi: [{ ...yeni[0]!, adet: '10' }, { ...yeni[1]!, adet: '10' }] }])).degisenler;
    assert.equal(kayan.length, 1, 'toplam aynı kalsa da satırlar arasında kayan adet değişikliktir');
    const tek = kalem({ teslimTakvimi: [{ ...t[0]!, adet: '20.000' }] });
    assert.deepEqual(degisen(adetDegisimi([tek], [{ miktar: '30' }])).takvimler, [[{ ...t[0]!, adet: '30' }]]);
    assert.equal(takvimSevkAltReddi({ i: 1, takvim: kayan[0]!.takvim, birim: 'adet' }, new Map([[8, 10]])), null);
    assert.deepEqual(takvimSevkAltReddi({ i: 1, takvim: kayan[0]!.takvim, birim: 'adet' }, new Map([[8, 12]])), {
      mesaj: '2. teslim en az 12 olabilir: 12 adet sevk edildi.', alan: 'satirlar.1.teslimTakvimi.1.adet',
    });
    assert.equal(takvimMetni(t), '1. teslim 5, 2. teslim 15');
  });

  test('stoktan ve satın alınan kalem emir sınırına ve tam sayı dışında kurala bağlı değildir; pencere ayırmayı ve talebi yazar', () => {
    assert.equal('degisenler' in adetDegisimi([kalem({ karsilama: 'stok', birim: 'g' })], [{ miktar: '1000001' }]), true);
    assert.equal(ayirmaNotu(12, 20, 5, { acik: 15, depoIptal: false }, 'adet'), 'Depodaki ayırma 15 yerine 7 adet olur.');
    assert.equal(ayirmaNotu(12, 20, 0, { acik: 8, depoIptal: false }, null), null, 'kısmi ayırma yetiyor');
    assert.equal(ayirmaNotu(12, 20, 0, { acik: null, depoIptal: false }, null), null);
    assert.equal(ayirmaNotu(30, 20, 5, { acik: 15, depoIptal: false }, 'adet'), 'Depodan 25 adet istenir; stok yetmezse eldeki kadar ayrılır.');
    assert.match(ayirmaNotu(30, 20, 0, { acik: null, depoIptal: true }, 'adet') ?? '', /yeni istek açılmaz/);
    assert.equal(ayirmaNotu(20, 20, 0, { acik: 20, depoIptal: false }, 'adet'), null, 'yalnız teslimler arasında kayan adet');
    assert.equal(talepNotu([], true), null);
    assert.equal(talepNotu(['ORN-1', 'ORN-2'], false), 'Satın alma talebi ORN-1, ORN-2 eski adette kaldı; farkı satın almadan isteyin.');
    assert.equal(talepNotu(['ORN-1'], true), 'Satın alma talebi ORN-1 eski adette kaldı; fazlasını satın alma düşürmeli.');
  });

  test('ret alanı kalemin miktarıdır: kesirli adet, bir milyonu aşan; ikinci kalemin sırası korunur', () => {
    assert.deepEqual(adetDegisimi([kalem()], [{ miktar: '20.5' }]), { mesaj: MIKTAR_TAM_SAYI, alan: 'satirlar.0.miktar' });
    assert.equal('degisenler' in adetDegisimi([kalem({ birim: 'kg' })], [{ miktar: '20.5' }]), true);
    assert.deepEqual(adetDegisimi([kalem(), kalem({ id: 6 })], [{ miktar: '20' }, { miktar: '1000001' }]), { mesaj: ADET_COK_BUYUK, alan: 'satirlar.1.miktar' });
    assert.equal('degisenler' in adetDegisimi([kalem()], [{ miktar: '1000000' }]), true);
  });

  test('alt sınır depodan çıkan adettir; eşiti geçer; satış birimli kalemde sınır o birimde, yukarı yuvarlanır', () => {
    assert.equal(sevkAltReddi({ i: 0, yeni: 15, birim: 'adet' }, 15, null), null);
    assert.deepEqual(sevkAltReddi({ i: 2, yeni: 12, birim: 'adet' }, 15, null), { mesaj: 'En az 15 olabilir: 15 adet sevk edildi.', alan: 'satirlar.2.miktar' });
    assert.equal(sevkAltReddi({ i: 0, yeni: 12, birim: 'adet' }, 15, { ad: 'paket', katsayi: '12.000000' })?.mesaj, 'En az 1,25 paket olabilir: 15 adet sevk edildi.');
    assert.equal(sevkAltReddi({ i: 0, yeni: 12, birim: 'adet' }, 36, { ad: 'paket', katsayi: '12.000000' })?.mesaj, 'En az 3 paket olabilir: 36 adet sevk edildi.');
  });

  test('fatura sınırı KDV dahil toplamla, yalnız azalışta; iade fazlası ve kuruş farkı durdurmaz', () => {
    const satirlar = (miktar: string) => [{ miktar, birimFiyat: '12.3456' }, { miktar: '1', birimFiyat: null }];
    assert.equal(genelToplamKurus('20.00', satirlar('15')), 22222n, '185,18 + 37,04');
    assert.equal(genelToplamKurus('0', [{ miktar: '1', birimFiyat: '0.005' }]), 1n, 'yarım yukarı');
    const d = (eski: number, yeni: number) => degisen(adetDegisimi([kalem({ miktar: String(eski) })], [{ miktar: String(yeni) }])).degisenler;
    assert.deepEqual(faturaAltReddi(d(20, 12), genelToplamKurus('20.00', satirlar('12')), '222.22'), { mesaj: FATURA_ALTI, alan: 'satirlar.0.miktar' });
    assert.equal(faturaAltReddi(d(20, 15), genelToplamKurus('20.00', satirlar('15')), '222.22'), null);
    assert.equal(faturaAltReddi(d(20, 15), 22222n, '222.32'), null, '10 kuruş pay');
    assert.notEqual(faturaAltReddi(d(20, 15), 22222n, '222.33'), null);
    assert.equal(faturaAltReddi(d(20, 30), 100n, '222.22'), null, 'artış');
    assert.equal(faturaAltReddi(d(20, 12), 100n, '-5.00'), null);
  });

  test('açık sevk notu yalnız çıkmamış yük yeni adedi aşınca', () => {
    assert.equal(acikSevkNotu(12, 20, 0, [{ isId: 7 }, { isId: 9 }]), 'Sevke alınan 20 adet yeni adedi 8 aşıyor (#7, #9); sevkiyatta düzeltin.');
    assert.equal(acikSevkNotu(20, 20, 0, []), null);
    assert.equal(acikSevkNotu(12, 20, 20, []), null, 'hepsi çıkmışsa alt sınır konuşur');
    assert.equal(acikSevkNotu(12, 20, 5, [])?.includes('#'), false);
    assert.equal(partiMetni([{ emirTuru: 'fai', adet: '10.000' }, { emirTuru: 'seri', adet: 90 }]), '10 FAI, 90 Seri');
  });
});
