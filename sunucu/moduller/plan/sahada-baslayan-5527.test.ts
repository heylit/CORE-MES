import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { AN, HESAP, isler, KISI, kokpit, sec, SIMDI, tasi, URET, type Calisma, type Kokpit, type Op, type SahaIsi } from './kokpit-taslagi-ortak.test.ts';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { emirOf, oynat, tabanlariAc, tabanlariKapat, tabanOf, imza, type TaslakSatiri } from './taslak-kurallar.ts';

// 5527: taslakta taşımalar dururken sahada iş başlar, sayılır, durur, biter. Ölçü: taslağı önce uygulayıp sonra olayı okumak ile önce olayı
// okuyup sonra taslağı görmek aynı planı verir; başlamayan hiçbir iş kımıldamaz, başlayan iş sahadaki yerindedir.
const SA = 3_600_000;
const yakin = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
const acik = (c: Calisma): Op[] => Object.values(c.plan.ops).filter((x) => !x.fas && x.act !== 1).sort((p, q) => p.S - q.S || (p.id < q.id ? -1 : 1));
const isId = (k: Kokpit, i: number): string => { const x = k.satirlar()[i]!.komut; assert.ok(x.tur === 'tasi'); return x.isId; };
// Yarısı yapılmış iş: başladığı saat, sayımı ve kalanı sahadandır.
const basladi = (x: Op, S: number, m = x.m, ek: Partial<SahaIsi> = {}): SahaIsi => ({ m, S, n: 0, A: 8, kalan: Math.max(30, (x.C - x.S) * 60), ...ek });

async function doluYereTasi(k: Kokpit, r: () => number, dizmeden = false, sec: (x: Op) => boolean = () => true): Promise<string | null> {
  for (let i = 0; i < 40; i++) {
    const l = acik(k.gorunum()).filter((x) => x.S >= SIMDI + 4), u = l.filter(sec), x = u[Math.floor(r() * u.length)];
    if (x === undefined) return null;
    const ayni = l.filter((y) => y.m === x.m && y.job !== x.job), h = ayni[Math.floor(r() * ayni.length)];
    if (h === undefined || typeof k.yaz(tasi(x, h.S)) !== 'object' || k.gorunum().locks[x.id] === undefined) continue;
    if (!dizmeden) await k.diz();
    return x.id;
  }
  return null;
}
// Ortak planın ve taslağın ölçülen hâli. planC yalnız gösterimdir (ilk bağlandığı andaki planlı bitiş); başlamış işin ilk lot bitişi motorun
// okuma sırasına bağlıdır (her okumada kalan bitişle kesilir), ölçülmez.
const hali = (c: Calisma, haric: ReadonlySet<string>): unknown => ({
  yer: Object.fromEntries(Object.entries(c.plan.ops).filter(([id]) => !haric.has(id)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, x]) => { const y = x as unknown as Record<string, unknown>; return [id, [y['m'], y['S'], y['Su'], y['C'], y['act'] === 1 ? null : y['lot1'], y['act'] ?? 0, y['adetN'] ?? null]]; })),
  kilit: c.locks, elleBol: c.elleBol ?? null, w: c.w, calisan: Object.fromEntries(Object.entries(c.gercek).map(([id, a]) => { const { planC: _, ...x } = a as Record<string, unknown>; return [id, x]; })), yerlesmeyen: c.plan.fail,
});
// Olayı işler ve iki sırayı karşılaştırır. duran: başladığı kayda yazılmadan duran iş; önce uygulanan sırada Uygula onu yazmış olur, öteki
// sırada kayıtta hiç yoktur.
function olay(k: Kokpit, ne: string, isle: () => void, duran?: string): void {
  const u = k.uygula(); assert.equal(u.durum, 'yaz', `${ne}: önce uygulanır ${JSON.stringify(u).slice(0, 200)}`);
  if (u.durum !== 'yaz') return;
  const once = k.gorunum();
  isle();
  assert.deepEqual(k.hatalar(), [], ne);
  const v = k.gorunum(), sonra = k.birlestir(u.deger as Calisma);
  const haric = new Set([...k.biten(), ...(duran === undefined ? [] : [duran])]);
  assert.deepEqual(hali(v, haric), hali(sonra, haric), `${ne}: iki sıra aynı planı verir`);
  const saha = new Set(Object.keys(v.gercek));
  for (const [id, x] of Object.entries(once.plan.ops)) {
    if (saha.has(id) || k.biten().has(id) || x.act === 1) continue;
    assert.deepEqual([v.plan.ops[id]?.m, v.plan.ops[id]?.S, v.plan.ops[id]?.C], [x.m, x.S, x.C], `${ne}: ${id} kımıldamaz`);
  }
  for (const [id, a] of Object.entries(v.gercek)) assert.ok(yakin(v.plan.ops[id]!.S, (a as { S: number }).S), `${ne}: ${id} sahadaki yerinde`);
  assert.equal(k.uygula().durum, 'yaz', `${ne}: Uygula geçer`);
}
const uyarilar = (k: Kokpit): (string | null)[] => k.oku().uyarilar;
const ilkisler = (c: Calisma): Op[] => acik(c).filter((x, i, l) => x.S < SIMDI + 8 && l.findIndex((y) => y.m === x.m) === i);
const ilgisiz = (k: Kokpit): Op => { const v = k.gorunum(), o = k.ortak().plan.ops; const x = ilkisler(k.ortak()).find((y) => v.locks[y.id] === undefined && o[y.id] !== undefined && v.plan.ops[y.id] !== undefined); assert.ok(x); return x; };

