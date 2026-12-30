import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { degerlendirmeYap } from './degerlendirme.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { kaldirilanKilitler, kilitliRotaFarkliMi } from './planlama-kurallar.ts';
import { atolyeKur } from './rastgele-atolye-ortak.test.ts';

// 5557: emrin rotası değişince Kokpit çalışmasındaki elle ayarlar aynı operasyonda kalır. Veriler uydurmadır. Karşılaştırma iş anahtarıyla
// değil operasyon kimliğiyle yapılır; anahtarla yapılsaydı test hatayla birlikte kayardı.
const AN = Date.parse('2026-10-19T09:00:00+03:00');
type N = Record<string, ReturnType<typeof JSON.parse>>;
type Degisim = 'araya' | 'basa' | 'cikan' | 'yer' | 'sure';
const kimlikli = (a: N): N => { let n = 5000; for (const r of Object.values(a.kayit.routes) as N[]) for (const s of r.steps) s.operasyonId = ++n; return a; };
const sirali = (r: N): N[] => [...r.steps as N[]].sort((p, q) => p.seq - q.seq);

function adimlariDegistir(adimlar: N[], ne: Degisim): N[] {
  const l = adimlar, yeni = { ...structuredClone(l[0]!), id: 'yeni', operasyonId: 9999, opNo: 999 };
  const sira: N[] = ne === 'araya' ? [l[0]!, yeni, ...l.slice(1)] : ne === 'basa' ? [yeni, ...l] : ne === 'cikan' ? l.filter((_, i) => i !== 1) : ne === 'yer' ? [l[1]!, l[0]!, ...l.slice(2)] : l;
  return sira.map((x, i) => ({ ...x, seq: (i + 1) * 10, ...(ne === 'sure' ? { setup: Number(x.setup) + 5 } : {}) }));
}
function rotaDegistir(a: N, urun: string, ne: Degisim): N {
  const b = structuredClone(a);
  b.kayit.routes[urun].steps = adimlariDegistir(sirali(b.kayit.routes[urun]), ne);
  return b;
}
const oku = (a: N, calisma: N): N => planGirdisi({ ...a, calisma } as never)!.S;

// Bütün iş anahtarlı alanlar operasyon kimliğiyle: "alan|emir|operasyon|pay" -> değer. Kimliği bulunamayan anahtar olduğu gibi yazılır.
function dokum(S: N, yalniz?: string): Record<string, unknown> {
  const rota = new Map((S.D.siparisler as N[]).map((s) => [String(s.id), (S.D.urunler as N[]).find((u) => u.id === s.urun)?.rota as N[] | undefined]));
  const op = (id: string): string => {
    const i = id.lastIndexOf('.'), e = id.slice(0, i), [k = '', pay = ''] = id.slice(i + 1).split('~'), b = k.startsWith('b') ? 'b' : '';
    return `${e}|${b}${String(rota.get(e)?.find((x) => String(x.k) === k.slice(b.length))?.opKimlik ?? `?${k}`)}|${pay}`;
  };
  const l: [string, unknown][] = [], anahtar = (ad: string, x: N | undefined, v = (y: unknown): unknown => y) => { for (const [id, y] of Object.entries(x ?? {})) l.push([`${ad}|${op(id)}`, v(y)]); };
  for (const ad of ['locks', 'pref', 'elleBol', 'gercek']) anahtar(ad, S[ad]);
  for (const ad of ['adimEk', 'adimBekle', 'durdurulan']) anahtar(`w.${ad}`, S.w[ad]);
  for (const ad of ['fasonTermin', 'fasonRef', 'fasonKarar']) anahtar(`D.${ad}`, S.D[ad]);
  for (const [m, x] of Object.entries(S.w.istSira ?? {})) l.push([`istSira|${m}`, (x as string[]).map(op)]);
  for (const ev of S.olaylar ?? []) l.push([`olay|${String(ev.tip)}|${ev.tip === 'sureOp' ? op(ev.id) : ''}`, ev.oran ?? null]);
  anahtar('ops', S.plan?.ops, (y) => { const r = y as N; return { S: r.S, m: r.m, id: op(r.id), r: r.why?.r?.includes('.') ? op(r.why.r) : r.why?.r, asil: r.pay ? op(r.pay.asil) : null }; });
  l.push(['fail', (S.plan?.fail ?? []).map(op).sort()]);
  anahtar('failNeden', S.plan?.failNeden, (y) => { const r = y as N; return { ...r, oncul: r.oncul ? op(r.oncul) : undefined }; });
  for (const b of S.bekleyen ?? []) {
    anahtar(`kayan|${b.id}`, b.kayan);
    for (const g of b.geri ?? []) {
      const tam = `${(g.yol as string[]).join('.')}.${String(g.id ?? '')}`;
      if (/^(locks|elleBol|pref)\./.test(tam)) l.push([`geri|${b.id}|${g.yol[0]}|${op(g.id)}`, g.once ?? null]);
      else if (tam === 'w.istSira') for (const [m, x] of Object.entries(g.once)) l.push([`geri|${b.id}|istSira|${m}`, (x as string[]).map(op)]);
      else anahtar(`geri|${b.id}|${tam}`, g.once);
    }
  }
  return Object.fromEntries(l.filter(([k]) => yalniz === undefined || k.includes(yalniz)).sort(([p], [q]) => (p < q ? -1 : 1)));
}

