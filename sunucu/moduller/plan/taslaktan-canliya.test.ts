import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderSonucu, CanliFarkiCevabi, GondermeOnizlemesiSonucu, TaslakCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 4838: kişinin taslağı ortak çalışmaya yazılır ve plan aynı işlemde canlıya alınır. Herhangi bir ret taslağı, ortak çalışmayı ve canlıyı
// olduğu gibi bırakır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslaktan tek işlemde canlıya', () => {
  const { c, vt, ortamAl, tamam, istek, CANLIYA, kur, govde, yayinla, taslagim, tasi, diz, fark, gorulen, dokum, planSurumu, makineA } = taslaktanCanliyaOrtami();

  const canli = async (id: number) => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((y) => y.isEmriId === id)!;

  test('TC-01 (T1, T18, T23, K6): taslak ortak plana yazılır, silinir ve canlıya geçer; liste, canlıdaki yer ve denetim satırı aynıdır', async () => {
    const { a, ka, ops } = await kur();
    const ilk = await fark();
    assert.deepEqual([ilk.yayinda, ilk.isler, ilk.gonderme?.taslakSurumu, ilk.gonderme?.komut], [true, [], null, 0]);
    const eskiYer = await canli(a);
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const f = await fark();
    assert.deepEqual([f.yayinda, f.isler.map((x) => [x.k, x.tur]), f.gonderme?.komut, f.gonderme?.bozuk, f.gonderme?.secim], [false, [[ka, 'saat']], 2, [], false]);
    assert.deepEqual(f.isler[0]!.eski, { kaynak: eskiYer.kaynak, baslangic: eskiYer.baslangic });
    const taslaksiz = await tamam<CanliFarkiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi/canli-farki');
    assert.deepEqual([taslaksiz?.isler, taslaksiz && 'gonderme' in taslaksiz], [[], false], 'taslak istenmezse ortak planın farkı');

    const g = await gorulen();
    const once = await planSurumu();
    const r = await yayinla(g);
    assert.equal(r.uygulama?.oncekiSurum, g.calismaSurumu);
    assert.deepEqual([r.uygulama?.uygulanan, r.uygulama?.dusen], [2, 0]);
    assert.equal(await planSurumu(), once + 1);
    assert.equal((await taslagim()).taslak, null);
    const yer = await canli(a);
    assert.deepEqual({ kaynak: yer.kaynak, baslangic: yer.baslangic }, f.isler[0]!.yeni);
    const son = await fark();
    assert.deepEqual([son.yayinda, son.isler, son.gonderme?.calismaSurumu], [true, [], r.uygulama?.calismaSurumu]);
    const d = await vt().tek<{ x: string }>("SELECT to_jsonb(k)::text AS x FROM denetim_kaydi k WHERE to_jsonb(k)::text LIKE '%planlama-calismasi/canliya-al%' ORDER BY id DESC LIMIT 1");
    assert.match(d!.x, new RegExp(`"oncekiSurum": ?${String(g.calismaSurumu)}`));
  });

  test('TC-02 (T2, T5): 4 saat gerekçesi yoksa hiçbir tablo değişmez; gerekçeyle ikinci istek geçer', async () => {
    const { ka, kb, ops } = await kur(true);
    await tasi(ka, makineA(), ops[kb]!.C + 24);
    const g = await gorulen();
    const once = await dokum();
    const red = await istek(c.planlama, 'POST', CANLIYA, { ...govde(g), dortSaatGerekcesi: null });
    assert.ok(red.statusCode >= 400 && red.statusCode < 500, red.body);
    assert.deepEqual(await dokum(), once);
    await yayinla(g);
    assert.equal((await taslagim()).taslak, null);
  });

  test('TC-03 (T3, T4): onaydan sonraki ve canlı yazımı sırasındaki ret taslağı, ortak planı ve canlıyı geri verir', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen();
    await tamam(c.yonetici, 'POST', '/ayarlar/plan.dort-goz/degistir', { deger: true });
    try {
      const once = await dokum();
      const red = await istek(c.planlama, 'POST', CANLIYA, govde(g));
      assert.ok(red.statusCode === 403 || red.statusCode === 409, red.body);
      assert.deepEqual(await dokum(), once, 'dört göz reddi onaydan sonradır');
    } finally { await tamam(c.yonetici, 'POST', '/ayarlar/plan.dort-goz/degistir', { deger: false }); }
    const { sahip } = ortamAl();
    await sahip.sorgu("CREATE FUNCTION deneme_ret() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
    await sahip.sorgu('CREATE TRIGGER deneme_ret AFTER UPDATE ON plan_durumu FOR EACH STATEMENT EXECUTE FUNCTION deneme_ret()');
    try {
      const once = await dokum();
      const red = await istek(c.planlama, 'POST', CANLIYA, govde(g));
      assert.ok(red.statusCode >= 400, red.body);
      assert.deepEqual(await dokum(), once);
    } finally {
      await sahip.sorgu('DROP TRIGGER deneme_ret ON plan_durumu');
      await sahip.sorgu('DROP FUNCTION deneme_ret()');
    }
    await yayinla(g);
  });

  // Öteki planlamacı aynı işi taşıyıp ortak plana yazar.
  const catismaKur = async () => {
    const x = await kur();
    await tasi(x.ka, makineA(), x.ops[x.ka]!.S + 72);
    const v = await tasi(x.ka, makineA(), x.ops[x.ka]!.S + 120, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    // Kişinin dizilişi bayatladı; Kokpit göndermeden önce yeniden dizdirir.
    await diz();
    return x;
  };

  test('TC-04 (T7, T8, T9, T10, T17): araya giren değişiklikte seçim döner ve yazılmaz; seçimle, yeni istek kimliğiyle geçer', async () => {
    for (const karar of ['benim', 'onun'] as const) {
      await catismaKur();
      const f = await fark();
      assert.equal(f.gonderme?.secim, true);
      const g = await gorulen();
      const once = await dokum();
      const oz = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.ok('durum' in oz && oz.catismalar.length > 0);
      const kimlik = randomUUID();
      const ilk = await istek(c.planlama, 'POST', CANLIYA, govde(g), kimlik);
      assert.equal(ilk.statusCode, 200, ilk.body);
      const s = ilk.json<CalismaGonderSonucu>();
      assert.ok('durum' in s);
      assert.deepEqual((await istek(c.planlama, 'POST', CANLIYA, govde(g), kimlik)).json(), s);
      const secimler = Object.fromEntries(s.catismalar.map((x) => [x.anahtar, karar]));
      const ayniKimlik = await istek(c.planlama, 'POST', CANLIYA, govde({ ...g, taslak: { ...g.taslak, secimler } }), kimlik);
      assert.notEqual(ayniKimlik.statusCode, 200, 'aynı kimlik başka gövdeyle yazmaz');
      assert.deepEqual(await dokum(), once);
      const secimli = { ...g, taslak: { ...g.taslak, secimler } };
      if (karar === 'onun') {
        // Taşıması düşen kişinin ona göre dizdiği plan bayattır (taslak-kurallar uygulaKarari K5): hiçbiri yazılmaz.
        assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(secimli))).statusCode, 409);
        assert.deepEqual(await dokum(), once);
        continue;
      }
      assert.equal((await yayinla(secimli)).uygulama!.dusen, 0);
      assert.equal((await fark()).yayinda, true);
    }
  });

  test('TC-14: seçim taslağa yazılır; ortak plan ve canlı değişmez, kalan taslak yeniden dizilip seçimsiz canlıya alınır', async () => {
    for (const karar of ['benim', 'onun'] as const) {
      await catismaKur();
      const g = await gorulen();
      const oz = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.ok('durum' in oz);
      const secimler = Object.fromEntries(oz.catismalar.map((x) => [x.anahtar, karar]));
      const secim = (b: Record<string, unknown>) => istek(c.planlama, 'POST', '/plan/taslagim/secim', { taslakSurumu: g.taslak.surum, calismaSurumu: g.calismaSurumu, secimler, ...b });
      const once = await dokum();
      assert.equal((await secim({ secimler: {} })).statusCode, 409, 'eksik seçim yazılmaz');
      assert.equal((await secim({ calismaSurumu: g.calismaSurumu - 1 })).statusCode, 409, 'görülmeyen çalışmaya göre seçim yazılmaz');
      assert.deepEqual(await dokum(), once);
      const r = await secim({});
      assert.equal(r.statusCode, 200, r.body);
      const { plan_taslagi: _a, ...ortakOnce } = once, { plan_taslagi: _b, ...ortakSonra } = await dokum();
      assert.deepEqual(ortakSonra, ortakOnce);
      const t = r.json<TaslakCevabi>().taslak;
      if (karar === 'onun') { assert.equal(t, null, 'düşen tek değişiklikle taslak kalkar'); assert.equal((await fark()).gonderme?.secim, false); continue; }
      assert.deepEqual([t?.satirlar.map((s) => [s.komut.tur, s.hata]), t?.tabanSurum, (await fark()).gonderme?.secim], [[['tasi', null]], g.calismaSurumu, false]);
      await diz();
      const listede = (await fark()).isler.map((x) => x.yeni);
      assert.equal((await yayinla(await gorulen())).uygulama!.dusen, 0);
      assert.ok(listede.length > 0);
      assert.equal((await fark()).yayinda, true);
    }
  });
});