describe('taslakta taşıma varken sahada başlayan iş (5527)', () => {
  test('K1: ilgisiz iş erken, geç, çok geç ya da başka tezgâhta başlar; dizilmiş ve dizilmemiş taşımalar yerinde kalır', async () => {
    let say = 0;
    for (let tohum = 7100; tohum < 7110; tohum++) {
      for (const [ad, kay, baska] of [['geç', 0.1, false], ['erken', -0.1, false], ['5 saat geç', 5, false], ['başka tezgâhta', 0.1, true]] as const) {
        const k = await kokpit(tohum), r = rastgele(tohum + 3), n = 1 + tohum % 4;
        const tasinan: string[] = [];
        for (let i = 0; i < n; i++) { const id = await doluYereTasi(k, r, i === n - 1 && tohum % 2 === 1); if (id !== null) tasinan.push(id); }
        if (tasinan.length === 0) continue;
        const v = k.gorunum(), x = ilgisiz(k), m = baska ? (x.m.endsWith('0') ? `${x.m.slice(0, 2)}1` : `${x.m.slice(0, 2)}0`) : x.m;
        olay(k, `tohum ${String(tohum)} ${ad}`, () => { k.sahada(x.id, basladi(x, x.S + kay, m)); });
        const y = k.gorunum();
        for (const id of tasinan) assert.deepEqual(y.locks[id], v.locks[id], `${String(tohum)} ${ad}: ${id} kilidi`);
        assert.equal(y.plan.ops[x.id]!.m, m);
        assert.ok(uyarilar(k).every((u) => u === null));
        say++;
      }
    }
    assert.ok(say >= 30, String(say));
  });

  test('K2, K9: iki iş arka arkaya başlar, arada taşınır ve dizilir; geri ve ileri al yalnız kendi taşımasını oynatır', async () => {
    for (let tohum = 7120; tohum < 7125; tohum++) {
      const k = await kokpit(tohum), r = rastgele(tohum);
      assert.ok(await doluYereTasi(k, r));
      const x = ilgisiz(k); olay(k, 'ilk başlayan', () => { k.sahada(x.id, basladi(x, x.S + 0.1)); });
      const v1 = k.gorunum();
      assert.ok(await doluYereTasi(k, r)); const v2 = k.gorunum();
      const z = ilgisiz(k); olay(k, 'ikinci başlayan', () => { k.sahada(z.id, basladi(z, z.S + 0.2)); });
      const g = k.geri()!; await k.diz();
      assert.deepEqual(k.hatalar(), []); assert.deepEqual(k.gorunum().locks, v1.locks, 'geri alınan döner, öteki kalır');
      k.yaz(g); await k.diz(); assert.deepEqual(k.hatalar(), []);
      const v4 = k.gorunum(), ikinci = k.satirlar().map((s) => s.komut).findLast((s) => s.tur === 'tasi')!.isId;
      assert.ok(v4.locks[ikinci] !== undefined && v2.locks[ikinci] !== undefined, 'ileri al');
      for (const id of Object.keys(v1.locks)) if (v2.locks[id]?.S === v1.locks[id]!.S) assert.equal(v4.locks[id]?.S, v1.locks[id]!.S, `${id} ilk taşımadaki yerinde`);
    }
  });

  test('K3: taşınan işin kendisi başlar (eski yerinde, taşındığı yerde, başka tezgâhta): iş sahadaki yerinde, ötekiler kalır, satır uyarır', async () => {
    for (let tohum = 7130; tohum < 7136; tohum++) {
      for (const [ad, yer] of [['eski yerinde', 0], ['taşındığı yerde', 1], ['başka tezgâhta', 2]] as const) {
        const k = await kokpit(tohum), r = rastgele(tohum);
        const a = await doluYereTasi(k, r), b = await doluYereTasi(k, r, false, (x) => x.id !== a);
        if (a === null || b === null || a === b) continue;
        const o = k.ortak().plan.ops[a]!, kilit = k.gorunum().locks[a]!, m = yer === 1 ? kilit.m : yer === 0 ? o.m : `${o.m.slice(0, 2)}${o.m.endsWith('0') ? '1' : '0'}`;
        olay(k, `${String(tohum)} ${ad}`, () => { k.sahada(a, basladi(o, SIMDI + 0.1, m)); });
        const i = k.satirlar().findLastIndex((s) => s.komut.tur === 'tasi' && s.komut.isId === a), u = uyarilar(k);
        assert.match(u[i]!, /^\S+ OP \d+ sahada başladı \(.+\); bu taşımanın hükmü kalmadı\.$/);
        assert.equal(u.filter((q) => q !== null).length, 1);
        const v = k.gorunum(); assert.equal(v.plan.ops[a]!.m, m); assert.equal((v.w['durdurulan'] as Record<string, unknown> | undefined)?.[a], undefined, 'durdurulmuş sayılmaz');
        await k.diz(['*']); assert.deepEqual(k.hatalar(), []); assert.equal(k.uygula().durum, 'yaz');
      }
    }
  });

  test('K4: taşımanın ittiği, çektiği ya da kaydırdığı iş başlar: ölçü tutar, uyarı yok', async () => {
    const say: Record<string, number> = {};
    for (let tohum = 7140; tohum < 7160 && Object.keys(say).length < 3; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 0 }), r = rastgele(tohum);
      if (await doluYereTasi(k, r) === null) continue;
      const h = k.satirlar()[0]!.hesap; assert.ok(h?.tur === 'tasi');
      const y = h.isler.find((q) => q.tur !== 'tasinan' && (say[q.tur] ?? 0) === 0 && q.isId !== isId(k, 0)); if (y === undefined) continue;
      const o = k.ortak().plan.ops[y.isId]!;
      olay(k, `${String(tohum)} ${y.tur}`, () => { k.sahada(y.isId, basladi(o, SIMDI + 0.1)); });
      assert.ok(uyarilar(k).every((u) => u === null));
      say[y.tur] = 1;
    }
    assert.ok(Object.keys(say).length >= 2, JSON.stringify(say));
  });

  test('K5, K16: başlayan işin sayımı ilerler, kayda yazılır, durur, sürer, biter; her adımda ölçü tutar', async () => {
    for (let tohum = 7170; tohum < 7174; tohum++) {
      const k = await kokpit(tohum), r = rastgele(tohum);
      const a = await doluYereTasi(k, r); assert.ok(a !== null); assert.ok(await doluYereTasi(k, r));
      for (const x of [ilgisiz(k), k.ortak().plan.ops[a]!]) {
        const S = SIMDI + 0.1, ad = `${String(tohum)} ${x.id}`;
        olay(k, `${ad} başladı`, () => { k.sahada(x.id, basladi(x, S)); });
        olay(k, `${ad} sayıldı`, () => { k.sahada(x.id, basladi(x, S, x.m, { n: 3, kalan: 55, sayim: SIMDI + 2 })); });
        assert.equal((k.gorunum().plan.ops[x.id] as unknown as { adetN: number }).adetN, 3);
        const v = k.gorunum(); k.kaydaYaz(); assert.deepEqual(hali(k.gorunum(), k.biten()), hali(v, k.biten()), `${ad} kayda yazıldı`);
        olay(k, `${ad} durdu`, () => { k.sahada(x.id, null); });
        const d = k.gorunum(); k.kaydaYaz(); assert.deepEqual(hali(k.gorunum(), k.biten()), hali(d, k.biten()), `${ad} durmuşu kayda yazıldı`);
        olay(k, `${ad} sürüyor`, () => { k.sahada(x.id, basladi(x, S, x.m, { n: 5, kalan: 20, sayim: SIMDI + 3 })); });
        olay(k, `${ad} bitti`, () => { k.sahada(x.id, 'bitti'); });
      }
      const i = k.satirlar().findIndex((s) => s.komut.tur === 'tasi' && s.komut.isId === a);
      assert.match(uyarilar(k)[i]!, /^\S+ OP \d+ sahada bitti; bu değişikliğin hükmü kalmadı\.$/);
      await k.diz(['*']); assert.deepEqual(k.hatalar(), []); assert.equal(k.uygula().durum, 'yaz');
    }
  });

  test('K6: bölünmüş işin bir payı başlar ve sayılır; öteki payların adedi ve yeri iki sırada aynıdır', async () => {
    let say = 0;
    for (let tohum = 7180; tohum < 7192 && say < 4; tohum++) {
      const k = await kokpit(tohum), x = acik(k.gorunum()).find((y) => y.S >= SIMDI + 4 && (k.ortak().D.siparisler.find((s) => s.id === y.job) as unknown as { adet: number }).adet >= 8)!;
      const adet = (k.ortak().D.siparisler.find((s) => s.id === x.job) as unknown as { adet: number }).adet, m2 = `${x.m.slice(0, 2)}${x.m.endsWith('0') ? '1' : '0'}`;
      const y = k.yaz({ tur: 'elle-bol', isId: x.id, paylar: [{ adet: 4, tezgah: x.m }, { adet: adet - 4, tezgah: m2 }] } as TaslakKomutu);
      if (y === null || typeof y === 'string') continue;
      await k.diz(); assert.deepEqual(k.hatalar(), []);
      if (await doluYereTasi(k, rastgele(tohum), false, (z) => z.job !== x.job) === null) continue;
      olay(k, `${String(tohum)} pay başladı`, () => { k.sahada(x.id, basladi(x, SIMDI + 0.1, x.m, { A: adet })); });
      olay(k, `${String(tohum)} pay sayıldı`, () => { k.sahada(x.id, basladi(x, SIMDI + 0.1, x.m, { A: adet, n: 2, sayim: SIMDI + 2 })); });
      say++;
    }
    assert.ok(say >= 3, String(say));
  });

  test('K7: zaman geçer: taşımalar yerinde kalır, saati geçen satır uyarır; yeni taşıma geçmiş saate reddedilir', async () => {
    const k = await kokpit(7200), r = rastgele(7200);
    const a = await doluYereTasi(k, r); assert.ok(a !== null); assert.ok(await doluYereTasi(k, r));
    const v = k.gorunum(), S = v.locks[a]!.S, t = AN + (S - SIMDI + 1) * SA, o = k.oku(t);
    assert.deepEqual(o.hatalar.filter((h) => h !== null), []); assert.deepEqual([o.deger.locks, o.deger.plan.ops], [v.locks, v.plan.ops]);
    assert.match(o.uyarilar[0]!, /^\S+ OP \d+: verdiğiniz saat geçti, iş şu an çalışmıyor; plan onu bu saatte gösterir\.$/);
    const yeni = oynat(k.ortak(), [{ komut: tasi(k.ortak().plan.ops[a]!, S) }], { ...KISI, t }, HESAP);
    assert.notEqual(yeni.hatalar[0], null);
  });

  test('K8, K16: bütün komut türleri taslaktayken rastgele iş başlar, sayılır, durur, biter, kayda yazılır; her olayda ölçü tutar', async () => {
    const turler = Object.keys(URET) as TaslakKomutu['tur'][], yazilan = new Map<string, number>(), olaylar: Record<string, number> = {};
    for (let tohum = 6200; tohum < 6208; tohum++) {
      const k = await kokpit(tohum, { akisli: tohum % 2 === 0, fason: tohum % 3 === 0 }), r = rastgele(tohum + 7), cikan: string[] = [], calisan = new Map<string, SahaIsi>();
      for (let i = 0; i < 7; i++) {
        const v = k.gorunum(), x = sec(isler(v), r); if (x === undefined) break;
        const adaylar = turler.filter((t) => URET[t](v, x, rastgele(i), cikan) !== null).sort((p, q) => (yazilan.get(p) ?? 0) - (yazilan.get(q) ?? 0) + (r() - 0.5) * 2);
        const t = r() < 0.35 ? 'tasi' : adaylar[0]!, komut = URET[t](v, x, r, cikan); if (komut === null) continue;
        const y = k.yaz(komut); if (y === null || typeof y === 'string') continue;
        yazilan.set(t, (yazilan.get(t) ?? 0) + 1);
        if (komut.tur === 'plandan-cikar') cikan.unshift(...komut.emirler); else if (komut.tur === 'plana-al') cikan.shift();
        if (r() < 0.8) await k.diz();
        const ne = `tohum ${String(tohum)}, ${String(i)}: ${JSON.stringify(komut)}`, z = r(), suren = [...calisan][Math.floor(r() * calisan.size)];
        if (z < 0.5 || suren === undefined) {
          const o = sec(acik(k.ortak()).filter((q) => q.S < SIMDI + 30 && !calisan.has(q.id) && !k.biten().has(q.id) && k.gorunum().plan.ops[q.id] !== undefined && !cikan.includes(q.job)), r); if (o === undefined) continue;
          const b = basladi(o, SIMDI + 0.1 * (i + 1)); olay(k, `${ne}; ${o.id} başladı`, () => { k.sahada(o.id, b); }); calisan.set(o.id, b); olaylar['basladi'] = (olaylar['basladi'] ?? 0) + 1;
        } else if (z < 0.7) {
          const b = { ...suren[1], n: (suren[1].n ?? 0) + 2, kalan: Math.max(10, suren[1].kalan - 15), sayim: SIMDI + 1 + i }; olay(k, `${ne}; ${suren[0]} sayıldı`, () => { k.sahada(suren[0], b); }); calisan.set(suren[0], b); olaylar['sayildi'] = (olaylar['sayildi'] ?? 0) + 1;
        } else if (z < 0.8) { olay(k, `${ne}; ${suren[0]} durdu`, () => { k.sahada(suren[0], null); }, suren[0]); calisan.delete(suren[0]); olaylar['durdu'] = (olaylar['durdu'] ?? 0) + 1;
        } else if (z < 0.9) { olay(k, `${ne}; ${suren[0]} bitti`, () => { k.sahada(suren[0], 'bitti'); }); calisan.delete(suren[0]); olaylar['bitti'] = (olaylar['bitti'] ?? 0) + 1;
        } else { const o = hali(k.gorunum(), k.biten()); k.kaydaYaz(); assert.deepEqual(hali(k.gorunum(), k.biten()), o, `${ne}; kayda yazıldı`); olaylar['kayda'] = (olaylar['kayda'] ?? 0) + 1; }
      }
    }
    assert.ok(yazilan.size >= 15, JSON.stringify([...yazilan])); assert.equal(Object.keys(olaylar).length, 5, JSON.stringify(olaylar));
  });

  test('K10: ortak plan gerçekten değişirse taslak bayat olur ve işin adını yazar; aynı anda iş başlasa da', async () => {
    const k = await kokpit(7210), r = rastgele(7210), ilk = k.ortak();
    assert.ok(await doluYereTasi(k, r)); assert.ok(await doluYereTasi(k, r));
    const kilitli = k.gorunum().locks, x = ilgisiz(k), z = acik(ilk).filter((y) => kilitli[y.id] === undefined && y.id !== x.id && y.S > SIMDI + 8)[0]!;
    const bayat = `Plan bu arada değişti: E-${z.job.slice(1)} OP ${z.id.slice(z.job.length + 1)} başka yere geçti; taslağı yeniden dizin.`;
    const oynatilan: Calisma = { ...ilk, plan: { ...ilk.plan, ops: { ...ilk.plan.ops, [z.id]: { ...z, S: z.S + 1, C: z.C + 1 } } } };
    k.ortakYaz(oynatilan); assert.equal(k.hatalar().at(-1), bayat); assert.equal(k.uygula().durum, 'bozuk');
    k.sahada(x.id, basladi(x, x.S + 0.1)); assert.equal(k.hatalar().at(-1), bayat); assert.equal(k.uygula().durum, 'bozuk');
    k.sahada(x.id, null);
    // Yerler aynıyken: duruş, ek mesai, kilit, ayar (Risk 5527-1). Hepsinde dizme bayattır.
    const degisiklikler: [string, Calisma][] = [
      ['duruş', { ...ilk, down: [{ m: z.m, from: 40, to: 46 }] }],
      ['ek mesai', { ...ilk, ekMesai: [{ m: z.m, gun: 1, vardiya: '3' }] }],
      ['kilit', { ...ilk, locks: { ...ilk.locks, [z.id]: { m: z.m, S: z.S } } }],
      ['yön', { ...ilk, w: { ...ilk.w, yonEmir: { [z.job]: 'geri' } } }],
      ['istasyon sırası', { ...ilk, w: { ...ilk.w, istSira: { [z.m]: [z.id] } } }],
      ['ayar', { ...ilk, w: { ...ilk.w, dondurma: 1 } }],
    ];
    for (const [ad, c] of degisiklikler) {
      k.ortakYaz(c); k.sahada(x.id, basladi(x, x.S + 0.1));
      assert.ok(k.hatalar().length > 0, ad); assert.equal(k.uygula().durum, 'bozuk', ad);
      assert.ok(k.oku().ayni.every((y) => !y), `${ad}: hiçbir saklanan hesap kullanılmaz`);
      k.sahada(x.id, null);
    }
    k.ortakYaz(ilk); assert.deepEqual(k.hatalar(), []);
  });

  test('K10: taşınan işin süresi, adedi ya da takvimi değişirse hesabı yeniden yapılır; ilgisiz işin süresi taşımaya dokunmaz', async () => {
    const k = await kokpit(7220), r = rastgele(7220), ilk = k.ortak();
    assert.ok(await doluYereTasi(k, r)); const a = isId(k, 0), h = k.satirlar()[0]!.hesap!;
    type Rota = { id: string; rota: { k: string; tezgahlar: { id: string; cevrim: number }[] }[] };
    const D = ilk.D as unknown as { urunler: Rota[]; siparisler: { id: string; urun: string; adet: number }[]; tatiller: string[] };
    const sure = (id: string): Calisma => {
      const urun = D.siparisler.find((s) => s.id === emirOf(id))!.urun, adim = id.slice(id.lastIndexOf('.') + 1);
      return { ...ilk, D: { ...ilk.D, urunler: D.urunler.map((u) => (u.id !== urun ? u : { ...u, rota: u.rota.map((q) => (q.k !== adim ? q : { ...q, tezgahlar: q.tezgahlar.map((t) => ({ ...t, cevrim: t.cevrim * 2 })) })) })) } } as unknown as Calisma;
    };
    const kullanildi = (c: Calisma): boolean => { let n = 0; oynat(c, k.satirlar(), KISI, { ...HESAP, tasima: (...x) => { n++; return HESAP.tasima(...x); } }); return n === 0; };
    assert.equal(kullanildi(ilk), true);
    assert.equal(kullanildi(sure(a)), false, 'süre');
    assert.equal(kullanildi({ ...ilk, D: { ...ilk.D, siparisler: D.siparisler.map((s) => (s.id === emirOf(a) ? { ...s, adet: s.adet + 5 } : s)) } } as Calisma), false, 'adet');
    assert.equal(kullanildi({ ...ilk, D: { ...ilk.D, tatiller: ['2026-10-21 00:00'] } }), false, 'tatil');
    const baska = acik(ilk).find((x) => !h.isler.some((y) => emirOf(y.isId) === x.job))!;
    assert.equal(kullanildi(sure(baska.id)), true, 'ilgisiz işin süresi');
    // Başkası bir işin yerini değiştirdi: saklanan hesap o işi eski yerinde sayar, taşıma yeni plana göre yeniden hesaplanır.
    const itilen = ilk.plan.ops[h.isler.find((y) => y.isId !== a && ilk.plan.ops[y.isId]?.act !== 1)?.isId ?? baska.id]!;
    const kayan: Calisma = { ...ilk, plan: { ...ilk.plan, ops: { ...ilk.plan.ops, [itilen.id]: { ...itilen, S: itilen.S + 30, C: itilen.C + 30 } } } };
    assert.equal(kullanildi(kayan), false, 'başkasının taşıması');
    const yeniden = k.satirlar().map(({ taban: _t, hesap: _h, ...x }) => x);
    assert.deepEqual(k.oku(AN, kayan).deger.plan.ops, k.oku(AN, kayan, yeniden).deger.plan.ops);
  });

  test('K17: taşınan işin emri iptal edilir, adımı kalkar ya da tezgâhı kapanır: satır nedenini söyler, öteki taşımalar yerinde, Uygula reddeder', async () => {
    const k = await kokpit(7230), r = rastgele(7230), ilk = k.ortak();
    const a = await doluYereTasi(k, r); assert.ok(a !== null);
    const b = await doluYereTasi(k, r, false, (x) => x.job !== emirOf(a)); assert.ok(b !== null);
    const v = k.gorunum(), siparis = ilk.D.siparisler, urun = (ilk.D as unknown as { urunler: { id: string; rota: { k: string }[] }[] }).urunler, m = v.locks[a]!.m;
    const u = (siparis.find((s) => s.id === emirOf(a)) as unknown as { urun: string }).urun, i = 0;
    const durumlar: [string, Record<string, unknown>, RegExp][] = [
      ['iptal', { siparisler: siparis.map((s) => (s.id === emirOf(a) ? { ...s, iptal: true } : s)) }, /emir iptal edilmiş/],
      ['havuz', { siparisler: siparis.map((s) => (s.id === emirOf(a) ? { ...s, havuz: true } : s)) }, /emir plan dışına alınmış/],
      ['emir yok', { siparisler: siparis.filter((s) => s.id !== emirOf(a)) }, /adım artık emrin planında yok/],
      ['adım yok', { urunler: urun.map((x) => (x.id === u ? { ...x, rota: x.rota.filter((q) => q.k !== a.slice(a.lastIndexOf('.') + 1)) } : x)) }, /adım artık emrin planında yok/],
      ['tezgâh kapalı', { tezgahlar: ilk.D.tezgahlar.filter((t) => t.id !== m) }, /artık kullanımda değil ya da bu adıma uygun değil/],
    ];
    for (const [ad, D, ileti] of durumlar) {
      k.ortakYaz({ ...ilk, D: { ...ilk.D, ...D } } as Calisma);
      const o = k.oku();
      assert.match(o.hatalar[i] ?? '', ileti, ad);
      if (v.locks[b]!.m !== m || ad !== 'tezgâh kapalı') assert.equal(o.hatalar.filter((h) => h !== null).length, 1, ad);
      assert.deepEqual(o.deger.locks[b], v.locks[b], ad); assert.deepEqual(o.deger.plan.ops[b], v.plan.ops[b], ad);
      const y = k.uygula(); assert.equal(y.durum, 'bozuk', ad);
    }
  });

  test('K18: planın başlangıç günü kayınca taşıma başka güne yazılmaz, nedenini söyler', async () => {
    const k = await kokpit(7240); assert.ok(await doluYereTasi(k, rastgele(7240)));
    const c = k.ortak(); k.ortakYaz({ ...c, D: { ...c.D, meta: { baslangic: '2026-10-20' } } });
    assert.match(k.hatalar()[0]!, /başlangıç/i); assert.deepEqual(k.gorunum().locks, c.locks); assert.equal(k.uygula().durum, 'bozuk');
  });

  test('Risk 5527-3, 4: geri kaydı ve kilit bugünkü ortak kayıttan yazılır; öndeki satır düşünce sonraki yeniden hesaplanır', async () => {
    const k = await kokpit(7250), r = rastgele(7250);
    const a = await doluYereTasi(k, r, true); assert.ok(a !== null);
    const x = ilgisiz(k); k.sahada(x.id, basladi(x, x.S + 0.1)); k.kaydaYaz();
    const y = k.uygula(); assert.equal(y.durum, 'yaz'); if (y.durum !== 'yaz') return;
    const geri = (y.deger as unknown as { bekleyen: { geri: { yol: string[]; id: string; once?: unknown }[] }[] }).bekleyen.at(-1)!.geri;
    for (const g of geri.filter((q) => q.yol[0] === 'locks')) assert.deepEqual(g.once, k.ortak().locks[g.id]);
    assert.ok(await doluYereTasi(k, r, true));
    let n = 0; const say = { ...HESAP, tasima: (...q: Parameters<typeof HESAP.tasima>) => { n++; return HESAP.tasima(...q); } };
    oynat(k.ortak(), k.satirlar(), KISI, say); assert.equal(n, 0);
    const [ilk, ...gerisi] = k.satirlar(); const { hesap: _, ...eksik } = ilk!;
    // İlk satırın hesabı değişmiş gibi: sonraki satırın saklananı da kullanılmaz.
    oynat(k.ortak(), [eksik, ...gerisi], KISI, say); assert.equal(n, 2);
  });

  test('K14: satırların tabanı kayıtta farkla durur, okununca aynıdır; 1500 işte 30 dizmenin her birinden önce bütün plan değişse de tabanlar 3 MB altındadır', async () => {
    const k = await kokpit(7260), r = rastgele(7260), ilk = imza(k.ortak()).yer;
    assert.ok(await doluYereTasi(k, r)); const x = ilgisiz(k); k.sahada(x.id, basladi(x, x.S + 0.1)); assert.ok(await doluYereTasi(k, r));
    const l = k.satirlar(), kapali = tabanlariKapat(l, ilk);
    assert.deepEqual(tabanlariAc(JSON.parse(JSON.stringify(kapali)) as typeof kapali, ilk), l);
    const boy = (x: readonly TaslakSatiri[], y: Readonly<Record<string, string>>): number => Buffer.byteLength(JSON.stringify(tabanlariKapat(x, y).map((z) => z.taban)));
    assert.ok(boy(l, ilk) < 4000, String(boy(l, ilk)));
    const buyuk = (n: number): unknown => ({ ...(k.ortak() as object), plan: { dataVer: 1, ops: Object.fromEntries(Array.from({ length: 1500 }, (_, i) => { const id = `${String(100_000 + i)}.10`, S = i / 7 + n; return [id, { id, m: String(100 + i % 60), S, C: S + 7.283333333333303, act: i < 60 ? 1 : 0 }]; })) } });
    const satir = (n: number): TaslakSatiri => ({ komut: { tur: 'yeniden-planla', isler: ['*'] } as TaslakSatiri['komut'], ne: '', t: 0, taban: tabanOf(buyuk(n)) }), cok = Array.from({ length: 30 }, (_, i) => satir(i + 1));
    const en = boy(cok, imza(buyuk(0)).yer); assert.ok(en < 3 * 1024 * 1024, String(en));
    const ayni = boy(cok.map((x) => ({ ...x, taban: cok[0]!.taban! })), imza(buyuk(1)).yer); assert.ok(ayni < 100_000, String(ayni));
  });
});
