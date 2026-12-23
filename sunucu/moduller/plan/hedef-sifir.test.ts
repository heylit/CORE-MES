import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi, KuyrukYazCevabi, MotorYerlesimiCevabi, PlanCevabi, PlanlanabilirlikCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, CanliFarkiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4730: önceki adım sağlam vermeden bitince sonraki adımın hedefi 0'dır; hazırlığı da yoksa süresi 0 dakikadır ve plana yazılamaz. Tek böyle
// iş bütün planın yazımını durduruyordu. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): hedefi 0 olan adım öteki işlerin yayınını durdurmaz', () => {
  const { c, vt, tamam, istek, yeniAdim, isEmirleriAc, isEmriDurumu, planOku, durum, tip } = planTestOrtami();
  type Op = { m: string; S: number; C: number; job?: string };
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, Op> }) | null };
  const calismaOku = async () => {
    const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum };
  };
  const calismaKaydet = async (deger: Calisma, beklenenSurum: number | null) =>
    (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  // Kokpit'in "planı kur"u: plan sunucuda kurulur ve çalışmaya kaydedilir; dönen sürüm kayıtlı çalışmanınkidir.
  const planla = async (): Promise<number> => {
    const ilk = await calismaOku();
    const s0 = await calismaKaydet(ilk.calisma, ilk.surum);
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: s0, istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i++) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      if (d.durum === 'bitti') {
        const plan = (d.cevap.sonuc as unknown as { plan: NonNullable<Calisma['plan']> }).plan;
        const { calisma, surum } = await calismaOku();
        const dataVer = calisma.dataVer + 1;
        return calismaKaydet({ ...calisma, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, surum);
      }
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };
  // Adımın bitişinin yazılışı Üretim Emirleri'nin testindedir; burada yalnız bitmiş adımın sağlam adedi gerekir.
  const bitir = (isEmriId: number, saglam: number) => vt().tx(async (db) => {
    await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, now()), bitis = now(), saglam_adet = $2 WHERE id = $1", [isEmriId, saglam]);
  });
  const onizle = (surum: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Önizleme', calismaSurumu: surum });
  const yayinla = (surum: number) => tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Deneme', calismaSurumu: surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
  const yerli = (p: PlanCevabi, id: number) => p.yerlesimler.some((y) => y.isEmriId === id);
  const kimlik = async (isEmriId: number) =>
    (await vt().tx((db) => db.tek<{ emirId: number; emirNo: string; surum: number; opNo: number }>(
      'SELECT e.id AS "emirId", e.emir_no AS "emirNo", e.surum, i.op_no AS "opNo" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [isEmriId])))!;
  const adi = async (isEmriId: number) => { const k = await kimlik(isEmriId); return `${k.emirNo} OP ${String(k.opNo)}`; };
  const NEDEN = 'Önceki adım (OP 10) sağlam parça vermeden bitti, işlenecek parça yok (hedef 0); sağlam yazılınca plana girer.';
  const plan = () => tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
  const fark = () => tamam<CanliFarkiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi/canli-farki');
  const makine = (id: number) => ({ tur: 'makine' as const, id });
  // OP20'nin hazırlığı yok (süresi yalnız adetten gelir), OP30'un var. Öteki emir OP20'nin tezgâhındadır.
  const kur = async () => {
    const { makineA, makineB } = durum();
    const [op10, op20, op30] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineB), ayarSuresiDk: 0 }), yeniAdim({ kaynak: makine(makineA) })], 10) as [number, number, number];
    const [oteki] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineB) })], 10) as [number];
    return { op10, op20, op30, oteki };
  };

  test('canlıda yeri olan adımın hedefi 0 olunca öteki işler yayınlanır, adım nedeniyle yerinden kalkar; sağlam yazılınca plana döner', async () => {
    const { op10, op20, op30, oteki } = await kur();
    await yayinla(await planla());
    const ilk = await plan();
    assert.deepEqual([op10, op20, op30, oteki].map((x) => yerli(ilk, x)), [true, true, true, true]);
    assert.equal(ilk.yerlesmemis.length, 0);

    await bitir(op10, 0);
    const surum = await planla();
    const o = await onizle(surum);
    assert.equal(o.statusCode, 200, o.body);
    const uyari = `${await adi(op20)} plana yazılmadı. ${NEDEN}`;
    assert.deepEqual(o.json<CanliyaAlOnizlemesiCevabi>().uyarilar, [uyari]);
    assert.equal(yerli(await plan(), op20), true, 'önizleme canlıyı değiştirmez');
    const y = await yayinla(surum);
    assert.deepEqual([y.uyarilar, y.yazilamaz, y.atlanan], [[uyari], [], 0]);
    assert.equal(y.yazilan, 2, 'yazılmayan iş yazılan sayısına girmez');
    const p = await plan();
    assert.deepEqual([yerli(p, op20), yerli(p, op30), yerli(p, oteki)], [false, true, true]);
    assert.deepEqual(p.yerlesmemis.map((x) => [x.isEmriId, x.adet, x.neden]), [[op20, 0, NEDEN]]);
    const f = await fark();
    assert.deepEqual([f?.ayni, f?.isler], [true, []], 'yazılmayan iş canlıyla fark sayılmaz');

    await bitir(op10, 4);
    const donen = await planla();
    const o2 = await onizle(donen);
    assert.equal(o2.statusCode, 200, o2.body);
    assert.equal(o2.json<CanliyaAlOnizlemesiCevabi>().uyarilar, undefined);
    assert.equal((await fark())?.isler.length, 1, 'dönen adım canlıda yok');
    await yayinla(donen);
    const s = await plan();
    const yer = s.yerlesimler.find((x) => x.isEmriId === op20);
    assert.ok(yer, 'adım plana döndü');
    assert.deepEqual([yer.adet, (Date.parse(yer.bitis) - Date.parse(yer.baslangic)) / 60_000, s.yerlesmemis.length], [4, 8, 0]);
    for (const x of [op20, op30, oteki]) await bitir(x, 0);
  });

  test('motor yerleşimi, planlanabilirlik ve elle yerleştirme aynı nedeni söyler; kilitli adım da yayını durdurmaz', async () => {
    const { op10, op20, op30, oteki } = await kur();
    // Adım gerçek komutla (geçmiş giriş) bütün parçaları hurda biter.
    const gun = '2026-12-01';
    const hurdaNedeniId = (await vt().tx((db) => db.tek<{ id: number }>('SELECT min(id) AS id FROM hurda_nedeni WHERE aktif')))!.id;
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String((await kimlik(op10)).emirId)}/gecmis-giris`, {
      surum: (await kimlik(op10)).surum, baslama: gun, bitis: gun, stokaYaz: false,
      adimlar: [{ opNo: 10, saglam: 0, hurda: 10, hurdaNedeniId, operatorId: null, baslama: null, bitis: null }],
    });
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual(m.yerlesmeyen.map((x) => [x.isEmriId, x.nedenKodu, x.neden]), [[op20, 'hedef-yok', NEDEN]]);
    assert.ok(m.yerlesimler.some((x) => x.isEmriId === oteki));
    const e = (await tamam<PlanlanabilirlikCevabi>(c.planlama, 'GET', '/plan/planlanabilirlik')).emirler;
    assert.deepEqual(e.map((x) => x.adimlar.map((a) => [a.opNo, a.kok])), [[[20, 'hedef-yok']]]);
    const elle = await istek(c.planlama, 'POST', '/plan/yerlestir', { taslak: null, isEmriId: op20, kaynak: makine(durum().makineB), baslangic: ileriAn(1, 9).toISOString() });
    assert.deepEqual([elle.statusCode, elle.json<{ mesaj: string }>().mesaj], [422, `${await adi(op20)} plana yazılamaz. ${NEDEN}`]);

    const s1 = await planla();
    const { calisma } = await calismaOku();
    const k = Object.keys(calisma.plan!.ops).find((x) => calisma.plan!.ops[x]!.S === calisma.plan!.ops[x]!.C)!;
    const op = calisma.plan!.ops[k]!;
    const s2 = await calismaKaydet({ ...calisma, locks: { [k]: { m: op.m, S: op.S } } }, s1);
    const o = await onizle(s2);
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual(o.json<CanliyaAlOnizlemesiCevabi>().uyarilar, [`${await adi(op20)} plana yazılmadı. ${NEDEN}`]);
    await calismaKaydet({ ...(await calismaOku()).calisma, locks: {} }, s2);

    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String((await kimlik(op10)).emirId)}/gecmis-giris/geri-al`, { surum: (await kimlik(op10)).surum });
    const geri = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual([geri.yerlesmeyen, geri.yerlesimler.filter((x) => x.isEmriId === op10 || x.isEmriId === op20).length], [[], 2], 'giriş geri alınınca iki adım da plana döner');
    for (const x of [op10, op20, op30, oteki]) await bitir(x, 0);
  });

  test('ayrılan partinin adımı 0 hedefli kalınca onu bekleyen üst adım da nedeniyle söylenir; öteki işler yayınlanır', async () => {
    const { op10, op20, op30, oteki } = await kur();
    await bitir(op10, 10);
    const { emirId, surum: emirSurumu } = await kimlik(op10);
    const rework = { oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Deneme rework', operasyonTipiId: tip('TRN'), kaynak: makine(durum().makineA), ayarSuresiDk: '10', birimSureDk: '1', terminGun: null, aciklama: null };
    const { altEmirId } = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${String(emirId)}/bol`, { adimSira: 2, adet: 2, surum: emirSurumu, birlesmeOpNo: 30, ekAdimlar: [rework] });
    const kol = await vt().tx((db) => db.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [altEmirId]));
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE uretim_emri_id = $2 AND makine_id IS NULL', [durum().makineB, altEmirId]));
    await bitir(kol[0]!.id, 0);
    const kolAdimi = kol[1]!.id;
    const surum = await planla();
    const o = await onizle(surum);
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual(o.json<CanliyaAlOnizlemesiCevabi>().uyarilar?.toSorted(), [
      `${await adi(op30)} plana yazılmadı. Bağlı parti yerleşmedi.`, `${await adi(kolAdimi)} plana yazılmadı. ${NEDEN.replace('OP 10', 'OP 12')}`,
    ].toSorted());
    await yayinla(surum);
    const p = await plan();
    assert.deepEqual([op20, kolAdimi, op30, oteki].map((x) => yerli(p, x)), [true, false, false, true]);
    assert.deepEqual((await fark())?.isler, [], '4737: yazılamayan iş canlıyla fark sayılmaz');
    for (const x of [op20, kolAdimi, op30, oteki]) await bitir(x, 0);
  });

  // 4737: çalışma, önceki adımı (makinesi ya da süresi boş rework) yerleşmeyen adımı dizer ama yazım onu almaz; her yayından sonra "yeni" sayılıyordu.
  for (const hal of ['bitince', 'çalışınca', 'canlıda yer alınca'] as const) test(`önceki adımı yerleşmeyen adım yayından sonra fark sayılmaz; önceki adım ${hal} sayılır ve yayınlanınca kapanır`, async () => {
    const { op10, op20, op30, oteki } = await kur();
    const { emirId, surum: emirSurumu } = await kimlik(op10);
    const rework = { oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Deneme rework', operasyonTipiId: tip('TRN'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, aciklama: null };
    const { altEmirId } = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${String(emirId)}/bol`, { adimSira: 2, adet: 2, surum: emirSurumu, birlesmeOpNo: 30, ekAdimlar: [rework] });
    const [kolRework, kolAdimi] = (await vt().tx((db) => db.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [altEmirId]))).map((x) => x.id) as [number, number];
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE id = $2', [durum().makineB, kolAdimi]));
    await yayinla(await planla());
    const p = await plan();
    assert.deepEqual([op10, op20, oteki, kolRework, kolAdimi, op30].map((x) => yerli(p, x)), [true, true, true, false, false, false]);
    const f = await fark();
    assert.deepEqual([f?.ayni, f?.isler], [true, []]);

    if (hal === 'bitince') await bitir(kolRework, 2);
    else {
      const { makineA, istasyonA, yoneticiId } = durum();
      await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2, ayar_suresi_dk = 5, birim_sure_dk = 2 WHERE id = $3', [makineA, istasyonA, kolRework]));
      if (hal === 'çalışınca') await isEmriDurumu(kolRework, 'calisiyor');
      else await durum().ortam!.sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, '2026-12-01 08:00Z', '2026-12-01 08:09Z', $3)", [kolRework, makineA, yoneticiId]);
    }
    const acilan = await planla();
    assert.deepEqual((await fark())?.isler.map((x) => x.tur), ['yeni', 'yeni']);
    await yayinla(acilan);
    assert.deepEqual((await fark())?.isler, []);
    const son = await plan();
    assert.deepEqual([kolRework, kolAdimi, op30].map((x) => yerli(son, x)), [hal === 'canlıda yer alınca', true, true], 'yayın ek adımın canlıdaki yerine dokunmaz');
    for (const x of [op10, op20, op30, oteki, kolRework, kolAdimi]) await bitir(x, 0);
  });

  test('kişi kuyruğundaki 0 hedefli adım da yazılmaz ve nedeniyle döner; aynı kuyruktaki öteki iş yazılır', async () => {
    const { operatorId, makineA, istasyonA, merkezId } = durum();
    const sahip = durum().ortam!.sahip;
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyonA]);
    await sahip.sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, (SELECT min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2)
      ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [operatorId, merkezId]);
    const [op10, op20] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineA), ayarSuresiDk: 0 })], 10) as [number, number];
    const [oteki] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) })], 10) as [number];
    await bitir(op10, 0);
    const [a, b] = [await kimlik(op20), await kimlik(oteki)];
    const simdi = new Date().toISOString(); // saat-serbest: kuyruğun başı
    const r = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      planSurumu: (await plan()).surum,
      kuyruklar: [{ kaynak: { tur: 'kisi', id: operatorId }, baslangic: simdi, isler: [a, b].map((x) => ({ emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false })) }],
    });
    assert.deepEqual([r.yazilan, r.atlanan], [1, 0]);
    assert.deepEqual(r.yerlesmeyen, [{ emirNo: a.emirNo, opNo: a.opNo, neden: NEDEN, nedenKodu: 'hedef-yok', hedef: null }]);
    const p = await planOku(r.taslak);
    assert.deepEqual([yerli(p, op20), yerli(p, oteki)], [false, true]);
    for (const x of [op20, oteki]) await bitir(x, 0);
  });

  test('hedefi olan ama süresi dakikanın altında kalan işler yazımı adlarıyla durdurur', async () => {
    const { op10, op20, op30, oteki } = await kur();
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = 0, birim_sure_dk = 0.0001 WHERE id = ANY($1::int[])', [[op20, oteki]]));
    const r = await onizle(await planla());
    assert.equal(r.statusCode, 422, r.body);
    const { mesaj } = r.json<{ mesaj: string }>();
    for (const x of [op20, oteki]) assert.ok(mesaj.includes(await adi(x)), mesaj);
    for (const x of [op10, op30]) assert.ok(!mesaj.includes(await adi(x)), mesaj);
    assert.match(mesaj, /süresi bir dakikanın altında\. Hazırlık ya da işlem süresini en az bir dakika sürecek biçimde düzeltin\.$/);
  });
});
