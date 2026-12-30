import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ilkParcaOlcuDurumu, ilkParcaOlculeriBirlesik, kararliAdetler, onayEngeli, opunBalonlari, type IlkParcaOlcuGirdisi, type IlkParcaOlcumu } from './kurallar.ts';

const balon = (id: number, ek: Partial<{ no: number; kritik: boolean; alt: string | null; ust: string | null }> = {}) =>
  ({ id, no: id, nominal: 'Ø10', kritik: false, alt: '9.95', ust: '10.05', ...ek });
const olcum = (balonId: number, id: number, ek: Partial<IlkParcaOlcumu> = {}): IlkParcaOlcumu =>
  ({ balonId, id, deger: '10.00', nitel: null, numuneOpNo: 10, parcaSirasi: null, parti: null, kisiId: 7, zaman: '2026-12-01T08:00:00.000Z', kaynak: 'kalite', dustu: false, ...ek });
const KAPILI = { ne: 'ilk', kapi: true, balonlar: 'hepsi' as const };
const girdi = (ek: Partial<IlkParcaOlcuGirdisi> = {}): IlkParcaOlcuGirdisi => ({
  opNo: 10, operasyon: 101, kurallar: [KAPILI], resimler: [{ balonlar: [balon(1), balon(2)], gruplar: [] }], operasyonlar: [101], olcumler: [], numuneBalonlari: [], kararli: new Map(), ...ek,
});
const ozet = (g: IlkParcaOlcuGirdisi) => { const o = ilkParcaOlcuDurumu(g); return [o.durum, o.girilen, o.beklenen, o.sinirDisi]; };

