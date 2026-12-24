import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { gunlukHedefler, kaynakAnahtari, kayitlariUret, kayittanSatirlar, NEDEN, parcaKalanlari, type Adim, type GunlukHedefGirdisi } from './gunluk-hedef-kurallar.ts';

const TARIH = '2026-12-21';
const GUN = tesisGunBasi(TARIH);
const s = (ss: string): number => { const [h, m] = ss.split(':').map(Number) as [number, number]; return GUN + (h * 60 + m) * 60000; };
// 08:00-12:00 ve 12:30-17:00: 510 dk net (mola düşülmüş, takvim böyle verir).
const VARDIYA = [{ baslangic: s('08:00'), bitis: s('12:00') }, { baslangic: s('12:30'), bitis: s('17:00') }];
const adim = (o: Partial<Adim> = {}): Adim => ({
  emirNo: 'ORN-UE-1', parcaNo: 'ORN-P-1', parcaAd: 'ORN Parça', opNo: 10, opAd: 'Freze', durum: 'bekliyor', baslama: null,
  ayarDk: 30, birimDk: 5, cevrimdeParca: 1, adet: 500, kaynak: { tur: 'makine', id: 1 }, ...o,
});
const girdi = (o: Partial<GunlukHedefGirdisi> = {}): GunlukHedefGirdisi => ({
  tarih: TARIH, gunBasi: GUN, gunSonu: GUN + 86_400_000, an: s('10:00'),
  makineler: new Map([[1, { kod: 'ORN-M1', ad: 'ORN Makine 1', istasyon: 'ORN İst', isMerkeziId: 1 }], [2, { kod: 'ORN-M2', ad: 'ORN Makine 2', istasyon: null, isMerkeziId: null }]]),
  kisiler: new Map([[7, { kod: 'ORN-7', ad: 'ORN Kişi', istasyon: null, isMerkeziId: 1 }]]),
  takvimler: new Map([[kaynakAnahtari({ tur: 'makine', id: 1 }), VARDIYA], [kaynakAnahtari({ tur: 'makine', id: 2 }), null], [kaynakAnahtari({ tur: 'kisi', id: 7 }), VARDIYA]]),
  planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00'), bitis: s('20:00'), adet: null }],
  adimlar: new Map([[11, adim()]]),
  oncekiIyi: new Map(), gunIyi: new Map(), makineIyi: new Map(), kisiMakineleri: new Map(),
  ...o,
});
const makine = (r: ReturnType<typeof gunlukHedefler>, id: number) => r.find((k) => k.tur === 'makine' && k.id === id)!;

