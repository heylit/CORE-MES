import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tasimaItmesi, type BagTuru, type TasimaGirdisi, type TasimaIsi } from './tasima-kurallar.ts';

// 2790 a, 2790-2 a, 2794: elle taşımada itme. Takvim kesintisizdir (iş t'de başlar, süresi kadar sürer). Veriler uydurmadır.
interface Kur { m: string; S: number; d: number; lot?: number; sabit?: boolean; fas?: boolean }
function girdi(isler: Record<string, Kur>, bag: Record<string, [string, BagTuru][]>, ek: Partial<TasimaGirdisi> = {}): TasimaGirdisi {
  const m = new Map<string, TasimaIsi>();
  for (const [id, k] of Object.entries(isler)) {
    const [job, opNo] = id.split('.') as [string, string];
    m.set(id, { id, job, opNo, m: k.m, S: k.S, C: k.S + k.d, lot1: k.S + (k.lot ?? k.d), sabit: k.sabit ?? false, fas: k.fas ?? false });
  }
  return {
    isler: m, onculler: new Map(Object.entries(bag)), simdi: -100, donuk: -100, ufuk: 1000, tasimaSaat: 0,
    yer: (id, _m, t) => { const k = isler[id]!; return { S: t, C: t + k.d, lot1: t + (k.lot ?? k.d) }; },
    saatMetni: (h) => `${h}`,
    tezgahAdi: (m) => `Tezgah ${m}`,
    ...ek,
  };
}
const ozet = (r: ReturnType<typeof tasimaItmesi>) => Object.fromEntries(r.isler.map((i) => [i.isId, [i.tezgah, i.S, i.tur]]));

