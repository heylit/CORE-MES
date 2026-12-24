import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, CalismaGonderSonucu, CanliFarkiCevabi, DegerlendirmeDurumuCevabi, GondermeOnizlemesiSonucu, PlanlamaCalismasiCevabi, TaslakCevabi, TaslakUygulaCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import * as sorgular from './sorgular.ts';

// 4838: kişinin taslağı ortak çalışmaya yazılır ve plan aynı işlemde canlıya alınır. Herhangi bir ret taslağı, ortak çalışmayı ve canlıyı
// olduğu gibi bırakır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslaktan tek işlemde canlıya', () => {
  const { c, vt, ortamAl, girisCerezi, kisiEkle, tamam, istek, yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  // Dizme şimdiyi çeyrek saate yuvarlar: test sürerken sınır geçilirse başlaması geçen iş kayar ve beklenen cevap değişir. Her test kendi
  // başladığı anda durur.
  // saat-serbest: motor planın ilk gününü kendi gerçek saatinden alır; sabit bir tarih verilirse plan ile sunucunun şimdisi ayrı günlere düşer.
  beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: Date.now() }); });
  afterEach(() => { mock.timers.reset(); });
  type Op = { m: string; S: number; C: number; job?: string };
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, Op> }) | null };
  type Kisi = string;
  const GEREKCE = 'Deneme gerekçesi';
  const CANLIYA = '/plan/planlama-calismasi/canliya-al';

  const calismaOku = async () => {
    const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum! };
  };
  const calismaKaydet = async (deger: Calisma, beklenenSurum: number, kim: Kisi = c.planlama) =>
    (await tamam<{ kayit: { surum: number } }>(kim, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const bekle = async (kim: Kisi, is: string) => {
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(kim, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      if (d.durum === 'bitti') return d.cevap;
      await new Promise((t) => { setTimeout(t, 50); });
    }
    return assert.fail('hesap bitmedi');
  };
  const planla = async (): Promise<number> => {
    const ilk = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    const s0 = (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: ilk.calisma, beklenenSurum: ilk.surum })).kayit.surum;
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: s0, istek: { tur: 'plan-kur' } });
    const plan = ((await bekle(c.planlama, is)).sonuc as unknown as { plan: NonNullable<Calisma['plan']> }).plan;
    const { calisma, surum } = await calismaOku();
    const dataVer = calisma.dataVer + 1;
    return calismaKaydet({ ...calisma, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, surum);
  };
  const temizle = async () => {
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, now()), bitis = now(), saglam_adet = 10 WHERE durum <> 'tamam'");
      await db.sorgu('DELETE FROM plan_taslagi');
    });
  };
  // İki ayrı emir iki ayrı tezgâhta, plan kurulu ve canlıda.
  const kur = async (ayniTezgahtaIki = false): Promise<{ a: number; b: number; ka: string; kb: string; ops: Record<string, Op> }> => {
    await temizle();
    const { makineA, makineB } = durum();
    const [a] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineA } })], 10) as [number];
    const [b] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: ayniTezgahtaIki ? makineA : makineB } })], 10) as [number];
    await yayinla({ calismaSurumu: await planla() });
    const ops = (await calismaOku()).calisma.plan!.ops;
    const [ka, kb] = Object.keys(ops).filter((k) => ops[k]!.C > ops[k]!.S).sort((x, y) => Number(ops[x]!.m) - Number(ops[y]!.m) || ops[x]!.S - ops[y]!.S) as [string, string];
    return { a, b, ka, kb, ops };
  };
  const govde = (g: Record<string, unknown>) => ({ ad: 'Deneme', dortSaatGerekcesi: GEREKCE, ...g });
  const yayinla = (g: Record<string, unknown>) => tamam<CalismaGonderCevabi>(c.planlama, 'POST', CANLIYA, govde(g));
  const taslagim = (kim: Kisi = c.planlama) => tamam<TaslakCevabi>(kim, 'GET', '/plan/taslagim');
  // Kokpit'in taşıması: komut taslağa yazılır, sonra taslak yeniden dizilir.
  const tasi = async (k: string, m: string, S: number, kim: Kisi = c.planlama): Promise<number> => {
    const once = (await taslagim(kim)).taslak?.surum ?? null;
    await tamam<TaslakCevabi>(kim, 'POST', '/plan/taslagim/komut', { taslakSurumu: once, komut: { tur: 'tasi', isId: k, tezgah: m, baslangic: S } });
    return diz(kim);
  };
  const diz = async (kim: Kisi = c.planlama): Promise<number> => {
    const taslakSurumu = (await taslagim(kim)).taslak!.surum;
    const { is } = await tamam<{ is: string }>(kim, 'POST', '/plan/taslagim/degerlendirme', { taslakSurumu, istek: { tur: 'plan-uygula', isler: ['*'] } });
    await bekle(kim, is);
    return (await tamam<TaslakCevabi>(kim, 'POST', '/plan/taslagim/diz', { taslakSurumu, is })).taslak!.surum;
  };
  const fark = async (kim: Kisi = c.planlama) => (await tamam<CanliFarkiCevabi>(kim, 'GET', '/plan/planlama-calismasi/canli-farki?taslak=1'))!;
  // Şeridin gönderdiği: kişinin gördüğü üç sürüm.
  const gorulen = async (kim: Kisi = c.planlama) => {
    const f = await fark(kim);
    return { calismaSurumu: f.gonderme!.calismaSurumu, planSurumu: f.planSurumu, taslak: { surum: f.gonderme!.taslakSurumu! } };
  };
  const TABLOLAR = ['plan_taslagi', 'plan_planlama_kaydi', 'plan_planlama_kaydi_gecmisi', 'plan_senaryosu', 'plan_senaryo_yerlesimi', 'plan_senaryo_onay_kaydi', 'plan_yerlesimi', 'plan_durumu', 'plan_degisiklik_defteri', 'plan_canli_gecmisi'];
  const dokum = () => vt().tx(async (db) => {
    const y: Record<string, string> = {};
    for (const t of TABLOLAR) y[t] = (await db.tek<{ m: string }>(`SELECT coalesce(string_agg(x::text, E'\\n' ORDER BY x::text), '') AS m FROM ${t} x`))!.m;
    return y;
  });
  const canli = async (id: number) => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((y) => y.isEmriId === id)!;
  const planSurumu = async () => (await vt().tek<{ surum: number }>('SELECT surum FROM plan_durumu'))!.surum;
  const makineA = () => String(durum().makineA);
  const makineB = () => String(durum().makineB);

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

  test('TC-15 (T33): önizleme ortak çalışmayı kilitlemez; başkası yazarken de cevap verir', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen(), once = await dokum();
    await vt().tx(async (db) => {
      await db.sorgu('SELECT 1 FROM plan_planlama_kaydi WHERE anahtar = $1 FOR UPDATE', [PLANLAMA_ANAHTARI]);
      const r = await istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Deneme', ...g });
      assert.equal(r.statusCode, 200, r.body);
    });
    assert.deepEqual(await dokum(), once);
  });

  test('TC-05 (T11, T12, K4): görülmeyen çalışma, taslak ya da canlı sürümüyle yazılmaz; canlı sürümü verilmeden istek geçersizdir', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const g = await gorulen();
    const { planSurumu: _, ...eksik } = g;
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(eksik))).statusCode, 400);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const once = await dokum();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(g))).statusCode, 409);
    const g2 = await gorulen();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde({ ...g2, taslak: { surum: g2.taslak.surum - 1 } }))).statusCode, 409);
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde({ ...g2, planSurumu: g2.planSurumu - 1 }))).statusCode, 409);
    assert.deepEqual(await dokum(), once);
    await diz();
    assert.deepEqual((await fark()).isler.map((x) => x.k).toSorted(), [ka, kb].toSorted(), 'yenilenen listede öteki planlamacının işi de var');
  });

  test('TC-13 (E1): çatışmayan ama görülmeyen yazma da durdurur; yenilenen sürümle geçer', async () => {
    const { kb, ops } = await kur();
    await tamam(c.planlama, 'POST', '/plan/taslagim/komut', { taslakSurumu: null, komut: { tur: 'ayar', ayar: { w: { mat: 'uyari' }, param: {}, ac: [], kapat: [] }, ayrinti: 'Deneme' } });
    const g = await gorulen();
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const once = await dokum();
    assert.equal((await istek(c.planlama, 'POST', CANLIYA, govde(g))).statusCode, 409);
    assert.deepEqual(await dokum(), once);
    await yayinla(await gorulen());
  });

  test('TC-06 (T13, T19): artık uygulanamayan komut listede adıyla döner, gönderim bütününü reddeder', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const f = await fark();
    assert.ok(f.gonderme!.bozuk.length > 0, JSON.stringify(f.gonderme));
    const once = await dokum();
    const red = await istek(c.planlama, 'POST', CANLIYA, govde(await gorulen()));
    assert.equal(red.statusCode, 409, red.body);
    assert.ok(red.body.includes(f.gonderme!.bozuk[0]!.ne), red.body);
    assert.deepEqual(await dokum(), once);
  });

  test('TC-20: aynı işi öteki planlamacı da taşıdıysa ve dizme bayatladıysa önce seçim döner; seçim verilse de bayat dizme yazılmaz', async () => {
    const { ka, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v = await tasi(ka, makineA(), ops[ka]!.S + 120, c.planlama2);
    await tamam(c.planlama2, 'POST', '/plan/taslagim/uygula', { taslakSurumu: v });
    const f = await fark();
    assert.deepEqual([f.gonderme!.secim, f.gonderme!.bozuk.length > 0], [true, true]);
    const g = await gorulen(), once = await dokum();
    const r = await istek(c.planlama, 'POST', CANLIYA, govde(g));
    assert.equal(r.statusCode, 200, r.body);
    const s = r.json<CalismaGonderSonucu>();
    assert.ok('durum' in s && s.durum === 'secim', r.body);
    assert.deepEqual(await dokum(), once, 'seçim cevabı hiçbir şey yazmaz');
    for (const karar of ['benim', 'onun'] as const) {
      const secimler = Object.fromEntries(s.catismalar.map((x) => [x.anahtar, karar]));
      const red = await istek(c.planlama, 'POST', CANLIYA, govde({ ...g, taslak: { ...g.taslak, secimler } }));
      assert.equal(red.statusCode, 409, red.body);
      assert.deepEqual(await dokum(), once, karar);
    }
  });

  test('TC-07 (T16, T28, T30): onaya göndermede ortak plan yazılır, canlı değişmez; başkasının taslağı ve taslaksız istek taslağa dokunmaz', async () => {
    const { ka, kb, ops } = await kur();
    await tasi(ka, makineA(), ops[ka]!.S + 72);
    const v2 = await tasi(kb, makineB(), ops[kb]!.S + 96, c.planlama2);
    const g = await gorulen();
    const surum = await planSurumu();
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme onay', ...g });
    assert.equal(y.senaryolar.senaryolar.find((x) => x.id === y.taslak.id)?.durum, 'onayda');
    assert.equal(await planSurumu(), surum);
    assert.deepEqual([(await taslagim()).taslak, (await taslagim(c.planlama2)).taslak?.surum], [null, v2]);
    await yayinla({ calismaSurumu: y.uygulama!.calismaSurumu });
    assert.equal((await taslagim(c.planlama2)).taslak?.surum, v2);
  });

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

  // 4998: "canlıda" son canlıya alınan taslağın kurulduğu çalışma sürümünden okunur.
  const canlida = () => vt().tx((db) => sorgular.calismaSonYayindan(db, PLANLAMA_ANAHTARI));
  const calismaSurumu = async (id: number) => (await vt().tek<{ s: number | null }>('SELECT calisma_surumu::float8 AS s FROM plan_senaryosu WHERE id = $1', [id]))!.s;
  const senaryoIste = (yol: string, govdesi: Record<string, unknown> = {}) => tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar${yol}`, govdesi);
  const senaryoAdi = (l: SenaryolarCevabi, ad: string) => l.senaryolar.find((x) => x.ad === ad)!;
  const senaryoCanliya = async (id: number, surum: number, ek: Record<string, unknown> = {}) => {
    const y = (await senaryoIste(`/${String(id)}/onaya-gonder`, { surum })).senaryolar.find((x) => x.id === id)!;
    return tamam(c.planlama, 'POST', `/plan/senaryolar/${String(id)}/canliya-al`, { surum: y.surum, dortSaatGerekcesi: GEREKCE, ...ek });
  };
  const taslakYaz = async (ad: string) =>
    (await tamam<{ taslak: { id: number; surum: number } }>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad, calismaSurumu: (await calismaOku()).surum })).taslak;
  // Ortak çalışmada iş ileri alınır ve yazılır; canlı değişmez.
  const ortaktaKaydir = async (k: string, S: number) => {
    await tamam(c.planlama, 'POST', '/plan/taslagim/uygula', { taslakSurumu: await tasi(k, makineA(), S) });
  };

  test('TC-20 (4998 K2, K4): ortak plandan kurulmamış taslak canlıya alınınca "canlıda" denmez, ortak planın farkı listede durur', async () => {
    const { ka, ops } = await kur();
    assert.equal((await fark()).yayinda, true);
    await ortaktaKaydir(ka, ops[ka]!.S + 72);
    assert.equal((await fark()).yayinda, false, 'çalışma değişince "canlıda" kalkar');
    const t = senaryoAdi(await senaryoIste('', { ad: 'Elle 4998' }), 'Elle 4998');
    await senaryoCanliya(t.id, t.surum);
    const f = await fark();
    assert.deepEqual([f.yayinda, f.isler.map((x) => [x.k, x.tur])], [false, [[ka, 'saat']]]);
    await yayinla({ calismaSurumu: f.gonderme!.calismaSurumu, planSurumu: f.planSurumu });
    assert.equal((await fark()).yayinda, true);
  });

  test('TC-21 (4998 K5): çalışma değişip geri alınırsa "canlıda" denmez, gönderilecek iş de gösterilmez', async () => {
    const { ka } = await kur();
    const { calisma, surum } = await calismaOku();
    const degisen = await calismaKaydet({ ...calisma, plan: { ...calisma.plan!, ops: { ...calisma.plan!.ops, [ka]: { ...calisma.plan!.ops[ka]!, m: makineB() } } } }, surum);
    assert.equal((await fark()).yayinda, false);
    await tamam(c.planlama, 'POST', '/plan/planlama-calismasi/geri-al', { calismaSurumu: degisen });
    const f = await fark();
    assert.deepEqual([f.yayinda, f.isler, f.gonderme?.komut], [false, [], 0]);
  });

  test('TC-22 (4998 K6): onay beklerken çalışma değişirse canlıya alınan plan "canlıda" sayılmaz', async () => {
    const { ka, ops } = await kur();
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, locks: { [ka]: { m: ops[ka]!.m, S: ops[ka]!.S } } }, surum);
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', calismaSurumu: (await calismaOku()).surum });
    const sonra = await calismaOku();
    await calismaKaydet({ ...sonra.calisma, locks: {} }, sonra.surum);
    await tamam(c.yonetici, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: GEREKCE });
    assert.deepEqual([await calismaSurumu(y.taslak.id), await canlida(), (await fark()).yayinda], [sonra.surum, false, false]);
  });

  test('TC-23 (4998 K7): içerik yazma, taban yenileme, sıfırlama ve çoğaltma sürümü boşaltır; ad, motor kuralı ve motor ayarı boşaltmaz', async () => {
    const { a, ka, ops } = await kur();
    await ortaktaKaydir(ka, ops[ka]!.S + 72);
    const { surum } = await calismaOku();
    const oku = async (id: number) => (await tamam<SenaryolarCevabi>(c.planlama, 'GET', '/plan/senaryolar')).senaryolar.find((x) => x.id === id)!;
    const t = await taslakYaz('Sürüm 4998');
    const yol = `/${String(t.id)}`;
    assert.equal(await calismaSurumu(t.id), surum);
    await senaryoIste(`${yol}/bilgi`, { ad: 'Sürüm 4998 yeni ad', surum: (await oku(t.id)).surum });
    const once = (await oku(t.id)).surum;
    await tamam(c.planlama, 'POST', `/plan/senaryolar${yol}/motor-kurali`, { kural: 'spt', surum: once });
    assert.equal((await oku(t.id)).surum, once + 1, 'motor kuralı yazıldı');
    await vt().tx((db) => sorgular.senaryoAyarSurumuArtir(db, t.id));
    assert.equal(await calismaSurumu(t.id), surum, 'ad ve motor kuralı içerik değildir');
    const kopya = senaryoAdi(await senaryoIste(`${yol}/cogalt`), 'Sürüm 4998 yeni ad (kopya)');
    assert.deepEqual([await calismaSurumu(kopya.id), await calismaSurumu(t.id)], [null, surum]);

    const y = await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${String(t.id)}`);
    const defter = (await oku(t.id)).degisiklikler;
    assert.ok(defter.length > 0 && y.yerlesimler.some((x) => x.isEmriId === a));
    const bosaltan: [string, (id: number, s: number) => Promise<unknown>][] = [
      ['değişikliği kaldırma', async (id, s) => senaryoIste(`/${String(id)}/degisiklikler/${String((await oku(id)).degisiklikler[0]!.id)}/kaldir`, { surum: s })],
      ['taban yenileme', (id, s) => senaryoIste(`/${String(id)}/canliyi-al`, { surum: s })],
      ['sıfırlama', (id, s) => senaryoIste(`/${String(id)}/degisiklikleri-at`, { surum: s })],
      ['ek mesai', (id, s) => tamam(c.planlama, 'POST', `/plan/senaryolar/${String(id)}/ek-mesai`, { surum: s, satirlar: [] })],
    ];
    for (const [ad, yaz] of bosaltan) {
      const n = await taslakYaz(`Boşaltan ${ad}`);
      assert.equal(await calismaSurumu(n.id), surum, ad);
      await yaz(n.id, (await oku(n.id)).surum);
      assert.equal(await calismaSurumu(n.id), null, ad);
    }
  });

  test('TC-24 (4998 K11): canlıya alırken sunucunun temellendirmesi "canlıda" yazısını kaldırmaz', async () => {
    await kur();
    const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Deneme', calismaSurumu: (await calismaOku()).surum });
    await vt().sorgu('UPDATE plan_durumu SET surum = surum + 1');
    const al = (ek: Record<string, unknown>) =>
      istek(c.planlama, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: GEREKCE, ...ek });
    assert.equal((await al({})).statusCode, 409, 'canlı değişti sorulur');
    const r = await al({ cakismalariKabul: true });
    assert.equal(r.statusCode, 200, r.body.slice(0, 300));
    assert.equal(await canlida(), true);
  });

  test('TC-25 (4998): taslak kurulurken araya giren çalışma yazması taslağın sürümüne sayılmaz', async () => {
    const { ka, ops } = await kur();
    const { calisma, surum } = await calismaOku();
    const { bekleyen, yeni } = await vt().tx(async (db) => {
      await db.sorgu('LOCK TABLE plan_senaryosu IN SHARE MODE');
      const yaz = istek(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Yarış 4998', calismaSurumu: surum });
      const bekliyor = () => vt().tek("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'INSERT INTO plan_senaryosu%'");
      for (let i = 0; await bekliyor() === null; i++) {
        assert.ok(i < 100, 'istek kilitte beklemedi');
        await new Promise((t) => { setTimeout(t, 20); });
      }
      return { bekleyen: yaz, yeni: await calismaKaydet({ ...calisma, locks: { [ka]: { m: ops[ka]!.m, S: ops[ka]!.S } } }, surum) };
    });
    const r = await bekleyen;
    assert.equal(r.statusCode, 200, r.body.slice(0, 300));
    const t = r.json<{ taslak: { id: number; surum: number } }>().taslak;
    assert.ok(yeni > surum);
    assert.equal(await calismaSurumu(t.id), surum);
    await senaryoCanliya(t.id, t.surum);
    assert.equal((await fark()).yayinda, false);
  });
});
