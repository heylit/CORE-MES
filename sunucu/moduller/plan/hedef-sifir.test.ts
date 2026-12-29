import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi, KuyrukYazCevabi, MotorYerlesimiCevabi, PlanCevabi, PlanlanabilirlikCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, CanliFarkiCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { planAni } from './planlama-kurallar.ts';
import { acikEkAdimlar } from './servis.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4730: önceki adım sağlam vermeden bitince sonraki adımın hedefi 0'dır; işleyeceği parça olmadığından hazırlık süresi olsa da plana girmez,
// açık kalır ve nedeni yazar. Tek böyle iş bütün planın yazımını durduruyordu. Veriler uydurmadır.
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
  // Öteki emir OP20'nin tezgâhındadır; OP20'nin hazırlığı (dakika) istenen kadardır.
  const kur = async (ayarSuresiDk = 0) => {
    const { makineA, makineB } = durum();
    const [op10, op20, op30] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineB), ayarSuresiDk }), yeniAdim({ kaynak: makine(makineA) })], 10) as [number, number, number];
    const [oteki] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineB) })], 10) as [number];
    return { op10, op20, op30, oteki };
  };

  for (const ayar of [0, 120]) test(`canlıda yeri olan adımın hedefi 0 olunca öteki işler yayınlanır, adım nedeniyle yerinden kalkar; sağlam yazılınca plana döner (hazırlık ${String(ayar)} dk)`, async () => {
    const { op10, op20, op30, oteki } = await kur(ayar);
    await yayinla(await planla());
    const ilk = await plan();
    assert.deepEqual([op10, op20, op30, oteki].map((x) => yerli(ilk, x)), [true, true, true, true]);
    assert.equal(ilk.yerlesmemis.length, 0);

    await bitir(op10, 0);
    const surum = await planla();
    const o = await onizle(surum);
    assert.equal(o.statusCode, 200, o.body);
    // OP30'un hedefi de aynı kayıpla 0'dır.
    const uyarilar = [`${await adi(op20)} plana yazılmadı. ${NEDEN}`, `${await adi(op30)} plana yazılmadı. ${NEDEN}`];
    assert.deepEqual(o.json<CanliyaAlOnizlemesiCevabi>().uyarilar?.toSorted(), uyarilar);
    assert.equal(yerli(await plan(), op20), true, 'önizleme canlıyı değiştirmez');
    const y = await yayinla(surum);
    assert.deepEqual([y.uyarilar?.toSorted(), y.yazilamaz, y.atlanan], [uyarilar, [], 0]);
    assert.equal(y.yazilan, 1, 'yazılmayan iş yazılan sayısına girmez');
    const p = await plan();
    assert.deepEqual([yerli(p, op20), yerli(p, op30), yerli(p, oteki)], [false, false, true]);
    assert.deepEqual(p.yerlesmemis.map((x) => [x.isEmriId, x.adet, x.neden]), [[op20, 0, NEDEN], [op30, 0, NEDEN]]);
    const f = await fark();
    assert.deepEqual([f?.ayni, f?.isler], [true, []], 'yazılmayan iş canlıyla fark sayılmaz');

    await bitir(op10, 4);
    const donen = await planla();
    const o2 = await onizle(donen);
    assert.equal(o2.statusCode, 200, o2.body);
    assert.equal(o2.json<CanliyaAlOnizlemesiCevabi>().uyarilar, undefined);
    assert.equal((await fark())?.isler.length, 2, 'dönen iki adım canlıda yok');
    await yayinla(donen);
    const s = await plan();
    const yer = s.yerlesimler.find((x) => x.isEmriId === op20);
    assert.ok(yer, 'adım plana döndü');
    assert.deepEqual([yer.adet, (Date.parse(yer.bitis) - Date.parse(yer.baslangic)) / 60_000, s.yerlesmemis.length], [4, 8 + ayar, 0]);
    for (const x of [op20, op30, oteki]) await bitir(x, 0);
  });

  for (const ayar of [0, 120]) test(`motor yerleşimi, planlanabilirlik ve elle yerleştirme aynı nedeni söyler; kilitli adım da yayını durdurmaz (hazırlık ${String(ayar)} dk)`, async () => {
    const { op10, op20, op30, oteki } = await kur(ayar);
    // Adım gerçek komutla (geçmiş giriş) bütün parçaları hurda biter.
    const gun = '2026-12-01';
    const hurdaNedeniId = (await vt().tx((db) => db.tek<{ id: number }>('SELECT min(id) AS id FROM hurda_nedeni WHERE aktif')))!.id;
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String((await kimlik(op10)).emirId)}/gecmis-giris`, {
      surum: (await kimlik(op10)).surum, baslama: gun, bitis: gun, stokaYaz: false,
      adimlar: [{ opNo: 10, saglam: 0, hurda: 10, hurdaNedeniId, operatorId: null, baslama: null, bitis: null }],
    });
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual(m.yerlesmeyen.map((x) => [x.isEmriId, x.nedenKodu, x.neden]), [[op20, 'hedef-yok', NEDEN], [op30, 'hedef-yok', NEDEN]]);
    assert.ok(m.yerlesimler.some((x) => x.isEmriId === oteki));
    const e = (await tamam<PlanlanabilirlikCevabi>(c.planlama, 'GET', '/plan/planlanabilirlik')).emirler;
    assert.deepEqual(e.map((x) => x.adimlar.map((a) => [a.opNo, a.kok])), [[[20, 'hedef-yok'], [30, 'hedef-yok']]]);
    const elle = await istek(c.planlama, 'POST', '/plan/yerlestir', { taslak: null, isEmriId: op20, kaynak: makine(durum().makineB), baslangic: ileriAn(1, 9).toISOString() });
    assert.deepEqual([elle.statusCode, elle.json<{ mesaj: string }>().mesaj], [422, `${await adi(op20)} plana yazılamaz. ${NEDEN}`]);

    const s1 = await planla();
    const { calisma } = await calismaOku();
    const k = Object.keys(calisma.plan!.ops).find((x) => calisma.plan!.ops[x]!.S === calisma.plan!.ops[x]!.C)!;
    assert.ok(k, 'Kokpit de adımın hazırlığını makinede yer saymaz');
    const op = calisma.plan!.ops[k]!;
    const s2 = await calismaKaydet({ ...calisma, locks: { [k]: { m: op.m, S: op.S } } }, s1);
    const o = await onizle(s2);
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual(o.json<CanliyaAlOnizlemesiCevabi>().uyarilar?.toSorted(), [`${await adi(op20)} plana yazılmadı. ${NEDEN}`, `${await adi(op30)} plana yazılmadı. ${NEDEN}`]);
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

  // OP10'dan sonra ayrılan 2 adetlik kol: makinesi ve süresi boş rework, ardından OP20'nin tekrarı; OP30'da birleşir.
  const kolAc = async (op10: number, ek: { opNo: number; tur: string; ad: string }[] = []): Promise<number[]> => {
    const { emirId, surum } = await kimlik(op10);
    const rework = { oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Deneme rework', operasyonTipiId: tip('TRN'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, aciklama: null };
    const { altEmirId } = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${String(emirId)}/bol`, { adimSira: 2, adet: 2, surum, birlesmeOpNo: 30, ekAdimlar: [...ek.map((x) => ({ ...rework, ...x })), { ...rework, oncekiOpNo: ek.at(-1)?.opNo ?? null }] });
    const l = (await vt().tx((db) => db.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [altEmirId]))).map((x) => x.id);
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE id = $2', [durum().makineB, l.at(-1)]));
    return l;
  };
  const operatoruHazirla = async () => {
    const { ortam, operatorId, istasyonA, merkezId } = durum();
    await ortam!.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyonA]);
    await ortam!.sahip.sorgu(`INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, (SELECT min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2)
      ON CONFLICT (kisi_id) DO UPDATE SET vardiya_id = EXCLUDED.vardiya_id`, [operatorId, merkezId]);
  };
  const reworkDoldur = (id: number) => vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2, ayar_suresi_dk = 5, birim_sure_dk = 2 WHERE id = $3', [durum().makineA, durum().istasyonA, id]));

  // 4737: çalışma, önceki adımı (makinesi ya da süresi boş rework) yerleşmeyen adımı dizer ama yazım onu almaz; her yayından sonra "yeni" sayılıyordu.
  for (const hal of ['bitince', 'çalışınca', 'doldurulunca', 'canlıda yer alınca'] as const) test(`önceki adımı yerleşmeyen adım yayından sonra fark sayılmaz; önceki adım ${hal} sayılır ve yayınlanınca kapanır`, async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [kolRework, kolAdimi] = await kolAc(op10) as [number, number];
    const { emirNo } = await kimlik(kolRework);
    await yayinla(await planla());
    const p = await plan();
    assert.deepEqual([op10, op20, oteki, kolRework, kolAdimi, op30].map((x) => yerli(p, x)), [true, true, true, false, false, false]);
    const f = await fark();
    assert.deepEqual([f?.ayni, f?.isler], [true, []]);

    if (hal === 'bitince') await bitir(kolRework, 2);
    else {
      const { makineB, yoneticiId } = durum();
      await reworkDoldur(kolRework);
      if (hal === 'çalışınca') await isEmriDurumu(kolRework, 'calisiyor');
      else if (hal === 'canlıda yer alınca') await durum().ortam!.sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, elle_kaynak, yazan_kisi_id) VALUES ($1, $2, $3::timestamptz, $3::timestamptz + interval '9 minutes', true, $4)", [kolRework, makineB, ileriAn(1, 9), yoneticiId]);
    }
    const acilan = await planla();
    const acik = (await fark())!.isler;
    assert.deepEqual(acik.map((x) => x.tur), ['yeni', 'yeni', ...(hal === 'doldurulunca' ? ['yeni'] : [])]);
    // Çalışmada karşılığı olmayan ek adım, çalışma kimliği olmadan döner.
    if (hal === 'doldurulunca') assert.equal(acik.find((x) => x.anahtar === `${emirNo}|12`)!.k, null);
    assert.equal((await yayinla(acilan)).atlanan, 0, 'çalışan ek adım yazıma hiç gitmez');
    assert.deepEqual((await fark())?.isler, []);
    const son = await plan();
    assert.deepEqual([kolRework, kolAdimi, op30].map((x) => yerli(son, x)), [hal === 'doldurulunca' || hal === 'canlıda yer alınca', true, true]);
    if (hal === 'çalışınca') assert.match(son.yerlesmemis.find((x) => x.isEmriId === kolRework)!.neden, /^Sahada çalışıyor/);
    const yeri = (id: number) => son.yerlesimler.find((x) => x.isEmriId === id);
    // 4741: makinesi ve süresi yazılan rework kendi makinesinde (planda elle seçilmişse orada), kendi süresiyle (ayar 5 + 2 adet x 2) ve ardılından önce yerleşir.
    if (yerli(son, kolRework)) {
      const y = yeri(kolRework)!;
      assert.deepEqual([y.kaynak, (Date.parse(y.bitis) - Date.parse(y.baslangic)) / 60_000], [makine(hal === 'doldurulunca' ? durum().makineA : durum().makineB), 9]);
      assert.ok(Date.parse(y.bitis) <= Date.parse(yeri(kolAdimi)!.baslangic));
    }
    for (const x of [op10, op20, op30, oteki, kolRework, kolAdimi]) await bitir(x, 0);
  });

  test('4741: yerleşemeyen rework yayını durdurmaz ve nedeni yazar (kalite kararı açık, makinesi vardiyasız ya da pasif)', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [karar, rework, tekrar] = await kolAc(op10, [{ opNo: 11, tur: 'ek', ad: 'Kalite kararı' }]) as [number, number, number];
    await reworkDoldur(rework);
    const surum = await planla();
    assert.equal((await plan()).yerlesmemis.find((x) => x.isEmriId === oteki)?.neden, 'Bu plana henüz yazılmadı; planı güncelleyip canlıya alın.');
    const y = await yayinla(surum);
    assert.ok(y.uyarilar?.includes(`${await adi(rework)} plana yazılmadı. Önceki adım (OP 11) yerleşmedi.`), JSON.stringify(y.uyarilar));
    const y0 = await plan();
    assert.deepEqual([rework, tekrar, oteki].map((x) => yerli(y0, x)), [false, false, true]);
    assert.deepEqual((await fark())?.isler, []);

    await bitir(karar, 2);
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'RT-4741', ad: 'Vardiyasiz merkez', aciklama: null });
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-4741I', ad: 'Deneme 4741 istasyon', isMerkeziId: merkez.id })).id;
    for (const [kod, istasyonId, aktif, neden] of [['RT-4741M', ist, true, /vardiyası tanımsız/], ['RT-4741P', durum().istasyonB, false, /kullanımda değil/]] as const) {
      const { id } = await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod, ad: `Deneme ${kod}`, istasyonId });
      await vt().tx(async (db) => {
        await db.sorgu('UPDATE makine SET aktif = $1 WHERE id = $2', [aktif, id]);
        await db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2 WHERE id = $3', [id, istasyonId, rework]);
      });
      await yayinla(await planla());
      const p = await plan();
      assert.deepEqual([yerli(p, oteki), yerli(p, rework)], [true, false]);
      assert.match(p.yerlesmemis.find((x) => x.isEmriId === rework)!.neden, neden);
    }
    await operatoruHazirla();
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, kisi_id = $1, istasyon_id = $2 WHERE id = $3', [durum().operatorId, durum().istasyonA, rework]));
    await yayinla(await planla());
    const p = await plan();
    assert.deepEqual([yerli(p, oteki), yerli(p, rework)], [true, false]);
    assert.match(p.yerlesmemis.find((x) => x.isEmriId === rework)!.neden, /^Kişiye verilen ek adım/);
    for (const x of [op10, op20, op30, oteki, karar, rework, tekrar]) await bitir(x, 0);
  });

  test('4741: kilitli rework yerinde kalır, bekletilen emrin reworku yazılmaz; yeri olan ardılı, önceki adımı düşünce "eksik" sayılmaz', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await reworkDoldur(rework);
    const emirId = (await kimlik(rework)).emirId;
    await tamam(c.yonetici, 'POST', `/uretim-emirleri/${String(emirId)}/beklet`, { neden: 'malzeme' });
    await yayinla(await planla());
    const bekleyen = await plan();
    assert.deepEqual([yerli(bekleyen, oteki), yerli(bekleyen, rework)], [true, false]);
    assert.match(bekleyen.yerlesmemis.find((x) => x.isEmriId === rework)!.neden, /^Emir beklemede/);
    await tamam(c.yonetici, 'POST', `/uretim-emirleri/${String(emirId)}/bekletme-kaldir`);

    // Planda başka makinede kilitlenmiş yer emirdeki makineye çekilmez; çekilmeye kalkılsa bütün yayın reddedilirdi.
    const { makineB, yoneticiId } = durum();
    await durum().ortam!.sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, kilitli, yazan_kisi_id) VALUES ($1, $2, '2026-12-01 08:00Z', '2026-12-01 08:09Z', true, $3)", [rework, makineB, yoneticiId]);
    await yayinla(await planla());
    const p = await plan();
    assert.deepEqual([rework, tekrar, op30].map((x) => yerli(p, x)), [true, true, true]);
    assert.deepEqual(p.yerlesimler.find((x) => x.isEmriId === rework)!.kaynak, makine(makineB));
    assert.deepEqual((await fark())?.isler, []);

    await durum().ortam!.sahip.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[])', [[rework, oteki]]);
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL WHERE id = $1', [rework]));
    assert.deepEqual((await fark())?.isler.map((x) => x.anahtar), [`${(await kimlik(oteki)).emirNo}|10`]);
    for (const x of [op10, op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  // Kokpit'in planı rework'ün makinesini ve süresini bilmeseydi: onu bekleyen adım öteki makinenin başına dizilir, oradaki ilgisiz iş rework
  // bitene kadar bekler, panodaki saatler canlıdan sapardı.
  test('5388: çıkarılan emrin kolundaki rework de canlıdan kalkar; başlamışsa yerinde kalır; işaret kalkınca geri gelir', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await bitir(op10, 10);
    await reworkDoldur(rework);
    const { emirId } = await kimlik(op10);
    const hepsi = [op20, op30, rework, tekrar, oteki];
    const canli = async () => { const p = await plan(); return hepsi.map((x) => yerli(p, x)); };
    const isaretle = async (cikarilan: Record<string, string>) => { const { calisma, surum } = await calismaOku(); await calismaKaydet({ ...calisma, w: { ...calisma['w'] as object, cikarilan } }, surum); };
    await yayinla(await planla());
    assert.deepEqual(await canli(), [true, true, true, true, true]);
    await isaretle({ [String(emirId)]: 'disarida' });
    await yayinla(await planla());
    assert.deepEqual(await canli(), [false, false, false, false, true]);
    assert.deepEqual((await fark())?.isler, []);
    await isaretle({});
    await yayinla(await planla());
    assert.deepEqual(await canli(), [true, true, true, true, true]);
    await isEmriDurumu(rework, 'calisiyor');
    await isaretle({ [String(emirId)]: 'disarida' });
    await yayinla(await planla());
    assert.deepEqual(await canli(), [false, false, true, false, true]);
    assert.deepEqual((await fark())?.isler, []);
    for (const x of hepsi) await bitir(x, 0);
  });

  test('4744: uzun rework Kokpit planında makinesini kapatır, ardılını bekletir; öteki makinenin işi beklemez, saatler canlıyla aynıdır', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [ikinci] = await isEmirleriAc([yeniAdim({ kaynak: makine(durum().makineA) })], 10) as [number];
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await bitir(op10, 10);
    await reworkDoldur(rework);
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = 300 WHERE id = $1', [rework]));
    await yayinla(await planla());
    const { calisma } = await calismaOku();
    const p = await plan();
    const saat = (iso: string) => (Date.parse(iso) - Date.parse(planAni((calisma['D'] as { meta: { baslangic: string } }).meta.baslangic, 0))) / 3_600_000;
    const yeri = (id: number) => { const y = p.yerlesimler.find((x) => x.isEmriId === id)!; return { bas: saat(y.baslangic), bit: saat(y.bitis) }; };
    const { emirNo } = await kimlik(rework);
    const ek = (calisma['ekAdimlar'] as { anahtar: string; m: string; from: number; to: number; baslik: string; ardil: string[] }[]).find((x) => x.anahtar === `${emirNo}|12`)!;
    assert.deepEqual([ek.m, ek.baslik, ek.ardil.length], [String(durum().makineA), `Deneme rework · ${emirNo} OP 12`, 1]);
    // Kokpit saatleri çeyrek saatlik dilimle kurar; canlı plan şimdiki dakikadan başlar.
    const yakin = (a: number, b: number, ne: string) => assert.ok(Math.abs(a - b) < 0.3, `${ne}: ${String(a)} / ${String(b)}`);
    yakin(ek.from, yeri(rework).bas, 'rework başlangıcı');
    yakin(ek.to - ek.from, 304 / 60, 'rework süresi');
    const ops = calisma.plan!.ops;
    yakin(ops[ek.ardil[0]!]!.S, yeri(tekrar).bas, 'ardıl');
    const panoda = async (id: number) => { const m = (await kimlik(id)).emirId; return Object.entries(ops).find(([k]) => k === `${String(m)}.10`)![1]; };
    yakin((await panoda(ikinci)).S, yeri(ikinci).bas, 'aynı makinedeki iş');
    yakin((await panoda(oteki)).S, yeri(oteki).bas, 'öteki makinedeki iş');
    assert.ok(yeri(ikinci).bas >= yeri(rework).bit - 0.05 && yeri(tekrar).bas >= yeri(rework).bit - 0.05);
    assert.ok(yeri(oteki).bit < yeri(rework).bit - 3, 'rework bitmeden öteki makinenin işi biter');
    assert.deepEqual((await fark())?.isler, []);
    for (const x of [op20, op30, oteki, ikinci, rework, tekrar]) await bitir(x, 0);
  });

  test('4741, 4744: kolun son adımı olan rework birleşme adımını bekletir; kişinin kapsamı dışındaki makinede ek adım yayına katılmaz', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await bitir(op10, 10);
    // Tekrar adımı da ek adımdır: kolun kendi rota adımı kalmaz, birleşme adımı doğrudan onu bekler.
    await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'rework', ad = 'Deneme son rework', ayar_suresi_dk = 120 WHERE id = $1", [tekrar]));
    await reworkDoldur(rework);
    const surum = await planla();
    const { emirNo } = await kimlik(rework);
    const ekler = (await calismaOku()).calisma['ekAdimlar'] as { anahtar: string; from: number; to: number; ardil: string[] }[];
    const [ilk, son] = [ekler.find((x) => x.anahtar === `${emirNo}|12`)!, ekler.find((x) => x.anahtar === `${emirNo}|20`)!];
    assert.ok(son.from >= ilk.to - 1e-6, 'sonraki ek adım öncekini bekler');
    assert.equal(son.ardil.length, 1);
    await yayinla(surum);
    const p = await plan();
    const y = (id: number) => p.yerlesimler.find((x) => x.isEmriId === id)!;
    assert.ok(Date.parse(y(op30).baslangic) >= Date.parse(y(tekrar).bitis) && Date.parse(y(tekrar).baslangic) >= Date.parse(y(rework).bitis));

    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'RT-4744', ad: 'Kapsam merkezi', aciklama: null });
    const planlamaId = (await vt().tx((db) => db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme planlama'")))!.id;
    const acik = () => vt().tx(async (db) => (await acikEkAdimlar(db, (await kullaniciYukle(db, planlamaId))!)).map((x) => x.anahtar));
    assert.deepEqual((await acik()).filter((a) => a.startsWith(emirNo)), [`${emirNo}|12`, `${emirNo}|20`]);
    await tamam(c.yonetici, 'POST', `/kisi-is-merkezleri/${String(planlamaId)}/belirle`, { isMerkeziIdleri: [merkez.id] });
    try { assert.deepEqual(await acik(), []); } finally { await tamam(c.yonetici, 'POST', `/kisi-is-merkezleri/${String(planlamaId)}/belirle`, { isMerkeziIdleri: [] }); }
    for (const x of [op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  // Bölünmüş iş varken yazım kuyrukları motorsuz yoldan geçer; ek adım orada da ardılından önce yerleşir.
  test('4741: hazırlık süresi boş rework de canlıya yazılır, ardılı onu bekler; birim süresi boş olan yayını durdurmaz', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await bitir(op10, 10);
    await reworkDoldur(rework);
    const sure = (ayar: number | null, birim: number | null) => vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = $1, birim_sure_dk = $2 WHERE id = $3', [ayar, birim, rework]));
    await sure(null, null);
    const o = await onizle(await planla());
    assert.equal(o.statusCode, 200, o.body);
    await sure(null, 30);
    // Makinesi seçilmemişken de motor istasyonunun makinesine yerleştirir.
    const makinesi = (id: number | null) => vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE id = $2', [id, rework]));
    await makinesi(null);
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual([m.yerlesimler.some((x) => x.isEmriId === rework), m.yerlesmeyen], [true, []]);
    await makinesi(durum().makineA);
    const y = await yayinla(await planla());
    const { emirNo } = await kimlik(op10);
    assert.deepEqual([y.yazilamaz.filter((x) => x.startsWith(emirNo)), y.uyarilar ?? []], [[], []]);
    const p = await plan();
    const yer = (id: number) => p.yerlesimler.find((x) => x.isEmriId === id)!;
    assert.deepEqual([rework, tekrar, op30, op20, oteki].map((x) => yerli(p, x)), [true, true, true, true, true]);
    assert.equal((Date.parse(yer(rework).bitis) - Date.parse(yer(rework).baslangic)) / 60_000, 60, '2 parça, parça başına 30 dakika, hazırlıksız');
    assert.ok(Date.parse(yer(tekrar).baslangic) >= Date.parse(yer(rework).bitis));
    assert.deepEqual((await fark())?.isler, []);
    for (const x of [op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  for (const makineli of [true, false]) test(`4741: birim süresi boş rework (${makineli ? 'makinesi seçili' : 'makinesiz'}) yerleşmez ve nedenini söyler; öteki emir yayınlanır`, async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await bitir(op10, 10);
    await reworkDoldur(rework);
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = NULL, birim_sure_dk = NULL, makine_id = $1 WHERE id = $2', [makineli ? durum().makineA : null, rework]));
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual([m.yerlesimler.map((x) => x.isEmriId).sort((x, y) => x - y), m.yerlesmeyen.map((x) => x.isEmriId).sort((x, y) => x - y)], [[op20, oteki], [op30, tekrar, rework]]);
    if (!makineli) assert.equal(m.yerlesmeyen.find((x) => x.isEmriId === rework)?.nedenKodu, 'ek-adaysiz', 'süresiz adıma tezgâh önerilmez');
    const surum = await planla();
    const o = await onizle(surum);
    assert.equal(o.statusCode, 200, o.body);
    await yayinla(surum);
    const p = await plan();
    assert.deepEqual([op20, oteki, rework, tekrar, op30].map((x) => yerli(p, x)), [true, true, false, false, false]);
    const neden = (id: number) => p.yerlesmemis.find((x) => x.isEmriId === id)?.neden;
    assert.equal(neden(rework), makineli ? 'Süre bilinmiyor.' : 'Ek adımın operasyonuna bağlı tezgâh yok ya da süresi yok; kaynak seçin.');
    for (const x of [op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  test('4741: bölünmüş iş olan yayında da makinesi yazılmış rework yerleşir', async () => {
    const { op10, op20, op30, oteki } = await kur();
    const [rework, tekrar] = await kolAc(op10) as [number, number];
    await reworkDoldur(rework);
    await planla();
    const { calisma, surum } = await calismaOku();
    const p0 = calisma.plan!;
    const { ops } = p0;
    // Öteki emrin tek adımı: OP10 olup ikinci makinede duran tek iş.
    const k = Object.keys(ops).find((x) => x.endsWith('.10') && ops[x]!.m === String(durum().makineB))!;
    const diger = Object.values(ops).find((x) => x.m !== ops[k]!.m)!.m;
    const son = Math.max(...Object.values(ops).map((x) => x.C)) + 1;
    const pay = (ops[k]!.C - ops[k]!.S) / 2;
    const bolunmus = { ...ops, [k]: { ...ops[k]!, C: ops[k]!.S + pay }, [`${k}~2`]: { ...ops[k]!, m: diger, S: son, C: son + pay } };
    await yayinla(await calismaKaydet({ ...calisma, plan: { ...p0, ops: bolunmus } }, surum));
    const p = await plan();
    const yeri = (id: number) => p.yerlesimler.find((x) => x.isEmriId === id)!;
    assert.equal(yeri(oteki).parcalar?.length, 2);
    assert.deepEqual([rework, tekrar, op30].map((x) => yerli(p, x)), [true, true, true]);
    assert.ok(Date.parse(yeri(rework).bitis) <= Date.parse(yeri(tekrar).baslangic));
    for (const x of [op10, op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  for (const ayar of [0, 120]) test(`kişi kuyruğundaki 0 hedefli adım da yazılmaz ve nedeniyle döner; aynı kuyruktaki öteki iş yazılır (hazırlık ${String(ayar)} dk)`, async () => {
    const { operatorId, makineA } = durum();
    await operatoruHazirla();
    const [op10, op20] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineA), ayarSuresiDk: ayar })], 10) as [number, number];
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
    // Yazılmayan adımın hazırlığı kuyrukta boşluk bırakmaz: öteki iş kuyrukta tek başınaymış gibi başlar.
    const tek = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
      planSurumu: (await plan()).surum,
      kuyruklar: [{ kaynak: { tur: 'kisi', id: operatorId }, baslangic: simdi, isler: [{ emirNo: b.emirNo, opNo: b.opNo, dondurulmus: false, elle: false }] }],
    });
    const basi = (x: PlanCevabi) => Date.parse(x.yerlesimler.find((y) => y.isEmriId === oteki)!.baslangic);
    assert.ok(Math.abs(basi(p) - basi(await planOku(tek.taslak))) <= 5 * 60_000);
    for (const x of [op20, oteki]) await bitir(x, 0);
  });

  test('hedefi 0 kalan rework de plana girmez ve Kokpit makinesini dolu göstermez; nedeni yazar, öteki işler yayınlanır', async () => {
    const { op10, op20, op30, oteki } = await kur(120);
    await bitir(op10, 10);
    const [tamir, rework, tekrar] = await kolAc(op10, [{ opNo: 11, tur: 'tamir', ad: 'Deneme tamir' }]) as [number, number, number];
    for (const x of [tamir, rework]) await reworkDoldur(x);
    // Rework öteki işlerin makinesinde, uzun hazırlıkla.
    await vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1, istasyon_id = $2, ayar_suresi_dk = 600 WHERE id = $3', [durum().makineB, durum().istasyonB, rework]));
    const anahtar = async (id: number) => { const k = await kimlik(id); return `${k.emirNo}|${String(k.opNo)}`; };
    const ekler = async () => (await vt().tx(async (db) => acikEkAdimlar(db, (await kullaniciYukle(db, durum().yoneticiId))!))).map((x) => x.anahtar);
    assert.deepEqual(await ekler(), [await anahtar(tamir), await anahtar(rework)]);
    await bitir(tamir, 0);
    assert.deepEqual(await ekler(), []);
    await yayinla(await planla());
    const p = await plan();
    assert.deepEqual([op20, oteki, rework, tekrar].map((x) => yerli(p, x)), [true, true, false, false]);
    assert.equal(p.yerlesmemis.find((x) => x.isEmriId === rework)?.neden, NEDEN.replace('OP 10', 'OP 11'));
    // Motor kuyruğunda da yer almaz.
    const m = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.deepEqual([m.yerlesimler.some((x) => x.isEmriId === rework), m.yerlesmeyen.find((x) => x.isEmriId === rework)?.nedenKodu], [false, 'hedef-yok']);
    // Makine kuyruğunda önünde rework olan iş, rework yokmuş gibi başlar.
    const simdi = new Date().toISOString(); // saat-serbest: kuyruğun başı
    const basi = async (idler: number[]) => {
      const isler = await Promise.all(idler.map(kimlik));
      const r = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', {
        planSurumu: (await plan()).surum,
        kuyruklar: [{ kaynak: makine(durum().makineB), baslangic: simdi, isler: isler.map((x) => ({ emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false })) }],
      });
      return Date.parse((await planOku(r.taslak)).yerlesimler.find((y) => y.isEmriId === oteki)!.baslangic);
    };
    assert.ok(Math.abs(await basi([rework, oteki, op20]) - await basi([oteki, op20])) <= 5 * 60_000, 'reworkün hazırlığı makinede yer tutmaz');
    for (const x of [op20, op30, oteki, rework, tekrar]) await bitir(x, 0);
  });

  test('bölünmüş planlanan adımın hedefi sonradan 0 olursa payları da yazılmaz', async () => {
    const { op10, op20, op30, oteki } = await kur(120);
    await planla();
    const { calisma, surum } = await calismaOku();
    const { ops } = calisma.plan!;
    const k = Object.keys(ops).find((x) => x.endsWith('.20'))!;
    const o = ops[k]!;
    const pay = (o.C - o.S) / 2;
    const bolunmus = { ...ops, [k]: { ...o, C: o.S + pay }, [`${k}~2`]: { ...o, S: o.S + pay } };
    const s2 = await calismaKaydet({ ...calisma, plan: { ...calisma.plan!, ops: bolunmus } }, surum);
    await bitir(op10, 0);
    const r = await onizle(s2);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(r.json<CanliyaAlOnizlemesiCevabi>().uyarilar?.includes(`${await adi(op20)} plana yazılmadı. ${NEDEN}`), r.body);
    await yayinla(s2);
    const p = await plan();
    assert.deepEqual([op20, op30, oteki].map((x) => yerli(p, x)), [false, false, true]);
    for (const x of [op20, op30, oteki]) await bitir(x, 0);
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