describe('elle taşımada itme (2790, 2794)', () => {
  test('bekleyen bağ: ardıl, öncül bitince başlayacak yere tam itilir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 } }, { 'E1.20': [['E1.10', 'b']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.equal(r.gecerli, true);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 10, 'itilen'] });
    assert.match(r.ileti!, /OP 20 ileri itildi/);
  });

  test('taşıma süresi bekleyen bağa eklenir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 5, d: 4 } }, { 'E1.20': [['E1.10', 'b']] }, { tasimaSaat: 1 });
    assert.deepEqual(ozet(tasimaItmesi(g, 'E1.10', 'M1', 6)), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 11, 'itilen'] });
  });

  test('örtülü bağ: ardıl ilk partiyle başlar, öncülden önce bitmez; devir aralığı korunur', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4, lot: 1 }, 'E1.20': { m: 'M2', S: 1, d: 4, lot: 1 } }, { 'E1.20': [['E1.10', 'o']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 7, 'itilen'] });
    // Kısa ardıl öncülden önce bitmesin diye ilk partiden de geç başlar.
    const g2 = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4, lot: 1 }, 'E1.20': { m: 'M2', S: 2, d: 2, lot: 1 } }, { 'E1.20': [['E1.10', 'o']] });
    assert.deepEqual(ozet(tasimaItmesi(g2, 'E1.10', 'M1', 6)), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 8, 'itilen'] });
  });

  test('bağımsız adım kımıldamaz; yetişen ardıl da kımıldamaz', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 }, 'E1.30': { m: 'M3', S: 20, d: 2 } }, { 'E1.30': [['E1.10', 'b']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 6, 'tasinan'] });
    assert.equal(r.ileti, null);
  });

  test('itme zincirlenir: ardılın ardılı da itilir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 }, 'E1.30': { m: 'M3', S: 8, d: 2 } },
      { 'E1.20': [['E1.10', 'b']], 'E1.30': [['E1.20', 'b']] });
    assert.deepEqual(ozet(tasimaItmesi(g, 'E1.10', 'M1', 6)), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 10, 'itilen'], 'E1.30': ['M3', 14, 'itilen'] });
  });

  test('2794 2/3 b: başka emir itilmez; itilen adım tezgâhtaki en yakın boş yere oturur', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 }, 'E2.10': { m: 'M2', S: 10, d: 3 } }, { 'E1.20': [['E1.10', 'b']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.20': ['M2', 13, 'itilen'] });
  });

  test('başlamış ya da donuk ardıl sırayı bozacaksa taşımanın tamamı yapılmaz', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4, sabit: true } }, { 'E1.20': [['E1.10', 'b']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.equal(r.gecerli, false);
    assert.deepEqual(r.isler, []);
    assert.match(r.ileti!, /OP 20 başlamış/);
  });

  test('sabit iş taşınmaz; geçmişe iş konmaz; taşınan iş elle donuk bölgeye konabilir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4, sabit: true } }, {});
    assert.equal(tasimaItmesi(g, 'E1.10', 'M1', 6).gecerli, false);
    const g2 = girdi({ 'E1.10': { m: 'M1', S: 10, d: 4 } }, {}, { simdi: 0, donuk: 5 });
    assert.deepEqual(ozet(tasimaItmesi(g2, 'E1.10', 'M1', 3)), { 'E1.10': ['M1', 3, 'tasinan'] });
    const g3 = girdi({ 'E1.10': { m: 'M1', S: 10, d: 4 } }, {}, { simdi: 5, donuk: 5 });
    assert.match(tasimaItmesi(g3, 'E1.10', 'M1', 3).ileti!, /geçmiş/);
  });

  test('ufuk aşılırsa taşımanın tamamı yapılmaz (itilen adım için de)', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 } }, { 'E1.20': [['E1.10', 'b']] }, { ufuk: 12 });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.equal(r.gecerli, false);
    assert.deepEqual(r.isler, []);
    assert.match(r.ileti!, /^OP 20 sığmıyor: plan en geç .+ tarihine kadar uzanıyor; taşıma yapılmadı\.$/);
    assert.equal(tasimaItmesi(g, 'E1.10', 'M1', 10).gecerli, false);
  });

  test('tezgâh işe uygun değilse taşıma yapılmaz', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 } }, {}, { yer: () => null });
    assert.deepEqual(tasimaItmesi(g, 'E1.10', 'M9', 6), { gecerli: false, ileti: 'OP 10 Tezgah M9 tezgâhında yerleşemiyor; taşıma yapılmadı.', isler: [] });
    // İtilecek ardılın tezgâhı ona uygun değilse neden o adımı ve tezgâhı söyler.
    const g2 = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'K7', S: 4, d: 4 } }, { 'E1.20': [['E1.10', 'b']] });
    const yer0 = g2.yer;
    const r = tasimaItmesi({ ...g2, yer: (id, m, t) => (id === 'E1.20' ? null : yer0(id, m, t)) }, 'E1.10', 'M1', 6);
    assert.equal(r.ileti, 'OP 20 Tezgah K7 tezgâhında yerleşemiyor; taşıma yapılmadı.');
  });

  test('öne alınan ardıl: öncül geri çekilir, zincir boyunca', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 }, 'E1.30': { m: 'M3', S: 8, d: 2 } },
      { 'E1.20': [['E1.10', 'b']], 'E1.30': [['E1.20', 'b']] });
    const r = tasimaItmesi(g, 'E1.30', 'M3', 5);
    assert.equal(r.gecerli, true);
    assert.deepEqual(ozet(r), { 'E1.30': ['M3', 5, 'tasinan'], 'E1.20': ['M2', 1, 'cekilen'], 'E1.10': ['M1', -3, 'cekilen'] });
  });

  test('geri çekilen öncül başka emre çarpmaz', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 }, 'E2.10': { m: 'M1', S: -3, d: 2 } }, { 'E1.20': [['E1.10', 'b']] });
    const r = tasimaItmesi(g, 'E1.20', 'M2', 2);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 2, 'tasinan'], 'E1.10': ['M1', -7, 'cekilen'] });
  });

  test('2794 3/3 b: öncül şimdiye çarparsa engelden sonra oturur, taşınan iş arkasına kayar; neden tek satır', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: 'M2', S: 4, d: 4 } }, { 'E1.20': [['E1.10', 'b']] }, { simdi: 0, donuk: 0 });
    const r = tasimaItmesi(g, 'E1.20', 'M2', 2);
    assert.equal(r.gecerli, true);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 4, 'tasinan'] });
    assert.equal(r.ileti, "OP 10 en erken 0 başlayabilir (şimdi); OP 20 4 saatine kaydı.");
  });

  test('2794 3/3 b: öncül donuk bölgeye çarparsa donuk sınırına çekilir, taşınan iş arkasına kayar', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 5, d: 4 }, 'E1.20': { m: 'M2', S: 9, d: 4 } }, { 'E1.20': [['E1.10', 'b']] }, { simdi: 0, donuk: 3 });
    const r = tasimaItmesi(g, 'E1.20', 'M2', 4);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 7, 'tasinan'], 'E1.10': ['M1', 3, 'cekilen'] });
    assert.match(r.ileti!, /OP 10 en erken 3 başlayabilir \(donuk bölge\)/);
  });

  test('2794 3/3 b: öncül başlamışsa kımıldamaz, taşınan iş arkasına kayar', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4, sabit: true }, 'E1.20': { m: 'M2', S: 6, d: 4 } }, { 'E1.20': [['E1.10', 'b']] }, { simdi: 1, donuk: 1 });
    const r = tasimaItmesi(g, 'E1.20', 'M2', 2);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 4, 'tasinan'] });
    assert.match(r.ileti!, /\(başlamış\)/);
  });

  test('örtülü öncül geri çekilirken yalnız ilk partisi yetişir, ardıl öncülden önce bitmez', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4, lot: 1 }, 'E1.20': { m: 'M2', S: 1, d: 4, lot: 1 } }, { 'E1.20': [['E1.10', 'o']] }, { simdi: 0, donuk: 0 });
    // 0,5'te başlamak için öncülün ilk partisi -0,5'te olmalı; şimdi engeldir, taşınan iş 1'e kayar.
    const r = tasimaItmesi(g, 'E1.20', 'M2', 0.5);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 1, 'tasinan'] });
  });

  test('örtülü öncül ilk partisi yetişecek kadar geri çekilir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 2, d: 4, lot: 1 }, 'E1.20': { m: 'M2', S: 3, d: 4, lot: 1 } }, { 'E1.20': [['E1.10', 'o']] }, { simdi: 0, donuk: 0 });
    const r = tasimaItmesi(g, 'E1.20', 'M2', 2);
    assert.deepEqual(ozet(r), { 'E1.20': ['M2', 2, 'tasinan'], 'E1.10': ['M1', 1, 'cekilen'] });
    assert.equal(r.ileti, null);
  });

  test('Test N1: fason ardıl kilitlenmez ama aynı süreyle kaymış sayılır; arkasındaki adım da itilir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 }, 'E1.20': { m: '@F', S: 4, d: 24, fas: true }, 'E1.30': { m: 'M2', S: 28, d: 2 } },
      { 'E1.20': [['E1.10', 'b']], 'E1.30': [['E1.20', 'b']] });
    const r = tasimaItmesi(g, 'E1.10', 'M1', 6);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 6, 'tasinan'], 'E1.30': ['M2', 34, 'itilen'] });
    assert.equal(r.ileti, 'OP 30 ileri itildi; OP 20 fason; süresi plan uygulanınca yeniden hesaplanır.');
    // 4836: ardından gelen taşımanın hesabı kaymış fason adımı ve ilk devir partisini de görür.
    const fason = r.gecerli ? r.yerler?.find((y) => y.isId === 'E1.20') : undefined;
    const onceki = r.gecerli ? r.yerler?.find((y) => y.isId === 'E1.10') : undefined;
    assert.ok(fason && onceki);
    assert.deepEqual([fason.S, fason.C, fason.lot1], [onceki.C, onceki.C + 24, onceki.C + 24]);
  });

    test('Atölye N1: taşınan iş donuk bölgede başka işin yerine girerse operatör listesinin değiştiği söylenir', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 10, d: 2 }, 'E2.10': { m: 'M1', S: 1, d: 2 } }, {}, { simdi: 0, donuk: 4 });
    assert.equal(tasimaItmesi(g, 'E1.10', 'M1', 1).ileti, 'başka siparişlerin 1 işi arkaya kaydı; Tezgah M1 tezgâhında sıradaki iş değişir; operatör listesi güncellenir.');
    assert.equal(tasimaItmesi(g, 'E1.10', 'M1', 5).ileti, null);
  });

    test('başka tezgâha taşıma: eski ve yeni tezgâh sonuçta', () => {
    const g = girdi({ 'E1.10': { m: 'M1', S: 0, d: 4 } }, {});
    const r = tasimaItmesi(g, 'E1.10', 'M2', 0);
    assert.deepEqual(r.isler, [{ isId: 'E1.10', tezgah: 'M2', S: 0, C: 4, eskiTezgah: 'M1', eskiS: 0, tur: 'tasinan' }]);
  });
});

