import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { digerDegisiklikleri, imza, oynat, tabanOf, tazele, planiDusur, type DizKomutu, type KomutHesabi, type SatirKomutu, type TaslakHesaplari, type TaslakSatiri } from './taslak-kurallar.ts';
import { bugunkuOps, gorulenRotaEskiMi, imzaCevir, kayanEmirler, rotaKimlikleri, taslagiAc, taslagiKapat, type RotaKimlikleri } from './taslak-rota-kurallar.ts';

// 5557 T8d: E1'in rotası a, b, c operasyonlarıdır. Araya n girince b ve c'nin anahtarı kayar; b çıkınca c onun anahtarına oturur. E2 değişmez.
const ONCE: RotaKimlikleri = { E1: { 1: 'a', 2: 'b', 3: 'c' }, E2: { 1: 'x', 2: 'y' } };
const EKLENDI: RotaKimlikleri = { ...ONCE, E1: { 1: 'a', 2: 'n', 3: 'b', 4: 'c' } };
const CIKTI: RotaKimlikleri = { ...ONCE, E1: { 1: 'a', 2: 'c' } };
const BASA: RotaKimlikleri = { ...ONCE, E1: { 1: 'n', 2: 'a', 3: 'b', 4: 'c' } };
const satir = (komut: SatirKomutu, ek: Partial<TaslakSatiri> = {}): TaslakSatiri => ({ komut, ne: 'eski ad', t: 1, adimlar: ONCE, ...ek });
const TABAN = { ...imza({}), rota: ONCE };
const ac = (l: readonly TaslakSatiri[], bugun: RotaKimlikleri, taban = TABAN) => taslagiAc(taslagiKapat(l, taban), taban, bugun).satirlar;
const komutu = (k: SatirKomutu, bugun: RotaKimlikleri) => { const s = ac([satir(k)], bugun)[0]!; return s.kayip ?? s.komut; };
const paylar = [{ adet: 6, tezgah: 'T1' }, { adet: 4, tezgah: 'T2' }];
const KALKTI = 'Rota güncellendi, OP 2 artık yok; bu değişikliği geri alın.';

