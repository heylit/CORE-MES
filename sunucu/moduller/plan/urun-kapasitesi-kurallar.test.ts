import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaynakTakvimi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import {
  acilmamisTeslimler, ayPencereleri, ayYeri, fireliAdet, hazirlikKaldi, hizOrani, istasyonAylari, kullanilabilirlikOku, takvimParcalari, urunKarsiligi, yukDakikasi, type KalemTalebi,
} from './urun-kapasitesi-kurallar.ts';

const kalem = (p: Partial<KalemTalebi>): KalemTalebi => ({ miktar: 100, termin: '2027-03-10', takvim: [], emirler: [], telafiler: [], sevkler: [], ...p });
const emir = (p: Partial<KalemTalebi['emirler'][number]> = {}) => ({ emirId: 1, durum: 'planli', adet: 60, saglam: null, takvimId: null, ...p });
const kalan = (p: Partial<KalemTalebi>): number => acilmamisTeslimler(kalem(p)).teslimler.reduce((t, x) => t + x.adet, 0);
const SA = 3_600_000;

describe('ürün kapasite planı kuralları (5548, saf)', () => {
  test('K4, K13, K16, K17: emri açılmamış adet', () => {
    assert.equal(kalan({}), 100);
    assert.equal(kalan({ emirler: [emir()] }), 40);
    assert.equal(kalan({ emirler: [emir()], telafiler: [{ kaynakEmirId: 1, durum: 'planli', adet: 5, saglam: null }] }), 40, 'telafi kalemin kalanını düşürmez');
    assert.equal(kalan({ emirler: [emir({ durum: 'bitti', saglam: 60 })] }), 40);
    assert.equal(kalan({ emirler: [emir({ adet: 130 })] }), 0, 'fazla emirde eksiye inmez');
    const taslak = acilmamisTeslimler(kalem({ emirler: [emir({ durum: 'taslak', adet: 100 })] }));
    assert.deepEqual([taslak.teslimler, taslak.taslak], [[{ termin: '2027-03-10', adet: 100 }], 100]);
    const bitti = emir({ durum: 'bitti', adet: 100, saglam: 95 });
    assert.equal(kalan({ emirler: [bitti] }), 5);
    assert.equal(kalan({ emirler: [bitti], telafiler: [{ kaynakEmirId: 1, durum: 'planli', adet: 5, saglam: null }] }), 0);
    assert.equal(kalan({ emirler: [bitti], telafiler: [{ kaynakEmirId: 1, durum: 'taslak', adet: 5, saglam: null }] }), 5);
    assert.equal(kalan({ emirler: [bitti], telafiler: [{ kaynakEmirId: 1, durum: 'bitti', adet: 5, saglam: 5 }] }), 0);
    assert.equal(kalan({ emirler: [emir({ durum: 'bitti', adet: 100, saglam: null })] }), 0, 'sağlamı yazılmamış kapanış adediyle düşülür');
  });

  test('K5: teslim takvimi aylara bölünür; bağlı emir kendi teslimini, bağsız emir ve sevk en erken teslimi karşılar; takvimin artanı kalemin terminindedir', () => {
    const takvim = [{ id: 1, adet: 30, termin: '2027-01-10' }, { id: 2, adet: 30, termin: '2027-02-10' }, { id: 3, adet: 40, termin: '2027-03-10' }];
    const t = (p: Partial<KalemTalebi>) => acilmamisTeslimler(kalem({ takvim, ...p })).teslimler.map((x) => [x.termin?.slice(5, 7), x.adet]);
    assert.deepEqual(t({}), [['01', 30], ['02', 30], ['03', 40]]);
    assert.deepEqual(t({ emirler: [emir({ adet: 30, takvimId: 2 })] }), [['01', 30], ['03', 40]]);
    assert.deepEqual(t({ emirler: [emir({ adet: 40 })] }), [['02', 20], ['03', 40]]);
    assert.deepEqual(t({ emirler: [emir({ adet: 50, takvimId: 3 })] }), [['01', 20], ['02', 30]], 'kendi teslimini aşan emir en erkene geçer');
    assert.deepEqual(t({ sevkler: [{ takvimId: null, adet: 10 }] }), [['01', 20], ['02', 30], ['03', 40]]);
    assert.deepEqual(t({ miktar: 120, termin: null }), [['01', 30], ['02', 30], ['03', 40], [undefined, 20]]);
  });

  test('talebin ayı: gecikmiş ilk aya, terminsiz ve son aydan sonraki hiçbir aya', () => {
    assert.deepEqual(ayYeri('2026-10-31', '2026-12', 12), { tur: 'ay', sira: 0, gecikmis: true });
    assert.deepEqual(ayYeri('2026-12-01', '2026-12', 12), { tur: 'ay', sira: 0, gecikmis: false });
    assert.deepEqual(ayYeri('2027-11-30', '2026-12', 12), { tur: 'ay', sira: 11, gecikmis: false });
    assert.deepEqual([ayYeri('2027-12-01', '2026-12', 12).tur, ayYeri(null, '2026-12', 12).tur], ['sonraki', 'terminsiz']);
  });

  test('K3, K19: yük kalan adetledir; hazırlık bir kez ve yalnız kurulum bekliyorsa; fire bölünerek eklenir; süre yoksa null', () => {
    const a = { ayarDk: 60, dkAdet: 2, cevrimdeParca: 1, hizOrani: 1 };
    assert.equal(yukDakikasi(a, 40, false), 80);
    assert.equal(yukDakikasi(a, 100, true), 260);
    assert.equal(yukDakikasi({ ...a, hizOrani: 0.5 }, 100, true), 460, 'hazırlık hız oranına bölünmez');
    assert.equal(yukDakikasi({ ...a, dkAdet: null }, 100, true), null);
    assert.equal(yukDakikasi(a, 0, true), 0);
    assert.equal(Math.round(fireliAdet(100, 5) * 1000) / 1000, 105.263);
    assert.equal(fireliAdet(100, 100), 100);
    assert.equal(hazirlikKaldi({ calisiyor: false, islenen: 0 }), true);
    assert.equal(hazirlikKaldi({ calisiyor: false, islenen: 60 }), false);
  });

  test('adımın kalanı ürüne çevrilir: alt parça adımı çarpanla, kolların parçasını yapan adım oranla', () => {
    assert.equal(urunKarsiligi({ kalan: 40, adimAdedi: 100, adet: 100, carpan: 1 }), 40);
    assert.equal(urunKarsiligi({ kalan: 100, adimAdedi: 200, adet: 100, carpan: 2 }), 50);
    assert.equal(urunKarsiligi({ kalan: 60, adimAdedi: 120, adet: 100, carpan: 1 }), 50);
    assert.equal(urunKarsiligi({ kalan: 0, adimAdedi: 100, adet: 100, carpan: 1 }), 0);
  });

  test('takvim gün sınırına bölünür; parçalar bitişik, son gün dahil', () => {
    const p = takvimParcalari('2026-12-29', '2028-12-31', 366);
    assert.deepEqual(p, [{ baslangic: '2026-12-29', bitis: '2027-12-29' }, { baslangic: '2027-12-30', bitis: '2028-12-29' }, { baslangic: '2028-12-30', bitis: '2028-12-31' }]);
    assert.deepEqual(takvimParcalari('2027-01-31', '2027-01-31', 366), [{ baslangic: '2027-01-31', bitis: '2027-01-31' }], 'ayın son günü tek günlük okuma');
  });

  test('K9, K11, K14: aralık ay sınırına (tesis saati) ve şimdiye kesilir; kapalı gün yalnız kendi ayını düşürür; tanımsız vardiya sıfır değildir', () => {
    const aylar = ayPencereleri('2027-01', 2);
    const sinir = tesisGunBasi('2027-02-01');
    // Gece vardiyası: 31 Ocak 23.30, 1 Şubat 00.30 arası; yarısı Ocak'a yarısı Şubat'a.
    const gece = { baslangic: new Date(sinir - SA / 2).toISOString(), bitis: new Date(sinir + SA / 2).toISOString() };
    const takvim = (araliklar: unknown[], gunler: { tarih: string; dakika: number }[], vardiyaTanimli = true) => ({ araliklar, gunler, vardiyaTanimli }) as unknown as KaynakTakvimi;
    const parca = { bas: tesisGunBasi('2027-01-01'), bit: tesisGunBasi('2027-03-01') };
    const iki = takvim([gece], [{ tarih: '2027-01-31', dakika: 60 }, { tarih: '2027-02-01', dakika: 0 }]);
    const r = istasyonAylari([[{ takvim: iki, parca }]], [1], aylar, parca.bas);
    assert.deepEqual([r.takvimDk, r.gun, r.takvimsiz], [[30, 30], [1, 0], 0]);
    assert.deepEqual(istasyonAylari([[{ takvim: iki, parca }]], [0.5], aylar, sinir - SA / 4).takvimDk, [7.5, 15], 'geçmiş dakika sayılmaz, kişi payı çarpılır');
    const bos = takvim([], [], false);
    assert.deepEqual(istasyonAylari([[{ takvim: bos, parca }]], [1], aylar, parca.bas), { gun: [null, null], takvimDk: [null, null], tezgahGun: [null, null], bosCumartesi: [null, null], takvimsiz: 1 });
    assert.deepEqual(istasyonAylari([[{ takvim: bos, parca }], [{ takvim: iki, parca }]], [1, 1], aylar, parca.bas).takvimsiz, 1);
    assert.deepEqual(istasyonAylari([[{ takvim: null, parca }]], [1], aylar, parca.bas).takvimDk, [null, null]);
  });

  test('D2 K12: tezgâh-gün tezgâhların günlerinin toplamıdır; boş Cumartesi tatil, izin, geçmiş ve çalışılan Cumartesiyi saymaz', () => {
    const aylar = ayPencereleri('2027-01', 1);
    const parca = { bas: tesisGunBasi('2027-01-01'), bit: tesisGunBasi('2027-02-01') };
    // Ocak 2027 Cumartesileri: 2, 9, 16, 23, 30.
    const gun = (tarih: string, dakika: number, ek: object = {}) => ({ tarih, dakika, kapali: null, ...ek });
    const takvim = (gunler: unknown[]) => [{ takvim: { araliklar: [], gunler, vardiyaTanimli: true } as unknown as KaynakTakvimi, parca }];
    const a = takvim([gun('2027-01-02', 0), gun('2027-01-04', 480), gun('2027-01-05', 480), gun('2027-01-09', 0), gun('2027-01-10', 0), gun('2027-01-16', 0, { kapali: { tur: 'tatil', ad: null } }), gun('2027-01-23', 480), gun('2027-01-30', 0)]);
    const b = takvim([gun('2027-01-04', 480), gun('2027-01-09', 0, { izinli: true }), gun('2027-01-30', 0)]);
    const r = istasyonAylari([a, b], [1, 0.5], aylar, tesisGunBasi('2027-01-02') + SA);
    assert.deepEqual([r.gun, r.tezgahGun, r.bosCumartesi], [[3], [3.5], [2.5]]);
  });

  test('K6: gerçekleşen hız performans x kalitedir; hiç iş yapmamış ya da süresiz sağlamı olan istasyonda hedef ve "yetersiz"', () => {
    const olcu = { performans: 0.9, kalite: 1, suresizSaglam: 0, calismaDk: 6000 };
    assert.deepEqual(hizOrani(0.9, olcu, false), { oran: 0.9, olcum: null, olcumSaat: null });
    assert.deepEqual(hizOrani(0.8, olcu, true), { oran: 0.9, olcum: 'olculdu', olcumSaat: 100 });
    for (const x of [{ performans: null, kalite: null }, { performans: 0 }, { performans: 0.5, suresizSaglam: 3 }]) assert.deepEqual(hizOrani(0.8, { ...olcu, ...x }, true), { oran: 0.8, olcum: 'yetersiz', olcumSaat: 100 });
    assert.deepEqual(hizOrani(0.8, undefined, true), { oran: 0.8, olcum: 'kapsam-disi', olcumSaat: null });
    // K15 (D2): 40 saatin altındaki ölçü hız sayılmaz; tam 40 saat sayılır.
    assert.deepEqual([39, 40, 41].map((s) => hizOrani(0.8, { ...olcu, calismaDk: s * 60 }, true)), [{ oran: 0.8, olcum: 'yetersiz', olcumSaat: 39 }, { oran: 0.9, olcum: 'olculdu', olcumSaat: 40 }, { oran: 0.9, olcum: 'olculdu', olcumSaat: 41 }]);
  });

  test('kullanılabilirlik ortak kayıttan yalnız oran olarak okunur; yoksa ya da bozuksa varsayılan 85', () => {
    assert.deepEqual(kullanilabilirlikOku({ D: { maliyetSis: { verim: 78, saatUcreti: 999 } } }), { oran: 0.78, varsayilan: false });
    for (const x of [null, {}, { D: {} }, { D: { maliyetSis: { verim: 0 } } }, { D: { maliyetSis: { verim: 'x' } } }]) assert.deepEqual(kullanilabilirlikOku(x), { oran: 0.85, varsayilan: true });
  });
});
