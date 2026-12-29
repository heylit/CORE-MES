import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { TaslakCevabi, TaslakUygulaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { HESAP_KURALI } from './taslak-kurallar.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 5527: Kokpit'in bütün yolu uçlardan, terminalden gerçek başlatma, sayım, duraklatma ve bitirmeyle. Kurallar sahada-baslayan-5527.test.ts'te
// gerçek motorla sınanır; burada satırın veritabanından dönüşü, sahanın okunuşu, Uygula ve Canlıya al. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslakta taşıma varken sahada başlayan iş (5527)', () => {
  const { c, vt, ortamAl, tamam, istek, yeniAdim, isEmirleriAc, girdiyiIstasyonaKoy, planla, yayinla, temizle, taslagim, tasi, diz, gorulen, calismaOku, calismaKaydet, makineA, makineB } = taslaktanCanliyaOrtami();
  type Op = { m: string; S: number; C: number; act?: number; adetN?: number };
  type Gorunum = { plan: { ops: Record<string, Op>; dataVer: number }; dataVer: number; locks: Record<string, { m: string; S: number }> };
  const TASLAK = '/plan/taslagim';
  const oku = async () => { const r = await istek(c.planlama, 'GET', TASLAK); assert.equal(r.statusCode, 200, r.body); temiz(r.body); const t = r.json<TaslakCevabi>(); return { t, v: t.calisma as unknown as Gorunum, satirlar: t.taslak!.satirlar }; };
  const temiz = (govde: string): void => { for (const alan of ['"taban":', '"hesap":', '"saha":', '"gorulen":', '"dizilmemis":']) assert.equal(govde.includes(alan), false, `${alan} dışarı verilmedi`); };
  const operator = async () => {
    const { id } = (await ortamAl().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'"))!;
    await vt().tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, istasyon_id FROM makine WHERE id = ANY($2::int[]) ON CONFLICT DO NOTHING', [id, [Number(makineA()), Number(makineB())]]));
    return (await vt().tx((db) => kullaniciYukle(db, id)))!;
  };
  const emri = async (isEmri: number) => (await ortamAl().sahip.tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [isEmri]))!.e;
  // A tezgâhında üç, B tezgâhında iki iş; ikisi (A'nın ikinci ve üçüncüsü) kişinin taslağında ileri taşınmış ve dizilmiştir.
  async function hazirla() {
    // Önceki denemede süren iş tezgâhını bırakır.
    for (const { e } of await ortamAl().sahip.sorgu<{ e: number }>("SELECT DISTINCT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE durum = 'calisiyor'")) await istek(c.operator, 'POST', `/uretim-emirleri/${String(e)}/duraklat`, {});
    await temizle();
    const isler: { emir: number; isEmri: number; k: string }[] = [];
    for (const m of [makineA(), makineA(), makineA(), makineB(), makineB()]) {
      const isEmri = (await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: Number(m) } })], 10))[0]!;
      await girdiyiIstasyonaKoy(isEmri, '10');
      isler.push({ emir: await emri(isEmri), isEmri, k: '' });
    }
    // Önceki denemenin duruşu, kilidi ve yönü kalmaz.
    const eski = await calismaOku();
    if (eski.calisma.plan !== null) await calismaKaydet({ ...eski.calisma, down: [], locks: {}, w: { ...(eski.calisma['w'] as object), yonEmir: {} } }, eski.surum);
    await yayinla({ calismaSurumu: await planla() });
    const ops = (await calismaOku()).calisma.plan!.ops as unknown as Record<string, Op>;
    for (const x of isler) { const k = Object.keys(ops).find((id) => id.startsWith(`${String(x.emir)}.`)); assert.ok(k, `emir ${String(x.emir)} planda`); x.k = k; }
    const [, y, w] = isler as [typeof isler[0], typeof isler[0], typeof isler[0]];
    await tasi(y.k, makineA(), 48); await tasi(w.k, makineA(), 72);
    const v = (await oku()).v;
    assert.deepEqual([v.plan.ops[y.k]!.S, v.plan.ops[w.k]!.S], [48, 72]);
    return { isler, y, w, z: isler[3]!, once: v };
  }
  const yerinde = (v: Gorunum, once: Gorunum, haric: readonly string[], ne: string): void => {
    for (const [k, x] of Object.entries(once.plan.ops)) if (!haric.includes(k)) assert.deepEqual([v.plan.ops[k]?.m, v.plan.ops[k]?.S, v.plan.ops[k]?.C], [x.m, x.S, x.C], `${ne}: ${k} yerinde`);
    assert.deepEqual(v.locks, once.locks, `${ne}: kilitler`);
  };
  const canli = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler;

  test('K11, K12, K16: başka iş, sonra taşınan iş terminalde başlar, sayılır, durur, biter; taşımalar yerinde kalır, Uygula ve Canlıya al sahadaki yeri yazar', async () => {
    const { y, w, z, once } = await hazirla(), op = await operator();
    await vt().tx((db) => emirBaslat(db, op, z.emir));
    let g = await oku();
    assert.deepEqual(g.satirlar.map((s) => [s.hata, s.uyari ?? null]), [[null, null], [null, null], [null, null], [null, null]]);
    assert.equal(g.v.plan.ops[z.k]!.act, 1); yerinde(g.v, once, [z.k], 'başka iş başladı');
    const basladi = g.v.plan.ops[z.k]!.S;

    // Başkasının ilgisiz yazması sahanın hâlini ortak kayda geçirir.
    const o = await calismaOku(); await calismaKaydet({ ...o.calisma, iz: [] } as unknown as typeof o.calisma, o.surum, c.planlama2);
    g = await oku(); assert.ok(g.satirlar.every((s) => s.hata === null)); yerinde(g.v, once, [z.k], 'kayda yazıldı');
    await vt().tx((db) => emirSayim(db, op, z.emir, { tur: 'saglam', adet: 3 }, { ilkParca: 'gerekmez' }));
    g = await oku(); assert.equal(g.v.plan.ops[z.k]!.adetN, 3); yerinde(g.v, once, [z.k], 'sayıldı');
    await tamam(c.operator, 'POST', `/uretim-emirleri/${String(z.emir)}/duraklat`, {});
    g = await oku(); assert.ok(g.satirlar.every((s) => s.hata === null)); yerinde(g.v, once, [z.k], 'durdu');

    // Taşınan işin kendisi.
    await vt().tx((db) => emirBaslat(db, op, y.emir));
    g = await oku();
    assert.ok(g.satirlar.every((s) => s.hata === null), JSON.stringify(g.satirlar.map((s) => s.hata)));
    assert.match(g.satirlar[0]!.uyari ?? '', /^\S+ OP \d+ sahada başladı \(.+\); bu taşımanın hükmü kalmadı\.$/);
    assert.equal(g.v.plan.ops[y.k]!.act, 1); assert.ok(g.v.plan.ops[y.k]!.S < 48, 'sahadaki saatinde');
    yerinde(g.v, once, [z.k, y.k], 'taşınan iş başladı');
    await vt().tx((db) => emirSayim(db, op, y.emir, { tur: 'saglam', adet: 4 }, { ilkParca: 'gerekmez' }));

    const u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum });
    assert.equal(u.durum, 'uygulandi', JSON.stringify(u));
    const ortak = (await calismaOku()).calisma as unknown as Gorunum;
    yerinde(ortak, once, [z.k, y.k], 'uygulandı');
    assert.ok(Math.abs(ortak.plan.ops[z.k]!.S - basladi) < 1e-6, 'başlayan iş sahadaki saatinde'); assert.equal(ortak.plan.ops[y.k]!.adetN, 4);
    await vt().tx((db) => emirSayim(db, op, y.emir, { tur: 'saglam', adet: 2 }, { ilkParca: 'gerekmez' }));
    assert.equal(((await calismaOku()).calisma as unknown as Gorunum).plan.ops[y.k]!.adetN, 6, 'sonraki sayım da sahadan');

    await yayinla({ calismaSurumu: (await calismaOku()).surum });
    const l = await canli(), gun0 = Date.parse(`${((await calismaOku()).calisma['D'] as { meta: { baslangic: string } }).meta.baslangic}T00:00:00+03:00`);
    assert.equal(l.find((q) => q.isEmriId === y.isEmri)!.durum, 'basladi');
    assert.ok(Math.abs(Date.parse(l.find((q) => q.isEmriId === w.isEmri)!.baslangic) - (gun0 + 72 * 3_600_000)) < 60_000, 'taşınan iş canlıda yeni yerinde');
  });

  test('K11: iş başladıktan sonra yeni taşıma yazılır ve dizilir, taslak doğrudan canlıya alınır', async () => {
    const { isler, y, w, z, once } = await hazirla(), op = await operator();
    await vt().tx((db) => emirBaslat(db, op, z.emir));
    const v0 = isler[4]!; await tasi(v0.k, makineB(), 96);
    await vt().tx((db) => emirSayim(db, op, z.emir, { tur: 'saglam', adet: 5 }, { ilkParca: 'gerekmez' }));
    const g = await oku(); assert.ok(g.satirlar.every((s) => s.hata === null));
    yerinde({ ...g.v, locks: once.locks }, once, [z.k, v0.k], 'yeni taşıma'); assert.equal(g.v.plan.ops[v0.k]!.S, 96); assert.equal(g.v.plan.ops[z.k]!.adetN, 5);
    await yayinla(await gorulen());
    const gun0 = Date.parse(`${((await calismaOku()).calisma['D'] as { meta: { baslangic: string } }).meta.baslangic}T00:00:00+03:00`), l = await canli();
    for (const [x, S] of [[y, 48], [w, 72], [v0, 96]] as const) assert.ok(Math.abs(Date.parse(l.find((q) => q.isEmriId === x.isEmri)!.baslangic) - (gun0 + S * 3_600_000)) < 60_000, `${x.k} canlıda ${String(S)}`);
    assert.equal(l.find((q) => q.isEmriId === z.isEmri)!.durum, 'basladi');
  });

  test('K12: taşınan iş başlayıp biter: satır uyarır, öteki taşıma yerinde, Uygula geçer', async () => {
    const { y, w, once } = await hazirla(), op = await operator();
    await vt().tx((db) => emirBaslat(db, op, y.emir));
    await vt().tx((db) => emirSayim(db, op, y.emir, { tur: 'saglam', adet: 10 }, { ilkParca: 'gerekmez' }));
    await vt().tx((db) => emirBitir(db, op, y.emir));
    const g = await oku();
    assert.ok(g.satirlar.every((s) => s.hata === null), JSON.stringify(g.satirlar.map((s) => s.hata)));
    assert.match(g.satirlar[0]!.uyari ?? '', /^\S+ OP \d+ sahada bitti; bu değişikliğin hükmü kalmadı\.$/);
    assert.equal(g.v.plan.ops[w.k]!.S, 72); assert.deepEqual(g.v.locks[w.k], once.locks[w.k]);
    assert.equal((await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum })).durum, 'uygulandi');
  });

  test('K10, K13: başkası aynı tezgâha duruş yazınca taslak bayattır ve sorulur; eski biçimde yazılmış taslak açılır', async () => {
    const { y, w, z } = await hazirla(), op = await operator();
    // Eski biçim: 5527'nin alanları yoktur.
    await ortamAl().sahip.sorgu("UPDATE plan_taslagi SET komutlar = (SELECT jsonb_agg((e - 'taban' - 'hesap') #- '{komut,saha}' ORDER BY sira) FROM jsonb_array_elements(komutlar) WITH ORDINALITY AS x(e, sira))");
    const eski = await oku(); assert.equal(eski.satirlar.length, 4); assert.deepEqual([eski.satirlar[0]!.hata, eski.satirlar[2]!.hata], [null, null]);
    await tamam(c.planlama, 'POST', `${TASLAK}/vazgec`, { taslakSurumu: eski.t.taslak!.surum });
    await tasi(y.k, makineA(), 48); await tasi(w.k, makineA(), 72);
    const o = await calismaOku();
    await calismaKaydet({ ...o.calisma, down: [{ m: makineA(), from: 48, to: 60 }] } as unknown as typeof o.calisma, o.surum, c.planlama2);
    await vt().tx((db) => emirBaslat(db, op, z.emir));
    const g = await oku(); assert.ok(g.satirlar.some((s) => s.hata !== null), 'dizme bayat');
    const u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum });
    assert.equal(u.durum, 'secim', 'aynı tezgâh sorulur');
    assert.equal((await taslagim()).taslak!.satirlar.length, 4);
  });

  test('5527 B1: taşınan iş ya da aynı tezgâhtaki öteki iş başlar, başkası başka tezgâhtaki emrin yönünü değiştirir: seçim sorulmaz, satır hata vermez, taşımalar yerinde, Uygula geçer', async () => {
    for (const tasinan of [true, false]) {
      const { isler, y, w } = await hazirla(), op = await operator();
      await vt().tx((db) => emirBaslat(db, op, tasinan ? y.emir : isler[0]!.emir));
      const o = await calismaOku(), iz = (o.calisma as unknown as { iz?: unknown[] }).iz ?? [];
      await calismaKaydet({ ...o.calisma, iz: [{ t: Date.now(), kim: 'Deneme planlama2', sayfa: 'Kokpit', ne: 'Yön değişti', ayrinti: '' }, ...iz], w: { ...(o.calisma['w'] as object), yonEmir: { [isler[4]!.k.split('.')[0]!]: 'geri' } } } as unknown as typeof o.calisma, o.surum, c.planlama2);
      let g = await oku(); assert.equal(g.satirlar[0]!.hata, null);
      if (tasinan) assert.match(g.satirlar[0]!.uyari ?? '', /sahada başladı \(.+\); bu taşımanın hükmü kalmadı\.$/); else assert.equal(g.v.locks[y.k]!.S, 48);
      // Ortak plan değiştiği için yalnız yeniden dizmek istenir; başlayan iş başkasının değişikliği diye sorulmaz.
      const ilk = await istek(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum }); assert.equal(ilk.statusCode, 409, ilk.body.slice(0, 400)); assert.match(ilk.body, /artık uygulanamıyor: Plan yeniden dizildi/);
      await diz(); g = await oku();
      assert.ok(g.satirlar.every((s) => s.hata === null), JSON.stringify(g.satirlar.map((s) => s.hata))); assert.equal(g.v.locks[w.k]!.S, 72);
      const u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum });
      assert.equal(u.durum, 'uygulandi', JSON.stringify(u).slice(0, 600));
    }
  });

  test('5569: plandan çıkarılıp yeniden plana alınan iş terminalde başlar, başkası başka emrin yönünü değiştirir: satır hata vermez, iş planda kalır, Uygula geçer', async () => {
    const { isler, z, w } = await hazirla(), op = await operator();
    const komut = async (k: unknown): Promise<unknown> => tamam(c.planlama, 'POST', `${TASLAK}/komut`, { taslakSurumu: (await taslagim()).taslak!.surum, komut: k });
    await komut({ tur: 'plandan-cikar', emirler: [String(z.emir)] });
    await komut({ tur: 'plana-al', emirId: String(z.emir), tezgah: makineB(), baslangic: 96 });
    await diz(); assert.ok((await oku()).satirlar.every((s) => s.hata === null));
    await vt().tx((db) => emirBaslat(db, op, z.emir));
    const o = await calismaOku(), iz = (o.calisma as unknown as { iz?: unknown[] }).iz ?? [];
    await calismaKaydet({ ...o.calisma, iz: [{ t: Date.now(), kim: 'Deneme planlama2', sayfa: 'Kokpit', ne: 'Yön değişti', ayrinti: '' }, ...iz], w: { ...(o.calisma['w'] as object), yonEmir: { [isler[4]!.k.split('.')[0]!]: 'geri' } } } as unknown as typeof o.calisma, o.surum, c.planlama2);
    await diz(); const g = await oku();
    assert.ok(g.satirlar.every((s) => s.hata === null), JSON.stringify(g.satirlar.map((s) => s.hata)));
    assert.ok(g.satirlar.some((s) => /sahada başladı \(.+\); plana alırken seçilen yer kullanılmadı/.test(s.uyari ?? '')), JSON.stringify(g.satirlar.map((s) => s.uyari)));
    assert.equal(g.v.plan.ops[z.k]!.act, 1); assert.equal(g.v.locks[w.k]!.S, 72);
    const u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum });
    assert.equal(u.durum, 'uygulandi', JSON.stringify(u).slice(0, 600));
  });

  test('taşınan işi başkası da taşımış, biri sahada başlamış: çatışma sorulur, "benim" seçilince taşımalar durur; sonra taşınan iş başlayınca da', async () => {
    const { y, w, z } = await hazirla(), op = await operator();
    await vt().tx((db) => emirBaslat(db, op, z.emir));
    const o = await calismaOku(), ortak = o.calisma as unknown as Gorunum, x = ortak.plan.ops[w.k]!;
    await calismaKaydet({ ...o.calisma, down: [{ m: makineA(), from: 100, to: 110 }], locks: { ...ortak.locks, [w.k]: { m: makineB(), S: 120 } }, plan: { ...o.calisma.plan!, ops: { ...ortak.plan.ops, [w.k]: { ...x, m: makineB(), S: 120, C: 120 + x.C - x.S } } } } as unknown as typeof o.calisma, o.surum, c.planlama2);
    const g = await oku(), u = await tamam<TaslakUygulaCevabi>(c.planlama, 'POST', `${TASLAK}/uygula`, { taslakSurumu: g.t.taslak!.surum }) as unknown as { durum: string; catismalar: { anahtar: string }[] };
    assert.equal(u.durum, 'secim', JSON.stringify(u).slice(0, 500));
    // Sahada başlayan iş kimsenin değişikliği değildir, sorulmaz (5527).
    assert.ok(u.catismalar.length > 0 && !JSON.stringify(u.catismalar).includes(z.k), JSON.stringify(u.catismalar));
    await tamam(c.planlama, 'POST', `${TASLAK}/secim`, { taslakSurumu: g.t.taslak!.surum, calismaSurumu: (await calismaOku()).surum, secimler: Object.fromEntries(u.catismalar.map((q) => [q.anahtar, 'benim'])) });
    const h = await oku(); assert.ok(h.satirlar.every((s) => s.hata === null));
    assert.deepEqual([h.v.locks[y.k]!.S, h.v.locks[w.k]!.S, h.v.locks[w.k]!.m], [48, 72, makineA()]);
    const o2 = await calismaOku(); await calismaKaydet({ ...o2.calisma, iz: [] } as unknown as typeof o.calisma, o2.surum, c.planlama2);
    await vt().tx((db) => emirBaslat(db, op, y.emir));
    const n = await oku(); assert.ok(n.satirlar.every((s) => s.hata === null), JSON.stringify(n.satirlar.map((s) => s.hata))); assert.equal(n.v.locks[w.k]!.S, 72); assert.match(n.satirlar[0]!.uyari ?? '', /sahada başladı/);
  });

  test('5543 Risk Ş3: eski kuralla saklanmış ya da kuralı yazılmamış hesap kullanılmaz, taşıma yeniden hesaplanır; bugünkü kuralınki kullanılır', async () => {
    const { y } = await hazirla();
    // Saklanan yer elle bozulur: hesap okunuyorsa görünür, yeniden hesaplanıyorsa görünmez.
    const boz = (kural: string) => ortamAl().sahip.sorgu(`UPDATE plan_taslagi SET komutlar = jsonb_set(jsonb_set(komutlar, '{0,hesap,isler,0,S}', '56'), '{0,hesap,kural}', '${kural}')`);
    await boz(String(HESAP_KURALI)); assert.equal((await oku()).v.locks[y.k]!.S, 56, 'bugünkü kuralın hesabı kullanılır');
    await boz(String(HESAP_KURALI - 1)); assert.equal((await oku()).v.locks[y.k]!.S, 48);
    await ortamAl().sahip.sorgu("UPDATE plan_taslagi SET komutlar = komutlar #- '{0,hesap,kural}'"); assert.equal((await oku()).v.locks[y.k]!.S, 48);
    await diz(); assert.ok((await oku()).satirlar.every((s) => s.hata === null));
    const yazilan = await ortamAl().sahip.tek<{ k: number | null; s: number }>("SELECT (komutlar #>> '{0,hesap,kural}')::int AS k, (komutlar #>> '{0,hesap,isler,0,S}')::float8 AS s FROM plan_taslagi");
    assert.deepEqual([yazilan!.k, yazilan!.s], [HESAP_KURALI, 48], 'yeniden hesaplanan satır bugünkü kuralla saklanır');
  });
});