// Emrin her adımında ayrı değerli ayar: karşılıklı yer değişiminde biri ötekini ezerse görülür.
function ayarla(S: N, e: string, ks: string[], plan: N): N {
  const id = (i: number, pay = '') => `${e}.${ks[i]!}${pay}`, her = (f: (i: number) => unknown) => Object.fromEntries(ks.map((_, i) => [id(i), f(i)]));
  const ops = { ...plan.ops };
  for (const [i] of ks.entries()) { const r = ops[id(i)]; if (r) ops[id(i)] = { ...r, why: { t: 'rota', r: id(i === 0 ? 1 : i - 1) } }; }
  ops[id(1, '~2')] = { ...ops[id(1)], id: id(1, '~2'), S: 700, pay: { no: 2, n: 2, asil: id(1), adet: 1 } };
  const w = { adimEk: her((i) => ({ ekSaat: 1 + i, bitis0: 5 })), adimBekle: her((i) => ({ kadar: 10 + i, neden: 'malzeme' })), durdurulan: her((i) => i + 1), istSira: { 100: [id(1), 'BASKA.10', id(0)], 200: [id(2)] } };
  return {
    ...S, plan: { ...plan, ops, dataVer: S.dataVer, fail: [id(2), 'BASKA.10'], failNeden: { [id(2)]: { kod: 'oncul', oncul: id(1) } }, warn: [{ t: 'kilit', id: id(1), txt: `${id(1)}: uyarı` }, { t: 'genel', txt: 'kalır' }] },
    locks: { ...her((i) => ({ m: '100', S: 40 + i })), [id(1, '~2')]: { m: '101', S: 77 }, 'BASKA.10': { m: '100', S: 5 } }, pref: her((i) => `t${String(i)}`), elleBol: her((i) => [{ adet: i + 1, m: '100' }, { adet: 1, m: '101' }]),
    gercek: her((i) => ({ m: '100', S: i, n: i, A: 9 })), w: { ...S.w, ...w }, olaylar: [{ tip: 'sureOp', id: id(1), oran: 1.5 }, { tip: 'ariza', m: '100', bas: 1 }],
    D: { ...S.D, fasonTermin: her((i) => `2026-11-0${String(i + 1)}`), fasonRef: her((i) => i), fasonKarar: her((i) => ({ karar: i })) },
    bekleyen: [{ id: 'b1', ne: 'Taşındı', ayrinti: '', kim: 'Deneme', t: 1, isler: [e], kayan: { [id(1)]: { m: '100', S: 3 } }, geri: [{ yol: ['locks'], id: id(1), once: { m: '100', S: 1 } }, { yol: ['w'], id: 'adimEk', once: w.adimEk }, { yol: ['w'], id: 'istSira', once: w.istSira }] },
      { id: 'b2', ne: 'Kilitlendi', ayrinti: '', kim: 'Deneme', t: 2, isler: [e], geri: [{ yol: ['elleBol'], id: id(1) }] }],
  };
}