describe('günlük hedef satırları (4640)', () => {
  test('planlanan: günün takvimiyle kesilen plan yeri, hazırlık düşülür', () => {
    const m = makine(gunlukHedefler(girdi()), 1);
    // 510 dk - 30 hazırlık = 480 dk / 5 = 96.
    assert.equal(m.planlanan, 96);
    assert.equal(m.kesin, null);
    assert.equal(m.vardiya, '08:00–17:00');
    assert.equal(m.vardiyaDk, 510);
    assert.equal(m.isler[0]?.planDisi, false);
  });

  test('birim süre parça başınadır: çevrimde 4 parça hedefi dört katına çıkarmaz', () => {
    const m = makine(gunlukHedefler(girdi({ adimlar: new Map([[11, adim({ cevrimdeParca: 4 })]]) })), 1);
    // 480 dk / (5 dk x 4 parça) = 24 çevrim x 4 = 96, tek parçalı çevrimle aynı.
    assert.equal(m.planlanan, 96);
  });

  test('başka güne düşen plan yeri bu günün satırına girmez', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: GUN + 86_400_000 + 3_600_000, bitis: GUN + 90_000_000, adet: null }] })), 1);
    assert.deepEqual(m.isler, []);
    assert.equal(m.neden, NEDEN.planYok);
  });

  test('önceki günden süren yerde bugün hazırlık yok, kalan emrin kalanıyla sınırlı', () => {
    const m = makine(gunlukHedefler(girdi({
      planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: GUN - 3_600_000, bitis: s('20:00'), adet: null }],
      oncekiIyi: new Map([[11, 450]]),
    })), 1);
    assert.equal(m.planlanan, 50);
  });

  test('4987: önceki günlerin iyi adedi bölünmüş işin parçalarından düşülür; toplamı aşmaz', () => {
    const p = (tur: 'makine' | 'kisi', id: number, adet: number | null, gun: number, isEmriId = 11) => ({ isEmriId, kaynak: { tur, id }, baslangic: GUN + gun * 86_400_000, bitis: GUN + (gun + 1) * 86_400_000, adet });
    const kalan = (yerler: ReturnType<typeof p>[], onceki: number, makineler: [number, number][] = []) =>
      parcaKalanlari(yerler, new Map([[11, onceki]]), new Map([[11, new Map(makineler)]])).map((y) => y.adet);
    // Makinesinin parçasından; aynı makinede önce başlayandan (dün biten parça bugünkünü azaltmaz).
    assert.deepEqual(kalan([p('makine', 1, 40, -1), p('makine', 2, 40, 0)], 32, [[2, 32]]), [40, 8]);
    assert.deepEqual(kalan([p('makine', 1, 30, 0), p('makine', 1, 20, -1)], 25, [[1, 25]]), [0, 25]);
    // Parçasını aşan, parçası olmayan makinede yapılan ve makinesi bilinmeyen adet ötekilerden; kişi parçası önce.
    assert.deepEqual(kalan([p('makine', 1, 10, -1), p('makine', 2, 40, 0)], 15, [[1, 15]]), [0, 35]);
    assert.deepEqual(kalan([p('makine', 1, 10, -1), p('makine', 2, 40, 0)], 12, [[9, 12]]), [0, 38]);
    assert.deepEqual(kalan([p('makine', 1, 10, -1), p('kisi', 7, 40, 0)], 12), [10, 28]);
    // Hepsi yapıldıysa sıfır; düzeltmeyle eksiye düşen sayım parçayı büyütmez.
    assert.deepEqual(kalan([p('makine', 1, 10, -1), p('makine', 2, 10, 0)], 99, [[1, 99]]), [0, 0]);
    assert.deepEqual(kalan([p('makine', 1, 10, 0)], -3, [[1, -3]]), [10]);
    // Bölünmemiş işe ve başka işin parçasına dokunmaz.
    assert.deepEqual(kalan([p('makine', 1, null, 0), p('makine', 1, 10, 0, 12)], 5, [[1, 5]]), [null, 10]);
  });

  test('bölünmüş işte parçanın adedi sınırdır', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00'), bitis: s('17:00'), adet: 40 }] })), 1);
    assert.equal(m.planlanan, 40);
  });

  test('kesin: iş başlayınca kalan vardiyadan, hazırlık dahil; plana göre bugün hesaplanır', () => {
    const m = makine(gunlukHedefler(girdi({
      adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00') })]]), gunIyi: new Map([[11, 2]]), an: s('10:00'),
    })), 1);
    // 09:00-17:00 net 450 dk - 30 hazırlık = 420 / 5 = 84; Plana göre plandaki 08:00'den: 120 - 30 = 90 dk -> 18 beklenir, 2 yapıldı.
    assert.equal(m.kesin, 84);
    assert.equal(m.yapilan, 2);
    assert.equal(m.planaGore, -16);
    assert.deepEqual(m.isler.map((i) => [i.isEmriId, i.planaGore]), [[11, -16]]);
  });

  test('dünden süren işin kesin hedefi gün başından, hazırlıksız', () => {
    const m = makine(gunlukHedefler(girdi({
      adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: GUN - 3_600_000 })]]), oncekiIyi: new Map([[11, 10]]),
    })), 1);
    assert.equal(m.kesin, 102);
  });

  test('plan dışı çalışan iş kesin hedefle görünür, planlananı yoktur', () => {
    const m = makine(gunlukHedefler(girdi({
      planYerleri: [], adimlar: new Map([[12, adim({ durum: 'calisiyor', baslama: s('08:00') })]]),
    })), 1);
    assert.equal(m.isler[0]?.planDisi, true);
    assert.equal(m.planlanan, null);
    assert.equal(m.kesin, 96);
  });

  test('4953: gün içinde plandan kalkan ama o gün üretilen iş plan dışı değildir, hedefi gün başındakidir; üretilmemişse satırı yoktur; canlı planda yeri varsa o geçerlidir', () => {
    const kalkan = { gunBasiPlani: new Map([[12, [{ kaynak: { tur: 'makine' as const, id: 1 }, hedef: 40 }]]]), adimlar: new Map([[12, adim({ durum: 'tamam', baslama: s('08:00') })]]) };
    const m = makine(gunlukHedefler(girdi({ ...kalkan, planYerleri: [], gunIyi: new Map([[12, 25]]) })), 1);
    assert.deepEqual(m.isler.map((i) => [i.planDisi, i.planlanan, i.yapilan, i.planBaslangic]), [[false, 40, 25, null]]);
    const uretilmedi = makine(gunlukHedefler(girdi({ ...kalkan, planYerleri: [], adimlar: new Map([[12, adim()]]) })), 1);
    assert.deepEqual(uretilmedi.isler, []);
    const yerli = makine(gunlukHedefler(girdi({ ...kalkan, planYerleri: [{ isEmriId: 12, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00'), bitis: s('17:00'), adet: null }], gunIyi: new Map([[12, 25]]) })), 1);
    assert.deepEqual(yerli.isler.map((i) => i.planlanan), [96]);
  });

  test('hurda sayılmaz: yapılan yalnız iyi adettir (girdi iyi adettir)', () => {
    const m = makine(gunlukHedefler(girdi({ gunIyi: new Map([[11, 7]]) })), 1);
    assert.equal(m.yapilan, 7);
  });

  test('takvimi olmayan makine: hedef yok, neden yazılır', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 2 }, baslangic: s('08:00'), bitis: s('17:00'), adet: null }] })), 2);
    assert.equal(m.planlanan, null);
    assert.equal(m.vardiya, null);
    assert.equal(m.neden, NEDEN.takvimYok);
    assert.equal(m.isler[0]?.neden, NEDEN.takvimYok);
  });

  test('planda işi olmayan makine boş satır ve neden', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [] })), 1);
    assert.deepEqual([m.planlanan, m.kesin, m.yapilan, m.isler.length, m.neden], [null, null, 0, 0, NEDEN.planYok]);
  });

  test('çevrim süresi yoksa hedef yok, nedeniyle', () => {
    const m = makine(gunlukHedefler(girdi({ adimlar: new Map([[11, adim({ birimDk: null })]]) })), 1);
    assert.equal(m.planlanan, null);
    assert.equal(m.isler[0]?.neden, 'Çevrim süresi yok');
  });

  test('kişi satırı atandığı makinenin işini aynı sayıyla taşır', () => {
    const r = gunlukHedefler(girdi({ kisiMakineleri: new Map([[7, [1]]]) }));
    const k = r.find((x) => x.tur === 'kisi')!;
    assert.deepEqual(k.makineler, ['ORN-M1']);
    assert.equal(k.planlanan, makine(r, 1).planlanan);
  });

  test('iptal edilmiş iş sayılmaz; başka günün yeri bugüne girmez', () => {
    assert.equal(makine(gunlukHedefler(girdi({ adimlar: new Map([[11, adim({ durum: 'iptal' })]]) })), 1).isler.length, 0);
    const yarin = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00') + 86_400_000, bitis: s('17:00') + 86_400_000, adet: null }] })), 1);
    assert.equal(yarin.isler.length, 0);
  });

  test('doluluk: plandaki çalışma dakikası / vardiya dakikası', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00'), bitis: s('12:00'), adet: null }] })), 1);
    assert.equal(Math.round(m.doluluk ?? 0), 47);
  });
});