describe('5557: taslağın satırları bugünkü rotanın anahtarlarıyla (T8d)', () => {
  const tekler: TaslakKomutu[] = [
    { tur: 'tasi', isId: 'E1.2', tezgah: 'T1', baslangic: 10 }, { tur: 'adim-uzadi', isId: 'E1.2', ekSaat: 1 }, { tur: 'adim-uzadi-sil', isId: 'E1.2' },
    { tur: 'adim-bekler', isId: 'E1.2', kadar: 20, neden: 'kisi' }, { tur: 'adim-bekler-sil', isId: 'E1.2' }, { tur: 'sabitleme-coz', isId: 'E1.2' },
    { tur: 'elle-bol', isId: 'E1.2', paylar }, { tur: 'elle-bol-sil', isId: 'E1.2' },
  ];
  for (const k of tekler) test(`${k.tur}: operasyon kaydıysa komut onunla gider, kalktıysa satır nedenini söyler`, () => {
    assert.deepEqual(komutu(k, EKLENDI), { ...k, isId: 'E1.3' });
    assert.equal(komutu(k, CIKTI), KALKTI);
    assert.deepEqual(komutu(k, { ...ONCE, E2: { 1: 'y', 2: 'x' } }), k, 'başka emrin rotası');
    assert.deepEqual(komutu(k, { ...ONCE, E1: { ...ONCE.E1, 4: 'd' } }), k, 'sona eklenen operasyon');
  });

  test('bölünmüş işin payı aynı payda, satırın adı yeni anahtarla', () => {
    const [s] = ac([satir({ tur: 'tasi', isId: 'E1.2~1', tezgah: 'T1', baslangic: 10 })], EKLENDI);
    assert.deepEqual([(s!.komut as { isId: string }).isId, s!.ne], ['E1.3~1', 'E1.3~1 → T1']);
  });

  test('istasyon-sira: taşınan iş ve sıranın öteki işleri', () => {
    const k: TaslakKomutu = { tur: 'istasyon-sira', tezgah: 'T1', isId: 'E2.1', sira: ['E1.2', 'E2.1', 'E1.3'] };
    assert.deepEqual(komutu(k, EKLENDI), { ...k, sira: ['E1.3', 'E2.1', 'E1.4'] });
    assert.deepEqual(komutu(k, CIKTI), { ...k, sira: ['E2.1', 'E1.2'] });
    assert.deepEqual(komutu({ ...k, isId: 'E1.3' }, EKLENDI), { ...k, isId: 'E1.4', sira: ['E1.3', 'E2.1', 'E1.4'] });
    assert.equal(komutu({ ...k, isId: 'E1.2' }, CIKTI), KALKTI);
  });

  test('plana-al: seçilen adımlar kendi operasyonunda; başka operasyon başa geçince ilk adım için seçilen yer kullanılmaz', () => {
    const k: TaslakKomutu = { tur: 'plana-al', emirId: 'E1', tezgah: 'T1', baslangic: 10, adimlar: [{ isId: 'E1.2', tezgah: 'T2' }, { isId: 'E1.3', baslangic: 30 }] };
    assert.deepEqual(komutu(k, EKLENDI), { ...k, adimlar: [{ isId: 'E1.3', tezgah: 'T2' }, { isId: 'E1.4', baslangic: 30 }] });
    assert.equal(komutu(k, CIKTI), KALKTI);
    assert.match(String(komutu(k, BASA)), /ilk operasyonu değişti/);
    assert.match(String(komutu({ tur: 'plana-al', emirId: 'E1', tezgah: 'T1', baslangic: 10 }, BASA)), /ilk operasyonu değişti/);
  });

  test('diz: kayan emri taşıyan dizme yeniden dizilir, taşımayanın planı durur', () => {
    const diz = (ops: Record<string, unknown>, ek: Partial<DizKomutu> = {}): DizKomutu => ({ tur: 'diz', isler: ['*'], plan: { ops }, onceki: { imza: 'i', n: 0, dataVer: 1 }, kilit: { 'E1.2': { m: 'T1', S: 2, o: 1 } }, saha: { gercek: {}, ops: {} }, ...ek });
    assert.deepEqual(komutu(diz({ 'E1.2': {} }), EKLENDI), { tur: 'diz', isler: ['*'], plan: { ops: { 'E1.2': {} } }, onceki: { imza: '', n: 0, dataVer: 1 } });
    const baska = diz({ 'E2.1': {} }, { kilit: {} });
    assert.deepEqual(komutu(baska, EKLENDI), baska);
    const planDisi = diz({ 'E2.1': {} }, { kilit: {} });
    (planDisi.plan as Record<string, unknown>).fail = ['E1.2'];
    assert.equal((komutu(planDisi, EKLENDI) as DizKomutu).onceki.imza, '');
    const bos = { tur: 'diz', isler: ['*'], plan: null, onceki: { imza: '', n: 0, dataVer: 1 } };
    assert.deepEqual(komutu(diz({}, { plan: null, kilit: {}, gorulen: { ops: { 'E1.2': { S: 5 } } } }), EKLENDI), bos, 'planı düşmüş, farkı duran dizme');
    assert.deepEqual(komutu(diz({}, { plan: null, kilit: {}, yedek: { plan: { ops: { 'E1.3': {} } }, onceki: { imza: 'i', n: 0, dataVer: 1 } } }), EKLENDI), bos, 'yedeği duran dizme');
    assert.deepEqual(komutu(diz({}, { plan: null }), EKLENDI), bos, 'yalnız kilidini kaydırdığı iş');
  });

  test('satırın tabanı ve hesabı aynı anahtarlarla çevrilir; hesaptaki operasyon kalktıysa hesap düşer', () => {
    const hesap = { tur: 'tasi', kural: 2, veri: { 'E1.3': 'v', 'E2.1': 'w' }, ileti: null, isler: [{ isId: 'E1.3', tezgah: 'T1', S: 1 }, { isId: 'E2.1', tezgah: 'T1', S: 4 }], bolme: { adim: 'E1.3', kayit: [] } } as unknown as KomutHesabi;
    const s = satir({ tur: 'tasi', isId: 'E1.3', tezgah: 'T1', baslangic: 1 }, { taban: { yer: { 'E1.2': 'T1|1', 'E1.3': 'T1|3', 'E2.1': 'T2|1' }, ozet: 'o', suren: ['E1.2', 'E2.1'] }, hesap });
    const [y] = ac([s], EKLENDI);
    assert.deepEqual(y!.taban, { yer: { 'E1.3': 'T1|1', 'E1.4': 'T1|3', 'E2.1': 'T2|1' }, ozet: 'o', suren: ['E1.3', 'E2.1'] });
    assert.deepEqual(y!.hesap, { ...hesap, veri: { 'E1.4': 'v', 'E2.1': 'w' }, isler: [{ isId: 'E1.4', tezgah: 'T1', S: 1 }, { isId: 'E2.1', tezgah: 'T1', S: 4 }], bolme: { adim: 'E1.4', kayit: [] } });
    const { bolme: _, ...bolmesiz } = hesap as KomutHesabi & { bolme?: unknown };
    assert.equal(ac([{ ...s, komut: { tur: 'tasi', isId: 'E2.1', tezgah: 'T1', baslangic: 1 }, hesap: bolmesiz as KomutHesabi }], { ...ONCE, E1: { 1: 'a', 2: 'b' } })[0]!.hesap, undefined);
    assert.equal(ac([{ ...s, komut: { tur: 'tasi', isId: 'E2.1', tezgah: 'T1', baslangic: 1 } }], { ...ONCE, E1: { 1: 'a', 2: 'b' } })[0]!.hesap, undefined);
  });
});

