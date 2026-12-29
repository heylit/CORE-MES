import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isler, kokpit, sec, SIMDI, tasi, type Calisma, type Kokpit } from './kokpit-taslagi-ortak.test.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { yedeksiz, type DizKomutu, type TaslakSatiri } from './taslak-kurallar.ts';

// 5518 D1b: Geri al, değişiklikten önce görünen planı aynen getirir. Veriler uydurmadır.
const alanlar = (c: Calisma) => ({ plan: c.plan, kilitler: c.locks, bekleyen: c.bekleyen ?? [], gercek: c.gercek, w: c.w, dataVer: c.dataVer });
const dizmeler = (l: readonly TaslakSatiri[]): DizKomutu[] => l.flatMap((s) => (s.komut.tur === 'diz' ? [s.komut] : []));
const hal = (l: readonly TaslakSatiri[]): string => dizmeler(l).map((k) => (k.plan !== null ? 'plan' : k.yedek === undefined ? '-' : 'yedek')).join(' ');
// Rastgele bir işi aynı tezgâhtaki başka işin saatine taşır.
function tasiRastgele(k: Kokpit, r: () => number) {
  for (let i = 0; i < 20; i++) {
    const v = k.gorunum(), x = sec(isler(v), r), h = x && sec(isler(v).filter((y) => y.m === x.m && y.job !== x.job), r);
    if (x === undefined || h === undefined) continue;
    const komut = tasi(x, h.S);
    if (typeof k.yaz(komut) === 'object' && k.satirlar().at(-1)!.komut.tur === 'tasi') return komut;
  }
  return assert.fail('taşınacak iş bulunamadı');
}

