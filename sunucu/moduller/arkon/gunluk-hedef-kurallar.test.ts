import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { gunlukHedefler, kaynakAnahtari, kayitlariUret, kayittanSatirlar, NEDEN, type Adim, type GunlukHedefGirdisi } from './gunluk-hedef-kurallar.ts';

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
  oncekiIyi: new Map(), gunIyi: new Map(), kisiMakineleri: new Map(),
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

  test('bölünmüş işte parçanın adedi sınırdır', () => {
    const m = makine(gunlukHedefler(girdi({ planYerleri: [{ isEmriId: 11, kaynak: { tur: 'makine', id: 1 }, baslangic: s('08:00'), bitis: s('17:00'), adet: 40 }] })), 1);
    assert.equal(m.planlanan, 40);
  });

  test('kesin: iş başlayınca kalan vardiyadan, hazırlık dahil; plana göre bugün hesaplanır', () => {
    const m = makine(gunlukHedefler(girdi({
      adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00') })]]), gunIyi: new Map([[11, 2]]), an: s('10:00'),
    })), 1);
    // 09:00-17:00 net 450 dk - 30 hazırlık = 420 / 5 = 84; 09:00-10:00 = 60 - 30 = 30 dk -> 6 beklenir, 2 yapıldı.
    assert.equal(m.kesin, 84);
    assert.equal(m.yapilan, 2);
    assert.equal(m.planaGore, -4);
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
    const k = kayitlariUret(g, gunlukHedefler(g));
    assert.deepEqual(k.map((x) => [x.tur, x.kaynakTur, x.kaynakId, x.isEmriId, x.hedef]), [['planlanan', 'makine', 1, 11, 96], ['kesin', 'makine', 1, 11, 84]]);
  });

  test('takvim yokken kesin yazılmaz; takvim gelince gerçek kesin yazılır (kayıt yalnız eklenir, ilk satır donar)', () => {
    const yer = [{ isEmriId: 11, kaynak: { tur: 'makine' as const, id: 2 }, baslangic: s('08:00'), bitis: s('17:00'), adet: null }];
    const adimlar = new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00'), kaynak: { tur: 'makine', id: 2 } })]]);
    const takvimsiz = girdi({ planYerleri: yer, adimlar });
    assert.equal(makine(gunlukHedefler(takvimsiz), 2).isler[0]?.neden, NEDEN.takvimYok);
    assert.deepEqual(kayitlariUret(takvimsiz, gunlukHedefler(takvimsiz)).filter((x) => x.tur === 'kesin'), []);
    const takvimli = girdi({ planYerleri: yer, adimlar, takvimler: new Map([[kaynakAnahtari({ tur: 'makine', id: 2 }), VARDIYA]]) });
    const kesin = kayitlariUret(takvimli, gunlukHedefler(takvimli)).filter((x) => x.tur === 'kesin');
    assert.deepEqual(kesin.map((x) => [x.kaynakId, x.isEmriId, x.neden]), [[2, 11, null]]);
    assert.ok(kesin[0]!.hedef !== null && kesin[0]!.hedef > 0);
  });

  test('kişi satırındaki makine işi ayrıca yazılmaz', () => {
    const g = girdi({ kisiMakineleri: new Map([[7, [1]]]) });
    assert.equal(kayitlariUret(g, gunlukHedefler(g)).length, 1);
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

  test('geçmiş gün görüntüsü hiç alınmamışsa "Kayıt yok"; plana göre verilmez', () => {
    const g = girdi({ adimlar: new Map([[11, adim({ durum: 'calisiyor', baslama: s('09:00') })]]) });
    const r = kayittanSatirlar(g, gunlukHedefler(g), [], false);
    assert.equal(makine(r, 1).planlanan, null);
    assert.equal(makine(r, 1).kesin, null);
    assert.equal(makine(r, 1).planaGore, null);
    assert.equal(makine(r, 1).isler[0]?.neden, NEDEN.kayitYok);
  });
});
