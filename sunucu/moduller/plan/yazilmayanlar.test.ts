import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CanliyaAlOnizlemesiCevabi, MotorYerlesimiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { CalismaGonderCevabi, DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { PLANLAMA_ANAHTARI, planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { NEDEN_OLCULEMEDI, yerlesmemeNedeni } from './planlanamama-kurallar.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 5525: canlıya yazılmayan her iş önizlemede ve canlıya alma cevabında tam bir kez geçer: ya yerleşmesini kendi nedeni engelleyen kök, ya
// bir kökü bekleyen. Veriler uydurmadır.
type Satir = NonNullable<CanliyaAlOnizlemesiCevabi['yazilmayanlar']>[number];
describe('canlıya alma yazılmayan işleri kökleriyle söyler (5525)', { timeout: 280_000 }, () => {
  const o = planTestOrtami();
  const { c, tamam, yeniAdim, isEmirleriAc, durum, tip } = o;
  const sahip = () => durum().ortam!.sahip;
  type Calisma = Record<string, unknown> & { dataVer: number };
  const calismaOku = async () => {
    const r = await tamam<PlanlamaCalismasiCevabi>(c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum };
  };
  const kaydet = async (deger: Calisma, beklenenSurum: number | null) =>
    (await tamam<{ kayit: { surum: number } }>(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const planla = async (): Promise<number> => {
    const ilk = await calismaOku();
    const surum = await kaydet(ilk.calisma, ilk.surum);
    const { is } = await tamam<{ is: string }>(c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum, istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i += 1) {
      const d = await tamam<DegerlendirmeDurumuCevabi>(c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      if (d.durum === 'bitti') {
        const { plan } = d.cevap.sonuc as unknown as { plan: Record<string, unknown> };
        const s = await calismaOku(), dataVer = s.calisma.dataVer + 1;
        return kaydet({ ...s.calisma, dataVer, plan: { ...plan, dataVer, kaynak: 'sifir' } }, s.surum);
      }
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };
  const onizle = (surum: number, cerez = c.planlama) => tamam<CanliyaAlOnizlemesiCevabi>(cerez, 'POST', '/plan/planlama-calismasi/gonderme-onizlemesi', { ad: 'Önizleme', calismaSurumu: surum });
  const yayinla = (surum: number) => tamam<CalismaGonderCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Deneme', calismaSurumu: surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
  const kimlik = async (id: number) => (await sahip().tek<{ emirId: number; emirNo: string; surum: number; opNo: number }>(
    'SELECT e.id AS "emirId", e.emir_no AS "emirNo", e.surum, i.op_no AS "opNo" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [id]))!;
  const makine = (id: number): AdimGirdisi['kaynak'] => ({ tur: 'makine', id });
  const suresiz = async (isEmriId: number): Promise<void> => {
    await sahip().sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await sahip().sorgu(`WITH i AS (UPDATE uretim_emirleri_is_emri SET birim_sure_dk = NULL WHERE id = $1 RETURNING uretim_emri_id, op_no)
    UPDATE rota_adimi a SET birim_sure_dk = NULL FROM i, uretim_emri e WHERE e.id = i.uretim_emri_id AND a.revizyon_id = e.kaynak_rota_revizyonu_id AND a.op_no = i.op_no`, [isEmriId]);
    await sahip().sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
  };
  const kapat = (idler: readonly number[]) => sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, now()), bitis = now(), saglam_adet = 0 WHERE uretim_emri_id = ANY ($1)", [idler]);
  // OP10'dan sonra ayrılan 2 adetlik parti: rework (OP12), ardından OP20'nin tekrarı; OP30'da birleşir.
  const partiAc = async (op10: number, rework: { istasyon_id?: number | null; makine_id?: number | null; kisi_id?: number | null; ayar_suresi_dk?: number | null; birim_sure_dk?: number | null }) => {
    const { emirId, surum } = await kimlik(op10);
    const { altEmirId } = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${String(emirId)}/bol`, { adimSira: 2, adet: 2, surum, birlesmeOpNo: 30, ekAdimlar: [
      { oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Deneme rework', operasyonTipiId: tip('TRN'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, aciklama: null }] });
    const l = (await sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [altEmirId])).map((x) => x.id);
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE id = $2', [durum().makineB, l.at(-1)]);
    for (const [sutun, deger] of Object.entries(rework)) await sahip().sorgu(`UPDATE uretim_emirleri_is_emri SET ${sutun} = $1 WHERE id = $2`, [deger, l[0]]);
    return { altEmirId, rework: l[0]!, tekrar: l[1]! };
  };
  const sade = (l: readonly Satir[] | undefined, emirler: readonly number[]) => (l ?? []).filter((x) => x.emirId !== null && emirler.includes(x.emirId));

  test('K18, K21, K22, K26: yerleşmeyen ek adım köktür; cümlesi eksik olanı söyler, bekleyenler numarayla ve kendi emrinin satırındadır', async () => {
    const { makineA, makineB, istasyonA, operatorId } = durum();
    const pasif = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'YZ-P', ad: 'Pasif tezgâh', istasyonId: istasyonA })).id;
    await sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [pasif]);
    const bosIst = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'YZ-B', ad: 'Boş istasyon', isMerkeziId: durum().merkezId })).id;
    const haller = [
      { rework: { istasyon_id: istasyonA }, kod: 'ek-adaysiz', neden: 'Ek adımın işlem süresi girilmemiş.' },
      { rework: { istasyon_id: bosIst, birim_sure_dk: 2 }, kod: 'ek-adaysiz', neden: 'Ek adımın operasyonuna bağlı, kullanımda olan tezgâh yok; kaynak seçin.' },
      { rework: { istasyon_id: istasyonA, birim_sure_dk: 2 }, kod: 'ek-adaysiz', neden: 'Ek adımın kaynağı seçilmedi; kaynak seçin.' },
      { rework: { istasyon_id: istasyonA, birim_sure_dk: 2, makine_id: pasif }, kod: 'makine-pasif', neden: 'Pasif tezgâh makinesi kullanımda değil.' },
      { rework: { istasyon_id: null, birim_sure_dk: 2, kisi_id: operatorId }, kod: null, neden: null },
    ];
    const kurulan = [];
    for (const h of haller) {
      const [op10, , op30] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineB) }), yeniAdim({ kaynak: makine(makineA) })], 10) as [number, number, number];
      kurulan.push({ ...h, ust: await kimlik(op10), op30, parti: await partiAc(op10, h.rework) });
    }
    const surum = await planla();
    const oz = await onizle(surum), y = await yayinla(surum);
    assert.deepEqual(y.yazilmayanlar, oz.yazilmayanlar, 'önizleme ile cevap aynı listedir');
    const p = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
    for (const h of kurulan) {
      const { emirNo: partiNo } = await kimlik(h.parti.rework);
      const l = sade(y.yazilmayanlar, [h.ust.emirId, h.parti.altEmirId]);
      const neden = p.yerlesmemis.find((x) => x.isEmriId === h.parti.rework)!;
      if (h.neden !== null) assert.deepEqual([neden.nedenKodu, neden.neden], [h.kod, h.neden]);
      const kok = { kokOp: 12, isEmriId: h.parti.rework, kokTur: 'rework', neden: neden.neden, nedenKodu: neden.nedenKodu, hedef: neden.hedef };
      assert.deepEqual(l.toSorted((a, b) => a.emirId! - b.emirId!), [
        { emirNo: h.ust.emirNo, emirId: h.ust.emirId, ...kok, kokEmirNo: partiNo, bekleyenOplar: [30] },
        { emirNo: partiNo, emirId: h.parti.altEmirId, ...kok, bekleyenOplar: [20] },
      ]);
    }
    await kapat(kurulan.flatMap((h) => [h.ust.emirId, h.parti.altEmirId]));
  });

  test('K12: kaynağı seçilmiş ama kullanılamayan ek adım başka tezgâha kaydırılmaz, ardılıyla bekler; kaynağı seçilmemiş olan yerleşir', async () => {
    const { makineA, makineB, istasyonA, merkezId, operatorId } = durum();
    const pasifMakine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'YZ-P2', ad: 'Pasif tezgâh 2', istasyonId: istasyonA })).id;
    await sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [pasifMakine]);
    const pasifKisi = (await sahip().tek<{ id: number }>("INSERT INTO kisi (ad, aktif) VALUES ('Pasif çalışan', false) RETURNING id"))!.id;
    const vardiyali = (await sahip().tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Vardiyalı çalışan') RETURNING id"))!.id;
    await sahip().sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, min(vardiya_id) FROM vardiya_matrisi WHERE is_merkezi_id = $2', [vardiyali, merkezId]);
    const birim_sure_dk = 2, YETKI = 'Adımın kaynakları görebildiğiniz kaynaklar dışında.';
    // neden: herkesin gördüğü, kisitli: iş merkezi kısıtlı kullanıcının gördüğü; null yerleşir.
    const haller = [
      { rework: { istasyon_id: istasyonA, birim_sure_dk, makine_id: pasifMakine }, neden: 'Pasif tezgâh 2 makinesi kullanımda değil.', kisitli: 'Pasif tezgâh 2 makinesi kullanımda değil.' },
      { rework: { istasyon_id: istasyonA, birim_sure_dk, kisi_id: pasifKisi }, neden: 'Pasif çalışan kullanımda değil.', kisitli: YETKI },
      { rework: { istasyon_id: istasyonA, birim_sure_dk, kisi_id: operatorId }, neden: 'Deneme operator kişisinin vardiyası seçilmedi.', kisitli: YETKI },
      { rework: { istasyon_id: istasyonA, birim_sure_dk, kisi_id: vardiyali }, neden: null, kisitli: YETKI },
      { rework: { istasyon_id: istasyonA, birim_sure_dk }, neden: null, kisitli: null },
    ];
    const isler: { rework: number; tekrar: number }[] = [], emirler: number[] = [];
    for (const h of haller) {
      const [op10] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineB) }), yeniAdim({ kaynak: makine(makineA) })], 10) as [number];
      const parti = await partiAc(op10, h.rework);
      isler.push(parti); emirler.push((await kimlik(op10)).emirId, parti.altEmirId);
    }
    const oku = async (cerez: string) => {
      const m = await tamam<MotorYerlesimiCevabi>(cerez, 'GET', '/plan/motor-yerlesimi'), yerli = (id: number) => m.yerlesimler.some((y) => y.isEmriId === id);
      return isler.map((i) => { const n = m.yerlesmeyen.find((y) => y.isEmriId === i.rework)?.neden ?? null; assert.equal(yerli(i.rework), n === null); assert.equal(yerli(i.tekrar), n === null); return n; });
    };
    assert.deepEqual(await oku(c.planlama), haller.map((h) => h.neden));
    const kisi = (await sahip().tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme planlama2'"))!.id;
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, merkezId]);
    try { assert.deepEqual(await oku(c.planlama2), haller.map((h) => h.kisitli)); } finally { await sahip().sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [kisi]); }
    await kapat(emirler);
  });

  test('K19, K24: zincirin ortasındaki kendi nedeni olan adım yeni köktür; emirde karşılığı kalmayan iş bir kez, is-emri-yok ile gelir', async () => {
    const { makineA, makineB } = durum();
    const adim = () => yeniAdim({ kaynak: makine(makineA), birimSureDk: 2 });
    const l = await isEmirleriAc([adim(), adim(), adim(), adim()], 4);
    const [kapanan] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineB), birimSureDk: 2 })], 4) as [number];
    await isEmirleriAc([yeniAdim({ kaynak: makine(makineB), birimSureDk: 2 })], 4);
    await suresiz(l[0]!); await suresiz(l[2]!);
    const surum = await planla();
    const e = await kimlik(l[0]!), k = await kimlik(kapanan);
    await kapat([k.emirId]);
    const oz = await onizle(surum);
    assert.deepEqual(sade(oz.yazilmayanlar, [e.emirId]).map((x) => [x.kokOp, x.nedenKodu, x.bekleyenOplar, x.kokEmirNo]), [[10, 'sure-bos', [20], undefined], [30, 'sure-bos', [40], undefined]]);
    const yok = { emirNo: k.emirNo, emirId: null, kokOp: 10, isEmriId: null, kokTur: null, neden: 'Emirde planlanacak iş emri yok.', nedenKodu: 'is-emri-yok', hedef: null, bekleyenOplar: [] };
    assert.deepEqual(oz.yazilmayanlar!.filter((x) => x.emirNo === k.emirNo), [yok]);
    await kapat([e.emirId]);
  });

  test('K25, K26: malzeme bekleyen ve ufka sığmayan kök motorun nedenini taşır; başka emrin adımını bekleyen iş o emrin köküne bağlanır', async () => {
    const { makineA, makineB } = durum();
    const ac = async (n: number) => kimlik((await isEmirleriAc(Array.from({ length: n }, (_, i) => yeniAdim({ kaynak: makine(i % 2 === 0 ? makineA : makineB), birimSureDk: 2 })), 2))[0]!);
    const alt = await ac(3), ust = await ac(1), ufuk = await ac(1), olculmeyen = await ac(1);
    const surum = await planla();
    const a = (e: { emirNo: string }, op: number) => `${e.emirNo}|${String(op)}`;
    const UFUK = yerlesmemeNedeni('ufuk', 'Aday tezgâhlarda planlama ufkunda yer yok.');
    planMotoruCozucusu(async (db, i) => {
      const r = await sunucuPlanCozucusu(db, i), cikan = [a(alt, 20), a(alt, 30), a(ust, 10), a(ufuk, 10), a(olculmeyen, 10)];
      return {
        ...r, yerlesimler: r.yerlesimler.filter((y) => !cikan.includes(y.anahtar)), malzemeBekleyen: [a(alt, 20)], yerlesmeyen: [...r.yerlesmeyen, ...cikan.slice(1)],
        nedenler: { ...r.nedenler, [a(alt, 30)]: { ...yerlesmemeNedeni('oncul', 'Önceki adım yerleşmedi.'), onculAnahtari: a(alt, 20) }, [a(ust, 10)]: { ...yerlesmemeNedeni('oncul', 'Önceki adım yerleşmedi.'), onculAnahtari: a(alt, 20) }, [a(ufuk, 10)]: UFUK, [a(olculmeyen, 10)]: NEDEN_OLCULEMEDI },
      };
    });
    try {
      const l = sade((await onizle(surum)).yazilmayanlar, [alt.emirId, ust.emirId, ufuk.emirId, olculmeyen.emirId]);
      assert.deepEqual(l.map((s) => [s.emirNo, s.kokEmirNo, s.kokOp, s.nedenKodu, s.bekleyenOplar]), [
        [alt.emirNo, undefined, 20, 'malzeme', [30]], [ust.emirNo, alt.emirNo, 20, 'malzeme', [10]], [ufuk.emirNo, undefined, 10, 'ufuk', []], [olculmeyen.emirNo, undefined, 10, 'bilinmiyor', []],
      ]);
      assert.deepEqual([l[2]!.neden, l[3]!.neden], [UFUK.metin, NEDEN_OLCULEMEDI.metin]);
    } finally { planMotoruCozucusu(sunucuPlanCozucusu); }
    await kapat([alt, ust, ufuk, olculmeyen].map((e) => e.emirId));
  });

  test('K26: iş merkezi kısıtlı kullanıcı göremediği kökün adını, emrini ve numarasını görmez', async () => {
    const { makineA, makineB, merkezId } = durum();
    const gizli = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'YZ-G', ad: 'Gizli merkez', aciklama: null })).id;
    const gi = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'YZ-GI', ad: 'Gizli istasyon', isMerkeziId: gizli })).id;
    const gm = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'YZ-GM', ad: 'Gizli tezgâh', istasyonId: gi })).id;
    await sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [gm]);
    const [op10] = await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) }), yeniAdim({ kaynak: makine(makineB) }), yeniAdim({ kaynak: makine(makineA) })], 10) as [number];
    const parti = await partiAc(op10, { istasyon_id: gi, birim_sure_dk: 2, makine_id: gm });
    const ust = await kimlik(op10), { emirNo: partiNo } = await kimlik(parti.rework);
    // Hiçbir işi yazılmayan emir bu yazımın emri değildir; kısıtlı kullanıcıya numarası da söylenmez.
    const baska = await kimlik((await isEmirleriAc([yeniAdim({ kaynak: makine(makineA) })], 10))[0]!);
    await suresiz((await sahip().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [baska.emirId]))!.id);
    const surum = await planla();
    const kisi = (await sahip().tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme planlama2'"))!.id;
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, merkezId]);
    try {
      const l = (await onizle(surum, c.planlama2)).yazilmayanlar!;
      assert.equal(sade((await onizle(surum)).yazilmayanlar, [baska.emirId]).length, 1);
      assert.deepEqual(l.filter((x) => x.emirNo === baska.emirNo), []);
      const YETKI = { neden: 'Adımın kaynakları görebildiğiniz kaynaklar dışında.', nedenKodu: 'yetki-disi', hedef: null };
      assert.deepEqual(sade(l, [ust.emirId]), [{ emirNo: ust.emirNo, emirId: ust.emirId, kokOp: null, isEmriId: null, kokTur: null, ...YETKI, bekleyenOplar: [30] }]);
      assert.ok(!JSON.stringify(sade(l, [ust.emirId])).includes(partiNo));
      assert.ok(!JSON.stringify(l).includes('Gizli'));
    } finally { await sahip().sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [kisi]); }
    await kapat([ust.emirId, parti.altEmirId, baska.emirId]);
  });

  test('K23, K25, K28: 36 rastgele emirde yazılmayan her iş tam bir kez geçer, kök nedeni canlı plandakidir; kökü düzelen satır kalkar', async () => {
    let x = 5525;
    const rast = (n: number) => { x = (x * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((x / 2_147_483_648) * n); };
    const { makineA, makineB, merkezId } = durum();
    const kapali = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'YZ-K', ad: 'Kapalı merkez', aciklama: null })).id;
    const tezgah = async (kod: string, merkez: number) => {
      const i = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: `${kod}I`, ad: `İstasyon ${kod}`, isMerkeziId: merkez })).id;
      return (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `${kod}M`, ad: `Tezgâh ${kod}`, istasyonId: i })).id;
    };
    const kapaliTezgah = await tezgah('YZK', kapali), pasifTezgah = await tezgah('YZS', merkezId);
    const emirler: number[] = [], isler: number[] = [];
    for (let n = 0; n < 36; n += 1) {
      const secim = Array.from({ length: 2 + rast(3) }, () => [makineA, makineB, makineA, makineB, kapaliTezgah, pasifTezgah][rast(6)]!);
      const l = await isEmirleriAc(secim.map((m) => yeniAdim({ kaynak: makine(m), birimSureDk: 1 })), 2 + rast(4));
      if (rast(3) === 0) await suresiz(l[rast(l.length)]!);
      if (rast(9) === 0) await sahip().sorgu('UPDATE uretim_emri SET bekletiliyor = true WHERE id = $1', [(await kimlik(l[0]!)).emirId]).catch(() => undefined);
      emirler.push((await kimlik(l[0]!)).emirId); isler.push(...l);
    }
    await sahip().sorgu('UPDATE makine SET aktif = false WHERE id = $1', [pasifTezgah]);
    const denetle = async (): Promise<number> => {
      const surum = await planla();
      const oz = await onizle(surum), y = await yayinla(surum);
      assert.deepEqual(y.yazilmayanlar, oz.yazilmayanlar);
      const p = await tamam<PlanCevabi>(c.planlama, 'GET', '/plan');
      const yerlesmemis = new Map(p.yerlesmemis.filter((i) => isler.includes(i.isEmriId)).map((i) => [`${i.emirNo}|${String(i.opNo)}`, i]));
      const gecen = sade(y.yazilmayanlar, emirler).flatMap((s) => [s.kokOp!, ...s.bekleyenOplar].map((op) => `${s.emirNo!}|${String(op)}`));
      assert.deepEqual(gecen.toSorted(), [...yerlesmemis.keys()].toSorted(), 'her yazılmayan iş bir kez');
      for (const s of sade(y.yazilmayanlar, emirler)) {
        const i = yerlesmemis.get(`${s.emirNo!}|${String(s.kokOp)}`)!;
        assert.deepEqual([s.neden, s.nedenKodu], [i.neden, i.nedenKodu]);
        assert.ok(s.nedenKodu !== 'oncul' && s.nedenKodu !== 'bilinmiyor', JSON.stringify(s));
      }
      return yerlesmemis.size;
    };
    const ilk = await denetle();
    assert.ok(ilk >= 25 && ilk < isler.length, `${String(ilk)} / ${String(isler.length)}`);
    await sahip().sorgu('UPDATE makine SET aktif = true WHERE id = $1', [pasifTezgah]);
    await o.tamGunVer(kapali);
    const son = await denetle();
    assert.ok(son > 0 && son < ilk, `${String(son)} < ${String(ilk)}`);
    await kapat(emirler);
  });
});