describe('yeri alınan iş ve arkasındakiler sırasıyla kayar (5324 a)', () => {
  // M1: E2 (10-14), E3 (14-18), boşluk, E4 (21-23), E5 (30-32). E1 başka tezgâhtan ya da arkadan getirilir, 3 saat sürer.
  const dolu = (ek: Record<string, Partial<Kur>> = {}): Record<string, Kur> => ({
    'E1.10': { m: 'M9', S: 40, d: 3 }, 'E2.10': { m: 'M1', S: 10, d: 4, ...ek['E2.10'] }, 'E3.10': { m: 'M1', S: 14, d: 4, ...ek['E3.10'] },
    'E4.10': { m: 'M1', S: 21, d: 2, ...ek['E4.10'] }, 'E5.10': { m: 'M1', S: 30, d: 2, ...ek['E5.10'] },
  });
  const kilitle = (g: TasimaGirdisi, id: string): TasimaGirdisi => ({ ...g, isler: new Map([...g.isler].map(([k, i]) => [k, k === id ? { ...i, kilitli: true } : i])) });
  test('yeri alınan iş hemen arkaya oturur; arkasındakiler sırayla kayar, boşluk kaymayı durdurur', () => {
    const r = tasimaItmesi(girdi(dolu(), {}), 'E1.10', 'M1', 10);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 10, 'tasinan'], 'E2.10': ['M1', 13, 'kayan'], 'E3.10': ['M1', 17, 'kayan'] });
    assert.equal(r.ileti, 'başka siparişlerin 2 işi arkaya kaydı.');
    // Boşluk yetmeyince sıradaki de kayar; sonraki boşluk yine durdurur.
    const uzun = tasimaItmesi(girdi({ ...dolu(), 'E1.10': { m: 'M9', S: 40, d: 5 } }, {}), 'E1.10', 'M1', 10);
    assert.deepEqual(ozet(uzun), { 'E1.10': ['M1', 10, 'tasinan'], 'E2.10': ['M1', 15, 'kayan'], 'E3.10': ['M1', 19, 'kayan'], 'E4.10': ['M1', 23, 'kayan'] });
  });
  test('boşluk hemen arkadaysa yalnız yeri alınan iş kayar', () => {
    assert.deepEqual(ozet(tasimaItmesi(girdi(dolu(), {}), 'E1.10', 'M1', 21)), { 'E1.10': ['M1', 21, 'tasinan'], 'E4.10': ['M1', 24, 'kayan'] });
  });
  test('başlamış, donuk ya da elle kilitli iş yerinde kalır; kayan iş arkasına geçer ve sıradaki onun önüne geçmez', () => {
    // E3 14-18'de sabit: E2 13'te başlasa ona çarpar, 18'e geçer; E4 21-23 kalmaz, E2'nin (18-22) arkasına kayar.
    const beklenen = { 'E1.10': ['M1', 10, 'tasinan'], 'E2.10': ['M1', 18, 'kayan'], 'E4.10': ['M1', 22, 'kayan'] };
    assert.deepEqual(ozet(tasimaItmesi(girdi(dolu({ 'E3.10': { sabit: true } }), {}), 'E1.10', 'M1', 10)), beklenen);
    assert.deepEqual(ozet(tasimaItmesi(kilitle(girdi(dolu(), {}), 'E3.10'), 'E1.10', 'M1', 10)), beklenen);
    // Kısa iş sabitin önündeki boşluğa sığar ama önündekini geçmez: E2 (4 sa) sabitin arkasına, E3 (1 sa) onun arkasına.
    const kisa = { ...dolu(), 'E3.10': { m: 'M1', S: 14, d: 1 }, 'E4.10': { m: 'M1', S: 15, d: 6, sabit: true } };
    assert.deepEqual(ozet(tasimaItmesi(girdi(kisa, {}), 'E1.10', 'M1', 10)), { 'E1.10': ['M1', 10, 'tasinan'], 'E2.10': ['M1', 21, 'kayan'], 'E3.10': ['M1', 25, 'kayan'] });
  });
  test('elle kilitli işin yerine bırakılan iş onun arkasına oturur', () => {
    const r = tasimaItmesi(kilitle(girdi(dolu(), {}), 'E4.10'), 'E1.10', 'M1', 21);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 23, 'tasinan'] });
    assert.match(r.ileti!, /dolu yerin arkasındaki boşluğa/);
  });
  test('kayan işin başka tezgâhtaki sonraki adımı da öncülünü bekler ve oradaki sırayı kaydırır; fason adım aynı süre kayar', () => {
    const isler: Record<string, Kur> = { ...dolu(), 'E2.20': { m: 'M2', S: 14, d: 2 }, 'E6.10': { m: 'M2', S: 16, d: 3 }, 'E7.10': { m: 'M2', S: 25, d: 1 },
      'E3.20': { m: 'F', S: 18, d: 24, fas: true }, 'E3.30': { m: 'M3', S: 42, d: 2 } };
    const r = tasimaItmesi(girdi(isler, { 'E2.20': [['E2.10', 'b']], 'E3.20': [['E3.10', 'b']], 'E3.30': [['E3.20', 'b']] }), 'E1.10', 'M1', 10);
    assert.deepEqual(ozet(r), { 'E1.10': ['M1', 10, 'tasinan'], 'E2.10': ['M1', 13, 'kayan'], 'E3.10': ['M1', 17, 'kayan'], 'E2.20': ['M2', 17, 'kayan'], 'E6.10': ['M2', 19, 'kayan'], 'E3.30': ['M3', 45, 'kayan'] });
    // Akışlı bağda sonraki adım öncülden önce bitmez.
    const akisli = tasimaItmesi(girdi({ ...dolu({ 'E2.10': { lot: 1 } }), 'E2.20': { m: 'M2', S: 13, d: 2 } }, { 'E2.20': [['E2.10', 'o']] }), 'E1.10', 'M1', 10);
    assert.deepEqual(ozet(akisli)['E2.20'], ['M2', 15, 'kayan']);
    // Motor ardılı öncülün bitişinden kendi son partisi kadar sonra bitirir: E2.10 17'de biter, son parti 1 sa, E2.20 18'de bitecek yere geçer.
    const kur: Record<string, Kur> = { ...dolu({ 'E2.10': { lot: 1 } }), 'E2.20': { m: 'M2', S: 15, d: 2 } };
    const sonlu = girdi(kur, { 'E2.20': [['E2.10', 'o']] }, { yer: (id, _m, t) => { const k = kur[id]!; return { S: t, C: t + k.d, lot1: t + (k.lot ?? k.d), son: 1 }; } });
    assert.deepEqual(ozet(tasimaItmesi(sonlu, 'E1.10', 'M1', 10))['E2.20'], ['M2', 16, 'kayan']);
  });
  test('kayan işin sonraki adımı yerinden oynamıyorsa taşımanın tamamı yapılmaz; nedeni ve çaresi söylenir', () => {
    const g = girdi({ ...dolu(), 'E2.20': { m: 'M2', S: 14, d: 2 } }, { 'E2.20': [['E2.10', 'b']] });
    const r = tasimaItmesi(kilitle(g, 'E2.20'), 'E1.10', 'M1', 10);
    assert.deepEqual([r.gecerli, r.isler], [false, []]);
    assert.match(r.ileti!, /başka siparişin sonraki adımı \(OP 20, Tezgah M2, 14\) elle kilitli.*kilidini kaldırın/);
    const donuk = girdi({ ...dolu(), 'E2.20': { m: 'M2', S: 14, d: 2, sabit: true } }, { 'E2.20': [['E2.10', 'b']] });
    assert.match(tasimaItmesi(donuk, 'E1.10', 'M1', 10).ileti!, /OP 20.*başlamış ya da dondurulmuş/);
  });
  test('kayan iş ufka sığmıyorsa taşımanın tamamı yapılmaz', () => {
    const r = tasimaItmesi(girdi(dolu(), {}, { ufuk: 20 }), 'E1.10', 'M1', 10);
    assert.deepEqual([r.gecerli, r.isler], [false, []]);
    assert.match(r.ileti!, /başka siparişin işi \(OP 10, Tezgah M1, \d+\) sığmıyor; plan en geç 20 /);
  });
  test('taşınan emrin kendi sonraki adımı en yakın boş yere oturur, orada kimseyi kaydırmaz', () => {
    const r = tasimaItmesi(girdi({ ...dolu(), 'E1.20': { m: 'M2', S: 11, d: 2 }, 'E6.10': { m: 'M2', S: 14, d: 3 } }, { 'E1.20': [['E1.10', 'b']] }), 'E1.10', 'M1', 10);
    assert.deepEqual([ozet(r)['E1.20'], ozet(r)['E6.10']], [['M2', 17, 'itilen'], undefined]);
  });
});
