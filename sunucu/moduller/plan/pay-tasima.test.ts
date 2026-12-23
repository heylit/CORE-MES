import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isleriKaydirGovdesi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import { isleriKaydir, isTasi } from './atolye-komutlari-kurallar.ts';
import { calismaIsleri } from './planlama-kurallar.ts';
import { KARDES_TEZGAHI, tasimaHesabi, tasimaHesaplayici } from './tasima.ts';

const GUN = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
const adim = (k: string, tezgahlar: string[], ek: Record<string, unknown> = {}) => ({ k, ad: `OP ${k}`, tezgahlar: tezgahlar.map((id) => ({ id, cevrim: 60, ayar: 0 })), transfer: 1, bag: [], ...ek });
const calisma = (ops: Record<string, unknown>, ek: Record<string, unknown> = {}, rota = [adim('10', ['T1', 'T2', 'T3'])]) => ({
  surum: 2, dataVer: 1, down: [], ekMesai: [], locks: {}, gercek: {}, kapali: [], olaylar: [],
  w: { famK: 0.3, mat: 'uyari', dondurma: 0 }, param: { tampon: false, tamponZ: 0, acilPay: 0 },
  D: {
    meta: { ad: 'Ornek', baslangic: '2026-01-05' }, ayarlar: {}, vardiyalar: [{ id: 'V1', bas: '08:00', bit: '16:00' }],
    calismaGunleri: Object.fromEntries(GUN.map((g, i) => [g, i < 5 ? ['V1'] : []])), tatiller: [],
    tezgahlar: [{ id: 'T1', grup: 'G' }, { id: 'T2', grup: 'G' }, { id: 'T3', grup: 'G' }], personel: [], malzemeler: [],
    urunler: [{ id: 'U', rota }],
    siparisler: [{ id: 'S1', urun: 'U', adet: 4, termin: null }],
  },
  plan: { dataVer: 1, ops },
  ...ek,
});
const pay = (no: number, n: number, adet: number, ek: Record<string, unknown> = {}) => ({ pay: { no, n, asil: 'S1.10', adet, ...ek } });
const op = (m: string, S: number, ek: Record<string, unknown> = {}) => ({ job: 'S1', m, S, C: S + 2, lot1: S + 1, act: 0, done: 0, fas: 0, ...ek });
const ozet = (r: ReturnType<typeof tasimaHesabi>) => Object.fromEntries(r.isler.map((i) => [i.isId, [i.tezgah, i.S, i.C, i.tur]]));

const KISI = { kim: 'Deneme Planlamaci', sayfa: 'Planlama atölyesi', t: Date.parse('2026-01-05T08:00:00') };
const yazilan = (r: ReturnType<typeof isTasi>) => { assert.ok('deger' in r, JSON.stringify(r)); return r.deger as Record<string, unknown> & { locks: Record<string, unknown>; elleBol?: Record<string, unknown> }; };

