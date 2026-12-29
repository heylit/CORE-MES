import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { KuyrukYazCevabi, MotorYerlesimiCevabi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { kablola } from '../../kablolama.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { planMotoruCozucusu, sunucuPlanCozucusu } from './disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4880: motorun tanımadığı açık öncül (kişide süren, rotada olmayan ya da yerleşmemiş adım) bitmiş sayılmaz; ardılı onun bitişinden önceye
// yazılmaz, bitişi bilinmiyorsa nedeniyle bekler. Veriler uydurmadır.
describe('4880: açık öncül bitmiş sayılmaz (gerçek PostgreSQL)', () => {
  before(() => { kablola(); planMotoruCozucusu(sunucuPlanCozucusu); });
  const { ortamAl, c, vt, tamam, tip, yeniAdim, isEmirleriAc, planOku, tamGunMerkezi, durum } = planTestOrtami();
  const sahip = () => ortamAl().sahip;
  let kisiIstasyonu = 0, vardiyasizMakine = 0;
  const istasyonAc = async (kod: string, isMerkeziId: number) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod, ad: kod, isMerkeziId })).id;
  const makineAc = async (kod: string, istasyonId: number) => (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod, ad: kod, istasyonId })).id;
  before(async () => {
    kisiIstasyonu = await istasyonAc('AO-K', await tamGunMerkezi('AO-M', 'El merkezi'));
    await sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 1, 100)', [kisiIstasyonu, durum().operatorId]);
    await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('AO-TK', 'Deneme takım kırılması', 900)");
    const bos = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'AO-V', ad: 'Vardiyasiz merkez', aciklama: null });
    vardiyasizMakine = await makineAc('AO-VM', await istasyonAc('AO-VI', bos.id));
  });

  // Her deneme boş tezgâh ve boş operatörle başlar.
  const bosalt = async () => {
    await sahip().sorgu('UPDATE uretim_emirleri_makine_kullanimi SET bitis = GREATEST(now(), baslama), kapatan_id = $1 WHERE bitis IS NULL', [durum().operatorId]);
    await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 0 WHERE durum = 'calisiyor'");
  };
  afterEach(bosalt);

  const vardiyaVer = async (varMi: boolean) => {
    await sahip().sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = $1', [durum().operatorId]);
    if (varMi) await sahip().sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) SELECT $1, min(vardiya_id) FROM vardiya_matrisi', [durum().operatorId]);
  };
  const emirOf = async (isEmriId: number) => (await sahip().tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.u;
  const baslat = async (isEmriId: number) => {
    const { operatorId } = durum();
    await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, istasyon_id FROM uretim_emirleri_is_emri WHERE id = $2 AND istasyon_id IS NOT NULL ON CONFLICT DO NOTHING', [operatorId, isEmriId]);
    const op = (await vt().tx((db) => kullaniciYukle(db, operatorId)))!;
    await vt().tx(async (db) => emirBaslat(db, op, await emirOf(isEmriId)));
  };
  const bitir = (isEmriId: number) => sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '2 hours', bitis = now() - interval '1 hour', saglam_adet = 10 WHERE id = $1", [isEmriId]);
  const kuyrukYaz = async (makineId: number, idler: readonly number[]) => {
    const p = await planOku();
    const r = await tamam<KuyrukYazCevabi>(c.planlama, 'POST', '/plan/kuyruklari-yaz', { planSurumu: p.surum, kuyruklar: [{
      kaynak: { tur: 'makine', id: makineId }, baslangic: new Date().toISOString(), // saat-serbest: kuyruk şimdi başlar; iddialar şimdiden geçen süreye bakar, günün saatine değil
      isler: idler.map((id) => { const x = [...p.yerlesmemis, ...p.yerlesimler].find((y) => y.isEmriId === id)!; return { emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false }; }),
    }] });
    return { r, p: await planOku(r.taslak) };
  };
  const yeri = (p: PlanCevabi, id: number) => p.yerlesimler.find((y) => y.isEmriId === id);
  const nedeni = (p: PlanCevabi, id: number) => p.yerlesmemis.find((y) => y.isEmriId === id)?.neden;
  const saat = (iso: string) => (Date.parse(iso) - Date.now()) / 3_600_000;
  const kisiAdimi = () => yeniAdim({ kaynak: { tur: 'kisi', id: durum().operatorId }, istasyonId: kisiIstasyonu, ayarSuresiDk: 0, birimSureDk: 30 } as never);

  test('kişide süren adımın ardılı onun bitişini bekler; zinciri de', async () => {
    await vardiyaVer(true);
    const [suren, ardil, son] = await isEmirleriAc([kisiAdimi(), yeniAdim(), yeniAdim()], 10) as [number, number, number];
    await baslat(suren);
    const { p } = await kuyrukYaz(durum().makineA, [ardil, son]);
    const a = yeri(p, ardil)!, s = yeri(p, son)!;
    assert.ok(saat(a.baslangic) > 4.9, `5 saat iş kaldı, ardıl ${a.baslangic}`);
    assert.ok(Date.parse(s.baslangic) >= Date.parse(a.bitis));
    const oneri = await tamam<MotorYerlesimiCevabi>(c.planlama, 'GET', '/plan/motor-yerlesimi');
    assert.ok(saat(oneri.yerlesimler.find((y) => y.isEmriId === ardil)!.baslangic) > 4.9, 'motor önerisi de bekler');
  });

  test('akışlı ardıl süren kişi adımının ilk devrinden sonra, bağımsız ardıl beklemeden başlar', async () => {
    await vardiyaVer(true);
    const ardilYeri = async (bag: { bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz'; devirAdedi?: number }) => {
      await bosalt();
      const [suren, ardil] = await isEmirleriAc([kisiAdimi(), yeniAdim({ birimSureDk: 20, ...bag })], 10) as [number, number];
      await baslat(suren);
      return yeri((await kuyrukYaz(durum().makineA, [ardil])).p, ardil)!;
    };
    const bekleyen = await ardilYeri({ bagimlilik: 'bekleyen' }), akisli = await ardilYeri({ bagimlilik: 'akisli', devirAdedi: 2 }), bagimsiz = await ardilYeri({ bagimlilik: 'bagimsiz' });
    const an = (x: { baslangic: string }) => Date.parse(x.baslangic);
    assert.ok(saat(akisli.baslangic) > 0.9, akisli.baslangic);
    assert.ok(an(akisli) <= an(bekleyen) - 2 * 3_600_000, `akışlı ${akisli.baslangic}, bütün parti ${bekleyen.baslangic}`);
    assert.ok(Date.parse(akisli.bitis) >= an(bekleyen), 'son devir partisi öncülün bitişinden sonra işlenir');
    assert.ok(an(bagimsiz) < an(akisli), bagimsiz.baslangic);
  });

  test('vardiyası seçilmemiş kişide süren adımın ardılı nedeniyle bekler, öteki emir yazılır; canlıda da', async () => {
    await vardiyaVer(false);
    const [suren, ardil] = await isEmirleriAc([kisiAdimi(), yeniAdim()], 10) as [number, number];
    const [oteki] = await isEmirleriAc([yeniAdim()], 10) as [number];
    await baslat(suren);
    const { r, p } = await kuyrukYaz(durum().makineA, [ardil, oteki]);
    const metin = 'Önceki adım (OP 10) vardiyası seçilmemiş kişide sürüyor; bitişi bilinmediği için bekliyor.';
    assert.deepEqual(r.yerlesmeyen?.map((x) => [x.opNo, x.neden.replace(`${x.emirNo} `, '')]), [[20, metin]]);
    assert.equal(yeri(p, ardil), undefined);
    assert.equal(nedeni(p, ardil), metin);
    assert.ok(yeri(p, oteki));
    const { senaryolar } = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/onaya-gonder`, { surum: p.taslak!.surum });
    await tamam(c.mudur, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/canliya-al`, { surum: senaryolar.find((x) => x.id === p.taslak!.id)!.surum, dortSaatGerekcesi: 'Deneme gerekçesi' });
    const canli = await planOku();
    assert.equal(nedeni(canli, ardil), metin);
    assert.ok(yeri(canli, oteki));
  });

  for (const [ad, eksilt, metin] of [
    ['süresi boş', 'ayar_suresi_dk = NULL, birim_sure_dk = NULL', 'işlem süresi girilmeden'],
    ['makinesi ve kişisi boş', 'makine_id = NULL, kisi_id = NULL', 'tezgâhı ya da kişisi seçilmeden'],
  ] as const) {
    test(`${ad} süren adımın ardılı beklerken önceki adımın sürdüğünü ve eksiği söyler`, async () => {
      await vardiyaVer(true);
      const [suren, ardil] = await isEmirleriAc([kisiAdimi(), yeniAdim()], 10) as [number, number];
      const [oteki] = await isEmirleriAc([yeniAdim()], 10) as [number];
      await baslat(suren);
      await sahip().sorgu(`UPDATE uretim_emirleri_is_emri SET ${eksilt} WHERE id = $1`, [suren]);
      const { r, p } = await kuyrukYaz(durum().makineA, [ardil, oteki]);
      const beklenen = `Önceki adım (OP 10) ${metin} sürüyor; bitişi bilinmediği için bekliyor.`;
      assert.deepEqual(r.yerlesmeyen?.map((x) => [x.opNo, x.neden.replace(`${x.emirNo} `, '')]), [[20, beklenen]]);
      assert.equal(nedeni(p, ardil), beklenen);
      assert.ok(yeri(p, oteki));
    });
  }

  // Ekrandaki yol: operatör hatalı parça bildirir, kalite rework kararı verir, planlama rework adımını doldurur, operatör başlatır. Hatalı adet
  // kola ayrılır; kolun sonraki adımı hatalı adımın tekrarıdır.
  const reworkSuren = async (kaynak: { tur: 'makine' | 'kisi'; id: number }): Promise<{ rework: number; ardil: number; ilk: number; birlesme: number }> => {
    const { yoneticiId, makineA, makineB } = durum();
    const [ilk, birlesme] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineB } }), yeniAdim()], 10) as [number, number];
    await baslat(ilk);
    const h = await tamam<{ kayitId: number; hedefEmir: { id: number } }>(c.operator, 'POST', `/uretim-emirleri/${String(await emirOf(ilk))}/hatali`, { hurdaNedeniKodu: 'AO-TK', adet: 2, aciklama: null });
    const kol = h.hedefEmir.id;
    const yonetici = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await vt().tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    const adimlar = await sahip().sorgu<{ id: number; tur: string }>('SELECT id, tur FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [kol]);
    const rework = adimlar.find((x) => x.tur === 'rework')!.id, ardil = adimlar.find((x) => x.tur === 'rota')!.id;
    const { emir } = await tamam<{ emir: { surum: number } }>(c.planlama, 'GET', `/adimli-emirler/${String(kol)}`);
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(rework)}/rework-adimi`,
      { ad: 'Deneme rework', operasyonTipiId: tip('TRN'), kaynak, ayarSuresiDk: '0', birimSureDk: '150', terminGun: null, surum: emir.surum });
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $1 WHERE id = $2 AND makine_id IS NULL', [makineA, ardil]);
    await baslat(rework);
    return { rework, ardil, ilk, birlesme };
  };
  for (const [ad, kaynak] of [['makinede', () => ({ tur: 'makine' as const, id: durum().makineA })], ['kişide', () => ({ tur: 'kisi' as const, id: durum().operatorId })]] as const) {
    test(`${ad} süren rework adımının ardılı bitişini bekler`, async () => {
      await vardiyaVer(true);
      const { ardil } = await reworkSuren(kaynak());
      const [oteki] = await isEmirleriAc([yeniAdim()], 10) as [number];
      const { p } = await kuyrukYaz(durum().makineA, [oteki, ardil]);
      assert.ok(saat(yeri(p, ardil)!.baslangic) > 4.9, `5 saat iş kaldı, ardıl ${yeri(p, ardil)!.baslangic}`);
      if (ad === 'makinede') assert.ok(saat(yeri(p, oteki)!.baslangic) > 4.9, yeri(p, oteki)!.baslangic);
    });
  }
  test('vardiyası tanımsız tezgâhta süren rework adımının ardılı nedeniyle bekler, öteki emir yazılır', async () => {
    const { ardil } = await reworkSuren({ tur: 'makine', id: vardiyasizMakine });
    const [oteki] = await isEmirleriAc([yeniAdim()], 10) as [number];
    const { p } = await kuyrukYaz(durum().makineA, [ardil, oteki]);
    assert.match(nedeni(p, ardil) ?? '', /vardiyası tanımsız tezgâhta sürüyor; bitişi bilinmediği için bekliyor/);
    assert.ok(yeri(p, oteki));
  });

  // Kolun son adımı ana partiye katılır: birleşme adımı başka emirde süren öncülünü bekler.
  test('birleşme adımı kolda kişide süren adımın bitişini, vardiyası tanımsız tezgâhta sürende yerleşmeden bekler', async () => {
    await vardiyaVer(true);
    for (const kaynak of ['kisi', 'vardiyasiz'] as const) {
      await bosalt();
      const { rework, ardil, ilk, birlesme } = await reworkSuren({ tur: 'makine', id: durum().makineA });
      for (const id of [rework, ilk]) await bitir(id);
      await sahip().sorgu('UPDATE uretim_emirleri_makine_kullanimi SET bitis = GREATEST(now(), baslama), kapatan_id = $1 WHERE bitis IS NULL', [durum().operatorId]);
      await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, kisi_id = $3, istasyon_id = $4, birim_sure_dk = 150, durum = 'calisiyor', baslama = now() WHERE id = $1",
        kaynak === 'kisi' ? [ardil, null, durum().operatorId, kisiIstasyonu] : [ardil, vardiyasizMakine, null, null]);
      const { p } = await kuyrukYaz(durum().makineA, [birlesme]);
      if (kaynak === 'kisi') assert.ok(saat(yeri(p, birlesme)!.baslangic) > 4.9, yeri(p, birlesme)!.baslangic);
      else assert.ok(nedeni(p, birlesme) !== undefined && yeri(p, birlesme) === undefined, JSON.stringify(yeri(p, birlesme)));
    }
  });

  test('iki öncülün geç biteni geçerlidir; biri yersizse ardıl bekler, öteki dal beklemez', async () => {
    await vardiyaVer(true);
    const { makineA, makineB } = durum();
    const dal = { ayarSuresiDk: 0, birimSureDk: 3 };
    const [suren, paralel, birlesen] = await isEmirleriAc([kisiAdimi(), yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ...dal, bagimlilik: 'bagimsiz' }), yeniAdim(dal)], 10) as [number, number, number];
    await baslat(suren);
    const yalniz = await kuyrukYaz(makineA, [birlesen]);
    assert.deepEqual(yalniz.r.yerlesmeyen?.map((x) => x.neden.replace(`${x.emirNo} `, '')), ['Önceki adım (OP 20) yerleşmedi.']);
    const { p } = await kuyrukYaz(makineB, [paralel]);
    assert.ok(saat(yeri(p, paralel)!.baslangic) < 4, `öteki dal süren işi beklemez: ${yeri(p, paralel)!.baslangic}`);
    await tamam(c.planlama, 'POST', '/plan/kuyruklari-yaz', { taslak: { id: p.taslak!.id, surum: p.taslak!.surum }, planSurumu: p.surum, kuyruklar: [{
      kaynak: { tur: 'makine', id: makineA }, baslangic: yeri(p, paralel)!.baslangic, isler: [{ emirNo: yeri(p, paralel)!.emirNo, opNo: 30, dondurulmus: false, elle: false }] }] });
    const son = await planOku(p.taslak!.id);
    assert.ok(saat(yeri(son, birlesen)!.baslangic) > 4.9, yeri(son, birlesen)!.baslangic);
  });

  test('duraklatılmış öncül açık sayılır', async () => {
    await vardiyaVer(true);
    const [suren, ardil] = await isEmirleriAc([kisiAdimi(), yeniAdim()], 10) as [number, number];
    await baslat(suren);
    await tamam(c.operator, 'POST', `/uretim-emirleri/${String(await emirOf(suren))}/duraklat`, {});
    const { p } = await kuyrukYaz(durum().makineA, [ardil]);
    assert.ok(saat(yeri(p, ardil)!.baslangic) > 4.9, yeri(p, ardil)!.baslangic);
  });

  test('tahmini bitişini geçmiş süren öncülün ardılı geçmişe yazılmaz', async () => {
    await vardiyaVer(true);
    const [suren, ardil] = await isEmirleriAc([kisiAdimi(), yeniAdim()], 10) as [number, number];
    await baslat(suren);
    await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET baslama = now() - interval '3 days' WHERE id = $1", [suren]);
    const { r, p } = await kuyrukYaz(durum().makineA, [ardil]);
    assert.deepEqual(r.yerlesmeyen ?? [], []);
    assert.ok(saat(yeri(p, ardil)!.baslangic) > -0.1, yeri(p, ardil)!.baslangic);
  });

  test('canlıda yanlış yeri olan ardıl yazılınca nedeniyle sayılır; yazılmayanın yerine dokunulmaz', async () => {
    const { makineB, yoneticiId } = durum();
    const ekle = async (id: number) => sahip().sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak, yazan_kisi_id)
      VALUES ($1, $2, NULL, now() + interval '1 hour', now() + interval '2 hours', false, false, NULL, NULL, false, $3)`, [id, makineB, yoneticiId]);
    const [, yazilan] = await isEmirleriAc([yeniAdim(), yeniAdim({ kaynak: { tur: 'makine', id: makineB } })], 10) as [number, number];
    const [, duran] = await isEmirleriAc([yeniAdim(), yeniAdim({ kaynak: { tur: 'makine', id: makineB } })], 10) as [number, number];
    await ekle(yazilan); await ekle(duran);
    const { r, p } = await kuyrukYaz(makineB, [yazilan]);
    assert.deepEqual(r.yerlesmeyen?.map((x) => x.neden.replace(`${x.emirNo} `, '')), ['Önceki adım (OP 10) yerleşmedi.']);
    assert.equal(yeri(p, yazilan), undefined);
    assert.ok(yeri(p, duran));
  });

  test('canlıya alırken çalışan iş sabitlenip tezgâh yeniden dizilince yeri kalkan iş nedeniyle deftere yazılır', async () => {
    const { makineA, makineB, yoneticiId } = durum();
    const [baslayan] = await isEmirleriAc([yeniAdim()], 10) as [number];
    const [oteki] = await isEmirleriAc([yeniAdim()], 10) as [number];
    const [, ardil] = await isEmirleriAc([yeniAdim({ kaynak: { tur: 'makine', id: makineB } }), yeniAdim()], 10) as [number, number];
    const [suresiz] = await isEmirleriAc([yeniAdim()], 10) as [number];
    for (const [id, saatSonra] of [[baslayan, 30], [oteki, 45], [suresiz, 60], [ardil, 80]] as const) {
      await sahip().sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak, yazan_kisi_id)
        VALUES ($1, $2, NULL, now() + make_interval(hours => $4), now() + make_interval(hours => $4 + 1), false, false, NULL, NULL, false, $3)`, [id, makineA, yoneticiId, saatSonra]);
    }
    const { r, p } = await kuyrukYaz(makineA, [oteki, baslayan]);
    assert.ok(yeri(p, ardil), 'yazılmayan ardılın yeri taslakta durur');
    await baslat(baslayan);
    await sahip().sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await sahip().sorgu(`WITH i AS (UPDATE uretim_emirleri_is_emri SET birim_sure_dk = NULL WHERE id = $1 RETURNING uretim_emri_id, op_no)
      UPDATE rota_adimi a SET birim_sure_dk = NULL FROM i, uretim_emri e WHERE e.id = i.uretim_emri_id AND a.revizyon_id = e.kaynak_rota_revizyonu_id AND a.op_no = i.op_no`, [suresiz]);
    await sahip().sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    const { senaryolar } = await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${String(r.taslak)}/onaya-gonder`, { surum: p.taslak!.surum });
    await tamam(c.mudur, 'POST', `/plan/senaryolar/${String(r.taslak)}/canliya-al`,
      { surum: senaryolar.find((x) => x.id === r.taslak)!.surum, cakismalariKabul: true, baslayanlar: 'sabitle', dortSaatGerekcesi: 'Deneme gerekçesi' });
    const canli = await planOku();
    assert.equal(yeri(canli, ardil), undefined);
    assert.ok(yeri(canli, oteki));
    assert.equal(nedeni(canli, ardil), 'Önceki adım (OP 10) yerleşmedi.');
    const defter = await sahip().sorgu<{ ozet: string }>('SELECT ozet FROM plan_senaryo_degisikligi WHERE senaryo_id = $1 ORDER BY id', [r.taslak]);
    const emirNo = yeri(p, ardil)!.emirNo;
    // 5525: defteri herkes okur; plandaki neden istasyonu adıyla söylerken deftere adsız yazılır.
    assert.match(nedeni(canli, suresiz) ?? '', /istasyonundaki işlem süresi girilmemiş/);
    assert.deepEqual(defter.map((d) => d.ozet).filter((x) => x.includes('yeri kalktı')).toSorted(), [
      `Canlıya alırken yeri kalktı: ${emirNo} OP 20. Önceki adım (${emirNo} OP 10) yerleşmedi.`, `Canlıya alırken yeri kalktı: ${yeri(p, suresiz)!.emirNo} OP 10. Adımın işlem süresi girilmemiş.`,
    ].toSorted());
  });

  test('yeri olmayan ve yazımda gelmeyen öncülün ardılı bekler; öncülün yeri varsa bitişinden sonra başlar', async () => {
    const [once, ardil] = await isEmirleriAc([yeniAdim({ birimSureDk: 30 } as never), yeniAdim({ kaynak: { tur: 'makine', id: durum().makineB } })], 10) as [number, number];
    const bos = await kuyrukYaz(durum().makineB, [ardil]);
    assert.equal(yeri(bos.p, ardil), undefined);
    assert.deepEqual(bos.r.yerlesmeyen?.map((x) => x.neden.replace(`${x.emirNo} `, '')), ['Önceki adım (OP 10) yerleşmedi.']);
    const ikisi = await kuyrukYaz(durum().makineA, [once]);
    await tamam(c.planlama, 'POST', '/plan/kuyruklari-yaz', { taslak: { id: ikisi.p.taslak!.id, surum: ikisi.p.taslak!.surum }, planSurumu: ikisi.p.surum, kuyruklar: [{
      kaynak: { tur: 'makine', id: durum().makineB }, baslangic: new Date().toISOString(), isler: [{ emirNo: yeri(ikisi.p, once)!.emirNo, opNo: 20, dondurulmus: false, elle: false }] }] }); // saat-serbest: kuyruk şimdi başlar; iddialar şimdiden geçen süreye bakar, günün saatine değil
    const son = await planOku(ikisi.p.taslak!.id);
    assert.ok(Date.parse(yeri(son, ardil)!.baslangic) >= Date.parse(yeri(son, once)!.bitis));
  });

  test('bitmiş öncülün ardılı beklemez', async () => {
    const [once, ardil] = await isEmirleriAc([yeniAdim(), yeniAdim({ kaynak: { tur: 'makine', id: durum().makineB } })], 10) as [number, number];
    await bitir(once);
    const { p } = await kuyrukYaz(durum().makineB, [ardil]);
    assert.ok(yeri(p, ardil), nedeni(p, ardil));
  });
});