describe('plan: Geri al görünen planı aynen getirir (5518 D1b)', () => {
  test('20 rastgele atölye: ikinci taşımanın Geri al\'ından sonra saat, makine, gecikme, uyarı, yerleşmeyen ve kilitler aynı; dizme istenmez', async () => {
    let degisen = 0;
    for (let tohum = 7000; tohum < 7020; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 0, fason: tohum % 3 === 0, suren: tohum % 4 === 0 }), r = rastgele(tohum), ne = `tohum ${String(tohum)}`;
      tasiRastgele(k, r); await k.diz();
      const once = structuredClone(alanlar(k.gorunum()));
      const komut = tasiRastgele(k, r); await k.diz();
      assert.equal(hal(k.satirlar()), 'yedek plan', ne);
      const sonra = structuredClone(alanlar(k.gorunum()));
      if (JSON.stringify(sonra.plan.ops) !== JSON.stringify(once.plan.ops)) degisen++;
      assert.deepEqual(k.geri(), komut, ne);
      assert.equal(hal(k.satirlar()), 'plan', ne);
      assert.deepEqual(alanlar(k.gorunum()), once, `${ne}: geri al`);
      const n = k.satirlar().length; await k.diz(); assert.equal(k.satirlar().length, n, `${ne}: yeniden dizilmez`);
      // İleri ve bir daha Geri al: iki hâl de aynı saatlerle döner.
      assert.equal(typeof k.yaz(komut), 'object'); await k.diz();
      assert.deepEqual(alanlar(k.gorunum()).plan.ops, sonra.plan.ops, `${ne}: ileri`);
      k.geri(); assert.deepEqual(alanlar(k.gorunum()), once, `${ne}: ikinci geri al`);
    }
    assert.ok(degisen >= 18, `taşıma planı değiştirdi: ${String(degisen)}`);
  });

  test('en çok bir yedek durur: ikinci Geri al yeniden dizdirir, sıra ve kilitler aynı kalır', async () => {
    const k = await kokpit(7101), r = rastgele(3), halleri: Calisma['locks'][] = [];
    for (let i = 0; i < 3; i++) { tasiRastgele(k, r); await k.diz(); halleri.push(structuredClone(k.gorunum().locks)); }
    assert.equal(hal(k.satirlar()), '- yedek plan');
    k.geri(); assert.equal(hal(k.satirlar()), '- plan'); assert.deepEqual(k.gorunum().bekleyen ?? [], []);
    k.geri(); assert.equal(hal(k.satirlar()), '-');
    assert.ok((k.gorunum().bekleyen ?? []).length > 0, 'plan güncel sayılmaz');
    await k.diz(); assert.equal(hal(k.satirlar()), '- plan'); assert.deepEqual(k.hatalar(), []);
    assert.deepEqual(k.gorunum().locks, halleri[0]);
  });

  test('beklenmeden yapılan iki taşımada kalan hiç dizilmemişti: yedek onun yerine geçmez', async () => {
    const k = await kokpit(7102), r = rastgele(5);
    tasiRastgele(k, r); await k.diz();
    const ikinci = tasiRastgele(k, r); tasiRastgele(k, r); await k.diz();
    k.geri();
    assert.equal(k.satirlar().at(-1)!.komut, k.satirlar()[2]!.komut); assert.deepEqual(k.satirlar().at(-1)!.komut, ikinci);
    assert.ok((k.gorunum().bekleyen ?? []).length > 0, 'yeniden dizilir');
    // Bir Geri al daha: yedeği duran ilk dizme sonda kalır.
    const ilk = dizmeler(k.satirlar())[0]!.yedek!.plan; k.geri();
    assert.deepEqual(dizmeler(k.satirlar()).at(-1)!.plan, ilk); assert.deepEqual(k.gorunum().bekleyen ?? [], []);
  });

  test('ortak plan bu arada değiştiyse yedek konmaz; plan yeniden dizilir', async () => {
    const k = await kokpit(7103), r = rastgele(7);
    tasiRastgele(k, r); await k.diz(); tasiRastgele(k, r); await k.diz();
    const c = k.ortak(), x = isler(c).find((y) => !Object.hasOwn(k.gorunum().locks, y.id))!;
    k.ortakYaz({ ...c, locks: { ...c.locks, [x.id]: { m: x.m, S: x.S } } });
    k.geri();
    assert.equal(hal(k.satirlar()), 'yedek'); assert.ok((k.gorunum().bekleyen ?? []).length > 0);
    await k.diz(); assert.deepEqual(k.hatalar(), []); assert.equal(hal(k.satirlar()), '- plan');
  });

  test('araya giren saha başlaması yedeği düşürmez; dönen plan işi sahadaki yerinde gösterir', async () => {
    const k = await kokpit(7104), r = rastgele(11);
    const x = Object.values(k.gorunum().plan.ops).filter((y) => !y.fas && y.S <= SIMDI + 2).sort((p, q) => p.S - q.S)[0]!;
    tasiRastgele(k, r); await k.diz(); tasiRastgele(k, r); await k.diz();
    k.sahada(x.id, { m: x.m, S: SIMDI, n: 0, A: 4, kalan: 240 });
    k.geri();
    const v = k.gorunum();
    assert.equal(v.plan.ops[x.id]!.act, 1); assert.equal(v.plan.ops[x.id]!.S, SIMDI);
    // Tutmadıysa bugünkü yol: yeniden dizilir.
    await k.diz(); assert.deepEqual(k.hatalar(), []);
  });

  test('bayat dizmenin yedeği olmaz; yedeği atılan satırlar oynamaya devam eder', async () => {
    const k = await kokpit(7105), r = rastgele(13);
    tasiRastgele(k, r); await k.diz();
    const c = k.ortak(), x = isler(c).find((y) => !Object.hasOwn(k.gorunum().locks, y.id))!;
    k.ortakYaz({ ...c, locks: { ...c.locks, [x.id]: { m: x.m, S: x.S } } });
    assert.equal(k.hatalar().length, 1); await k.diz();
    assert.equal(hal(k.satirlar()), '- plan');
    tasiRastgele(k, r); await k.diz(); assert.equal(hal(k.satirlar()), '- yedek plan');
    const once = k.gorunum(), satirlar = yedeksiz(k.satirlar());
    assert.equal(hal(satirlar), '- - plan'); k.satirYaz(satirlar);
    assert.deepEqual(k.gorunum(), once);
  });
});