interface Ornek { a: N; e: string; urun: string; op: number[]; calisma: N }
async function hazirla(tohum: number): Promise<Ornek | null> {
  const a = kimlikli(atolyeKur(tohum, {}, false) as unknown as N), S = oku(a, oku(a, a.calisma));
  const o = (S.D.siparisler as N[]).find((q) => (S.D.urunler as N[]).find((u) => u.id === q.urun)!.rota.length >= 3);
  if (o === undefined) return null;
  const plan = (await degerlendirmeYap({ ...a, calisma: S, istek: { tur: 'plan-kur' } } as never, AN) as N).sonuc.plan;
  const rota = (S.D.urunler as N[]).find((u) => u.id === o.urun)!.rota as N[], e = String(o.id);
  if (rota.some((x) => plan.ops[`${e}.${String(x.k)}`] === undefined)) return null;
  return { a, e, urun: o.urun, op: rota.map((x) => x.opKimlik as number), calisma: ayarla(S, e, rota.map((x) => String(x.k)), plan) };
}
const cikansiz = (x: Record<string, unknown>, e: string, op: number): Record<string, unknown> => Object.fromEntries(Object.entries(x).filter(([k]) => !k.includes(`${e}|${String(op)}|`) && k !== 'fail'));

describe('Kokpit: emrin rotası değişince elle ayarlar (5557)', () => {
  let ornekler: Ornek[] = [];
  before(async () => {
    for (let t = 1; t <= 40 && ornekler.length < 6; t++) { const o = await hazirla(t); if (o !== null) ornekler.push(o); }
    assert.equal(ornekler.length, 6);
  });

  for (const ne of ['araya', 'basa', 'yer', 'sure'] as const) {
    // T1, T1b, T1c, T1d, T2b, T3: rotanın kaydı yeniden okunur ya da yalnız kaynak değişir.
    for (const kayitYeni of [false, true]) test(`${ne}: bütün ayarlar, plan ve bekleyen yamalar kendi operasyonunda kalır (kayıt ${kayitYeni ? 'yeniden okunur' : 'aynı'})`, () => {
      for (const { a, e, urun, calisma } of ornekler) {
        const b = rotaDegistir(a, urun, ne);
        if (kayitYeni) b.kayit.savedAt = 77;
        const S = oku(b, calisma);
        // Kayıt yeniden okununca verinin planlamacıya ait alanları (fason günü ve kararı) kayıttan kurulur; bu işin dışındadır.
        const alanli = (x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).filter(([k]) => !kayitYeni || !k.startsWith('D.')));
        assert.deepEqual(alanli(dokum(S)), alanli(dokum(calisma)));
        assert.ok(S.dataVer > calisma.dataVer, 'plan eskir');
        assert.deepEqual(S.bekleyen.map((x: N) => x.isler), [[e], [e]]);
        assert.deepEqual(S.iz, calisma.iz);
        if (ne !== 'sure') assert.deepEqual(S.plan.warn, [{ t: 'genel', txt: 'kalır' }]);
      }
    });
  }

  test('içeriği aynı iki adım yer değiştirince de ayar operasyonunu izler ve plan eskir', () => {
    const { a, e, urun, calisma } = ornekler[0]!, b = structuredClone(a);
    const l = sirali(a.kayit.routes[urun]);
    const ayni = l.map((s, i) => (i < 2 ? { ...l[0]!, id: s.id, seq: s.seq, opNo: s.opNo, operasyonId: s.operasyonId } : s));
    b.kayit.routes[urun].steps = ayni;
    const S0 = oku(b, { ...calisma, plan: { ...calisma.plan } }), c = structuredClone(b);
    c.kayit.routes[urun].steps = ayni.map((s, i) => (i < 2 ? { ...s, operasyonId: ayni[1 - i]!.operasyonId } : s));
    const S = oku(c, S0);
    assert.deepEqual(dokum(S), dokum(S0));
    assert.notDeepEqual(S.locks[`${e}.10`], S0.locks[`${e}.10`]);
    assert.ok(S.dataVer > S0.dataVer);
  });

  test('rotadan çıkan operasyonun ayarı düşer, ize bir satır yazılır, yazıp okuyunca çoğalmaz, operasyon dönünce canlanmaz', () => {
    for (const { a, e, urun, op, calisma } of ornekler) {
      const b = rotaDegistir(a, urun, 'cikan'), S = oku(b, calisma), once = dokum(calisma);
      const beklenen = cikansiz(once, e, op[1]!), son = cikansiz(dokum(S), e, op[1]!);
      const ayikla = (x: Record<string, unknown>) => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'string' && v.includes(`${e}|${String(op[1]!)}|`) ? undefined : Array.isArray(v) ? v.filter((y) => !(typeof y === 'string' && y.includes(`${e}|${String(op[1]!)}|`))) : v))) as Record<string, unknown>;
      assert.deepEqual(ayikla(son), ayikla(beklenen));
      assert.deepEqual(Object.keys(dokum(S)).filter((k) => k.includes(`|${String(op[1]!)}|`)), []);
      assert.equal(JSON.stringify(S.w.istSira).includes('BASKA.10'), true);
      assert.equal(S.bekleyen[0].geri.length, 2, 'çıkan işin kilit yaması düşer, ötekiler kalır');
      assert.equal(S.bekleyen[1].geri, null, 'bütün yaması çıkan işe ait satır reddedilemez');
      assert.equal(S.iz.length, (calisma.iz ?? []).length + 1);
      assert.match(S.iz[0].ayrinti, /OP 20.*rotadan çıktı; kaldırılan ayarı: kilidi, tezgâh seçimi, elle bölmesi, uzaması, beklemesi, durdurması, istasyon sırası/);
      const S2 = oku(b, S);
      assert.deepEqual([S2.iz.length, dokum(S2)], [S.iz.length, dokum(S)]);
      const geri = oku(a, S2);
      assert.deepEqual(Object.keys(dokum(geri)).filter((k) => k.includes(`|${String(op[1]!)}|`)), []);
    }
  });

  test('oku, yaz, yeniden oku, rota bir daha değişsin: hep doğru operasyon', () => {
    for (const { a, urun, calisma } of ornekler) {
      const b = rotaDegistir(a, urun, 'basa'), S1 = oku(b, calisma), S2 = oku(b, S1);
      assert.deepEqual(dokum(S2), dokum(calisma));
      assert.equal(S2.dataVer, S1.dataVer, 'ikinci okuma planı yeniden eskitmez');
      const c = rotaDegistir(b, urun, 'yer');
      assert.deepEqual(dokum(oku(c, S2)), dokum(calisma));
      assert.deepEqual(dokum(oku(c, calisma)), dokum(calisma), 'arada yazma yokken');
      assert.deepEqual(dokum(oku(a, S2)), dokum(calisma), 'eski rotaya dönüş');
    }
  });

  test('kimliksiz eski çalışma: çevrilmez, plan eskimez, değişiklik görünmez', () => {
    for (const { a, urun, calisma } of ornekler) {
      const eski = structuredClone(calisma);
      for (const u of eski.D.urunler) for (const o of u.rota) delete o.opKimlik;
      const g = planGirdisi({ ...a, calisma: eski } as never)!, S = g.S as N;
      assert.equal(S.dataVer, eski.dataVer);
      assert.equal(g.kaynakDegisikligi, null);
      assert.deepEqual([S.locks, S.elleBol, S.w.adimEk], [eski.locks, eski.elleBol, eski.w.adimEk]);
      assert.deepEqual(Object.keys(oku(rotaDegistir(a, urun, 'basa'), eski).locks), Object.keys(eski.locks));
    }
  });

  test('malzeme ya da fason beklemesinin plandaki satırı (b<k>) operasyonuyla gider, operasyonu çıkınca düşer', () => {
    for (const { a, e, urun, op, calisma } of ornekler) {
      const k = (S: N, i: number) => `${e}.b${String((S.D.urunler as N[]).find((u) => u.id === urun)!.rota.find((x: N) => x.opKimlik === op[i])?.k)}`;
      const ops = Object.fromEntries([0, 1, 2].map((i) => [k(calisma, i), { id: k(calisma, i), m: '100', S: 900 + i, C: 910 + i }])), x = { ...calisma, plan: { ...calisma.plan, ops: { ...calisma.plan.ops, ...ops } } };
      const beklemeler = (S: N) => Object.fromEntries(Object.entries(S.plan.ops as N).filter(([id]) => id.startsWith(`${e}.b`)).map(([id, r]) => [id, [r.id, r.S]]));
      const yer = oku(rotaDegistir(a, urun, 'yer'), x), cikan = oku(rotaDegistir(a, urun, 'cikan'), x);
      assert.deepEqual(beklemeler(yer), Object.fromEntries([0, 1, 2].map((i) => [k(yer, i), [k(yer, i), 900 + i]])));
      assert.deepEqual(beklemeler(cikan), Object.fromEntries([0, 2].map((i) => [k(cikan, i), [k(cikan, i), 900 + i]])));
    }
  });
  test('önceki bir rotadan kalmış, kayıtta artık karşılığı olmayan anahtar, o sıraya gelen yeni operasyona yapışmaz', () => {
    for (const { a, e, urun, op, calisma } of ornekler) {
      const kalmis = `${e}.${String((op.length + 1) * 10)}`, x = { ...calisma, locks: { ...calisma.locks, [kalmis]: { m: '100', S: 999 } } };
      const b = structuredClone(a), l = sirali(b.kayit.routes[urun]);
      b.kayit.routes[urun].steps = [...l, { ...structuredClone(l[0]!), id: 'yeni', operasyonId: 9999, opNo: 999, seq: (op.length + 1) * 10 }];
      const S = oku(b, x);
      assert.ok((S.D.urunler as N[]).find((u) => u.id === urun)!.rota.some((q: N) => `${e}.${String(q.k)}` === kalmis), 'yeni operasyon o sırada');
      assert.equal(S.locks[kalmis], undefined);
      assert.deepEqual(S.locks, calisma.locks);
    }
  });
  test('kimliği tekrarlayan rotada hiçbir ayar oynamaz', () => {
    for (const { a, urun, calisma } of ornekler) for (const nerede of ['kayıtta', 'yenide'] as const) {
      const x = structuredClone(calisma), b = rotaDegistir(a, urun, 'yer');
      if (nerede === 'kayıtta') { const rota = (x.D.urunler as N[]).find((u) => u.id === urun)!.rota; rota[2].opKimlik = rota[0].opKimlik; } else { const l = b.kayit.routes[urun].steps; l[2].operasyonId = l[0].operasyonId; }
      const S = oku(b, x);
      for (const ad of ['locks', 'pref', 'elleBol']) assert.deepEqual(S[ad], x[ad], `${nerede} ${ad}`);
      assert.deepEqual([S.w.adimEk, S.w.durdurulan, S.w.istSira, S.iz], [x.w.adimEk, x.w.durdurulan, x.w.istSira, x.iz]);
    }
  });

  // T4a-c: açık emir eski revizyonun kaydına ("<ürün>~<rev>") bağlanır; "Rotayı güncelle" onu ürüne döndürür (emir-rotasi-kurallar.ts).
  const revizyonlu = (x: Ornek, ne: Degisim, bagli: readonly string[]): N => {
    const b = rotaDegistir(x.a, x.urun, ne), id = `${x.urun}~5`;
    b.kayit.items.push({ ...b.kayit.items.find((i: N) => i.id === x.urun), id, asil: x.urun });
    b.kayit.routes[id] = structuredClone(x.a.kayit.routes[x.urun]);
    for (const o of b.kayit.orders) if (bagli.includes(String(o.id))) o.itemId = id;
    return b;
  };
  test('yeni revizyon yürürlüğe girince güncellenmeyen emrin ayarı oynamaz, güncellenince kendi operasyonuna geçer', () => {
    for (const ne of ['araya', 'basa', 'yer'] as const) for (const x of ornekler) {
      const bekleyen = oku(revizyonlu(x, ne, [x.e]), x.calisma);
      assert.deepEqual(bekleyen.locks, x.calisma.locks);
      assert.deepEqual(dokum(bekleyen), dokum(x.calisma));
      const guncel = oku(rotaDegistir(x.a, x.urun, ne), bekleyen);
      assert.deepEqual(dokum(guncel), dokum(x.calisma));
      assert.notDeepEqual(Object.keys(guncel.w.adimEk), Object.keys(x.calisma.w.adimEk));
    }
  });
  test('aynı ürünün iki emrinden yalnız güncellenenin ayarı oynar', () => {
    for (const x of ornekler) {
      const a = structuredClone(x.a), es = { ...a.kayit.orders.find((o: N) => String(o.id) === x.e), id: 'ES1', no: 'E-ES1' };
      a.kayit.orders.push(es);
      const y = { ...x, a }, ks = Object.keys(x.calisma.w.adimEk).map((id) => id.replace(`${x.e}.`, 'ES1.'));
      const S = oku(revizyonlu(y, 'basa', [x.e, 'ES1']), x.calisma);
      const iki = { ...S, locks: { ...S.locks, ...Object.fromEntries(ks.map((id, i) => [id, { m: '100', S: 90 + i }])) } };
      const son = oku(revizyonlu(y, 'basa', ['ES1']), iki);
      assert.deepEqual(dokum(son), dokum(iki));
      for (const id of ks) assert.deepEqual(son.locks[id], iki.locks[id]);
      assert.notDeepEqual(son.locks[`${x.e}.10`], iki.locks[`${x.e}.10`]);
    }
  });

  test('tezgâhı okuyamayan kişinin okuması ve yazması hiçbir ayarı oynatmaz, yetkili sonraki okumada doğrusunu görür', () => {
    for (const x of ornekler) {
      const eski = oku(revizyonlu(x, 'basa', [x.e]), x.calisma), yeni = rotaDegistir(x.a, x.urun, 'basa'), kisitli = structuredClone(yeni);
      delete kisitli.kaynak.durum.machines; delete kisitli.kaynak.durum.stations; delete kisitli.kayit.machines;
      const S = oku(kisitli, eski);
      assert.deepEqual([S.locks, S.elleBol, S.w.adimEk], [eski.locks, eski.elleBol, eski.w.adimEk]);
      assert.deepEqual(dokum(S, 'locks'), dokum(x.calisma, 'locks'));
      assert.deepEqual(dokum(oku(yeni, S), 'locks'), dokum(x.calisma, 'locks'));
    }
  });
});

