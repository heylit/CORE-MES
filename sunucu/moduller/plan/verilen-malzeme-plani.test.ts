import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { degerlendirmeSonucu } from '#paylasilan/sozlesme/planlama.ts';
import { degerlendirmeYap } from './degerlendirme.ts';
import { motorMalzemeKalani } from './malzeme-kalani.ts';
import { planCozumKaynagi } from './planlama-servis.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5195 (S2): gerçek emir, stok çıkışı ve partilere dağıtmayla plan motoruna giden kalan ve kurulan planın malzeme satırları. Veriler uydurmadır.
describe('planın işe verilmiş malzemesi (5195, gerçek PostgreSQL)', () => {
  const { c, tamam, istek, kartAc, yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  const sahip = () => durum().ortam!.sahip;

  // Parça başına `birim` kadar `ham` isteyen emir.
  const isAc = async (ham: number, adet: number, birim: number): Promise<number> => {
    const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: birim, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] })], adet);
    return (await sahip().tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [is!]))!.u;
  };
  const giris = (ham: number, miktar: string) => tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar }] });
  const ver = async (ham: number, miktar: string, uretimEmriId: number) => {
    const s = (await sahip().tek<{ konum: number; parti: number | null }>('SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 LIMIT 1', [ham]))!;
    await tamam(c.yonetici, 'POST', '/stok/cikis', { malzemeId: ham, konumId: s.konum, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId, aciklama: 'ORN', partiId: s.parti });
  };
  // Emir başına planın `ham` ihtiyacı; satır yoksa 0. Planda işlemi olmayan emir null'dır.
  const ihtiyac = async (ham: number, emirler: readonly number[]): Promise<(number | null)[]> => {
    const simdi = Date.now();
    const kaynak = await durum().ortam!.vt.okumaTx((db) => planCozumKaynagi(db, simdi));
    const r = await degerlendirmeYap({ ...kaynak, istek: { tur: 'plan-kur' } }, simdi);
    assert.ok(r && !('hata' in r), JSON.stringify(r));
    const { plan } = degerlendirmeSonucu.parse(r.sonuc) as unknown as { plan: { ops: Record<string, { job: string }>; mal?: Record<string, { kod: string; need: number }[]> } };
    const planda = new Set(Object.values(plan.ops).map((x) => x.job));
    return emirler.map((e) => (!planda.has(String(e)) ? null : (plan.mal?.[String(e)] ?? []).filter((x) => x.kod === String(ham)).reduce((t, x) => t + x.need, 0)));
  };

  test('verilen kadar azalır, tamamı verilince kalkar; başka işin ihtiyacı değişmez', async () => {
    const ham = await kartAc('hammadde');
    const [a, b] = [await isAc(ham, 5, 2), await isAc(ham, 4, 1)];
    assert.deepEqual(await ihtiyac(ham, [a, b]), [10, 4]);
    await giris(ham, '12');
    assert.deepEqual(await ihtiyac(ham, [a, b]), [10, 4], 'stoğa girmek vermek değildir');
    await ver(ham, '4', a);
    assert.deepEqual(await ihtiyac(ham, [a, b]), [6, 4]);
    await ver(ham, '8', a);
    assert.deepEqual(await ihtiyac(ham, [a, b]), [0, 4], 'fazla verilen öteki işe sayılmaz');
  });

  test('motora yalnız verilmiş malzemenin kalanı gider', async () => {
    const [ham, verilmeyen] = [await kartAc('hammadde'), await kartAc('hammadde')];
    const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }, { malzemeId: verilmeyen, miktar: 1, fireYuzde: 0 }] })], 5);
    const emir = (await sahip().tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [is!]))!.u;
    const oku = () => durum().ortam!.vt.okumaTx((db) => motorMalzemeKalani(db, [emir]));
    assert.deepEqual(await oku(), {});
    await giris(ham, '5');
    await ver(ham, '2', emir);
    assert.deepEqual(await oku(), { [String(emir)]: [{ kod: String(ham), dugum: null, opNo: 10, kalan: 3 }] });
    await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET dugum = '0.1', dugum_malzeme_id = $2, kaynak_op_no = op_no, birim_carpani = 1 WHERE id = $1", [is!, verilmeyen]);
    assert.deepEqual(Object.values(await oku()).flat().map((x) => x.dugum), ['0.1'], 'alt parçanın adımı');
  });

  test('M6: malzemesini üst emrin çektiği partiler malzeme beklemez; yarısı verilmişse kalanı bekler', async () => {
    for (const [verilen, toplam] of [['10', 0], ['5', 5]] as const) {
      const ham = await kartAc('hammadde');
      const a = await isAc(ham, 5, 2);
      await giris(ham, '10');
      await ver(ham, verilen, a);
      const surum = (await sahip().tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [a]))!.surum;
      const { altEmirIdleri } = await tamam<{ altEmirIdleri: number[] }>(c.planlama, 'POST', `/adimli-emirler/${String(a)}/partilere-dagit`, { surum, partiler: [{ adet: 3 }, { adet: 2 }] });
      const l = await ihtiyac(ham, altEmirIdleri);
      assert.equal(l.length, 2);
      assert.ok(l.every((x) => x !== null), 'partiler plandadır');
      assert.ok(Math.abs(l.reduce<number>((t, x) => t + x!, 0) - toplam) < 0.002, JSON.stringify(l));
    }
  });

  test('M7: ara adımdan ayrılan kol, üst emrin çektiği malzemeyi yeniden istemez; kalanı üst ile paylaşır', async () => {
    for (const [verilen, once, beklenen] of [['0', true, [6, 4]], ['6', true, [2.4, 1.6]], ['6', false, [2.4, 1.6]], ['10', false, [0, 0]]] as const) {
      const ham = await kartAc('hammadde');
      const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] }), yeniAdim({ bilesenler: [] })], 10);
      const a = (await sahip().tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [is!]))!.u;
      await giris(ham, '14');
      if (verilen !== '0' && once) await ver(ham, verilen, a);
      const { surum } = (await sahip().tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [a]))!;
      const { altEmirId } = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${String(a)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum });
      if (verilen !== '0' && !once) await ver(ham, verilen, a);
      const l = await ihtiyac(ham, [a, altEmirId]);
      assert.deepEqual(l.map((x) => Math.round(x! * 1000) / 1000), beklenen, `${verilen} verilmiş, ${once ? 'bölmeden önce' : 'sonra'}`);
    }
  });

  test('ekrana giden kaynak verilen malzemeyi taşımaz', async () => {
    const ham = await kartAc('hammadde');
    const a = await isAc(ham, 5, 2);
    await giris(ham, '10');
    await ver(ham, '10', a);
    for (const yol of ['/plan/planlama-calismasi', '/recete-rota/durum']) {
      const r = await istek(c.yonetici, 'GET', yol);
      assert.equal(r.statusCode, 200, yol);
      assert.ok(!r.body.includes('malzemeKalan'), yol);
    }
  });
});