describe('günlük hedef kaydı (4640 D5)', () => {
  test('planlanan plan yerinin kaynağına, kesin başlayan işe tek satır', () => {
    const g = girdi({ adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00') })]]) });
    const k = kayitlariUret(g);
    assert.deepEqual(k.map((x) => [x.tur, x.kaynakTur, x.kaynakId, x.isEmriId, x.hedef]), [['planlanan', 'makine', 1, 11, 96], ['kesin', 'makine', 1, 11, 84]]);
  });

  test('takvim yokken kesin yazılmaz; takvim gelince gerçek kesin yazılır (kayıt yalnız eklenir, ilk satır donar)', () => {
    const yer = [{ isEmriId: 11, kaynak: { tur: 'makine' as const, id: 2 }, baslangic: s('08:00'), bitis: s('17:00'), adet: null }];
    const adimlar = new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00'), kaynak: { tur: 'makine', id: 2 } })]]);
    const takvimsiz = girdi({ planYerleri: yer, adimlar });
    assert.equal(makine(gunlukHedefler(takvimsiz), 2).isler[0]?.neden, NEDEN.takvimYok);
    assert.deepEqual(kayitlariUret(takvimsiz).filter((x) => x.tur === 'kesin'), []);
    const takvimli = girdi({ planYerleri: yer, adimlar, takvimler: new Map([[kaynakAnahtari({ tur: 'makine', id: 2 }), VARDIYA]]) });
    const kesin = kayitlariUret(takvimli).filter((x) => x.tur === 'kesin');
    assert.deepEqual(kesin.map((x) => [x.kaynakId, x.isEmriId, x.neden]), [[2, 11, null]]);
    assert.ok(kesin[0]!.hedef !== null && kesin[0]!.hedef > 0);
  });

  test('kişi satırındaki makine işi ayrıca yazılmaz', () => {
    const g = girdi({ kisiMakineleri: new Map([[7, [1]]]) });
    assert.equal(kayitlariUret(g).length, 1);
  });

  test('geçmiş gün: kayıttaki sayı canlı hesabın yerine geçer; iş başka kaynağa taşınsa da toplamda bir kez', () => {
    // Kayıtta iş makine 1'de 96; bugünkü planda makine 2'ye taşınmış (makine 2 vardiyasız: canlı sayı da yok).
    const g = girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 2 }, baslangic: s('08:00'), bitis: s('17:00'), adet: null }] });
    const kayit = [{ kaynakTur: 'makine' as const, kaynakId: 1, isEmriId: 11, tur: 'planlanan' as const, hedef: 96, neden: null }];
    const r = kayittanSatirlar(g, gunlukHedefler(g), kayit, true);
    assert.equal(makine(r, 1).planlanan, 96);
    assert.deepEqual(makine(r, 1).isler.map((i) => [i.isEmriId, i.planlanan]), [[11, 96]]);
    assert.equal(makine(r, 2).planlanan, null);
    assert.equal(makine(r, 2).isler[0]?.neden, NEDEN.gunBasindaYok);
    assert.equal(r.filter((x) => x.tur === 'makine').reduce((t, x) => t + (x.planlanan ?? 0), 0), 96);
  });

  test('4965: plana göre plandaki saate bakar: saati geçip başlamayan iş geridedir, saati gelmeyen iş sayılmaz', () => {
    const m1 = { tur: 'makine' as const, id: 1 };
    const planYerleri = [{ isEmriId: 11, kaynak: m1, baslangic: s('08:00'), bitis: s('09:20'), adet: 10 }, { isEmriId: 12, kaynak: m1, baslangic: s('09:20'), bitis: s('17:00'), adet: 125 }];
    const olc = (an: string, ie11: Partial<Adim> = {}, iyi = 0) => makine(gunlukHedefler(girdi({
      planYerleri, adimlar: new Map([[11, adim({ adet: 10, ...ie11 })], [12, adim({ adet: 125 })]]), gunIyi: new Map([[11, iyi]]), an: s(an),
    })), 1);
    // 09:00: 60 - 30 hazırlık = 30 dk -> 6 beklenir; ikinci işin saati gelmedi.
    assert.deepEqual(olc('09:00').isler.map((i) => i.planaGore), [-6, null]);
    // 10:50'de iş yeni başladı, 3 yapıldı: başlamasına göre önde, plana göre 7 geride; ikinci iş 90 - 30 = 60 dk -> 12 geride.
    const gec = olc('10:50', { durum: 'calisiyor', baslama: s('10:40') }, 3);
    assert.deepEqual(gec.isler.map((i) => i.planaGore), [-7, -12]);
    assert.equal(gec.planaGore, -19);
    // Biten iş hüküm taşımaz.
    assert.equal(olc('09:00', { durum: 'tamam', baslama: s('08:00') }, 10).isler[0]?.planaGore, null);
  });

  test('4965: plana göre yalnız bugünün, yerin ve parçanın kendi saatini ve adedini sayar', () => {
    const m1 = { tur: 'makine' as const, id: 1 };
    const yer = (baslangic: number, bitis: number, adet: number | null = null) => ({ isEmriId: 11, kaynak: m1, baslangic, bitis, adet });
    const olc = (planYerleri: GunlukHedefGirdisi['planYerleri'], an: number, o: Partial<GunlukHedefGirdisi> = {}, a: Partial<Adim> = {}) =>
      makine(gunlukHedefler(girdi({ planYerleri, an, adimlar: new Map([[11, adim(a)]]), ...o })), 1).planaGore;
    // Gece vardiyası dün 22:00'de başladı: 01:00'de bugünün 60 dakikası sayılır, hazırlık yeniden düşülmez.
    const gece = new Map([[kaynakAnahtari(m1), [{ baslangic: s('00:00') - 2 * 3_600_000, bitis: s('06:00') }]]]);
    assert.equal(olc([yer(s('00:00') - 2 * 3_600_000, s('06:00'))], s('01:00'), { takvimler: gece }), -12);
    // Yerin saati bitince beklenen büyümez: 60 - 30 hazırlık = 30 dk -> 6.
    assert.equal(olc([yer(s('08:00'), s('09:00'))], s('11:00')), -6);
    // Bölünmüş işte parçanın adedi, bölünmemişte emrin kalanı sınırdır; aynı makinedeki iki parça toplanır.
    assert.equal(olc([yer(s('08:00'), s('12:00'), 10)], s('12:00')), -10);
    assert.equal(olc([yer(s('08:00'), s('12:00'))], s('12:00'), { oncekiIyi: new Map([[11, 15]]) }, { adet: 20 }), -5);
    assert.equal(olc([yer(s('08:00'), s('09:00'), 5), yer(s('10:00'), s('11:00'), 5)], s('11:00')), -10);
    // Plandan önce başlayan iş: başlamasına göre 36, plana göre 12 beklenir; büyük açık gösterilir.
    assert.equal(olc([yer(s('10:00'), s('17:00'))], s('11:00'), { gunIyi: new Map([[11, 10]]) }, { durum: 'calisiyor', baslama: s('08:00'), ayarDk: 0 }), -26);
  });

  test('4965: plan yerinden başka makinede çalışan iş plandaki makineyi geride göstermez', () => {
    const r = gunlukHedefler(girdi({
      takvimler: new Map([[kaynakAnahtari({ tur: 'makine', id: 1 }), VARDIYA], [kaynakAnahtari({ tur: 'makine', id: 2 }), VARDIYA]]),
      adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00'), kaynak: { tur: 'makine', id: 2 } })]]),
    }));
    assert.deepEqual([makine(r, 1).planaGore, makine(r, 2).planaGore], [null, -6]);
  });

  test('4953: geçmiş günde planda olup hedefi hesaplanamayan ve plandan kalkan iş plan dışı değildir', () => {
    const g = girdi({ planYerleri: [], adimlar: new Map([[11, adim({ durum: 'tamam', baslama: s('08:00'), birimDk: null, kaynak: { tur: 'makine', id: 1 } })]]), gunIyi: new Map([[11, 5]]) });
    const kayit = [{ kaynakTur: 'makine' as const, kaynakId: 1, isEmriId: 11, tur: 'planlanan' as const, hedef: null, neden: 'Çevrim süresi yok' }];
    assert.deepEqual(makine(kayittanSatirlar(g, gunlukHedefler(g), kayit, true), 1).isler.map((i) => [i.planDisi, i.planlanan, i.yapilan]), [[false, null, 5]]);
  });

  test('geçmiş gün görüntüsü hiç alınmamışsa "Kayıt yok"; plana göre verilmez', () => {
    const g = girdi({ adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00') })]]) });
    const r = kayittanSatirlar(g, gunlukHedefler(g), [], false);
    assert.equal(makine(r, 1).planlanan, null);
    assert.equal(makine(r, 1).kesin, null);
    assert.equal(makine(r, 1).planaGore, null);
    assert.equal(makine(r, 1).isler[0]?.planaGore, null);
    assert.equal(makine(r, 1).isler[0]?.neden, NEDEN.kayitYok);
  });
});

