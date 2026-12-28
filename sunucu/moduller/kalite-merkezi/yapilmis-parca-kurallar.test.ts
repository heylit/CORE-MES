import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BirakmaPayi, RedPayi } from '../stok/disari.ts';
import {
  adediYazilir, ayrilmisCumlesi, birakmaEngeli, kalanCumlesi, kaynakCumlesi, malzemesindenYapilmis, type PaySahibi, type PaySahipleri, type SahipHali, sahipHali,
  toplamCumlesi, uygunsuzlugunMu, yapilmisKalanCumlesi, yapilmisKaldi, yenidenIsleMi,
} from './yapilmis-parca-kurallar.ts';

const TAMIR = 'Tamir (müşteri onaylı)', YENIDEN = 'Yeniden işle';
const pay = (o: Partial<RedPayi> = {}): RedPayi => ({ konumId: 1, statuId: null, uretimEmriId: null, tur: 'uygunsuzluk', sahip: 'a', onceki: 'serbest', neden: null, miktar: 1000n, ...o });
// Malzemesini `sahip` uygunsuzluğunun aldığı, 100 numaralı lottan yapılmış parça; an, yapıldığı mikrosaniye.
const yapilmis = (...soy: [sahip: string, an: bigint, partiId?: number | null][]): RedPayi =>
  pay({ sahip: soy[0]![0], turetilen: soy.map(([sahip, zaman, partiId = 100]) => ({ sahip, partiId, statuId: null, zaman })) });
const sahipler = (l: Record<string, SahipHali | [SahipHali, bigint | null]>): PaySahipleri => (kimlik) => {
  const x = l[kimlik] ?? 'silinmis', [hal, kapandi] = typeof x === 'string' ? [x, null] : x;
  const mrb: Partial<Record<SahipHali, string>> = { birakan: TAMIR, yeniden_isle: YENIDEN, birakmayan: 'Hurda' };
  return { hal, no: hal === 'silinmis' ? '' : `ORN-${kimlik.toUpperCase()}`, mrb: mrb[hal] ?? '', kapandi } satisfies PaySahibi;
};