describe('4901 ilk parça ölçü durumu', () => {
  test('tam, eksik ve sınır dışı: balonun son ölçümü geçer, uygunluk bugünkü sınırdan hesaplanır', () => {
    assert.deepEqual(ozet(girdi()), ['eksik', 0, 2, 0]);
    assert.deepEqual(ozet(girdi({ olcumler: [olcum(1, 1)] })), ['eksik', 1, 2, 0]);
    assert.deepEqual(ozet(girdi({ olcumler: [olcum(1, 1), olcum(2, 2)] })), ['tam', 2, 2, 0]);
    assert.deepEqual(ozet(girdi({ olcumler: [olcum(1, 1, { deger: '10.30' })] })), ['sinirDisi', 1, 2, 1], 'eksik sayısı da okunur');
    const ikisi = [olcum(2, 2), olcum(1, 3), olcum(1, 1, { deger: '10.30' })];
    assert.deepEqual(ozet(girdi({ olcumler: ikisi })), ['tam', 2, 2, 0], 'yeniden ölçülen balonda son değer, satır sırası önemsiz');
    const dar = [{ balonlar: [balon(1, { ust: '9.99' }), balon(2)], gruplar: [] }];
    assert.deepEqual(ozet(girdi({ resimler: dar, olcumler: ikisi })), ['sinirDisi', 2, 2, 1], 'sınır sonradan daraldı');
    assert.deepEqual(ozet(girdi({ olcumler: [...ikisi, olcum(99, 9)] })), ['tam', 2, 2, 0], 'kaldırılmış balonun ölçüsü sayılmaz');
    assert.deepEqual(ilkParcaOlcuDurumu(girdi({ olcumler: [olcum(1, 1, { kisiId: 3 }), olcum(2, 2, { kisiId: 5 })] })).olcenler, [3, 5]);
  });

  test('5682: sırası yazılı bozuk parçayı başka parçanın iyi ölçümü örtmez, aynı parçanın yeniden ölçümü örter', () => {
    const bozuk = olcum(1, 1, { deger: '10.30', parcaSirasi: 1 }), oteki = olcum(2, 2);
    assert.deepEqual(ozet(girdi({ olcumler: [bozuk, oteki, olcum(1, 3, { parcaSirasi: 2 })] })), ['sinirDisi', 2, 2, 1]);
    assert.deepEqual(ozet(girdi({ olcumler: [bozuk, oteki, olcum(1, 3, { parcaSirasi: 1 })] })), ['tam', 2, 2, 0]);
  });

  test('nitel ölçü: geçer tam, geçmez sınır dışı', () => {
    const resimler = [{ balonlar: [balon(1, { alt: null, ust: null })], gruplar: [] }];
    const nitel = (n: 'gecer' | 'gecmez') => girdi({ resimler, olcumler: [olcum(1, 1, { deger: null, nitel: n })] });
    assert.equal(ozet(nitel('gecer'))[0], 'tam');
    assert.equal(ozet(nitel('gecmez'))[0], 'sinirDisi');
  });

  test('beklenen küme: kapılı kuralın balonları; kapısız, periyodik, boş kritik küme ve adımsız emir plansızdır', () => {
    const resimler = [{ balonlar: [balon(1), balon(2, { kritik: true }), balon(3)], gruplar: [] }];
    assert.equal(ozet(girdi({ resimler }))[2], 3);
    assert.equal(ozet(girdi({ resimler, kurallar: [{ ...KAPILI, balonlar: 'kritik' }] }))[2], 1);
    assert.equal(ozet(girdi({ resimler, kurallar: [{ ...KAPILI, balonlar: [1, 3] }] }))[2], 2);
    for (const kurallar of [[], [{ ...KAPILI, kapi: false }], [{ ...KAPILI, ne: 'her' }]]) assert.deepEqual(ozet(girdi({ kurallar })), ['plansiz', 0, 0, 0]);
    assert.equal(ozet(girdi({ kurallar: [{ ...KAPILI, balonlar: 'kritik' }] }))[0], 'plansiz');
    assert.equal(ozet(girdi({ opNo: null, operasyon: null }))[0], 'plansiz');
    const ikiResim = [{ balonlar: [balon(1)], gruplar: [] }, { balonlar: [balon(2)], gruplar: [] }];
    assert.equal(ozet(girdi({ resimler: ikiResim }))[2], 2, 'birden çok güncel resmin balonları birlikte beklenir');
  });

  test('5682: kararı verilmiş parçanın sıralı ölçüsü sayılmaz; bekleyenin, sırasızın ve partisi bilinmeyenin ölçüsü sayılır', () => {
    const sirali = (balonId: number, id: number, parcaSirasi: number, ek: Partial<IlkParcaOlcumu> = {}) => olcum(balonId, id, { numuneOpNo: null, parcaSirasi, ...ek });
    const kararli = new Map([[null, 5]]), bozuk = sirali(1, 3, 5, { deger: '10.30' }), iyi = [olcum(1, 4), olcum(2, 5)];
    assert.deepEqual(ozet(girdi({ kararli, olcumler: [bozuk, ...iyi] })), ['tam', 2, 2, 0], 'önceki parçanın bozuğu yapışmaz');
    assert.deepEqual(ozet(girdi({ kararli, olcumler: [sirali(1, 1, 5), sirali(2, 2, 5)] })), ['eksik', 0, 2, 0], 'önceki parçanın iyisi yeni parçayı ölçülmüş göstermez');
    assert.deepEqual(ozet(girdi({ kararli, olcumler: [sirali(1, 1, 6, { deger: '10.30' }), sirali(1, 2, 7), sirali(2, 3, 7)] })), ['sinirDisi', 2, 2, 1], 'bekleyenlerden biri bozuk');
    assert.deepEqual(ozet(girdi({ kararli, olcumler: [sirali(1, 1, 5, { parti: 2, deger: '10.30' }), ...iyi] }))[0], 'sinirDisi', 'partisi bilinmeyen elenmez');
  });

  test('5682: karar bekleyenden önce sayılan adet: bölünmüş adımda partinin makinesinden ya da kişisinden, belirsizde yalnız adım', () => {
    const s = (makineId: number | null, bekleyen: number, toplam: number, sonra: number, kisiId = 1) => ({ makineId, kisiId, bekleyen, toplam, sonra });
    const p = (no: number, sayilan: number, makineId: number | null, kisiId: number | null = null) => ({ no, sayilan, makineId, kisiId });
    const l = (...g: Parameters<typeof kararliAdetler>) => [...kararliAdetler(...g)];
    assert.deepEqual(l([], [p(1, 3, 10)]), [], 'bekleyen yok');
    assert.deepEqual(l([s(10, 1, 6, 1)], []), [[null, 5]]);
    assert.deepEqual(l([s(10, 1, 4, 1), s(20, 0, 3, 0)], [p(1, 4, 10), p(2, 3, 20)]), [[null, 6], [1, 3], [2, 3]], 'bekleyeni olmayan partinin bütün sayılanı kararlı');
    assert.deepEqual(l([s(null, 1, 4, 1, 1), s(null, 0, 3, 0, 2)], [p(1, 4, null, 1), p(2, 3, null, 2)]), [[null, 6], [1, 3], [2, 3]]);
    assert.deepEqual(l([s(30, 1, 4, 1)], [p(1, 4, 10), p(2, 3, 20)]), [[null, 3]], 'bekleyenin partisi bilinmiyor');
    assert.deepEqual(l([s(10, 1, 4, 1)], [p(1, 4, 10), p(2, 3, 10)]), [[null, 3]], 'iki parti aynı makinede');
    assert.deepEqual(l([s(10, 1, 4, 1), s(30, 0, 2, 2)], [p(1, 9, 10)])[1], [1, 1], 'yeri bilinmeyen sonraki sayım düşülür, terminalin fazlası alınmaz');
  });

  test('numune planın kümesini daraltmaz; yalnız plansız işte neyin ölçüleceğini söyler', () => {
    assert.deepEqual(ozet(girdi({ numuneBalonlari: [1], olcumler: [olcum(1, 1)] })), ['eksik', 1, 2, 0]);
    assert.deepEqual(ozet(girdi({ kurallar: [], numuneBalonlari: [1] })), ['eksik', 0, 1, 0]);
    assert.deepEqual(ozet(girdi({ kurallar: [], numuneBalonlari: [1], olcumler: [olcum(1, 1)] })), ['tam', 1, 1, 0]);
  });

  test('op ayrımı: başka opun numune ölçüsü sayılmaz; numunesiz ölçü yalnız balon tek opa düşüyorsa sayılır', () => {
    const iki = { operasyonlar: [101, 102] };
    const tam = (numuneOpNo: number | null) => [olcum(1, 1, { numuneOpNo }), olcum(2, 2, { numuneOpNo })];
    assert.equal(ozet(girdi({ ...iki, olcumler: tam(10) }))[0], 'tam');
    assert.equal(ozet(girdi({ ...iki, olcumler: tam(20) }))[0], 'eksik');
    assert.equal(ozet(girdi({ ...iki, olcumler: tam(null) }))[0], 'eksik', 'hangi opta ölçüldüğü bilinmiyor');
    assert.equal(ozet(girdi({ olcumler: tam(null) }))[0], 'tam', 'tek op');
    const gruplu = [{ balonlar: [balon(1), balon(2)], gruplar: [{ balonlar: [1], operasyonlar: [101] }, { balonlar: [2], operasyonlar: [102] }] }];
    assert.deepEqual(opunBalonlari(gruplu[0]!, 102).map((b) => b.id), [2]);
    assert.deepEqual(ozet(girdi({ ...iki, resimler: gruplu, olcumler: tam(null) })), ['tam', 1, 1, 0]);
  });

  test('adımsız kararda en ağır durum geçerlidir, sayılar toplanır', () => {
    const o = (durum: 'tam' | 'eksik' | 'sinirDisi' | 'plansiz', olcen: number) => ({ durum, beklenen: 2, girilen: 1, sinirDisi: 0, olcenler: [olcen], sonOlcumId: olcen });
    assert.deepEqual(ilkParcaOlculeriBirlesik([o('tam', 1), o('eksik', 2), o('plansiz', 1)]), { durum: 'eksik', beklenen: 6, girilen: 3, sinirDisi: 0, olcenler: [1, 2], sonOlcumId: 2 });
    assert.equal(ilkParcaOlculeriBirlesik([o('eksik', 1), o('sinirDisi', 1)]).durum, 'sinirDisi');
    assert.equal(ilkParcaOlculeriBirlesik([]).durum, 'plansiz');
  });

  test('onay engeli: ayarın üç değeri; Durdurur plansız işte gerekçeyle geçirir, yoksa iş sonsuza dek beklerdi', () => {
    const o = (durum: 'tam' | 'eksik' | 'sinirDisi' | 'plansiz') => ({ durum, beklenen: 3, girilen: 2, sinirDisi: durum === 'sinirDisi' ? 1 : 0, olcenler: [], sonOlcumId: null });
    const tur = (d: Parameters<typeof o>[0], kip: 'durdur' | 'sor' | 'gec', gerekce: string | null) => onayEngeli(o(d), kip, gerekce)?.tur ?? null;
    for (const kip of ['durdur', 'sor', 'gec'] as const) assert.equal(tur('tam', kip, null), null);
    for (const d of ['eksik', 'sinirDisi', 'plansiz'] as const) {
      assert.equal(tur(d, 'sor', null), 'gerekce');
      assert.equal(tur(d, 'sor', 'neden'), null);
      assert.equal(tur(d, 'gec', null), null);
    }
    for (const d of ['eksik', 'sinirDisi'] as const) assert.equal(tur(d, 'durdur', 'neden'), 'durdur');
    assert.deepEqual([tur('plansiz', 'durdur', null), tur('plansiz', 'durdur', 'neden')], ['gerekce', null]);
    assert.equal(onayEngeli(o('sinirDisi'), 'sor', null)?.ileti, '2/3 ölçü girildi, 1 ölçü sınır dışı: onay için gerekçe yazın.');
  });

  test('düşürülen son ölçüm balonu ölçülmemiş yapar: numunesiz eski değer de yerine geçmez, sonraki ölçüm geçer', () => {
    const onceki = [olcum(1, 1, { numuneOpNo: null }), olcum(2, 2), olcum(1, 3, { deger: '11', dustu: true })];
    assert.deepEqual([ilkParcaOlcuDurumu(girdi({ olcumler: onceki })).durum, ilkParcaOlcuDurumu(girdi({ olcumler: onceki })).girilen], ['eksik', 1]);
    assert.equal(ilkParcaOlcuDurumu(girdi({ olcumler: [...onceki, olcum(1, 4)] })).durum, 'tam');
  });
});