describe('Kilit kaldırma yetkisi operasyonla ölçülür (5557, saf kural)', () => {
  const C = (rota: [string, number | null][], locks: string[], ek: N = {}): N => ({ D: { siparisler: [{ id: '7', urun: 'U' }], urunler: [{ id: 'U', rota: rota.map(([k, op]) => ({ k, ...(op === null ? {} : { opKimlik: op }) })) }] }, locks: Object.fromEntries(locks.map((l) => [l, { m: '1', S: 1 }])), ...ek });
  const eski: [string, number][] = [['10', 1], ['20', 2]], yeni: [string, number][] = [['10', 9], ['20', 1], ['30', 2]], cikan: [string, number][] = [['10', 1]];
  test('taşınan kilit kaldırılmış sayılmaz, payıyla birlikte; eski anahtara konan başka kilit onu örtmez', () => {
    const o = C(eski, ['7.20', '7.20~2']);
    assert.equal(kilitliRotaFarkliMi(o, C(yeni, [])), true);
    assert.equal(kilitliRotaFarkliMi(o, C(eski, [])), false);
    assert.equal(kilitliRotaFarkliMi(C(eski, []), C(yeni, [])), false);
    assert.deepEqual(kaldirilanKilitler(o, C(yeni, ['7.30', '7.30~2']), C(yeni, [])), []);
    assert.deepEqual(kaldirilanKilitler(o, C(yeni, ['7.20', '7.20~2']), C(yeni, [])), ['7.30', '7.30~2']);
  });
  test('rotadan çıkan operasyonun kilidi kişinin kaldırması değildir; bugün duran operasyonunki kaldırmadır', () => {
    const o = C(eski, ['7.20']);
    assert.deepEqual(kaldirilanKilitler(o, C(cikan, []), C(cikan, [])), []);
    assert.deepEqual(kaldirilanKilitler(C(yeni, ['7.10']), C(eski, []), C(yeni, [])), ['7.10']);
    assert.deepEqual(kaldirilanKilitler(C(yeni, ['7.30']), C(eski, ['7.20']), C(yeni, [])), []);
  });
  test('kilitler yerinde dururken gönderilen rota değiştirilirse okunurken düşecek ya da başka operasyona geçecek kilit kaldırılmış sayılır', () => {
    const o = C(eski, ['7.20']), bugun = C(eski, []);
    const sahte: Record<string, [string, number | null][]> = { 'uydurma kimlik': [['10', 1], ['20', 99]], 'silinmiş adım': [['10', 1]], takas: [['10', 2], ['20', 1]] };
    for (const [ad, rota] of Object.entries(sahte)) {
      assert.deepEqual(kaldirilanKilitler(o, C(rota, ['7.20']), bugun), ['7.20'], ad);
      assert.deepEqual(kaldirilanKilitler(o, C(rota, []), bugun), ['7.20'], ad);
    }
    const baskaUrun = C(eski, ['7.20']); baskaUrun.D = { siparisler: [{ id: '7', urun: 'V' }], urunler: [...baskaUrun.D.urunler, { id: 'V', rota: [{ k: '10', opKimlik: 5 }, { k: '20', opKimlik: 6 }] }] };
    assert.deepEqual(kaldirilanKilitler(o, baskaUrun, bugun), ['7.20']);
    // Kayıttaki rota bugünkünden ayrıyken kimliksiz ya da kimliği tekrarlayan rota: anahtar çevrilmez, kilit eski sıradaki yabancı operasyonda kalırdı.
    for (const rota of [[['10', null], ['20', null]], [['10', 2], ['20', 2]]] as [string, number | null][][]) assert.deepEqual(kaldirilanKilitler(o, C(rota, ['7.20']), C(yeni, [])), ['7.30']);
    assert.deepEqual(kaldirilanKilitler(o, C(sahte['takas']!, ['7.10']), bugun), [], 'okununca aynı operasyonda duran kilit kaldırılmış değildir');
  });
  test('kimliksiz kayıt anahtarıyla karşılaştırılır: ilk yazma geçer, kaldıran geçmez', () => {
    const o = C([['10', null], ['20', null]], ['7.20']);
    assert.deepEqual(kaldirilanKilitler(o, C(eski, ['7.20']), C(eski, [])), []);
    assert.deepEqual([kilitliRotaFarkliMi(o, C([['10', null]], [])), kilitliRotaFarkliMi(o, C(eski, [])), kilitliRotaFarkliMi(C(eski, ['7.20']), o)], [false, true, true]);
    assert.deepEqual(kaldirilanKilitler(o, C(eski, []), C(eski, [])), ['7.20']);
    assert.deepEqual(kaldirilanKilitler(C(eski, ['7.20']), C([['10', null], ['20', null]], ['7.20']), C(eski, [])), []);
  });
});