describe('5398, 5414: yapılmış ve yeniden işlenen parçanın kararı', () => {
  test('uygunsuzluğun hâli kapanan kaydın gözündendir; hatalı parça kaydının kararı kendi kaydındadır', () => {
    const kapali = (mrb: string) => ({ durum: 'Kapalı', mrb });
    assert.deepEqual([
      sahipHali('a', kapali('Hurda'), 'a', false), sahipHali('b', null, 'a', false), sahipHali('b', { durum: 'Açık', mrb: YENIDEN }, 'a', false),
      sahipHali('b', kapali(TAMIR), 'a', false), sahipHali('b', kapali(YENIDEN), 'a', false), sahipHali('b', kapali(YENIDEN), 'a', true),
      sahipHali('b', kapali('Hurda'), 'a', false), sahipHali('b', kapali('Tedarikçiye iade'), 'a', false),
    ], ['kapanan', 'silinmis', 'acik', 'birakan', 'yeniden_isle', 'hatali', 'birakmayan', 'birakmayan']);
    assert.deepEqual([{ mrb: ' Yeniden işle ' }, { mrb: 'Hurda' }, { mrb: null }, {}].map(yenidenIsleMi), [true, false, false, false]);
  });

  test('uygunsuzluğun kendi aldığı parça: Hurda ve iade tutar, "Yeniden işle"yi yalnız lotun kendi uygunsuzluğu bırakır', () => {
    const neden = (hal: SahipHali, kendi: boolean) => birakmaEngeli(pay(), kendi, sahipler({ a: hal }))?.neden ?? null;
    assert.deepEqual((['kapanan', 'birakan', 'yeniden_isle', 'birakmayan', 'silinmis', 'hatali', 'acik'] as const).map((h) => [h, neden(h, true), neden(h, false)]), [
      ['kapanan', null, null], ['birakan', null, null], ['yeniden_isle', null, 'lota_uygunsuzluk'], ['birakmayan', 'karar', 'karar'],
      ['silinmis', 'karar', 'karar'], ['hatali', 'hatali', 'hatali'], ['acik', null, null],
    ]);
    assert.equal(birakmaEngeli(pay({ tur: 'baska', sahip: null }), true, sahipler({})), null, 'uygunsuzluğun olmayan pay burada aranmaz');
  });

  test('uygunsuz malzemeden yapılan: Hurda kararından önce yapıldıysa lotunun uygunsuzluğu bırakır, sonra yapıldıysa ya da an bilinmiyorsa bırakmaz', () => {
    const neden = (an: bigint, kapandi: bigint | null, kendi = true) => birakmaEngeli(yapilmis(['a', an]), kendi, sahipler({ a: ['birakmayan', kapandi] }))?.neden ?? null;
    assert.deepEqual([neden(5n, 10n), neden(10n, 10n), neden(11n, 10n), neden(5n, null), neden(5n, 10n, false)], [null, null, 'karardan_sonra', 'an_bilinmiyor', 'lota_uygunsuzluk']);
  });

  test('iki uygunsuz malzemeden yapılan parça ikisinin de kararını bekler; söylenen, lota uygunsuzluk açmakla çözülmeyendir', () => {
    const p = yapilmis(['a', 5n], ['c', 6n]);
    assert.equal(birakmaEngeli(p, false, sahipler({ a: 'kapanan', c: 'birakan' })), null);
    assert.deepEqual(birakmaEngeli(p, false, sahipler({ a: 'kapanan', c: 'acik' })), { sahip: 'c', neden: 'acik' });
    assert.deepEqual(birakmaEngeli(p, false, sahipler({ a: 'yeniden_isle', c: 'acik' })), { sahip: 'c', neden: 'acik' });
    assert.deepEqual([uygunsuzlugunMu(p, 'c'), uygunsuzlugunMu(p, 'b')], [true, false]);
  });

  test('adedi hazır yazılmayan: yapılmış ve yeniden işlenen parça', () => {
    const s = sahipler({ a: 'birakan', y: 'yeniden_isle' });
    assert.deepEqual([adediYazilir(pay(), s), adediYazilir(pay({ sahip: 'y' }), s), adediYazilir(yapilmis(['a', 5n]), s), adediYazilir(pay({ tur: 'sayim', sahip: null }), s)], [false, true, true, false]);
  });

  test('Y12 ve kırmızı kalanın cümleleri: neden ve çıkış yolu', () => {
    const cumle = (p: RedPayi, l: Parameters<typeof sahipler>[0], son: 'kalır' | 'kaldı' = 'kalır') => kalanCumlesi(p, birakmaEngeli(p, false, sahipler(l)), sahipler(l), son);
    assert.deepEqual([
      cumle(yapilmis(['a', 5n]), { a: 'acik' }), cumle(yapilmis(['a', 5n]), { a: ['birakmayan', 3n] }, 'kaldı'), cumle(yapilmis(['a', 5n]), { a: ['birakmayan', null] }),
      cumle(yapilmis(['a', 5n]), { a: ['birakmayan', 9n] }), cumle(yapilmis(['a', 5n]), {}), cumle(pay(), { a: 'hatali' }), cumle(pay(), { a: 'yeniden_isle' }),
      cumle(pay({ tur: 'baska', sahip: null }), {}), cumle({ ...yapilmis(['a', 5n]), tur: 'baska', neden: 'ilk_parca' }, {}),
    ], [
      'ORN-A açık olduğu için kırmızı kalır; o kapanırken sorulur.', 'ORN-A (Hurda) kararından sonra bu malzemeden yapıldı, kırmızı kaldı.',
      'ORN-A (Hurda) ile ayrılan malzemeden yapıldı; karardan önce mi sonra mı bilinmiyor, kırmızı kalır.',
      'ORN-A (Hurda) ile ayrılan malzemeden yapıldı, kırmızı kalır. Kararı için bu lota uygunsuzluk açın.',
      'silinmiş bir uygunsuzluğun malzemesinden yapıldı, kırmızı kalır. Kararı için bu lota uygunsuzluk açın.', 'ORN-A ile ayrılmış, kararı hatalı parça kaydında, kırmızı kalır.',
      `ORN-A (${YENIDEN}) ile ayrılmış, kırmızı kalır. Kontrolü geçince bu lota yeni uygunsuzluk açıp "${YENIDEN}" ile kapatın.`, null, 'reddedilmiş malzemeden yapıldı, kırmızı kalır.',
    ]);
  });

  test('5471: lotun malzemesinden yapılan pay, malzemeyi hangi uygunsuzluk almış olursa olsun tanınır', () => {
    const p = yapilmis(['b', 5n, 200], ['a', 6n, null]);
    assert.deepEqual([malzemesindenYapilmis(p, [100, 200]), malzemesindenYapilmis(p, [100]), malzemesindenYapilmis(yapilmis(['a', 6n, null]), [100]), malzemesindenYapilmis(pay(), [100])], [true, false, false, false]);
  });

  test('5471: bırakmayan kapanışta aynı lotun öteki kaydından yapılanın cümlesi o kaydın kararına göredir', () => {
    const cumle = (l: Parameters<typeof sahipler>[0]) => yapilmisKalanCumlesi(yapilmis(['b', 5n]), sahipler(l));
    assert.deepEqual([cumle({ b: 'birakan' }), cumle({ b: 'yeniden_isle' }), cumle({ b: ['birakmayan', 9n] }), cumle({ b: ['birakmayan', 3n] }), cumle({ b: 'acik' })], [
      yapilmisKaldi, yapilmisKaldi, yapilmisKaldi, 'ORN-B (Hurda) kararından sonra bu malzemeden yapıldı, kırmızı kaldı.', 'ORN-B açık olduğu için kırmızı kaldı; o kapanırken sorulur.',
    ]);
    assert.equal(ayrilmisCumlesi(sahipler({ b: 'birakan' })('b')), `ORN-B (${TAMIR}) ile ayrılmıştı.`);
  });

  test('kırmızı kalan payı "Hurda" ile kapanmış başka kayıt da saymışsa o söylenir', () => {
    const s = sahipler({ b: 'birakmayan' }), engel = { sahip: 'b', neden: 'sayan' } as const;
    assert.deepEqual([kalanCumlesi(pay(), engel, s, 'kaldı'), kalanCumlesi(yapilmis(['a', 5n]), engel, s, 'kalır')], [
      'ORN-B (Hurda) kaydında da sayılı, kırmızı kaldı. Kararı için bu lota uygunsuzluk açın.', 'ORN-B (Hurda) kaydının saydığı lottan yapıldı, kırmızı kalır. Kararı için bu lota uygunsuzluk açın.',
    ]);
  });

  test('bırakılabilecek payın geldiği yer ve toplamı', () => {
    const s = sahipler({ a: 'kapanan', c: 'birakan', y: 'yeniden_isle' }), lot = (id: number): string => `ORN-L${String(id)}`;
    assert.deepEqual([kaynakCumlesi(yapilmis(['a', 5n], ['c', 6n]), s, lot), kaynakCumlesi(pay({ sahip: 'y' }), s, lot), kaynakCumlesi(pay({ sahip: 'c' }), s, lot)],
      [`ORN-L100 malzemesinden ve ORN-C (${TAMIR}) ile ayrılan malzemeden yapıldı.`, `ORN-Y (${YENIDEN}) ile ayrılmış; kontrolü geçtiyse yazın.`, null]);
    const birakilan = (sahip: string, miktar: bigint): BirakmaPayi => ({ ...pay({ sahip, miktar }), hal: 'serbest' } as BirakmaPayi);
    const metin = (m: bigint): string => String(m / 1000n), saglam = birakilan('c', 36_000n), kontrollu = birakilan('y', 4000n);
    assert.equal(toplamCumlesi([saglam, kontrollu], s, 40_000n, metin), '36 sağlam + kontrolü geçeni yazın; hepsi geçtiyse 40.');
    // Aynı parçayı "Yeniden işle" ile kapanmış başka kayıt da saymış.
    assert.deepEqual([toplamCumlesi([saglam], s, 36_000n, metin, 5000n), toplamCumlesi([saglam], s, 36_000n, metin, 36_000n)], ['31 sağlam + kontrolü geçeni yazın; hepsi geçtiyse 36.', null]);
    assert.deepEqual([toplamCumlesi([saglam], s, 36_000n, metin), toplamCumlesi([kontrollu], s, 4000n, metin)], [null, null]);
  });
});
