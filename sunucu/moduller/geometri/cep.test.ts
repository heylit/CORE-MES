import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { GEOMETRI_CEP_TURLERI, GEOMETRI_TEMEL_OZELLIK_TURLERI } from '#paylasilan/sozlesme/geometri.ts';
import type { GeometriOzellikTuru } from '#paylasilan/sozlesme/geometri.ts';
import { islemeYonuSayisi } from './kurallar.ts';
import type { Ozellik } from './kurallar.ts';
import { geometriSureciKur } from './surec.ts';
import type { GeometriSureci } from './surec.ts';
import { parcaUreticiKur } from './test-parca.ts';
import type { ParcaUretici } from './test-parca.ts';

// Cep, kanal ve basamak tanıma (kart 4408): STEP üretilir, ayrı hesap süreci okur; tür, adet ve ölçü birlikte denetlenir. Ölçüler mm.
// T numaraları planın kabul maddeleridir.
describe('geometri: STEP\'ten cep ve kanal tanıma (4408; gerçek hesap süreci)', () => {
  let u: ParcaUretici;
  let surec: GeometriSureci;
  before(async () => { u = await parcaUreticiKur(); surec = geometriSureciKur(); });
  after(() => { surec.kapat(); });

  const oku = async (sekil: unknown): Promise<Ozellik[]> => {
    const y = await surec.hesapla('step', new TextEncoder().encode(u.step(sekil)));
    assert.ok(y.tamam && y.ozellikler !== null, 'model okundu');
    return y.ozellikler;
  };
  const yeniler = (o: readonly Ozellik[]): Ozellik[] => o.filter((x) => (GEOMETRI_CEP_TURLERI as readonly string[]).includes(x.tur));
  const adet = (o: readonly Ozellik[], tur: GeometriOzellikTuru): number => o.filter((x) => x.tur === tur).length;
  const ozetle = (o: readonly Ozellik[]) => yeniler(o).map((x) => [x.tur, x.derinlikMm, x.genislikMm, x.boyMm, x.yaricapMm, x.keskin]);
  const plaka = (): unknown => u.kutu([0, 0, 0], [100, 60, 20]);
  const cep = (r = 4): unknown => u.yuvarlakKutu([20, 10, 12], [40, 30, 20], r);

  test('T1 köşesi R4 kapalı cep: tek cep, derinlik 8, köşe R4, takım yönü ağızdan tabana; bugünkü dört iç radyüs aynen', async () => {
    const o = await oku(u.kes(plaka(), cep()));
    assert.deepEqual(ozetle(o), [['cep', 8, null, null, 4, false]]);
    assert.deepEqual([yeniler(o)[0]!.eksen, yeniler(o)[0]!.konum], [[0, 0, -1], [40, 25, 12]]);
    assert.deepEqual([adet(o, 'delik'), adet(o, 'radyus')], [0, 4]);
    assert.ok(o.findIndex((x) => x.tur === 'cep') === o.length - 1, 'cep satırı eski türlerden sonra');
  });

  test('T2, T3 taban radyüsü ve ağız pahı derinliği değiştirmez; taban radyüsü köşe radyüsü sayılmaz', async () => {
    const taban = (r: number) => u.radyus(u.kes(plaka(), cep()), r, (k) => k.z[0] === 12 && k.z[1] === 12);
    assert.deepEqual(ozetle(await oku(taban(1))), [['cep', 8, null, null, 4, false]]);
    assert.deepEqual(ozetle(await oku(taban(4))), [['cep', 8, null, null, 4, false]], 'taban radyüsü köşe radyüsüne eşit (küre köşe)');
    const pahli = await oku(u.pah(u.kes(plaka(), cep()), 1, (k) => k.z[0] === 20 && k.z[1] === 20 && k.x[0] > 0 && k.x[1] < 100 && k.y[0] > 0 && k.y[1] < 60));
    assert.deepEqual(ozetle(pahli), [['cep', 8, null, null, 4, false]]);
    assert.ok(adet(pahli, 'pah') > 0);
  });

  test('T4 tabanda geçiş ve kör delik, iki ada, duvarı kesen delik: yine tek kapalı cep, delikler ayrı', async () => {
    const adali = u.kes(cep(), u.kutu([25, 15, 0], [5, 5, 40]), u.kutu([25, 30, 0], [5, 5, 40]));
    const o = await oku(u.kes(plaka(), adali, u.silindir([40, 20, -1], 3, 40), u.silindir([50, 30, 8], 2, 10)));
    assert.deepEqual(ozetle(o), [['cep', 8, null, null, 4, false]]);
    assert.equal(adet(o, 'delik'), 2);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), cep(), u.silindir([20, 25, -1], 3, 40)))), [['cep', 8, null, null, 4, false]]);
  });

  test('T5, T6 faturalı delik, düz dipli kör delik, Ø40 yuvarlak boşluk, faturalı mil ve flanş: cep, kanal, basamak yok', async () => {
    const delikli = await oku(u.kes(plaka(), u.silindir([20, 20, -1], 3, 40), u.silindir([20, 20, 14], 6, 40), u.silindir([40, 20, 10], 3, 40), u.silindir([75, 30, 12], 20, 40)));
    assert.deepEqual([yeniler(delikli).length, adet(delikli, 'delik'), adet(delikli, 'kademe')], [0, 3, 1]);
    assert.deepEqual(ozetle(await oku(u.birles(u.silindir([0, 0, 0], 20, 30), u.silindir([0, 0, 30], 15, 30), u.silindir([0, 0, 60], 10, 30)))), []);
    assert.deepEqual(ozetle(await oku(u.kes(u.birles(u.silindir([0, 0, 0], 50, 12), u.silindir([0, 0, 12], 20, 25)), u.silindir([0, 0, -1], 8, 60)))), []);
  });

  test('T5 dibi radyüslü kör delik ve kademe de cep değildir; aynı parçadaki gerçek cep yine bulunur', async () => {
    const dip = (z: number) => (k: { x: readonly number[]; z: readonly number[] }) => Math.abs(k.z[0]! - z) < 1e-3 && Math.abs(k.z[1]! - z) < 1e-3;
    const mil = (): unknown => u.silindir([0, 0, 0], 30, 60);
    const kor = await oku(u.radyus(u.kes(mil(), u.silindir([0, 0, 30], 15, 40)), 2, dip(30)));
    assert.deepEqual([ozetle(kor), adet(kor, 'delik')], [[], 1]);
    const kademeli = u.kes(mil(), u.silindir([0, 0, -1], 8, 80), u.silindir([0, 0, 40], 15, 40));
    assert.deepEqual(ozetle(await oku(u.radyus(kademeli, 1, (k) => dip(40)(k) && Math.abs(k.x[1] - 15) < 0.01))), []);
    const ikisi = u.kes(u.kutu([0, 0, 0], [100, 60, 30]), u.yuvarlakKutu([5, 10, 22], [40, 30, 20], 4), u.silindir([75, 30, 10], 12, 40));
    assert.deepEqual(ozetle(await oku(u.radyus(ikisi, 2, dip(10)))), [['cep', 8, null, null, 4, false]]);
  });

  test('T7 çıkıntı cep değildir; boydan boya kaburganın iki yanı basamaktır', async () => {
    assert.deepEqual(ozetle(await oku(u.birles(plaka(), u.kutu([10, 10, 20], [10, 10, 10])))), []);
    assert.deepEqual(ozetle(await oku(u.birles(plaka(), u.kutu([50, 0, 20], [5, 60, 8])))).map((x) => x.slice(0, 2)), [['basamak', 8], ['basamak', 8]]);
  });

  test('T8 boydan boya, bir ucu kapalı (köşeli ve yuvarlak) kanal ve kama kanalı: kanal, genişlik 8; boy yuvarlak uçla', async () => {
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([30, -1, 15], [8, 80, 20])))), [['kanal', 5, 8, 60, null, false]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([30, -1, 15], [8, 41, 20])))), [['kanal', 5, 8, 40, null, true]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([30, -1, 15], [8, 41, 20]), u.silindir([34, 40, 15], 4, 20)))), [['kanal', 5, 8, 44, null, false]]);
    const kama = await oku(u.kes(u.silindir([0, 0, 0], 20, 100, [1, 0, 0]), u.uzunDelik([20, -4, 15], [30, 8, 20])));
    assert.deepEqual(ozetle(kama).map((x) => [x[0], x[2], x[3]]), [['kanal', 8, 30]]);
    assert.ok(adet(kama, 'radyus') > 0, 'K1: yarım silindir uçların iç radyüs satırları bugünkü gibi kalır');
  });

  test('T27 göbek deliğindeki kama kanalı "delik içinde"dir ve işleme yönü eklemez; mildeki kama ve oluk dibindeki kanal dışarıdandır', async () => {
    const yon = (o: readonly Ozellik[]): number => islemeYonuSayisi(o.map((x, i) => ({ ...x, sira: i + 1 })));
    const satir = (o: readonly Ozellik[]) => yeniler(o).map((x) => [x.tur, x.genislikMm, x.ic]);
    const gobek = (): unknown => u.kes(u.silindir([0, 0, 0], 40, 40), u.silindir([0, 0, -1], 12, 60));
    const kama = (): unknown => u.kutu([-4, 0, -1], [8, 15, 60]);
    const duz = await oku(gobek()), ic = await oku(u.kes(gobek(), kama()));
    assert.deepEqual(satir(ic), [['kanal', 8, true]]);
    assert.equal(yeniler(ic)[0]!.derinlikMm, 3.6863, 'derinlik kanal ağzından');
    assert.ok(yon(ic) <= yon(duz), 'kama kanalı yön eklemez');
    const pahli = await oku(u.kes(u.pah(gobek(), 1, (k) => k.x[0] === -12 && k.x[1] === 12), kama()));
    assert.deepEqual(satir(pahli), [['kanal', 8, true]], 'ağzı pahlı göbek');
    const agziPahli = await oku(u.pah(u.kes(gobek(), kama()), 0.5, (k) => Math.abs(k.x[0]) === 4 && k.x[0] === k.x[1] && k.y[1] < 12 && k.z[0] === 0 && k.z[1] === 40));
    assert.deepEqual(satir(agziPahli), [['kanal', 8, true]], 'kanal ağzı pahlı');
    assert.deepEqual(satir(await oku(u.kes(gobek(), kama(), u.kutu([-4, -15, -1], [8, 15, 60])))), [['kanal', 8, true], ['kanal', 8, true]], 'karşılıklı iki kama');
    const kapali = await oku(u.kes(gobek(), u.kutu([-4, 0, 10], [8, 15, 20])));
    assert.deepEqual([satir(kapali), yon(kapali)], [[['cep', null, true]], yon(duz)], 'boydan boya olmayan iç kama yuvası');
    const korlu = await oku(u.kes(gobek(), kama(), u.silindir([25, 0, 30], 3, 20), u.silindir([-25, 0, -10], 3, 20)));
    assert.equal(yon(korlu), 2, 'ön ve arka yüzde kör delik');
    assert.equal(yon(await oku(u.kes(gobek(), kama(), u.silindir([25, 0, 30], 3, 20), u.silindir([25, 0, -10], 3, 20)))), 2, 'aynı eksende iki yandan (4914)');
    const mil = await oku(u.kes(u.silindir([0, 0, 0], 20, 100, [1, 0, 0]), u.uzunDelik([20, -4, 15], [30, 8, 20])));
    assert.deepEqual([satir(mil), yon(mil)], [[['kanal', 8, false]], 1]);
    const oluklu = u.kes(plaka(), u.silindir([50, -1, 20], 10, 80, [0, 1, 0]), u.kutu([46, -1, 5], [8, 80, 10]));
    assert.deepEqual(satir(await oku(oluklu)), [['kanal', 8, false]], 'yarım yuvarlak oluğun dibindeki kanala dışarıdan girilir');
    const delikli = u.kes(plaka(), u.kutu([30, -1, 8], [8, 80, 20]), u.silindir([-1, 30, 14], 3, 120, [1, 0, 0]));
    assert.deepEqual(satir(await oku(delikli)), [['kanal', 8, false]], 'duvarını çapraz delik kesen kanal');
  });

  test('T28 mildeki anahtar ağzı: derinlik mil yüzeyinden ölçülür', async () => {
    const o = await oku(u.kes(u.silindir([0, 0, 0], 20, 60), u.kutu([16, -30, 20], [20, 60, 10]), u.kutu([-36, -30, 20], [20, 60, 15])));
    assert.deepEqual(yeniler(o).map((x) => [x.tur, x.derinlikMm, x.genislikMm, x.ic]).sort(), [['acik-cep', 4, null, false], ['kanal', 4, 10, false]]);
  });

  test('T9 kısa ve geniş boşluk açık ceptir; boy genişliğin tam iki katıysa kanaldır (sınır dahil)', async () => {
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([20, -1, 15], [60, 80, 20])))), [['acik-cep', 5, null, null, null, false]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([20, -1, 15], [30, 80, 20])))), [['kanal', 5, 30, 60, null, false]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([20, -1, 15], [30.5, 80, 20])))).map((x) => x[0]), ['acik-cep']);
  });

  test('T10 tek duvarlı ve köşe basamağı birer basamak; merdiven iki basamak; üç yanı duvarlı boşluk açık cep', async () => {
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([80, -1, 15], [60, 80, 20])))), [['basamak', 5, null, null, null, null]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([80, 40, 15], [60, 80, 20])))), [['basamak', 5, null, null, null, null]]);
    const merdiven = await oku(u.kes(plaka(), u.kutu([80, -1, 15], [60, 80, 20]), u.kutu([90, -1, 8], [60, 80, 20])));
    assert.deepEqual(ozetle(merdiven).map((x) => x.slice(0, 2)).sort(), [['basamak', 5], ['basamak', 7]]);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([80, 20, 12], [40, 20, 20])))), [['acik-cep', 8, null, null, null, true]]);
  });

  test('T11 cep içinde cep kendi ağzından ölçülür; iki ayrı cep iki satır; döndürülmüş parçada sonuç aynı', async () => {
    const ic = await oku(u.kes(plaka(), u.yuvarlakKutu([20, 10, 14], [50, 40, 20], 4), u.yuvarlakKutu([30, 20, 4], [20, 20, 20], 3)));
    assert.deepEqual(ozetle(ic).sort((a, b) => Number(a[1]) - Number(b[1])), [['cep', 6, null, null, 4, false], ['cep', 10, null, null, 3, false]]);
    const iki = u.kes(plaka(), u.yuvarlakKutu([10, 10, 12], [30, 20, 20], 4), u.yuvarlakKutu([60, 10, 12], [30, 20, 20], 4));
    assert.equal(ozetle(await oku(iki)).length, 2);
    assert.deepEqual(ozetle(await oku(u.dondur(u.kes(plaka(), cep()), 30, [1, 2, 3]))), [['cep', 8, null, null, 4, false]]);
  });

  test('T12 çevresel kanal: dıştaki ve delik içindeki birer kanal (kademe satırı durur); uzun boyun, geniş kanal ve uç faturası değil', async () => {
    const mil = (z: number, boy: number, r: number): unknown =>
      u.kes(u.silindir([0, 0, 0], 20, 60), u.kes(u.silindir([0, 0, z], 30, boy), u.silindir([0, 0, 0], r, 60)));
    const dis = yeniler(await oku(mil(20, 3, 18)));
    assert.deepEqual(dis.map((x) => [x.tur, x.capMm, x.genislikMm, x.derinlikMm, x.ic]), [['cevresel-kanal', 36, 3, 2, false]]);
    const icte = await oku(u.kes(u.silindir([0, 0, 0], 20, 60), u.silindir([0, 0, -1], 8, 80), u.silindir([0, 0, 20], 10, 3)));
    assert.deepEqual(yeniler(icte).map((x) => [x.tur, x.capMm, x.genislikMm, x.derinlikMm, x.ic]), [['cevresel-kanal', 20, 3, 2, true]]);
    assert.equal(adet(icte, 'kademe'), 1);
    assert.equal(yeniler(await oku(mil(20, 10, 18))).length, 1, 'genişlik derinliğin tam 5 katı ve 10 mm');
    assert.deepEqual(ozetle(await oku(mil(20, 10.5, 15))), [], '10 mm üstü boyundur');
    assert.deepEqual(ozetle(await oku(mil(20, 6, 19))), [], 'derinliğin 5 katından geniş');
    assert.deepEqual(ozetle(await oku(mil(57, 30, 15))), [], 'uç faturası');
    const radyuslu = await oku(u.radyus(mil(20, 6, 17), 0.5, (k) => k.x[1] === 17));
    assert.deepEqual(yeniler(radyuslu).map((x) => [x.genislikMm, x.derinlikMm]), [[6, 3]], 'dip radyüsü genişliği daraltmaz');
  });

  test('T13 tanınmayanlar satır yazmaz: boydan boya cep, eğik duvarlı cep, T kanal; daralan boşluk kanal değil açık cep', async () => {
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.yuvarlakKutu([20, 10, -1], [40, 30, 40], 4)))), []);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.dondur(u.kama([30, 10, -40], [20, 20, 30], 26), 90, [1, 0, 0])))), []);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([30, -1, 14], [8, 80, 20]), u.kutu([26, -1, 8], [16, 80, 6])))), []);
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kama([30, -1, 12], [20, 80, 9], 10)))).map((x) => x[0]), ['acik-cep']);
  });

  test('T15 keskin köşe ölçülemeyen köşeden ayrıdır; iki cepte her cebin kendi radyüsü yazılır', async () => {
    assert.deepEqual(ozetle(await oku(u.kes(plaka(), u.kutu([20, 10, 12], [40, 30, 20])))), [['cep', 8, null, null, null, true]]);
    const iki = await oku(u.kes(plaka(), u.yuvarlakKutu([5, 10, 4], [40, 40, 30], 10), u.yuvarlakKutu([60, 10, 18], [30, 20, 20], 1)));
    assert.deepEqual(ozetle(iki).map((x) => [x[1], x[4]]).sort(), [[16, 10], [2, 1]]);
  });

  test('T14 cep satırları eski beş türün satırlarını değiştirmez: delikli ve cepli parçada tür, ölçü ve sıra aynı', async () => {
    const delikler = [u.silindir([85, 15, -1], 3, 40), u.silindir([85, 45, 10], 4, 40)];
    const temel = (o: readonly Ozellik[]) => o.filter((x) => (GEOMETRI_TEMEL_OZELLIK_TURLERI as readonly string[]).includes(x.tur)).map(({ yuzler: _y, ...x }) => x);
    const yalin = temel(await oku(u.kes(plaka(), ...delikler)));
    const cepli = temel(await oku(u.kes(plaka(), u.kutu([20, 10, 12], [40, 30, 20]), ...delikler)));
    assert.equal(yalin.length, 2);
    assert.deepEqual(cepli, yalin);
  });
});