describe('bölünmüş adımın payını taşıma (3791)', () => {
  const bol = { 'S1.10': [{ adet: 2, m: 'T1' }, { adet: 2, m: 'T2' }] };
  const elleOps = { 'S1.10': { ...op('T1', 8), ...pay(1, 2, 2, { elle: 1 }) }, 'S1.10~2': { ...op('T2', 8), ...pay(2, 2, 2, { elle: 1 }) } };

  test('elle bölünmüş adımın payı aynı tezgâhta başka saate taşınır: yalnız o payın kilidi yazılır, bölme kaydı değişmez', () => {
    const c = calisma(elleOps, { elleBol: bol });
    for (const [id, m] of [['S1.10~2', 'T2'], ['S1.10', 'T1']] as const) {
      const r = tasimaHesabi(c, 8, { isId: id, tezgah: m, baslangic: 12 });
      assert.deepEqual(ozet(r), { [id]: [m, 12, 14, 'tasinan'] });
      const d = yazilan(isTasi(c, { isId: id, tezgah: m, baslangic: 12 }, KISI, tasimaHesabi));
      assert.deepEqual(d.locks, { [id]: { m, S: 12 } });
      assert.deepEqual(d.elleBol, bol);
    }
  });

  test('elle bölünmüş payı başka tezgâha taşımak bölme kaydındaki o payın tezgâhını değiştirir; diğer pay ve kilidi yerinde kalır', () => {
    const c = calisma(elleOps, { elleBol: bol, locks: { 'S1.10': { m: 'T1', S: 20 } } });
    const r = tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 });
    assert.equal(r.gecerli, true, r.ileti ?? '');
    assert.deepEqual(ozet(r), { 'S1.10~2': ['T3', 12, 14, 'tasinan'] });
    const d = yazilan(isTasi(c, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 }, KISI, tasimaHesabi));
    assert.deepEqual(d.elleBol, { 'S1.10': [{ adet: 2, m: 'T1' }, { adet: 2, m: 'T3' }] });
    assert.deepEqual(d.locks, { 'S1.10': { m: 'T1', S: 20 }, 'S1.10~2': { m: 'T3', S: 12 } });
  });

  test('4836: adımın iki payı tek komutta kayar: ikisi de kendi tezgâhında kilitlenir, bölme kaydı aynı kalır; ret payın kimliğini söyler', () => {
    const c = calisma(elleOps, { elleBol: bol });
    const l = [{ isId: 'S1.10', tezgah: 'T1', baslangic: 12 }, { isId: 'S1.10~2', tezgah: 'T2', baslangic: 12 }];
    assert.ok(isleriKaydirGovdesi.safeParse({ calismaSurumu: 1, adimlar: l }).success);
    const d = yazilan(isleriKaydir(c, l, KISI, tasimaHesaplayici()));
    assert.deepEqual(d.locks, { 'S1.10': { m: 'T1', S: 12 }, 'S1.10~2': { m: 'T2', S: 12 } });
    assert.deepEqual(d.elleBol, bol);
    const r = isleriKaydir(c, [l[0]!, { ...l[1]!, tezgah: 'T9' }], KISI, tasimaHesaplayici());
    assert.ok('hata' in r && r.reddedilen === 'S1.10~2');
  });

  test('rotada paralel böl payı taşınınca bölme elle bölmeye döner (kayıt yoksa kilit adımı tek parçaya indirirdi)', () => {
    const ops = { 'S1.10': { ...op('T1', 8), ...pay(1, 2, 2) }, 'S1.10~2': { ...op('T2', 8), ...pay(2, 2, 2) } };
    const d = yazilan(isTasi(calisma(ops), { isId: 'S1.10', tezgah: 'T1', baslangic: 12 }, KISI, tasimaHesabi));
    assert.deepEqual(d.elleBol, bol);
    assert.deepEqual(d.locks, { 'S1.10': { m: 'T1', S: 12 } });
  });

  test('rotada olmayan tezgâh reddedilir; başlamış payın tezgâhı değişmez, saati kayabilir', () => {
    const r = tasimaHesabi(calisma(elleOps, { elleBol: bol }), 8, { isId: 'S1.10~2', tezgah: 'T9', baslangic: 12 });
    assert.equal(r.gecerli, false);
    const suren = { ...elleOps, 'S1.10': { ...elleOps['S1.10'], act: 1 } };
    const t = tasimaHesabi(calisma(suren, { elleBol: bol }), 8, { isId: 'S1.10', tezgah: 'T2', baslangic: 12 });
    assert.equal(t.gecerli, false);
    assert.match(t.ileti ?? '', /tezgâhı bölmede kalır/);
  });

  test('bölünmemiş işin taşınması bölme kaydı yazmaz', () => {
    const r = tasimaHesabi(calisma({ 'S1.10': op('T1', 8) }), 8, { isId: 'S1.10', tezgah: 'T1', baslangic: 12 });
    assert.equal(r.gecerli, true);
    assert.equal('bolme' in r, false);
  });

  // 3734/3749: taşınan payın yeni tezgâhı bölme kaydında da yazılı olduğundan canlıya alma payı kaydıyla eşler; uyarı çıkmaz, pay adedi korunur.
  test('taşınan pay canlıya alınır: pay adetleri bölme kaydından, yeni tezgâh ve saatiyle', () => {
    const c = calisma(elleOps, { elleBol: bol });
    const d = yazilan(isTasi(c, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 }, KISI, tasimaHesabi));
    // Canlıya alma tezgâhı sayı kimliğiyle okur (calismaKaynagi); deneme tezgâhları T1, T2... burada 101, 102... olur.
    const sayi = (m: string): string => m.replace('T', '10');
    const elle = new Map([['S1.10', (d.elleBol!['S1.10'] as { adet: number; m: string }[]).map((x) => ({ adet: x.adet, m: sayi(x.m) }))]]);
    const r = calismaIsleri([{ id: 'S1.10', m: sayi('T1'), S: 8, C: 10, bitti: false }, { id: 'S1.10~2', m: sayi('T3'), S: 12, C: 14, bitti: false }], { 'S1.10': 'E1|10' }, new Set(['E1|10']), elle, new Map([['E1|10', 4]]));
    assert.deepEqual(r.uyarilar, []);
    assert.deepEqual(r.yazilamaz, []);
    assert.deepEqual(r.yazilacak.map((y) => [y.parca?.no, y.parca?.adet, y.S, y.C]), [[1, 2, 8, 10], [2, 2, 12, 14]]);
  });

  // Risk N1: sayım tezgâh anahtarıyla paylaştırılır; sayımsız pay sayımı olan kardeşin tezgâhına konursa plan eksik kurulurdu.
  test('başlamış adımda sayımsız payı sayımı olan kardeşin tezgâhına taşımak reddedilir; başka tezgâh ve aynı tezgâhta saat serbest', () => {
    const suren = { 'S1.10': { ...op('T1', 8, { act: 1 }), ...pay(1, 2, 2, { elle: 1, sayilan: 1 }) }, 'S1.10~2': { ...op('T2', 8), ...pay(2, 2, 2, { elle: 1 }) } };
    const c = calisma(suren, { elleBol: bol, gercek: { 'S1.10': { m: 'T1', S: 8, C: null, n: 1 } } });
    const r = tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T1', baslangic: 12 });
    assert.equal(r.gecerli, false);
    assert.equal(r.ileti, KARDES_TEZGAHI);
    assert.equal(tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 }).gecerli, true);
    assert.equal(tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T2', baslangic: 12 }).gecerli, true);
    // Başlamamış adımda aynı tezgâhta iki pay serbest.
    assert.equal(tasimaHesabi(calisma(elleOps, { elleBol: bol }), 8, { isId: 'S1.10~2', tezgah: 'T1', baslangic: 12 }).gecerli, true);
  });

  // Test2 E1: sayımı olan ama çalışmayan (act 0) pay da başka tezgâha taşınmaz.
  test('sayımı olan pay (sayilan > 0, act 0) başka tezgâha taşınmaz; aynı tezgâhta saati kayar', () => {
    const ops = { ...elleOps, 'S1.10~2': { ...elleOps['S1.10~2'], ...pay(2, 2, 2, { elle: 1, sayilan: 1 }) } };
    const c = calisma(ops, { elleBol: bol });
    const r = tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 });
    assert.equal(r.gecerli, false);
    assert.match(r.ileti ?? '', /tezgâhı bölmede kalır/);
    assert.equal(tasimaHesabi(c, 8, { isId: 'S1.10~2', tezgah: 'T2', baslangic: 12 }).gecerli, true);
  });

  // Test2 E2: geri listesi uygulanınca kilit ve bölme kaydı eski haline döner (kayıt yoksa anahtar silinir, vardı ise eski değer).
  const geriUygula = (deger: Record<string, unknown>, geri: { yol: string[]; id?: string; once?: unknown }[]): Record<string, unknown> => {
    const y = structuredClone(deger);
    for (const g of geri) {
      const kap = (y[g.yol[0]!] ?? {}) as Record<string, unknown>;
      if (g.once === undefined) delete kap[g.id!]; else kap[g.id!] = g.once;
      y[g.yol[0]!] = kap;
    }
    return y;
  };
  const sonGeri = (d: Record<string, unknown>) => (d['bekleyen'] as { geri: { yol: string[]; id?: string; once?: unknown }[] }[]).at(-1)!.geri;
  test('geri listesi: bölme kaydı vardı → eski kayıt ve eski kilitler döner', () => {
    const c = calisma(elleOps, { elleBol: bol, locks: { 'S1.10': { m: 'T1', S: 20 } } });
    const d = yazilan(isTasi(c, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 }, KISI, tasimaHesabi));
    assert.notDeepEqual(d.elleBol, bol);
    const geri = geriUygula(d, sonGeri(d));
    assert.deepEqual(geri['elleBol'], bol);
    assert.deepEqual(geri['locks'], { 'S1.10': { m: 'T1', S: 20 } });
  });
  test('geri listesi: bölme kaydı yoktu (rotada paralel böl) → elleBol anahtarı silinir, kilit silinir', () => {
    const ops = { 'S1.10': { ...op('T1', 8), ...pay(1, 2, 2) }, 'S1.10~2': { ...op('T2', 8), ...pay(2, 2, 2) } };
    const d = yazilan(isTasi(calisma(ops), { isId: 'S1.10', tezgah: 'T1', baslangic: 12 }, KISI, tasimaHesabi));
    assert.deepEqual(d.elleBol, bol);
    const geri = geriUygula(d, sonGeri(d));
    assert.deepEqual(geri['elleBol'], {});
    assert.deepEqual(geri['locks'], {});
  });

  // Test2 E3: kilit zaten istenen yerdeyse yalnız bölme kaydı değişir; yazım yine yapılır ve geri listesi yalnız bölmeyi taşır.
  test('kilit değişmeden yalnız bölme kaydı değişen yazım yazılır', () => {
    const c = calisma(elleOps, { elleBol: bol, locks: { 'S1.10~2': { m: 'T3', S: 12 } } });
    const r = isTasi(c, { isId: 'S1.10~2', tezgah: 'T3', baslangic: 12 }, KISI, tasimaHesabi);
    assert.equal('deger' in r && r.degisti, true);
    const d = yazilan(r);
    assert.deepEqual(d.elleBol, { 'S1.10': [{ adet: 2, m: 'T1' }, { adet: 2, m: 'T3' }] });
    assert.deepEqual(d.locks, { 'S1.10~2': { m: 'T3', S: 12 } });
    assert.deepEqual(sonGeri(d), [{ yol: ['elleBol'], id: 'S1.10', once: bol['S1.10'] }]);
  });
});
