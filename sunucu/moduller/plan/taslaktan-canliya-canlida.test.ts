import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import * as sorgular from './sorgular.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// "Canlıda" yazısı: canlı plan ortak çalışmanın hangi sürümünden kuruldu (4998). Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): taslaktan canlıya, canlıda yazısı', () => {
  const { c, vt, tamam, istek, GEREKCE, calismaOku, calismaKaydet, kur, yayinla, tasi, fark, makineA, makineB } = taslaktanCanliyaOrtami();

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
