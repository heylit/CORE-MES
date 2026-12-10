import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { OnizlemeCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4366 a: adımdan sonraki bekleme sunucu planında bir kez beklenir. Motor rota adımının beklemesini kendi bekleme işlemiyle kurar; emrin
// fason bekleme günü (motora giden pay) onu ayrıca taşımaz. Üç yol: açık emir (kuyruk yazımı), yeni emir önizlemesi, Hızlı dene.
// Bekleme 7 gün: bitişi öncülün bitişiyle aynı hafta günü ve saatine düşer (vardiya içi), ölçü şimdiki saate bağlı değildir. Çift sayımda 14.
describe('plan (gerçek PostgreSQL): adımdan sonraki bekleme bir kez (4366 a)', () => {
  const o = planTestOrtami();
  const GUN_MS = 86_400_000;
  const HAFTA_DK = 7 * 24 * 60;
  const rota = async (beklemeDk: number | null) => {
    const { makineA, makineB } = o.durum();
    return o.yururlugeAlinmisRota(await o.mamulAc(), [
      o.yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 1, ...(beklemeDk === null ? {} : { beklemeDk }) }),
      o.yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 10, birimSureDk: 1, bilesenler: [] }),
    ]);
  };

  test('açık emir: ardıl öncülün bitişinden 7 gün sonra başlar (14 değil)', async () => {
    const { denemeProjeId } = o.durum();
    const rev = await rota(HAFTA_DK);
    const idler = (await o.tamam<{ isEmriIdleri: number[] }>(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null })).isEmriIdleri;
    const p = await o.taslaktaOner();
    const gun = (Date.parse(o.yer(p, idler[1]!).baslangic) - Date.parse(o.yer(p, idler[0]!).bitis)) / GUN_MS;
    assert.ok(gun >= 7 - 1e-6 && gun < 8, `ardıl ${String(gun)} gün sonra`);
  });

  test('yeni emir önizlemesi: beklemeli rota beklemesize göre 7 gün geç biter (14 değil)', async () => {
    const bitis = async (beklemeDk: number | null) => {
      const sorgu = new URLSearchParams({ revizyonId: String(await rota(beklemeDk)), adet: '10', oncelik: '1' }).toString();
      const p = await o.tamam<OnizlemeCevabi>(o.c.planlama, 'GET', `/plan/onizle?${sorgu}`);
      assert.ok(p.odak.bitis, 'yeni emir yerleşir');
      return Date.parse(p.odak.bitis);
    };
    const fark = (await bitis(HAFTA_DK) - await bitis(null)) / GUN_MS;
    assert.ok(fark >= 7 - 1 / 24 && fark < 8, `beklemeli önizleme ${String(fark)} gün geç biter`);
  });

  test('Hızlı dene: deneme emrinin ardılı öncülün bitişinden 7 gün sonra başlar (14 değil)', async () => {
    const { denemeProjeId } = o.durum();
    const rev = await rota(HAFTA_DK);
    // Hızlı dene plandaki ilk emrin rotasını dener: önceki emirler kapatılır ki bu rota denensin.
    await o.vt().tx((db) => db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE durum IN ('taslak', 'planli')"));
    await o.tamam(o.c.planlama, 'POST', `/rota/revizyonlar/${rev}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null });
    let x = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', '/plan/senaryolar', { ad: 'Bekleme 4366' })).senaryolar.find((y) => y.ad === 'Bekleme 4366')!;
    x = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', `/plan/senaryolar/${x.id}/hizli`, { tur: 'acil', surum: x.surum })).senaryolar.find((y) => y.id === x.id)!;
    const deneme = (await o.planOku(x.id)).yerlesimler.filter((y) => y.isEmriId < 0).sort((a, c) => a.opNo - c.opNo);
    assert.equal(deneme.length, 2, 'deneme emrinin iki adımı yerleşir; bekleme yerleşim değildir');
    const gun = (Date.parse(deneme[1]!.baslangic) - Date.parse(deneme[0]!.bitis)) / GUN_MS;
    assert.ok(gun >= 7 - 1e-6 && gun < 8, `deneme ardılı ${String(gun)} gün sonra`);
  });
});
