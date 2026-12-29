import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tekIsKaynagi } from './girdi/kaynaklar-kurallar.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { tasimaItmesi, type BagTuru, type TasimaGirdisi, type TasimaIsi, type TasimaSonucu } from './tasima-kurallar.ts';

// 5543: aynı emrin iki operasyonu aynı tezgâhtaysa yer kaplar. Takvim kesintisizdir (iş t'de başlar, süresi kadar sürer). Veriler uydurmadır.
interface Kur { m: string; S: number; d: number; lot?: number; sabit?: boolean; fas?: boolean; kilitli?: boolean; neden?: TasimaIsi['neden'] }
function girdi(l: Record<string, Kur>, bag: Record<string, [string, BagTuru][]> = {}, ek: Partial<TasimaGirdisi> = {}): TasimaGirdisi {
  const isler = new Map<string, TasimaIsi>(Object.entries(l).map(([id, k]) => {
    const [job, op] = id.split('.') as [string, string];
    return [id, { id, job, opNo: op.split('~')[0]!, m: k.m, S: k.S, C: k.S + k.d, lot1: k.S + (k.lot ?? k.d), sabit: k.sabit ?? false, fas: k.fas ?? false, kilitli: k.kilitli ?? false, ...(k.neden === undefined ? {} : { neden: k.neden }) }];
  }));
  return {
    isler, onculler: new Map(Object.entries(bag)), simdi: 0, donuk: 0, ufuk: 1000, tasimaSaat: 0,
    yer: (id, _m, t) => { const k = l[id]!; return { S: t, C: t + k.d, lot1: t + (k.lot ?? k.d) }; }, saatMetni: String, tezgahAdi: (m) => `Tezgah ${m}`, ...ek,
  };
}
const yerler = (r: TasimaSonucu): Record<string, number> => { assert.ok(r.gecerli, r.ileti ?? ''); return Object.fromEntries(r.isler.map((i) => [i.isId, i.S])); };
// Taşımadan sonra aynı kaynakta üst üste duran çiftler. Bölünmüş adımın payları ve fason sayılmaz.
const adimi = (id: string): string => id.split('~')[0]!;
function ustUste(g: TasimaGirdisi, r: TasimaSonucu): string[] {
  const yeni = new Map((r.gecerli ? r.yerler ?? [] : []).map((y) => [y.isId, { m: y.tezgah, S: y.S, C: y.C }]));
  const l = [...g.isler.values()].filter((i) => !i.fas).map((i) => ({ id: i.id, sabit: i.sabit, ...(yeni.get(i.id) ?? { m: i.m, S: i.S, C: i.C }) }));
  return l.flatMap((a, n) => l.slice(n + 1).filter((b) => adimi(a.id) !== adimi(b.id) && !(a.sabit && b.sabit) && tekIsKaynagi(a.m) === tekIsKaynagi(b.m) && a.S < b.C - 1e-6 && a.C > b.S + 1e-6).map((b) => `${a.id}/${b.id}`));
}