// 80 adetlik iş, 60 yapılmış; hiçbir görünümde toplam 80 kesini ve 60 yapılanı aşmaz.
describe('birden çok yerde görünen iş toplamda bir kez sayılır (4712 D0)', () => {
  const M = (id: number) => ({ tur: 'makine' as const, id });
  const IKI_VARDIYA = new Map([[kaynakAnahtari(M(1)), VARDIYA], [kaynakAnahtari(M(2)), VARDIYA], [kaynakAnahtari({ tur: 'kisi', id: 7 }), VARDIYA]]);
  const kur = (o: Partial<GunlukHedefGirdisi>) => girdi({
    takvimler: IKI_VARDIYA, adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('08:00'), ayarDk: 0, adet: 80 })]]),
    gunIyi: new Map([[11, 60]]), an: s('16:00'), kisiMakineleri: new Map([[7, [1, 2]]]), ...o,
  });
  const toplam = (g: GunlukHedefGirdisi, tur: 'makine' | 'kisi') => {
    const l = gunlukHedefler(g).filter((k) => k.tur === tur);
    const t = (f: (k: (typeof l)[number]) => number | null) => l.reduce((a, k) => a + (f(k) ?? 0), 0);
    return [t((k) => k.planlanan), t((k) => k.kesin), t((k) => k.yapilan)];
  };
  const iki = [{ isEmriId: 11, kaynak: M(1), baslangic: s('08:00'), bitis: s('12:00'), adet: 40 }, { isEmriId: 11, kaynak: M(2), baslangic: s('08:00'), bitis: s('12:00'), adet: 40 }];

  test('iki makineye bölünmüş iş: yapılan sayımın makinesine, kesin kendi parçasıyla', () => {
    const g = kur({ planYerleri: iki, makineIyi: new Map([[11, new Map([[1, 35], [2, 25]])]]) });
    const r = gunlukHedefler(g);
    assert.deepEqual([1, 2].map((id) => [makine(r, id).yapilan, makine(r, id).kesin]), [[35, 40], [25, 40]]);
    assert.deepEqual(toplam(g, 'makine'), [80, 80, 60]);
    assert.deepEqual(toplam(g, 'kisi'), [80, 80, 60]);
    assert.deepEqual(kayitlariUret(g).filter((k) => k.tur === 'kesin').map((k) => [k.kaynakId, k.hedef]), [[1, 80]]);
  });

  test('parçaların toplamı emrin kalanını aşarsa kesin toplamı emrin kalanıdır', () => {
    const g = kur({ planYerleri: iki, oncekiIyi: new Map([[11, 30]]), gunIyi: new Map() });
    assert.equal(toplam(g, 'makine')[1], 50);
  });

  test('aynı makinede iki parça tek satırdır', () => {
    const g = kur({ planYerleri: [iki[0]!, { ...iki[1]!, kaynak: M(1), baslangic: s('13:00'), bitis: s('17:00') }], makineIyi: new Map([[11, new Map([[1, 60]])]]) });
    const m = makine(gunlukHedefler(g), 1);
    assert.deepEqual(m.isler.map((i) => [i.planlanan, i.kesin, i.yapilan]), [[80, 80, 60]]);
    assert.deepEqual([m.isler[0]?.planBaslangic, m.isler[0]?.planBitis], [new Date(s('08:00')).toISOString(), new Date(s('17:00')).toISOString()]);
  });

  test('plandakinden başka makinede çalışan iş: plan bir yerde, kesin ve yapılan çalıştığı yerde', () => {
    const g = kur({ planYerleri: [{ ...iki[0]!, kaynak: M(2), adet: null, bitis: s('17:00') }], makineIyi: new Map([[11, new Map([[1, 60]])]]) });
    const r = gunlukHedefler(g);
    assert.deepEqual([makine(r, 2).planlanan, makine(r, 2).kesin, makine(r, 2).yapilan], [80, null, 0]);
    assert.deepEqual([makine(r, 1).planlanan, makine(r, 1).kesin, makine(r, 1).yapilan], [null, 80, 60]);
  });

  test('makinesi bilinmeyen adet işin çalıştığı makineye yazılır; eksiye düşen pay bölünmez', () => {
    assert.equal(makine(gunlukHedefler(kur({ planYerleri: iki, makineIyi: new Map([[11, new Map([[2, 25]])]]) })), 1).yapilan, 35);
    const eksi = kur({ planYerleri: iki, makineIyi: new Map([[11, new Map([[1, 65], [2, -5]])]]) });
    assert.deepEqual([1, 2].map((id) => makine(gunlukHedefler(eksi), id).yapilan), [60, 0]);
  });

  test('geçmiş gün: iki makineye bölünmüş işin yapılanı kişi ve makine toplamında bir kez', () => {
    const g = kur({ planYerleri: iki, makineIyi: new Map([[11, new Map([[1, 35], [2, 25]])]]) });
    const r = kayittanSatirlar(g, gunlukHedefler(g), kayitlariUret(g), true);
    const yapilan = (tur: string) => r.filter((k) => k.tur === tur).map((k) => k.yapilan);
    assert.deepEqual([yapilan('makine'), yapilan('kisi')], [[35, 25], [60]]);
    assert.equal(r.filter((k) => k.tur === 'makine').reduce((t, k) => t + (k.kesin ?? 0), 0), 80);
  });
});
