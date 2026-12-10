import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { calisanAdimlar } from './disari.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4366 a: sunucu planı (elle yerleştirme, sıra denetimi, çalışan adımın kalanı) çevrimde parçayı iş emrinden okur ve süreyi motorla aynı
// kuralla çevrim başına sayar: adet çevrimin katına yukarı yuvarlanır. Değer rotadan emre kopyalanır, plan iş emrinden alır. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): çevrimde parça sunucu planında (4366 a)', () => {
  const { c, vt, tamam, istek, yeniAdim, isEmirleriAc, isEmriKomutu, taslaktaOner, yer, tg, durum } = planTestOrtami();
  let makineA = 0;
  let makineB = 0;
  let istasyonB = 0;
  let operatorId = 0;
  before(() => { ({ makineA, makineB, istasyonB, operatorId } = durum()); });
  const sure = (y: { baslangic: string; bitis: string }) => (Date.parse(y.bitis) - Date.parse(y.baslangic)) / 60_000;
  // Taslakta iki adım da kaldırılır; testler onları elle yerleştirir (motorun kendi yeri ölçüye karışmaz).
  const bosTaslak = async (idler: number[]): Promise<PlanCevabi> => {
    let p = await taslaktaOner();
    for (const id of idler) if (p.yerlesimler.some((y) => y.isEmriId === id)) p = (await isEmriKomutu(p, id, 'kaldir')).json<PlanCevabi>();
    return p;
  };
  const yerlestir = (p: PlanCevabi, isEmriId: number, makine: number, an: Date) =>
    istek(c.planlama, 'POST', '/plan/yerlestir', { taslak: tg(p), isEmriId, kaynak: { tur: 'makine', id: makine }, baslangic: an.toISOString() });

  test('elle yerleştirmede süre çevrim başına: 6 adet, 4\'lü çevrim, 10 dk -> 8 parçalık süre (80 dk, doğrusal 60)', async () => {
    const [i1] = await isEmirleriAc([yeniAdim({ ayarSuresiDk: 0, birimSureDk: 10, cevrimdeParca: 4 })], 6);
    const p0 = await bosTaslak([i1!]);
    const r = await yerlestir(p0, i1!, makineB, ileriAn(2, 9));
    assert.equal(r.statusCode, 200, r.body);
    const p = r.json<PlanCevabi>();
    assert.equal(sure(yer(p, i1!)), 80);
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
  });

  // Öncül 8 x 10 dk (80 dk), ardıl akışlı, devir 1 adet, 4'lü çevrim, 10 dk: ardılın son devir partisi bir çevrimdir (40 dk; doğrusal 10).
  // Ardıl öncülün bitişinden 40 dk sonra bitebilir: 20. dakikada başlayan ardıl (bitiş 100) "bitmeden bitiyor" uyarısı alır, 40. dakikada
  // başlayan (bitiş 120) almaz. Doğrusal sayımda 20. dakika (bitiş 100 >= 90) uyarısız kalırdı.
  test('akışlı ardılın son devir partisi çevrimin katına yuvarlanır: öncül bitişinden 40 dk sonradan önce biten ardıl uyarı alır', async () => {
    const [i1, i2] = await isEmirleriAc([
      yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 0, birimSureDk: 10 }),
      yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 0, birimSureDk: 10, cevrimdeParca: 4, bagimlilik: 'akisli', devirAdedi: 1, bilesenler: [] }),
    ], 8);
    const t = ileriAn(2, 9);
    const an = (dk: number) => new Date(t.getTime() + dk * 60_000);
    const UYARI = 'Önceki iş emri bitmeden bitiyor (akışlı devir).';
    const ardil = async (dk: number) => {
      let r = await yerlestir(await bosTaslak([i1!, i2!]), i1!, makineA, t);
      assert.equal(r.statusCode, 200, r.body);
      r = await yerlestir(r.json<PlanCevabi>(), i2!, makineB, an(dk));
      assert.equal(r.statusCode, 200, r.body);
      const p = r.json<PlanCevabi>();
      await tamam(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
      return { sure: sure(yer(p, i2!)), uyari: yer(p, i2!).uyarilar.includes(UYARI) };
    };
    assert.deepEqual(await ardil(20), { sure: 80, uyari: true });
    assert.deepEqual(await ardil(40), { sure: 80, uyari: false });
  });

  test('çalışan adımın kalanı çevrim başına: 8 adetin 3\'ü sayıldı, kalan 5 -> 8 parçalık süre (80 dk, doğrusal 50)', async () => {
    const [i1] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 0, birimSureDk: 10, cevrimdeParca: 4 })], 8);
    const anahtar = (await vt().tx((db) => db.tek<{ a: string }>(
      "SELECT e.emir_no || '|' || i.op_no AS a FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1", [i1])))!.a;
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 hour' WHERE id = $1", [i1]);
      await db.sorgu(
        `INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman)
         SELECT uretim_emri_id, id, $2, $3, 'saglam', 3, now() FROM uretim_emirleri_is_emri WHERE id = $1`, [i1, operatorId, istasyonB]);
    });
    try {
      const x = (await vt().tx((db) => calisanAdimlar(db))).find((a) => a.anahtar === anahtar);
      assert.equal(x?.kalanDk, 80);
    } finally {
      await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [i1]));
    }
  });
});
