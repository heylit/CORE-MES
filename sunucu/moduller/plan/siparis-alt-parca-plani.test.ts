import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MotorYerlesimiCevabi } from '#paylasilan/sozlesme/plan.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 5666 (T1): siparişten açılıp teslim takvimine bölünen çok katmanlı emirde her partinin montajı kendi alt parçasını bekler. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): siparişten açılan çok katmanlı emrin partileri (5666)', () => {
  const o = planTestOrtami();
  const { c, tamam, durum } = o;
  test('montaj kendi partisinin alt parçasından sonra başlar, öteki partininkini beklemez', async () => {
    const { makineA, yoneticiId } = durum();
    const a = (ek = {}) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...ek });
    const alt = await o.kartAc('yarimamul');
    await o.yururlugeAlinmisRota(alt, [a(), a({ bilesenler: [] })]);
    const urun = await o.mamulAc();
    await o.yururlugeAlinmisRota(urun, [a({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] }), a({ bilesenler: [] })]);
    const gun = (n: number) => ileriAn(n, 8).toISOString().slice(0, 10);
    const siparis = await o.vt().tx(async (db) => {
      const tek = async (sql: string, p: unknown[]) => (await db.tek<{ id: number }>(sql, p))!.id;
      const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 5666', 'musteri', $1) RETURNING id", [yoneticiId]);
      const id = await tek(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id) VALUES ('ORN-PL-1', 'taslak', $1, $2, $3, 20, $4) RETURNING id`, [firma, '2026-12-01', gun(30), yoneticiId]);
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin) VALUES ($1, 1, $2, 30, 5, $3) RETURNING id', [id, urun, gun(30)]);
      for (const [i, [adet, g]] of ([[10, 10], [20, 30]] as const).entries()) await db.sorgu('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4)', [satir, i + 1, adet, gun(g)]);
      return id;
    });
    const s = await tamam<{ acilisUyarilari?: string[] }>(c.yonetici, 'POST', `/siparisler/${String(siparis)}/onayla`, { surum: 1 });
    assert.deepEqual(s.acilisUyarilari ?? [], []);
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE ust_emir_id IS NOT NULL OR ust_kayit"));
    const adimlar = await o.vt().tx((db) => db.sorgu<{ id: number; u: number; n: number; adet: number }>(
      'SELECT i.id, i.uretim_emri_id AS u, i.op_no AS n, e.adet FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.ust_emir_id IS NOT NULL ORDER BY i.uretim_emri_id, i.sira', []));
    assert.equal(adimlar.length, 8);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    const yer = (adet: number, n: number) => {
      const y = m.yerlesimler.find((x) => x.isEmriId === adimlar.find((k) => k.adet === adet && k.n === n)!.id);
      assert.ok(y, `${String(adet)} / OP ${String(n)}: ${JSON.stringify(m.yerlesmeyen)}`);
      return { bas: Date.parse(y.baslangic), bit: Date.parse(y.bitis) };
    };
    for (const adet of [10, 20]) assert.ok(yer(adet, 10).bas >= yer(adet, 1020).bit, `${String(adet)} adetlik partinin montajı kendi alt parçasını bekler`);
    assert.ok(yer(10, 10).bas < yer(20, 1020).bit, 'erken partinin montajı geç partinin alt parçasını beklemez');
    assert.ok(yer(10, 20).bit <= yer(20, 20).bit, 'erken terminli parti önce biter');
  });
});
