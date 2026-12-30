import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4362 (kullanıcı kararı 10.12: "fason gibi gün beklemesi"): rotada firmasız fasonun ardındaki dış kontrol adımı (kaynağında muayene,
// kaynaksız) planda iş değildir; ardılı yerleşir ve fason dönüşünden dış kontrolün termin günü kadar sonra başlar. Partilere dağıtılmış
// emrin her partisinde aynıdır. Ölçü iki iç adım arasındaki aralıktır: şimdiki saate bağlı değildir. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): dış kontrol adımından sonraki adımlar yerleşir (4362)', () => {
  const o = planTestOrtami();
  const GUN_MS = 86_400_000;
  const FASON_GUN = 3;

  const rota = async () => {
    const { makineA } = o.durum();
    const ic = (bilesenli: boolean) => o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(bilesenli ? {} : { bilesenler: [] }) });
    const fason = o.yeniAdim({ kaynak: { tur: 'fason', id: null }, terminGun: null, ayarSuresiDk: null, birimSureDk: null, bilesenler: [] });
    const dis = o.yeniAdim({ ad: 'Kaynağında muayene', operasyonTipiId: o.tip('KYM'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true, muayene: { yer: 'firmada', yapan: 'musteri', haberGun: null, belgeler: [] }, bilesenler: [] });
    return o.yururlugeAlinmisRota(await o.mamulAc(), [ic(true), fason, dis, ic(false)]);
  };
  const emirAdimlari = async (emirId: number) => (await o.vt().tx((db) => db.sorgu<{ id: number; opNo: number }>(
    'SELECT id, op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emirId]))).map((x) => x.id);
  const aralik = (p: PlanCevabi, ilk: number, son: number): number => {
    const a = o.yer(p, ilk), b = o.yer(p, son);
    assert.ok(a && b, `iki iç adım da yerleşir (son adım yerleşmeyen değil): ${JSON.stringify(p.yerlesimler.map((y) => [y.isEmriId, y.opNo]))}`);
    return (Date.parse(b.baslangic) - Date.parse(a.bitis)) / GUN_MS;
  };

  test('iç -> firmasız fason -> dış kontrol (2 gün) -> iç: son adım yerleşir, fason dönüşünden 2 gün sonra (çift sayım yok)', async () => {
    const rev = await rota();
    await o.motorAyariYaz(o.c.yonetici, { fasonGun: FASON_GUN });
    const idler = (await o.tamam<{ isEmriIdleri: number[] }>(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: o.durum().denemeProjeId, adet: 10, teslim: null })).isEmriIdleri;
    const p = await o.taslaktaOner();
    const gun = aralik(p, idler[0]!, idler.at(-1)!);
    assert.ok(gun >= FASON_GUN + 2 - 1e-6 && gun < FASON_GUN + 3, `son iç adım ${String(gun)} gün sonra (fason ${String(FASON_GUN)} + dış kontrol 2)`);
  });

  test('partilere dağıtılmış emrin her partisinde aynı', async () => {
    const rev = await rota();
    await o.motorAyariYaz(o.c.yonetici, { fasonGun: FASON_GUN });
    const idler = (await o.tamam<{ isEmriIdleri: number[] }>(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: o.durum().denemeProjeId, adet: 10, teslim: null })).isEmriIdleri;
    const emir = (await o.vt().tx((db) => db.tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [idler[0]])))!.u;
    const ayr = await o.tamam<{ emir: { surum: number } }>(o.c.planlama, 'GET', `/adimli-emirler/${emir}`);
    const { altEmirIdleri } = await o.tamam<{ altEmirIdleri: number[] }>(o.c.planlama, 'POST', `/adimli-emirler/${emir}/partilere-dagit`,
      { partiler: [{ adet: 4 }, { adet: 6 }], surum: ayr.emir.surum });
    assert.equal(altEmirIdleri.length, 2);
    const p = await o.taslaktaOner();
    for (const parti of altEmirIdleri) {
      const a = await emirAdimlari(parti);
      const gun = aralik(p, a[0]!, a.at(-1)!);
      assert.ok(gun >= FASON_GUN + 2 - 1e-6 && gun < FASON_GUN + 3, `parti ${String(parti)}: son iç adım ${String(gun)} gün sonra`);
    }
  });
});