describe('5557: kimliklerin saklanması', () => {
  const tasi: TaslakKomutu = { tur: 'tasi', isId: 'E1.2', tezgah: 'T1', baslangic: 10 };

  test('rota taslak açıldığından beri aynıysa satıra kimlik yazılmaz; sonradan değişen yalnız kendi emriyle yazılır ve aynen okunur', () => {
    const l = [satir(tasi), satir({ ...tasi, isId: 'E1.3' }, { adimlar: EKLENDI }), satir({ ...tasi, isId: 'E1.4' }, { adimlar: EKLENDI })];
    const k = taslagiKapat(l, TABAN);
    assert.deepEqual(k.map((s) => s.adimlar), [undefined, { E1: EKLENDI.E1 }, undefined]);
    assert.deepEqual(taslagiAc(k, TABAN, EKLENDI).satirlar.map((s) => (s.komut as { isId: string }).isId), ['E1.3', 'E1.3', 'E1.4']);
  });

  test('operasyonu kalkan satır yazıldığı gibi saklanır: rota eski hâline dönerse yeniden uygulanır', () => {
    const l = ac([satir(tasi), satir({ ...tasi, isId: 'E2.1' })], CIKTI), k = taslagiKapat(l, TABAN);
    assert.equal(l[0]!.kayip, KALKTI);
    assert.equal('kayip' in k[0]!, false);
    const y = taslagiAc(k, TABAN, ONCE).satirlar;
    assert.deepEqual(y.map((s) => [s.komut, s.kayip]), [[tasi, undefined], [{ ...tasi, isId: 'E2.1' }, undefined]]);
  });

  test('emir bir süre listeden çıksa da satır yazıldığı günkü rotayı unutmaz', () => {
    const ara = ac([satir(tasi)], { E2: { 1: 'y', 2: 'x' } }), k = taslagiKapat(ara, TABAN);
    assert.deepEqual(taslagiAc(k, TABAN, EKLENDI).satirlar[0]!.komut, { ...tasi, isId: 'E1.3' });
  });

  test('operasyonu kalkan satırın ardındaki taşıma saklanan hesabıyla değil yeniden hesaplanarak yazılır', () => {
    let hesap = 0;
    const h = { tasima: (_d: unknown, _s: unknown, g: { isId: string; tezgah: string; baslangic: number }) => { hesap++; return { gecerli: true, ileti: null, isler: [{ isId: g.isId, tezgah: g.tezgah, S: g.baslangic, C: g.baslangic + 1, eskiTezgah: 'T1', eskiS: 0, tur: 'tasinan' }] }; }, takvim: () => ({ opNo: {}, bitis: (x: { S: number }) => x.S + 1 }) } as unknown as TaslakHesaplari;
    const c = { D: { siparisler: [{ id: 'E2', urun: 'U' }], urunler: [{ id: 'U', rota: [{ k: '1', opKimlik: 'x', tezgahlar: [{ id: 'T1', sure: 1 }] }] }], tezgahlar: [{ id: 'T1' }], meta: { baslangic: '2026-10-19' } }, plan: { ops: { 'E2.1': { m: 'T1', S: 5, C: 6, seq: 0, order: 'E2' } } }, locks: {}, w: {}, param: {}, simdiISO: '2026-10-19T00:00' };
    const kisi = { kim: 'ORN', sayfa: 'Kokpit', t: Date.parse('2026-10-19T00:00:00Z'), kilitYetkisi: true };
    const l = [satir({ ...tasi, isId: 'E2.1' }, { taban: tabanOf(c) })], [yazili] = tazele(c, l, oynat(c, l, kisi, h));
    assert.notEqual(yazili!.hesap, undefined);
    hesap = 0; oynat(c, [yazili!], kisi, h);
    assert.equal(hesap, 0, 'önünde kalkan satır yokken saklanan hesap kullanılır');
    oynat(c, [{ ...satir(tasi), kayip: KALKTI }, yazili!], kisi, h);
    assert.equal(hesap, 1);
  });

  test('kimliksiz (önceden açılmış) taslağa dokunulmaz', () => {
    const { rota: _, ...taban } = TABAN, { adimlar: __, ...s } = satir(tasi);
    assert.deepEqual(taslagiAc([s] as never, taban, EKLENDI).satirlar[0]!.komut, tasi);
    assert.deepEqual(taslagiAc([s] as never, TABAN, { E2: ONCE.E2! }).satirlar[0]!.komut, tasi, 'bugünkü rotası bilinmeyen emir');
  });

  test('oynatmada operasyonu kalkan satır yazılmaz, öteki satırlar durur', () => {
    const h = { tasima: () => assert.fail('hesaplanmamalı') } as unknown as TaslakHesaplari;
    const c = { D: { siparisler: [{ id: 'E2' }], urunler: [] }, plan: { ops: {} }, locks: {}, w: {}, param: {} };
    const o = oynat(c, ac([satir(tasi), satir({ tur: 'yon', emirId: 'E2', yon: 'geri' })], CIKTI), { kim: 'ORN', sayfa: 'Kokpit', t: 1, kilitYetkisi: true }, h);
    assert.deepEqual(o.hatalar, [KALKTI, null]);
    assert.deepEqual((o.deger as { w: Record<string, unknown> }).w.yonEmir, { E2: 'geri' });
    assert.equal(planiDusur(c, ac([satir(tasi)], CIKTI), { kim: 'ORN', sayfa: 'Kokpit', t: 1, kilitYetkisi: true }, h)[0]!.kayip, KALKTI);
  });
});

