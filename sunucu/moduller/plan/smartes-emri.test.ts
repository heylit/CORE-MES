import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { smartesEmriAc } from '../rota/disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4531 D3: SmartES'ten gelen emir salt okunurdur. Plan onu yerleştirir ama canlıya almada adımın kaynağını ve emrin önceliğini yazmaz
// (yazsa uretim-emirleri 409 verir, canlıya alma bütünüyle düşerdi). Aynı taslaktaki CORE emrinin kaynağı yazılır. Veriler uydurmadır (ORN-).
describe('plan (gerçek PostgreSQL): 4531 D3 SmartES emri canlıya almada yazılmaz', () => {
  const { c, vt, tamam, mamulAc, yeniAdim, yururlugeAlinmisRota, isEmirleriAc, planOku, durum } = planTestOrtami();
  const gonder = async (id: number, surum: number) =>
    (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${id}/onaya-gonder`, { surum })).senaryolar.find((x) => x.id === id)!.surum;
  const makinesi = async (isEmriId: number) =>
    (await durum().ortam!.sahip.tek<{ m: number | null }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.m;

  test('SmartES emrinin adımı makineye yerleşir, canlıya alınır; adımın kaynağı ve emrin önceliği değişmez, CORE emrininki yazılır', async () => {
    const { istasyonA, makineA, yoneticiId } = durum();
    const adim = () => yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA } });
    const [core] = await isEmirleriAc([adim()]) as [number];
    const urun = await mamulAc();
    await yururlugeAlinmisRota(urun, [adim()]);
    const { isEmriIdleri: [smartes] } = await vt().tx(async (db) => smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      malzemeId: urun, adet: 5, teslim: null, smartesNo: 'ORN-PT1', adimlar: [{ opNo: 10, smartesId: 4_531_001 }],
    }));
    // 4850: CORE'a devralınan SmartES emri plan için CORE emridir.
    const { isEmriIdleri: [devralinan] } = await vt().tx(async (db) => {
      const acilan = await smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
        malzemeId: urun, adet: 5, teslim: null, smartesNo: 'ORN-PT4850', adimlar: [{ opNo: 10, smartesId: 4_850_001 }],
      });
      await db.sorgu("SELECT set_config('tmiv2.smartes_devri', 'evet', true)");
      await db.sorgu(`UPDATE uretim_emri SET smartes_yonetim = 'core', smartes_sayimi = 'durdur'
         WHERE id = (SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1)`, [acilan.isEmriIdleri[0]]);
      return acilan;
    });
    const canli = await planOku();
    const satir = (id: number) => canli.yerlesmemis.find((x) => x.isEmriId === id) ?? canli.yerlesimler.find((x) => x.isEmriId === id)!;
    const isler = [core, smartes!, devralinan!].map((id) => ({ emirNo: satir(id).emirNo, opNo: satir(id).opNo, dondurulmus: false, elle: false }));
    const k = await tamam<{ taslak: number }>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      kuyruklar: [{ kaynak: { tur: 'makine', id: makineA }, baslangic: new Date(Date.now() + 2 * 86_400_000).toISOString(), isler }], planSurumu: canli.surum, // saat-serbest: yalnız 4 saat kuralının dışında kalsın; iddia saate bağlı değil
    });
    const t = await tamam<PlanCevabi>(c.planlama, 'GET', `/plan?taslak=${k.taslak}`);
    // Taslakta üç emrin önceliği de acile çekilir: canlıya almada yalnız CORE'un yönettiklerininki yazılır.
    const emri = async (isEmriId: number) =>
      (await durum().ortam!.sahip.tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.e;
    const oncelik = async (emirId: number) => (await durum().ortam!.sahip.tek<{ o: number }>('SELECT oncelik AS o FROM uretim_emri WHERE id = $1', [emirId]))!.o;
    const [coreEmri, smartesEmri, devralinanEmir] = [await emri(core), await emri(smartes!), await emri(devralinan!)];
    const smartesOnceligi = await oncelik(smartesEmri);
    assert.notEqual(smartesOnceligi, 1);
    for (const emirId of [coreEmri, smartesEmri, devralinanEmir]) {
      await durum().ortam!.sahip.sorgu(
        "INSERT INTO plan_senaryo_degisikligi (senaryo_id, tur, ozet, veri, yazan_kisi_id) VALUES ($1, 'oncelik', 'ORN acile çekildi', $2, $3)",
        [t.taslak!.id, JSON.stringify({ emirId, oncelik: 1 }), yoneticiId]);
    }
    await tamam(c.mudur, 'POST', `/plan/senaryolar/${t.taslak!.id}/canliya-al`, { surum: await gonder(t.taslak!.id, t.taslak!.surum), cakismalariKabul: true });
    assert.equal(await makinesi(core), makineA, 'CORE emrinin kaynağı yazılır');
    assert.equal(await makinesi(smartes!), null, 'SmartES emrinin adımı değişmez');
    assert.equal(await oncelik(coreEmri), 1, 'CORE emrinin önceliği yazılır');
    assert.equal(await makinesi(devralinan!), makineA, 'devralınan emrin kaynağı yazılır');
    assert.equal(await oncelik(devralinanEmir), 1, 'devralınan emrin önceliği yazılır');
    assert.equal(await oncelik(smartesEmri), smartesOnceligi, 'SmartES emrinin önceliği değişmez');
    assert.ok((await planOku()).yerlesimler.some((y) => y.isEmriId === smartes), 'SmartES emri canlı planda yerinde');
  });

  test('rotadan SmartES emri: kart kullanımda değilse açılmaz; rotanın bütün adımları emre girer, SmartES satırı olmayan adım bağsız kalır (4607 a)', async () => {
    const { istasyonA, yoneticiId } = durum();
    const adim = () => yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA } });
    const urun = await mamulAc();
    await yururlugeAlinmisRota(urun, [adim(), adim(), adim()]);
    const ac = (smartesNo: string, adimlar: { opNo: number; smartesId: number }[]) => vt().tx(async (db) =>
      smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, { malzemeId: urun, adet: 2, teslim: null, smartesNo, adimlar }));
    const { isEmriIdleri } = await ac('ORN-PT2', [{ opNo: 10, smartesId: 4_531_011 }, { opNo: 30, smartesId: 4_531_013 }]);
    const oplar = await durum().ortam!.sahip.sorgu<{ op: number; smartes: string | null }>(
      'SELECT op_no AS op, smartes_id::text AS smartes FROM uretim_emirleri_is_emri WHERE id = ANY($1) ORDER BY sira', [isEmriIdleri]);
    assert.deepEqual(oplar.map((x) => [x.op, x.smartes]), [[10, '4531011'], [20, null], [30, '4531013']]);
    await durum().ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1", [urun]);
    await assert.rejects(ac('ORN-PT3', [{ opNo: 10, smartesId: 4_531_021 }]), /Kart kullanımda değil/);
    assert.equal((await durum().ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_emri WHERE smartes_no = 'ORN-PT3'"))!.n, 0);
  });
});
