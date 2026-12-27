import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// kokpit-canli-esitligi.test.ts'in kilit bölümü; ayrı dosyada durur ki testler yan yana koşsun. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const {
    c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl, makine, gun, ist, canliAyni,
  } = kokpitCanliOrtami();

  describe('5201: canlıya alınmış kilit çalışmayla değişir', () => {
    const kilitle = async (locks: (id: string, S: number) => Record<string, unknown>) => {
      const { calisma, surum } = await calismaOku();
      const [id, r] = Object.entries(calisma.plan!.ops)[0]!;
      await calismaKaydet({ ...calisma, locks: locks(id, r.S) }, surum);
    };
    const onizle = (calismaSurumu: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Önizleme', calismaSurumu });
    const canliya = async (durum: string) => {
      const surum = await planla();
      const o = await onizle(surum);
      assert.equal(o.statusCode, 200, `${durum}: ${o.body.slice(0, 400)}`);
      assert.deepEqual(o.json<{ ihlaller: unknown[] }>().ihlaller, [], durum);
      return [...(await canliAyni(surum, durum)).values()][0]!;
    };
    const canliYer = async () => (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler;
    const reddedilir = async (kod: number, ileti: RegExp) => {
      const once = await canliYer(), surum = await planla();
      for (const r of [await onizle(surum), await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }))]) {
        assert.equal(r.statusCode, kod, r.body.slice(0, 400));
        assert.match(r.body, ileti);
      }
      assert.deepEqual(await canliYer(), once);
    };
    const BASKASINDA = /kilitli ya da dondurulmuş ve başka kaynakta/;
    const kilitliKur = async (): Promise<[string, string]> => {
      await temizle();
      // Kapanan emrin kilidi canlı planda durur; önceki denemeninki yeni kilitle aynı saate düşmesin.
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = false, dondurulmus = false');
      await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9));
      const [e1, e2] = [String(makine('ES-E1').id), String(makine('ES-E2').id)] as const;
      await planla();
      await kilitle((id, S) => ({ [id]: { m: e2, S } }));
      const y = await canliya('kilitlendi');
      assert.deepEqual([String(y.kaynak.id), y.kilitli], [e2, true]);
      return [e1, e2];
    };

    test('kilitli iş başka makineye, aynı makinede başka saate taşınır; kilidi kalkan iş canlıda da kilitsizdir', async () => {
      const [e1, e2] = await kilitliKur();
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      const tasinan = await canliya('başka makine');
      assert.deepEqual([String(tasinan.kaynak.id), tasinan.kilitli], [e1, true]);
      await kilitle((id, S) => ({ [id]: { m: e1, S: S + 4 } }));
      const kayan = await canliya('aynı makine, başka saat');
      assert.equal(kayan.kilitli, true);
      assert.ok(Date.parse(kayan.baslangic) > Date.parse(tasinan.baslangic));
      await kilitle((id, S) => ({ [id]: { m: e2, S } }));
      await canliya('geri');
      await kilitle(() => ({}));
      assert.equal((await canliya('kilit kalktı')).kilitli, false);
    });

    test('yeri değişmeyen kilit kilitleme yetkisi istemez ve kalır; yeri değişen ister', async () => {
      const [e1, e2] = await kilitliKur();
      const s = ortamAl().sahip;
      const roller = await s.sorgu<{ rol_id: number }>("DELETE FROM rol_islemi WHERE islem = 'plan.kilitle' RETURNING rol_id");
      try {
        const once = await canliYer();
        for (const n of [1, 2]) {
          const y = await canliya(`aynı kilit, yetkisiz, ${String(n)}. kez`);
          assert.deepEqual([String(y.kaynak.id), y.kilitli, y.baslangic, y.bitis], [e2, true, once[0]!.baslangic, once[0]!.bitis]);
        }
        await kilitle((id, S) => ({ [id]: { m: e1, S } }));
        await reddedilir(403, /kilitleme yetkisi/);
        // Kilidi yerinde bırakıp işi bölen çalışma da canlıdaki kilidi düşürür: aynı yetkiyi ister.
        const son = await calismaOku(), [id, r] = Object.entries(son.calisma.plan!.ops)[0]!;
        await calismaKaydet({ ...son.calisma, locks: { [id]: { m: e2, S: r.S } }, elleBol: { [id]: [{ adet: 12, m: e2 }, { adet: 18, m: e1 }] } }, son.surum);
        await reddedilir(403, /kilitleme yetkisi/);
        const k = await calismaOku();
        await calismaKaydet({ ...k.calisma, elleBol: {} }, k.surum);
      } finally {
        for (const r of roller) await s.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.kilitle')", [r.rol_id]);
      }
    });

    test('kilitli iş sonradan iki makineye bölünür: paylar canlıya yazılır', async () => {
      const [e1, e2] = await kilitliKur();
      const { calisma, surum } = await calismaOku();
      const id = Object.keys(calisma.plan!.ops)[0]!;
      await calismaKaydet({ ...calisma, locks: {}, elleBol: { [id]: [{ adet: 12, m: e1 }, { adet: 18, m: e2 }] } }, surum);
      const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler[0]!;
      assert.equal(y.kilitli, false);
      assert.deepEqual(y.parcalar!.map((p) => [String(p.kaynak.id), p.adet]).sort(), [[e1, 12], [e2, 18]].sort());

      const son = await calismaOku();
      await calismaKaydet({ ...son.calisma, elleBol: {}, locks: { [id]: { m: e1, S: Math.min(...Object.values(son.calisma.plan!.ops).map((o) => o.S)) } } }, son.surum);
      const butun = await canliya('yeniden bütün ve kilitli');
      assert.deepEqual([String(butun.kaynak.id), butun.kilitli, butun.parcalar ?? null], [e1, true, null]);
    });

    test('dondurulmuş iş yerinde kalır: başka makineye taşıyan plan reddedilir', async () => {
      const [e1] = await kilitliKur();
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET dondurulmus = true');
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    test('taslakta ayrıca kilitlenen işin kilidi çalışmayla kalkmaz: canlıya alma reddedilir', async () => {
      const [e1] = await kilitliKur();
      const id = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler[0]!.isEmriId;
      let p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilidi-ac`, { taslak: null });
      p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilitle`, { taslak: { id: p.taslak!.id, surum: p.taslak!.surum } });
      const t = `/plan/senaryolar/${String(p.taslak!.id)}`;
      const { senaryolar } = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `${t}/onaya-gonder`, { surum: p.taslak!.surum });
      await tamam(c.planlama, 'POST', `${t}/canliya-al`, { surum: senaryolar.find((x) => x.id === p.taslak!.id)!.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
      await kilitle((x, S) => ({ [x]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    const taslaktaKilitle = async (id: number): Promise<{ id: number; surum: number }> => {
      const ac = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilidi-ac`, { taslak: null });
      const p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(id)}/kilitle`, { taslak: { id: ac.taslak!.id, surum: ac.taslak!.surum } });
      return { id: p.taslak!.id, surum: p.taslak!.surum };
    };
    test('canlıya alınmamış taslaktaki kilit kaydı çalışmanın kilidini başkasının saydırmaz', async () => {
      const [e1] = await kilitliKur();
      await taslaktaKilitle((await canliYer())[0]!.isEmriId);
      await kilitle((x, S) => ({ [x]: { m: e1, S } }));
      const y = await canliya('açık taslakta kilit kaydı var');
      assert.deepEqual([String(y.kaynak.id), y.kilitli], [e1, true]);
    });

    test('taslakta konup geri alınan kilit, taslak canlıya alınsa da çalışmanın kilidini başkasının saydırmaz', async () => {
      const [e1] = await kilitliKur();
      const [baska] = await isEmirleriAc([yeniAdim({ kaynak: ist('C'), ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9)) as [number];
      const kilitli = (await canliYer())[0]!.isEmriId;
      await canliAyni(await planla(), 'iki iş');
      const t = await taslaktaKilitle(kilitli), yol = `/plan/senaryolar/${String(t.id)}`;
      const at = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `${yol}/degisiklikleri-at`, { surum: t.surum });
      const p = await tamam<PlanCevabi>(c.planlama, 'POST', `/plan/is-emirleri/${String(baska)}/kilitle`, { taslak: { id: t.id, surum: at.senaryolar.find((x) => x.id === t.id)!.surum } });
      const { senaryolar } = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `${yol}/onaya-gonder`, { surum: p.taslak!.surum });
      await tamam(c.planlama, 'POST', `${yol}/canliya-al`, { surum: senaryolar.find((x) => x.id === t.id)!.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
      const { calisma, surum } = await calismaOku();
      const [id, l] = Object.entries(calisma['locks'] as Record<string, { m: string; S: number }>)[0]!;
      await calismaKaydet({ ...calisma, locks: { [id]: { ...l, m: e1 } } }, surum);
      await planla();
      const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: (await calismaOku()).surum }));
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      assert.equal(String((await canliYer()).find((y) => y.isEmriId === kilitli)!.kaynak.id), e1);
    });

    test('kilidi kimin koyduğu kayıtta yoksa kilit korunur', async () => {
      const [e1] = await kilitliKur();
      for (const k of ['ALTER TABLE plan_senaryo_degisikligi DISABLE TRIGGER USER', 'TRUNCATE plan_senaryo_degisikligi', 'ALTER TABLE plan_senaryo_degisikligi ENABLE TRIGGER USER']) await ortamAl().sahip.sorgu(k);
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      await reddedilir(409, BASKASINDA);
    });

    test('onaya gönderilip başka kişi canlıya alınca da kilit taşınır, sonra kalkar', async () => {
      const [e1] = await kilitliKur();
      const onayla = async () => {
        const y = await tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/onaya-gonder', { ad: 'Onay', calismaSurumu: await planla() });
        await tamam(c.mudur, 'POST', `/plan/senaryolar/${String(y.taslak.id)}/canliya-al`, { surum: y.taslak.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
        return (await canliYer())[0]!;
      };
      await kilitle((id, S) => ({ [id]: { m: e1, S } }));
      const y = await onayla();
      assert.deepEqual([String(y.kaynak.id), y.kilitli], [e1, true]);
      await kilitle(() => ({}));
      assert.equal((await onayla()).kilitli, false);
    });

    test('taşınan kilidin boşalttığı yere başka iş gelir; ardılı yeni bitişini bekler', async () => {
      await temizle();
      await ortamAl().sahip.sorgu('UPDATE plan_yerlesimi SET kilitli = false, dondurulmus = false');
      const [bir, ardil] = await isEmirleriAc([
        yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 }), yeniAdim({ ad: 'ORN işlem 2', kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 6, bilesenler: [] }),
      ], 30, gun(9)) as [number, number];
      const [iki] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 })], 30, gun(9)) as [number];
      const [e1, e2] = [String(makine('ES-E1').id), String(makine('ES-E2').id)] as const;
      await canliya('kilitsiz');
      const { calisma } = await calismaOku();
      const D = calisma['D'] as { siparisler: { id: string; ad: string }[] };
      const kimlik = new Map((await canliYer()).map((x) => [x.isEmriId, `${D.siparisler.find((o) => o.ad === x.emirNo)!.id}.${String(x.opNo)}`]));
      const S = Math.min(...Object.values(calisma.plan!.ops).map((o) => o.S));
      const kilitler = async (l: Record<string, { m: string; S: number }>) => { const k = await calismaOku(); await calismaKaydet({ ...k.calisma, locks: l }, k.surum); };
      await kilitler({ [kimlik.get(bir)!]: { m: e2, S }, [kimlik.get(iki)!]: { m: e1, S } });
      await canliya('ilk');
      await kilitler({ [kimlik.get(bir)!]: { m: e1, S: S + 1 }, [kimlik.get(iki)!]: { m: e2, S } });
      await canliya('yer değişti');
      const y = new Map((await canliYer()).map((x) => [x.isEmriId, x]));
      assert.deepEqual([bir, iki].map((x) => [String(y.get(x)!.kaynak.id), y.get(x)!.kilitli]), [[e1, true], [e2, true]]);
      assert.ok(Date.parse(y.get(ardil)!.baslangic) >= Date.parse(y.get(bir)!.bitis));
    });

    test('kilitli saati geçmişte kalmış, başlamamış iş yerinden oynamaz', async () => {
      await kilitliKur();
      const once = (await canliYer())[0]!;
      const simdi = Date.now();
      try {
        mock.timers.setTime(Date.parse(once.baslangic) + 86_400_000);
        const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
        assert.equal(r.statusCode, 200, r.body.slice(0, 400));
        const y = (await canliYer())[0]!;
        assert.deepEqual([y.kaynak, y.baslangic, y.kilitli], [once.kaynak, once.baslangic, true]);
      } finally {
        mock.timers.setTime(simdi);
      }
    });
  });
});
