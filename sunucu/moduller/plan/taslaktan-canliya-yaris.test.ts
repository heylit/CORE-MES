import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { CalismaGonderCevabi, GondermeOnizlemesiSonucu, TaslakCevabi, TaslakUygulaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// Yetki, kilit ve aynı anda gelen istekler (4838). Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslaktan canlıya, yetki ve eşzamanlılık', () => {
  const {
    c, vt, ortamAl, girisCerezi, kisiEkle, tamam, istek, yeniAdim, isEmirleriAc, CANLIYA, calismaOku, calismaKaydet, planla, temizle, kur, govde, yayinla, taslagim, tasi,
    diz, fark, gorulen, dokum, planSurumu, makineA, makineB,
  } = taslaktanCanliyaOrtami();

  test('TC-08 (T14): plan.yaz olmadan taslaklı ve taslaksız canlıya alma 403; yazma yok', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen();
    const once = await dokum();
    const rol = (await vt().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('deneme_onayci', 'Deneme onaycı') RETURNING id"))!.id;
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest(ARRAY['plan.oku', 'plan.planlama-oku', 'plan.studyo', 'plan.canliya-al'])", [rol]);
    await kisiEkle('onayci', rol);
    const onayci = await girisCerezi('onayci');
    for (const x of [g, { calismaSurumu: g.calismaSurumu }]) assert.equal((await istek(onayci, 'POST', CANLIYA, govde(x))).statusCode, 403);
    assert.equal((await fark(onayci)).gonderme?.taslakSurumu, null, 'yazamayanın taslağı yoktur');
    assert.deepEqual(await dokum(), once);
  });

  test('TC-09 (T17, T33): önizleme taslağı uygulayıp geri alır, hiçbir tablo değişmez', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen();
    const once = await dokum();
    const oz = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
    assert.ok(!('durum' in oz));
    assert.deepEqual(oz.ihlaller, []);
    assert.deepEqual(await dokum(), once);
  });

  test('TC-12 (Risk K3): önizlemede sıraya aykırı adımın nedeni taslaklı plandan yazılır', async () => {
    await temizle();
    const [i1, i2] = await isEmirleriAc([yeniAdim(), yeniAdim()], 10) as [number, number];
    await yayinla({ calismaSurumu: await planla() });
    const ops = (await calismaOku()).calisma.plan!.ops;
    const k1 = Object.keys(ops).filter((k) => ops[k]!.C > ops[k]!.S).sort((x, y) => ops[x]!.S - ops[y]!.S)[0]!;
    await tasi(k1, ops[k1]!.m, ops[k1]!.S + 72);
    const g = await gorulen();
    // Yazım ikinci adımı öncülünden önceye koyar; birinci adım taslaktaki saatinde kaldığı için kayma yoktur.
    const { sahip } = ortamAl();
    await sahip.sorgu(`CREATE FUNCTION deneme_one_al() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.is_emri_id = ${String(i2)} THEN NEW.kilitli := false; NEW.baslangic := NEW.baslangic - interval '2 days'; NEW.bitis := NEW.bitis - interval '2 days'; END IF; RETURN NEW; END $$`);
    await sahip.sorgu('CREATE TRIGGER deneme_one_al BEFORE INSERT ON plan_senaryo_yerlesimi FOR EACH ROW EXECUTE FUNCTION deneme_one_al()');
    try {
      const oz = await tamam<GondermeOnizlemesiSonucu>(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.ok(!('durum' in oz));
      assert.deepEqual(oz.ihlaller.map((x) => [x.isEmriId, x.kilitli, x.neden]), [[i2, false, null]]);
      assert.equal(oz.ihlaller[0]!.oncul?.k, k1, `öncül ${String(i1)}`);
    } finally {
      await sahip.sorgu('DROP TRIGGER deneme_one_al ON plan_senaryo_yerlesimi');
      await sahip.sorgu('DROP FUNCTION deneme_one_al()');
    }
  });

  test('TC-10 (T24, T25): aynı anda iki gönderimden biri geçer; öteki 409 ya da seçim alır, 500 ve kayıp yazma olmaz', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    const [g1, g2, once] = [await gorulen(), await gorulen(c.planlama2), await planSurumu()];
    const l = await Promise.all([istek(c.planlama, 'POST', CANLIYA, govde(g1)), istek(c.planlama, 'POST', CANLIYA, govde(g1)), istek(c.planlama2, 'POST', CANLIYA, govde(g2))]);
    assert.deepEqual(l.map((x) => x.statusCode).toSorted((x, y) => x - y), [200, 409, 409], l.map((x) => x.body.slice(0, 200)).join('\n'));
    assert.equal(await planSurumu(), once + 1);
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_taslagi'))!.n, 1, 'reddedilenin taslağı durur');
  });

  test('TC-11 (T22): yalnız yeri değişmeyen kilit de gönderilir; liste boşken kapı açık, sonra kapalı', async () => {
    const { ka, ops } = await kur();
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, locks: { [ka]: { m: ops[ka]!.m, S: ops[ka]!.S } } }, surum);
    const f = await fark();
    assert.deepEqual([f.isler, f.yayinda], [[], false]);
    await yayinla({ calismaSurumu: f.gonderme!.calismaSurumu });
    assert.equal((await fark()).yayinda, true);
  });

  test('TC-16 (T15): kilit yetkisi taslaktan sonra alınırsa kilit kaldıran taslak canlıya geçmez, hiçbir şey yazılmaz', async () => {
    const { ka, ops } = await kur();
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, locks: { [ka]: { m: ops[ka]!.m, S: ops[ka]!.S } } }, surum);
    const y = await tamam<TaslakCevabi>(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: null, komut: { tur: 'yeniden-planla', isler: ['*'], kilitKaldir: true } });
    assert.ok(y.taslak);
    await diz();
    const g = await gorulen();
    const { sahip } = ortamAl();
    const eski = await sahip.sorgu<{ rol_id: number }>("DELETE FROM rol_islemi WHERE islem = 'plan.kilitle' RETURNING rol_id");
    try {
      const once = await dokum();
      for (const yol of [CANLIYA, '/plan/planlama-calismasi/onaya-gonder']) assert.equal((await istek(c.planlama, 'POST', yol, yol === CANLIYA ? govde(g) : { ad: 'Deneme', ...g })).statusCode, 403, yol);
      const oz = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.equal(oz.statusCode, 403, 'önizleme');
      assert.deepEqual(await dokum(), once);
    } finally { for (const r of eski) await sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.kilitle')", [r.rol_id]); }
    await yayinla(g);
  });

  test('TC-17 (T26, T27, T29): yazma ile gönderim yarışır; aynı kimlik ikinci sürüm açmaz; onaydan çekilen plan ortakta kalır', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    const g = await gorulen(), s0 = await planSurumu();
    const l = await Promise.all([istek(c.planlama, 'POST', CANLIYA, govde(g)), istek(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v })]);
    assert.ok(l.every((x) => x.statusCode === 200 || x.statusCode === 409), l.map((x) => x.body.slice(0, 200)).join());
    // Canlıya alan önce biterse öteki planlamacı 200 ile çatışma da alabilir (gönderenin dizmesi onun işini kaydırmıştır): hiçbir şey yazılmaz.
    const yazdi = l[1].statusCode === 200 && l[1].json<TaslakUygulaCevabi>().durum === 'uygulandi';
    const canliAldi = l[0].statusCode === 200;
    assert.ok(yazdi || canliAldi, 'ikisi birden düşmez');
    assert.equal((await taslagim(c.planlama2)).taslak === null, yazdi, 'yazılmayan iş taslakta kalır');
    assert.equal(await planSurumu(), s0 + (canliAldi ? 1 : 0));
    const f = await fark();
    assert.equal(f.yayinda, !yazdi, 'öteki planlamacının işi canlıda değil');
    assert.equal(f.isler.some((x) => x.k === kb), yazdi, JSON.stringify(f.isler));
    // Yazma önce bittiyse ortak plan değişmiştir; gönderilmeyen taslak yeniden dizilmeden canlıya geçmez (TC-20).
    if (!canliAldi) await diz();
    const g2 = canliAldi ? { calismaSurumu: f.gonderme!.calismaSurumu, planSurumu: f.planSurumu } : await gorulen();
    const kimlik = randomUUID(), s1 = await planSurumu();
    const a1 = await istek(c.planlama, 'POST', CANLIYA, govde(g2), kimlik), a2 = await istek(c.planlama, 'POST', CANLIYA, govde(g2), kimlik);
    assert.deepEqual([a1.statusCode, a2.statusCode, a2.json<CalismaGonderCevabi>().taslak.id === a1.json<CalismaGonderCevabi>().taslak.id, await planSurumu()], [200, 200, true, s1 + 1], a1.body.slice(0, 300));
    await tasi(ka, makineA(), ops[ka]!.S + 144);
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', ...await gorulen() });
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/onaydan-cek`, { surum: y.taslak.surum });
    assert.deepEqual([(await taslagim()).taslak, (await calismaOku()).surum, (await fark()).yayinda, await planSurumu()], [null, y.uygulama!.calismaSurumu, false, s1 + 1]);
  });

  test('TC-18: canlıya alınan dizme öteki planlamacının işini de kaydırdıysa onun uygulaması seçim ister; taslağı durur, ortak plan ve canlı değişmez', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    await tasi(kb, makineB(), ops[kb]!.S + 24);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await yayinla(await gorulen());
    const once = await dokum();
    const r = await tamam<TaslakUygulaCevabi>(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    assert.equal(r.durum, 'secim', JSON.stringify(r).slice(0, 300));
    assert.deepEqual(await dokum(), once);
    assert.equal((await taslagim(c.planlama2)).taslak!.surum, v);
    assert.equal((await fark()).yayinda, true);
  });

  test('TC-19 (4992): canlıya almadan önce başlayıp sonra biten uygulama "canlıda" sayılmaz; değişikliği listede durur ve gönderilir', async () => {
    const { ka, kb, ops } = await kur();
    const { calismaSurumu } = await tamam<{ calismaSurumu: number }>(c.planlama, 'POST', '/plan/taslagim/uygula', { taslakSurumu: await tasi(ka, makineA(), ops[ka]!.S + 72) });
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    // Öteki planlamacının isteği başlar ve taslağının kilidinde bekler; ortak plan bu sırada taslaksız canlıya alınır, sonra istek sürer.
    const { bekleyen } = await vt().tx(async (db) => {
      await db.sorgu('SELECT 1 FROM plan_taslagi FOR UPDATE');
      const uygula = istek(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
      const bekliyor = () => vt().tek("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM plan_taslagi%'");
      for (let i = 0; await bekliyor() === null; i++) {
        assert.ok(i < 100, 'istek kilitte beklemedi');
        await new Promise((t) => { setTimeout(t, 20); });
      }
      await yayinla({ calismaSurumu });
      return { bekleyen: uygula };
    });
    const r = await bekleyen;
    assert.deepEqual([r.statusCode, r.json<TaslakUygulaCevabi>().durum], [200, 'uygulandi'], r.body.slice(0, 300));
    const f = await fark();
    assert.deepEqual([f.yayinda, f.isler.map((x) => [x.k, x.tur])], [false, [[kb, 'saat']]]);
    const s = await planSurumu();
    await yayinla({ calismaSurumu: f.gonderme!.calismaSurumu, planSurumu: f.planSurumu });
    const son = await fark();
    assert.deepEqual([son.yayinda, son.isler, await planSurumu()], [true, [], s + 1]);
  });
});