describe('aynı emrin operasyonu tezgâhta yer kaplar (5543)', () => {
  const iki = (ek: Partial<Kur> = {}) => ({ 'E1.10': { m: 'M1', S: 10, d: 6, ...ek }, 'E1.20': { m: 'M2', S: 40, d: 4 } });
  test('A1-A3: bağımsız kardeşin içine bırakılan arkasına oturur; önüne ya da aynı ana bırakılınca kardeş kayar ve ileti onu yazar', () => {
    assert.deepEqual(yerler(tasimaItmesi(girdi(iki()), 'E1.20', 'M1', 12)), { 'E1.20': 16 });
    for (const [S, kardes] of [[8, 12], [10, 14]] as const) {
      const r = tasimaItmesi(girdi(iki()), 'E1.20', 'M1', S);
      assert.deepEqual(yerler(r), { 'E1.20': S, 'E1.10': kardes });
      assert.equal(r.ileti, 'OP 10 ileri itildi.');
    }
    assert.equal(tasimaItmesi(girdi(iki()), 'E1.20', 'M1', 20).ileti, null);
  });

  test('A4, Risk Ş4: duran kardeş kaymaz; taşınan arkasına oturur, ileti hangi operasyonun neden durduğunu yazar', () => {
    for (const [ek, neden] of [[{ kilitli: true }, 'elle kilitli'], [{ sabit: true, neden: 'basladi' }, 'başlamış'], [{ sabit: true, neden: 'geride' }, 'saati geçmiş'], [{ sabit: true, neden: 'donuk' }, 'dondurulmuş bölgede']] as const) {
      const r = tasimaItmesi(girdi(iki(ek)), 'E1.20', 'M1', 8);
      assert.deepEqual(yerler(r), { 'E1.20': 16 });
      assert.equal(r.ileti, `OP 10 ${neden}, yerinde kaldı; OP 20 dolu yerin arkasındaki boşluğa, 16 saatine yerleşti.`);
    }
  });

  test('A5: akışlı öncül aynı tezgâhtaysa taşınan onun bitişini bekler, öncül yerinden oynamaz; başka tezgâhtaysa ilk parti yeter', () => {
    const l = { 'E1.10': { m: 'M1', S: 10, d: 6, lot: 1 }, 'E1.20': { m: 'M2', S: 40, d: 8 } }, bag: Record<string, [string, BagTuru][]> = { 'E1.20': [['E1.10', 'o']] };
    assert.deepEqual(yerler(tasimaItmesi(girdi(l, bag), 'E1.20', 'M1', 12)), { 'E1.20': 16 });
    assert.deepEqual(yerler(tasimaItmesi(girdi(l, bag), 'E1.20', 'M3', 12)), { 'E1.20': 12 });
    // Öncül taşınınca aynı tezgâhtaki ardıl onun bitişine itilir.
    assert.deepEqual(yerler(tasimaItmesi(girdi({ ...l, 'E1.20': { m: 'M1', S: 16, d: 8 } }, bag), 'E1.10', 'M1', 12)), { 'E1.10': 12, 'E1.20': 18 });
  });

  test('A6: bağımsız kardeş başka tezgâhtaysa kımıldamaz', () => {
    assert.deepEqual(yerler(tasimaItmesi(girdi({ ...iki(), 'E1.30': { m: 'M3', S: 10, d: 6 } }), 'E1.20', 'M3', 8)), { 'E1.20': 8, 'E1.30': 12 });
  });

  test('Risk Ş1: dolaylı öncül kaydırılmaz, zincirde de dallı rotada da; taşınan onun arkasına oturur', () => {
    // 20 fasonda; 30, 10'un tezgâhına ve önüne bırakılır.
    const l = { 'E1.10': { m: 'M1', S: 10, d: 6 }, 'E1.20': { m: 'F', S: 16, d: 4, fas: true }, 'E1.30': { m: 'M2', S: 40, d: 4 } };
    const z = yerler(tasimaItmesi(girdi(l, { 'E1.20': [['E1.10', 'b']], 'E1.30': [['E1.20', 'b']] }), 'E1.30', 'M1', 8));
    assert.equal(z['E1.10'], undefined); assert.ok(z['E1.30']! >= 20);
    // 40, iki dalın birleştiği yer: 10 -> 20 -> 40 ve 30 -> 40; 10'un önü şimdiyle kapalı.
    const d = girdi({ 'E1.10': { m: 'M1', S: 0, d: 6, sabit: true }, 'E1.20': { m: 'M2', S: 6, d: 4, sabit: true }, 'E1.30': { m: 'M3', S: 0, d: 2, sabit: true }, 'E1.40': { m: 'M4', S: 40, d: 4 } },
      { 'E1.20': [['E1.10', 'o']], 'E1.40': [['E1.20', 'o'], ['E1.30', 'b']] });
    const r = tasimaItmesi(d, 'E1.40', 'M1', 2); assert.deepEqual(ustUste(d, r), []); assert.deepEqual(Object.keys(yerler(r)), ['E1.40']);
  });

  test('A7, Risk Ş2: kayan kardeşin ardılı ve arkasındaki başka emir de kayar; ufka sığmazsa ya da ardıl başlamışsa hiçbir şey yazılmaz', () => {
    const l = { ...iki(), 'E1.30': { m: 'M3', S: 16, d: 5 }, 'E2.10': { m: 'M1', S: 16, d: 3 } }, bag: Record<string, [string, BagTuru][]> = { 'E1.30': [['E1.10', 'b']] };
    // Kardeş 12'den sonraki boş yere oturur: E2 16-19 dolu, altı saat ancak 19'da sığar.
    assert.deepEqual(yerler(tasimaItmesi(girdi(l, bag), 'E1.20', 'M1', 8)), { 'E1.20': 8, 'E1.10': 19, 'E1.30': 25 });
    assert.deepEqual(tasimaItmesi(girdi(l, bag, { ufuk: 26 }), 'E1.20', 'M1', 8), { gecerli: false, isler: [], ileti: 'OP 30 sığmıyor: plan en geç 26 tarihine kadar uzanıyor; taşıma yapılmadı.' });
    const r = tasimaItmesi(girdi({ ...l, 'E1.30': { m: 'M3', S: 16, d: 5, sabit: true, neden: 'basladi' } }, bag), 'E1.20', 'M1', 8);
    assert.equal(r.gecerli, false); assert.match(r.ileti!, /OP 30 başlamış; yeri değişmez/);
  });

  test('A8: aynı kişinin iki el tezgâhı tek yerdir, kardeş orada da kayar', () => {
    const g = girdi({ 'E1.10': { m: 'kisi-1-1', S: 10, d: 6 }, 'E1.20': { m: 'M2', S: 40, d: 4 } });
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.20', 'kisi-1-2', 8)), { 'E1.20': 8, 'E1.10': 12 });
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.20', 'kisi-2-1', 8)), { 'E1.20': 8 });
  });

  test('Test 1: bölünmüş kardeşin yalnız o tezgâhtaki payı kayar; aynı operasyonun payları birbirini kaydırmaz', () => {
    const l = { 'E1.20~1': { m: 'M1', S: 10, d: 6 }, 'E1.20~2': { m: 'M2', S: 10, d: 6 }, 'E1.30': { m: 'M3', S: 40, d: 4 } };
    assert.deepEqual(yerler(tasimaItmesi(girdi(l), 'E1.30', 'M1', 8)), { 'E1.30': 8, 'E1.20~1': 12 });
    assert.deepEqual(yerler(tasimaItmesi(girdi(l), 'E1.20~1', 'M3', 38)), { 'E1.20~1': 38, 'E1.30': 44 });
    assert.deepEqual(yerler(tasimaItmesi(girdi(l), 'E1.20~1', 'M2', 8)), { 'E1.20~1': 8 });
  });

  test('Test 2: iki kardeşin önüne bırakılınca ikisi de sırasıyla kayar; biri kilitliyse taşınan onun arkasına, öteki de taşınanın arkasına oturur', () => {
    const l = { 'E1.10': { m: 'M1', S: 10, d: 3 }, 'E1.20': { m: 'M1', S: 13, d: 1 }, 'E1.30': { m: 'M2', S: 40, d: 6 } };
    // Kısa olan (20), 10'un önündeki dar yere girip sırayı bozmaz.
    const r = tasimaItmesi(girdi(l), 'E1.30', 'M1', 9);
    assert.deepEqual(yerler(r), { 'E1.30': 9, 'E1.10': 15, 'E1.20': 18 }); assert.equal(r.ileti, 'OP 10, OP 20 ileri itildi.');
    assert.deepEqual(yerler(tasimaItmesi(girdi({ ...l, 'E1.10': { m: 'M1', S: 10, d: 3, kilitli: true } }), 'E1.30', 'M1', 9)), { 'E1.30': 13, 'E1.20': 19 });
    assert.deepEqual(yerler(tasimaItmesi(girdi({ ...l, 'E1.20': { m: 'M1', S: 13, d: 1, kilitli: true } }), 'E1.30', 'M1', 9)), { 'E1.30': 14 });
  });

  test('Test 3: kardeşin arkası kilitli ya da başlamış işle doluysa onların arkasındaki boşluğa oturur, onlar kımıldamaz', () => {
    const g = girdi({ ...iki(), 'E2.10': { m: 'M1', S: 16, d: 4, kilitli: true }, 'E3.10': { m: 'M1', S: 21, d: 4, sabit: true } });
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.20', 'M1', 8)), { 'E1.20': 8, 'E1.10': 25 });
  });

  test('Test 4: fason yer kaplamaz: aynı firmadaki iki adım üst üste kalır, akışlı bağda da ilk bitişe göre bugünkü gibi', () => {
    const g = girdi({ 'E1.10': { m: 'F', S: 10, d: 6, fas: true }, 'E1.20': { m: 'F', S: 12, d: 6, fas: true }, 'E1.30': { m: 'M1', S: 40, d: 4 } });
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.30', 'M1', 20)), { 'E1.30': 20 });
  });

  test('A1: rastgele atölyelerde, her bağ türünde, taşımadan sonra aynı tezgâhta hiçbir iki iş üst üste değildir; öncül itilmez', () => {
    let tasima = 0, kayan = 0, red = 0;
    for (let tohum = 1; tohum <= 1500; tohum++) {
      const r = rastgele(tohum), tam = (n: number) => Math.floor(r() * n), l: Record<string, Kur> = {}, bag: Record<string, [string, BagTuru][]> = {}, dolu = new Map<string, number>();
      const makineler = ['M1', 'M2', 'kisi-1-1', 'kisi-1-2'];
      for (let j = 0, n = 2 + tam(3); j < n; j++) {
        let t = tam(8);
        for (let i = 0, k = 2 + tam(4); i < k; i++) {
          const id = `E${String(j)}.${String((i + 1) * 10)}`, m = makineler[tam(4)]!, d = 1 + tam(9), fas = r() < 0.05, S = Math.max(t, fas ? 0 : dolu.get(tekIsKaynagi(m)) ?? 0) + tam(4), z = r();
          l[id] = { m: fas ? 'F' : m, S, d, lot: 1 + tam(d), fas, sabit: S < 6 && r() < 0.3, kilitli: r() < 0.1 };
          if (!fas) dolu.set(tekIsKaynagi(m), S + d);
          if (i > 0 && z < 0.6) bag[id] = [[`E${String(j)}.${String(i * 10)}`, z < 0.3 ? 'o' : 'b']];
          t = S + (bag[id] === undefined ? 0 : d);
        }
      }
      const g = girdi(l, bag), adaylar = Object.keys(l).filter((id) => !l[id]!.fas && !l[id]!.sabit);
      for (let n = 0; n < 6 && adaylar.length > 0; n++) {
        const x = adaylar[tam(adaylar.length)]!, y = l[adaylar[tam(adaylar.length)]!]!, S = y.S + tam(y.d * 4) / 4 - (r() < 0.3 ? 1 : 0); if (S < 0) continue;
        const s = tasimaItmesi(g, x, y.m, S), ne = `tohum ${String(tohum)}: ${x} -> ${y.m} ${String(S)}`;
        tasima++; if (!s.gecerli) { red++; assert.deepEqual(s.isler, [], ne); continue; }
        assert.deepEqual(ustUste(g, s), [], ne);
        const yeri = new Map(s.isler.map((i) => [i.isId, i]));
        for (let k = [...(bag[x] ?? [])]; k.length > 0; k = k.flatMap(([p]) => bag[p] ?? [])) for (const [p] of k) assert.notEqual(yeri.get(p)?.tur, 'itilen', `${ne}: öncül ${p} itildi`);
        if (s.isler.some((i) => i.tur === 'itilen' && !(bag[i.isId] ?? []).some(([p]) => yeri.has(p)))) kayan++;
        for (const i of s.isler) if (i.isId !== x) assert.ok(!l[i.isId]!.sabit, `${ne}: başlamış iş oynadı`);
      }
    }
    assert.ok(tasima > 5000 && kayan > 150 && red < tasima / 3, `${String(tasima)} taşıma, ${String(kayan)} bağsız kayan, ${String(red)} ret`);
  });
});
