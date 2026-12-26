import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { durduranKarar, durduranKararAdi, durduranKararGunIhlali, durduranKararIhlali, durduranKararIletisi, durduranKararIletisiMi, katilanHurdaKararlari, katilanHurdaMetni, kesinKararIletisiMi } from './karar-bekleyen-kurallar.ts';
import type { DegisiklikKarari, DurduranKarar, KararZinciri } from './karar-bekleyen-kurallar.ts';

const ERKEN = '2026-12-10T08:00:00+03:00';
const GEC = '2026-12-12T08:00:00+03:00';
const halka = (kaynakId: number, derinlik = 0, ek: Partial<KararZinciri> = {}): KararZinciri => ({ emirId: 1, kaynakId, derinlik, katilan: false, hedefId: null, basladi: false, adet: 10, ...ek });
const karar = (etki: DegisiklikKarari['etki'], ek: Partial<DegisiklikKarari> = {}): DegisiklikKarari => ({ uretimEmriId: 1, no: 'ECO-0001', yayin: ERKEN, kisiId: 7, etki, ...ek });
const ozet = (d: DurduranKarar | null) => (d === null ? null : [d.no, d.etki]);

describe('değişiklik emri kararıyla duran emir kuralları (4943)', () => {
  test('K6: bekleyen ve "hurda" kararı her emri, "yeniden oluştur" yalnız başlamamış emri durdurur; öbür kararlar serbest', () => {
    const etkiler = ['bekliyor', 'hurda', 'yeniden', 'serbest'] as const;
    const sonuc = (basladi: boolean) => etkiler.map((e) => durduranKarar([halka(1, 0, { basladi })], [karar(e)])?.etki ?? null);
    assert.deepEqual(sonuc(false), ['bekliyor', 'hurda', 'yeniden', null]);
    assert.deepEqual(sonuc(true), ['bekliyor', 'hurda', null, null]);
    assert.equal(durduranKarar([halka(1)], []), null);
  });

  test('K7: karar ECO başına okunur; birden çok ECO durduruyorsa ad ve an en eski yayınınkidir', () => {
    const iki = (a: DegisiklikKarari['etki'], b: DegisiklikKarari['etki']) => durduranKarar([halka(1)], [karar(b, { no: 'ECO-0002', yayin: GEC }), karar(a)]);
    assert.deepEqual([ozet(iki('bekliyor', 'bekliyor')), ozet(iki('serbest', 'bekliyor')), ozet(iki('bekliyor', 'serbest')), ozet(iki('serbest', 'serbest'))],
      [['ECO-0001', 'bekliyor'], ['ECO-0002', 'bekliyor'], ['ECO-0001', 'bekliyor'], null]);
    assert.deepEqual([iki('bekliyor', 'hurda')?.zaman, iki('serbest', 'hurda')?.zaman], [ERKEN, GEC]);
  });

  test('K9: kolun kendi satırı, yoksa en yakın üst emrinki geçerlidir; bir ECO\'daki karar ötekini kaldırmaz; katılan kolun kararı ayrıca sayılır', () => {
    const zincir = [halka(3, 2), halka(1), halka(2, 1)];
    assert.deepEqual(ozet(durduranKarar(zincir, [karar('bekliyor', { uretimEmriId: 3 })])), ['ECO-0001', 'bekliyor'], 'kolun kolu');
    assert.equal(durduranKarar(zincir, [karar('bekliyor', { uretimEmriId: 3 }), karar('serbest', { uretimEmriId: 2 })]), null, 'yakın olan geçerli');
    assert.deepEqual(ozet(durduranKarar(zincir, [karar('bekliyor', { uretimEmriId: 3 }), karar('serbest', { no: 'ECO-0002' })])), ['ECO-0001', 'bekliyor']);
    // "Yeniden oluştur" üst emre verilmiş, üst ya da kol başlamış: karar uygulanmamıştır.
    assert.equal(durduranKarar([halka(1), halka(2, 1, { basladi: true })], [karar('yeniden', { uretimEmriId: 2 })]), null);
    const katilan = [halka(1), halka(5, 0, { katilan: true })];
    assert.deepEqual([ozet(durduranKarar(katilan, [karar('serbest'), karar('bekliyor', { uretimEmriId: 5 })])), durduranKarar(katilan, [karar('yeniden', { uretimEmriId: 5 })])],
      [['ECO-0001', 'bekliyor'], null]);
  });

  test('K18: katılan kolun verilmiş kararı emri durdurmaz; hurda kararı değişiklik emri başına adediyle uyarı olur, emrin kendi kararı uyarı değildir', () => {
    const zincir = [halka(1), halka(5, 1, { katilan: true, hedefId: 1, adet: 3 }), halka(6, 1, { katilan: true, hedefId: 1, adet: 2 })];
    const hurda = [karar('serbest'), karar('hurda', { uretimEmriId: 5 }), karar('hurda', { uretimEmriId: 6 }), karar('hurda', { uretimEmriId: 6, no: 'ECO-0002' })];
    assert.equal(durduranKarar(zincir, hurda), null);
    assert.deepEqual(katilanHurdaKararlari(zincir, hurda), [{ no: 'ECO-0001', adet: 5 }, { no: 'ECO-0002', adet: 2 }]);
    assert.deepEqual(katilanHurdaKararlari(zincir, [karar('hurda'), karar('bekliyor', { uretimEmriId: 5 })]), []);
    assert.equal(katilanHurdaMetni([]), null);
    assert.equal(katilanHurdaMetni([{ no: 'ECO-0001', adet: 5 }]), 'Bu emre katılan 5 parça değişiklik emri kararıyla (ECO-0001) hurdaya ayrılacak. Henüz ayrılmadıysa sağlamlardan ayırıp hurda sayın.');
  });

  test('4952: kola katılmış kolun parçası iki kez sayılmaz; yalnız içteki hurdaysa kendi adedi yazar', () => {
    // 7, 6'ya; 6, 5'e; 5 emre katıldı: 5'in 6 sağlamında 6'nın 4'ü, onda da 7'nin 1'i vardır.
    const zincir = [halka(1), halka(5, 1, { katilan: true, hedefId: 1, adet: 6 }), halka(6, 2, { katilan: true, hedefId: 5, adet: 4 }), halka(7, 3, { katilan: true, hedefId: 6, adet: 1 })];
    const adet = (...idler: number[]) => katilanHurdaKararlari(zincir, idler.map((id) => karar('hurda', { uretimEmriId: id })))[0]?.adet;
    assert.deepEqual([adet(5, 6, 7), adet(6, 5), adet(5, 7), adet(6, 7), adet(7)], [6, 6, 6, 4, 1]);
  });

  test('K7, K17: yayından önce yapılmış iş yazılır; an verilmezse şimdi; geçmiş girişte gün yayının tesis gününden önce olmalı', () => {
    const d = durduranKarar([halka(1)], [karar('bekliyor')]);
    assert.ok(d);
    assert.deepEqual([null, ERKEN, GEC, '2026-12-10T04:59:59Z'].map((an) => durduranKararIhlali(d, an) === null), [false, false, false, true]);
    assert.equal(durduranKararIhlali(null, null), null);
    assert.deepEqual(['2026-12-09', '2026-12-10', '2026-12-11'].map((g) => durduranKararGunIhlali(d, g, '2026-12-10') === null), [true, false, false]);
  });

  test('5041: karar yalnız durduranların hiçbiri verilmemişken beklenir; verilmiş hurda kararı varken beklenen ikinci karar sayılmaz', () => {
    const bekler = (...l: DegisiklikKarari[]) => durduranKarar([halka(1)], l)?.kararBekler;
    assert.deepEqual([bekler(karar('bekliyor')), bekler(karar('hurda')), bekler(karar('yeniden')), bekler(karar('serbest'))], [true, false, false, undefined]);
    assert.deepEqual([bekler(karar('bekliyor'), { ...karar('hurda'), no: 'ECO-0002' }), bekler(karar('bekliyor'), { ...karar('serbest'), no: 'ECO-0002' })], [false, true]);
  });

  test('ileti nedeni ve çıkışı yazar; SmartES bu nedeni ve verilmiş kararı iletiden tanır', () => {
    const d = (etki: DurduranKarar['etki'], basladi = false): DurduranKarar => ({ no: 'ECO-0001', etki, kisiId: 7, zaman: ERKEN, basladi, kararBekler: etki === 'bekliyor' });
    assert.deepEqual([d('bekliyor'), d('hurda'), d('yeniden')].map(durduranKararAdi), [
      'Değişiklik emri kararı bekleniyor (ECO-0001)', 'Değişiklik emri kararı: hurdaya ayrılacak (ECO-0001)', 'Değişiklik emri kararı: yeniden oluşturulacak (ECO-0001)']);
    assert.equal(durduranKararIletisi(d('bekliyor')),
      'Değişiklik emri kararı bekleniyor (ECO-0001). Adım başlatılamaz, duran adım sürdürülemez. Karar Değişiklik Yönetimi’nde verilince kendiliğinden kalkar.');
    assert.match(durduranKararIletisi(d('hurda')), /Emri iptal edip yenisini açın\.$/);
    assert.match(durduranKararIletisi(d('hurda', true)), /Emri arşive alın\.$/);
    assert.deepEqual([durduranKararIletisi(d('bekliyor')), durduranKararIletisi(d('hurda')), 'Emir beklemede (Kalite).', null].map(durduranKararIletisiMi), [true, true, false, false]);
    assert.deepEqual([d('bekliyor'), d('hurda'), d('yeniden')].map((x) => kesinKararIletisiMi(durduranKararIletisi(x))), [false, true, true]);
  });
});