describe('5557: taban imzası ve görülen rota', () => {
  const calisma = (r: RotaKimlikleri, p: Record<string, string>) => {
    const id = (op: string) => `E1.${Object.keys(r.E1!).find((k) => r.E1![k] === op)!}`;
    const her = <T>(v: T) => Object.fromEntries(Object.values(p).map((op) => [id(op), v]));
    return {
      D: { siparisler: Object.keys(r).map((e) => ({ id: e, urun: `U-${e}` })), urunler: Object.entries(r).map(([e, x]) => ({ id: `U-${e}`, rota: Object.entries(x).map(([k, op]) => ({ k, opKimlik: op })) })) },
      plan: { ops: { ...her({ m: 'T1', S: 1 }), [id(Object.values(p)[0]!).replace('.', '.b')]: { m: 'T1', S: 2 } } }, locks: her({ m: 'T1', S: 1 }), elleBol: her([{ adet: 6, m: 'T1' }, { adet: 4, m: 'T2' }]),
      w: { adimEk: her({ ekSaat: 1, bitis0: 3 }), adimBekle: her({ kadar: 5, neden: 'kisi' }), istSira: { T1: Object.values(p).map(id) } }, param: {},
    };
  };

  test('kimse dokunmadıysa çevrilen imza bugünküdür (T8b); her alan ayrı ayrı çevrilir', () => {
    const p = { 1: 'b', 2: 'c' }, a = calisma(ONCE, p), b = calisma(EKLENDI, p);
    assert.equal(digerDegisiklikleri(imza(a), imza(b)).bos, false);
    const y = imzaCevir(imza(a), rotaKimlikleri(a), rotaKimlikleri(b));
    assert.deepEqual(y, imza(b));
    assert.equal(digerDegisiklikleri(y, imza(b)).bos, true);
    assert.deepEqual(bugunkuOps(a, rotaKimlikleri(b)).plan.ops, b.plan.ops);
  });

  test('yazıldığı günkü rotada olmayan anahtar bugün başka operasyonunsa ona yapışmaz', () => {
    const i = { ...imza({}), yer: { 'E1.4': 'T1|1', 'E1.9': 'T1|2' } };
    assert.deepEqual(imzaCevir(i, ONCE, EKLENDI).yer, { 'E1.9': 'T1|2' });
  });

  test('rotadan çıkan operasyonun yeri, kilidi ve sırası imzadan düşer', () => {
    const a = calisma(ONCE, { 1: 'b' }), y = imzaCevir(imza(a), ONCE, CIKTI);
    assert.deepEqual([y.yer, y.kilit, y.adimEk, y.adimBekle, y.elleBol, y.istSira], [{}, {}, {}, {}, {}, {}]);
  });

  test('görülen rota: anahtarı kaymış emir eskidir; sona eklenen operasyon, bilinmeyen emir ve kimliksiz istek değildir', () => {
    const c = calisma(EKLENDI, { 1: 'b' });
    assert.equal(gorulenRotaEskiMi({ E1: ONCE.E1! }, c), true);
    assert.equal(gorulenRotaEskiMi({ E1: EKLENDI.E1!, E2: ONCE.E2! }, c), false);
    assert.equal(gorulenRotaEskiMi({ E1: { 1: 'a' }, E9: { 1: 'z' } }, c), false);
    assert.equal(gorulenRotaEskiMi(undefined, c), false);
    assert.deepEqual([...kayanEmirler(ONCE, CIKTI)], ['E1']);
  });
});
