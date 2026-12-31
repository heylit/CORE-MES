import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { CalismaTaslagiCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { AdimGirdisi } from '#paylasilan/sozlesme/rota.ts';
import { PLANLAMA_ANAHTARI } from './disari.ts';
import { eskiRotaAraci } from './eski-rota-ortak.test.ts';
import { taslaktanCanliyaOrtami } from './taslaktan-canliya-ortak.test.ts';

// 5557: "Rotayı güncelle" gerçek uçlarla. Çalışmanın elle ayarları operasyon kimliğiyle okunur; iş anahtarıyla okunsaydı test hatayla
// birlikte kayardı. Veriler uydurmadır.
type N = Record<string, ReturnType<typeof JSON.parse>>;
type Calisma = Parameters<ReturnType<typeof taslaktanCanliyaOrtami>['calismaKaydet']>[0];
const ROL_YETKISI = "INSERT INTO rol_islemi (rol_id, islem) SELECT r.id, i FROM rol r, unnest(ARRAY['uretim-emirleri.duzenle','uretim-emirleri.adim-yaz','uretim-emirleri.bol-birlestir','plan.kilitle']) i WHERE r.kod = 'planlama_proje' ON CONFLICT DO NOTHING";

describe('Kokpit (gerçek PostgreSQL): rota güncellenince elle ayarlar kendi operasyonunda (5557)', () => {
  const o = taslaktanCanliyaOrtami(), r = eskiRotaAraci(o.planOrtami);
  const { c, tamam, istek, calismaKaydet, planla, yayinla, tasi, taslagim } = o;
  before(() => r.sahip().sorgu(ROL_YETKISI));
  afterEach(() => o.temizle());

  const rotasi = (C: N, emir: string): N[] => {
    const s = (C.D.siparisler as N[]).find((x) => String(x.id) === emir);
    return (C.D.urunler as N[]).find((u) => u.id === s?.urun)?.rota ?? [];
  };
  // Emrin adımları kimliğiyle: ayarlar ve planın başlangıcı. Kimliği bulunmayan anahtar "?" ile görünür.
  const ayarlar = (C: N, emir: string): Record<string, unknown> => {
    const rota = rotasi(C, emir), on = `${emir}.`, y: Record<string, N> = {};
    const yaz = (ad: string, x: N | undefined, v = (z: unknown): unknown => z) => { for (const [id, z] of Object.entries(x ?? {})) if (id.startsWith(on) && z != null) {
      const k = id.slice(on.length), op = String(rota.find((q) => String(q.k) === k)?.opKimlik ?? `?${k}`);
      y[op] = { ...y[op], [ad]: v(z) };
    } };
    yaz('kilit', C.locks); yaz('bol', C.elleBol); yaz('ek', C.w.adimEk); yaz('dur', C.w.durdurulan); yaz('termin', C.D.fasonTermin); yaz('yer', C.plan?.ops, (z) => (z as N).S);
    return y;
  };
  const oku = async (cerez = c.planlama): Promise<{ C: N; surum: number }> => {
    const x = await tamam<PlanlamaCalismasiCevabi>(cerez, 'GET', '/plan/planlama-calismasi');
    return { C: x.calisma as unknown as N, surum: x.surum! };
  };
  const emirAyarlari = async (...emirler: (number | string)[]) => { const { C } = await oku(); return emirler.map((e) => ayarlar(C, String(e))); };
  // Verilen siparişlerin her adımına ayrı değerli ayar yazar; plan kurulmuş olmalıdır.
  const ayarla = async (...emirler: (number | string)[]) => {
    const { C, surum } = await oku(), M = o.makineA();
    const y: N = { ...C, locks: { ...C.locks }, elleBol: { ...C.elleBol }, w: { ...C.w, adimEk: { ...C.w.adimEk }, durdurulan: { ...C.w.durdurulan } }, D: { ...C.D, fasonTermin: { ...C.D.fasonTermin } } };
    for (const [n, e] of emirler.entries()) for (const [i, x] of rotasi(C, String(e)).entries()) {
      const id = `${String(e)}.${String(x.k)}`, d = n * 10 + i;
      y.locks[id] = { m: M, S: 100 + d }; y.elleBol[id] = [{ adet: 1 + i, m: M }, { adet: 9 - i, m: o.makineB() }];
      y.w.adimEk[id] = { ekSaat: 1 + d, bitis0: 5 }; y.w.durdurulan[id] = 1 + d; y.D.fasonTermin[id] = `2027-01-1${String(i)} 16:00`;
    }
    await calismaKaydet(y as Calisma, surum);
    return emirAyarlari(...emirler);
  };
  const altEmirler = async (emir: number) => (await r.sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [emir])).map((x) => x.id);
  const opKimligi = async (emir: number, i: number) => String(rotasi((await oku()).C, String(emir))[i]!.opKimlik);

  for (const d of ['ortaya', 'basa', 'sira', 'orta-cikti'] as const) test(`T7 ${d}: kilit, bölme, uzama, durdurma, fason dönüş günü ve planın yeri kendi operasyonunda; revizyon tek başına bir şey oynatmaz`, async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await planla();
    const [once] = await ayarla(emir), cikan = await opKimligi(emir, 1);
    assert.equal(Object.keys(once!).length, 3);
    await r.degistir(urun, rev, d);
    assert.deepEqual(await emirAyarlari(emir), [once], 'emir güncellenmeden');
    await r.guncelle(emir);
    const { C } = await oku(), beklenen = Object.fromEntries(Object.entries(once!).filter(([op]) => d !== 'orta-cikti' || op !== cikan));
    assert.deepEqual(ayarlar(C, String(emir)), beklenen);
    const no = (await r.sahip().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [emir]))!.n;
    assert.deepEqual(((C.iz ?? []) as N[]).filter((x) => x.ne === 'Rota güncellendi').map((x) => String(x.ayrinti).startsWith(`${no} OP 20 `)), d === 'orta-cikti' ? [true] : []);
  });

  test('T7: rotası güncellenen emirde kilitli iş canlıya alınınca kendi iş emriyle aynı saattedir', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir, isler } = await r.emirAc(rev);
    await yayinla({ calismaSurumu: await planla() });
    const { C, surum } = await oku(), id = `${String(emir)}.${String(rotasi(C, String(emir))[1]!.k)}`, S = Math.ceil(C.plan.ops[id].S) + 30;
    await calismaKaydet({ ...C, locks: { [id]: { m: o.makineA(), S } } } as unknown as Calisma, surum);
    await r.degistir(urun, rev, 'basa');
    await r.guncelle(emir);
    await yayinla({ calismaSurumu: await planla() });
    const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === isler[1])!;
    assert.equal((Date.parse(y.baslangic) - Date.parse(`${C.D.meta.baslangic}T00:00:00+03:00`)) / 3_600_000, S);
    assert.equal(y.kilitli, true);
  });

  test('T7: rota güncellendikten sonra yeniden yazılmayan çalışma canlıya alınınca kilit kendi iş emrindedir', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir, isler } = await r.emirAc(rev);
    await yayinla({ calismaSurumu: await planla() });
    const { C, surum } = await oku(), id = `${String(emir)}.${String(rotasi(C, String(emir))[1]!.k)}`;
    const calismaSurumu = await calismaKaydet({ ...C, locks: { [id]: { m: o.makineA(), S: C.plan.ops[id].S } } } as unknown as Calisma, surum);
    await r.degistir(urun, rev, 'sira');
    await r.guncelle(emir);
    await yayinla({ calismaSurumu });
    const l = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.filter((x) => isler.includes(x.isEmriId) && x.kilitli).map((x) => x.isEmriId);
    assert.deepEqual(l, [isler[1]]);
  });

  test('T7: bölme, durdurma ve istasyon sırası da yeniden yazılmayan çalışmadan kendi iş emrine gider', async () => {
    const yaz = async (yol: string, govde: N) => (await tamam<{ id: number }>(c.yonetici, 'POST', yol, { aciklama: null, ...govde })).id;
    const merkez = await yaz('/is-merkezleri', { kod: 'RT-5557', ad: 'Deneme 5557' }), ist = await yaz('/istasyonlar', { kod: 'RT-5557', ad: 'Deneme 5557', isMerkeziId: merkez });
    const [m1, m2] = [await yaz('/makineler', { kod: 'RT-55571', ad: 'Deneme 5557-1', istasyonId: ist }), await yaz('/makineler', { kod: 'RT-55572', ad: 'Deneme 5557-2', istasyonId: ist })].map(String) as [string, string];
    await r.sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, (SELECT min(id) FROM vardiya) FROM generate_series(1, 7) g', [merkez]);
    const adimlar = () => r.ucAdim().map((x) => ({ ...x, kaynak: { tur: 'istasyon', id: ist } }) as AdimGirdisi);
    const u1 = await r.urunAc(adimlar()), e1 = await r.emirAc(u1.rev), u2 = await r.urunAc(), e2 = await r.emirAc(u2.rev);
    await yayinla({ calismaSurumu: await planla() });
    await r.baslat(e2.emir, 10);
    const { C, surum } = await oku(), id = (e: number, i: number) => `${String(e)}.${String(rotasi(C, String(e))[i]!.k)}`;
    await calismaKaydet({ ...C, elleBol: { [id(e1.emir, 1)]: [{ adet: 6, m: m1 }, { adet: 4, m: m2 }] }, w: { ...C.w, istSira: { [m1]: [id(e1.emir, 0)], [m2]: [id(e1.emir, 0)] }, durdurulan: { [id(e2.emir, 0)]: 1 } } } as unknown as Calisma, surum);
    const calismaSurumu = await planla();
    for (const [u, e] of [[u1, e1], [u2, e2]] as const) { await r.degistir(u.urun, u.rev, 'sira'); await r.guncelle(e.emir); }
    const y = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 5557', calismaSurumu });
const satirlar = (tablo: string, alanlar: string) => r.sahip().sorgu<N>(`SELECT is_emri_id AS i, ${alanlar} FROM ${tablo} WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[]) AND elle_kaynak ORDER BY 1, 2`, [y.taslak.id, e1.isler]);
    assert.deepEqual((await satirlar('plan_senaryo_yerlesimi', 'kilitli')).map((x) => x.i), [e1.isler[0]], 'istasyonda elle sıradaki iş');
    assert.deepEqual((await satirlar('plan_senaryo_yerlesim_parcasi', 'parca_no AS no, adet, motor_bolmesi AS motor')).map((x) => [x.i, x.no, x.adet, x.motor]), [[e1.isler[1], 1, 6, false], [e1.isler[1], 2, 4, false]], 'elle bölünen işin payları');
    const { no } = (await r.sahip().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e2.emir]))!;
    assert.deepEqual((y.uyarilar ?? []).filter((x) => x.includes('terminalde durdurulmayı')).map((x) => x.startsWith(`${no} `)), [true], 'süren ve durdurulan iş');
  });

  test('T7b: başlamış adım yeni rotada yer değiştirince ayarı onunla gider, rotadan çıkınca düşer ve süren iş ek adım olarak kalır', async () => {
    for (const d of ['sira', 'ilk-cikti'] as const) {
      const { urun, rev } = await r.urunAc();
      const { emir } = await r.emirAc(rev);
      await planla();
      const ilk = await opKimligi(emir, 0);
      await ayarla(emir);
      await r.baslat(emir, 10);
      await r.degistir(urun, rev, d);
      const [once] = await emirAyarlari(emir);
      await r.guncelle(emir);
      const { C } = await oku(), son = ayarlar(C, String(emir)) as Record<string, N>;
      if (d === 'sira') { assert.deepEqual(son, once); } else {
        assert.equal(son[ilk], undefined);
        assert.deepEqual(son, Object.fromEntries(Object.entries(once!).filter(([op]) => op !== ilk)));
        assert.equal((C.ekAdimlar as N[]).filter((x) => String(x.sip) === String(emir)).length, 1);
      }
      await o.temizle();
    }
  });

  test('T4d: açık kol, ek adımlı emir ve çok katmanlı emrin kökü ile düğümleri: "Rotayı güncelle" hiçbir ayarı oynatmaz', async () => {
    const a = await r.urunAc(), kollu = (await r.emirAc(a.rev)).emir;
    await r.emreYaz(kollu, 'bol', { adimSira: 2, adet: 4, birlesmeOpNo: 30 });
    const [kol] = await altEmirler(kollu);
    const ekliAna = (await r.emirAc(a.rev)).emir;
    await r.emreYaz(ekliAna, 'bol', { adimSira: 2, adet: 2, birlesmeOpNo: 30, ekAdimlar: [{ oncekiOpNo: null, opNo: 12, tur: 'rework', ad: 'Rework', operasyonTipiId: o.tip('TRN'), kaynak: { tur: 'makine', id: o.planOrtami.durum().makineA }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null }] });
    const ekli = (await altEmirler(ekliAna))[0]!;
    await planla();
    const once = await ayarla(kollu, kol!, ekli);
    assert.ok(once.every((x) => Object.keys(x!).length >= 2));
    await r.degistir(a.urun, a.rev, 'basa');
    assert.deepEqual(await r.guncelle(kollu), ['Bölünmüş parti değiştirilmedi']);
    assert.deepEqual(await r.guncelle(ekli), ['Ek adımlı parti değiştirilmedi']);
    assert.deepEqual(await emirAyarlari(kollu, kol!, ekli), once);
  });

  test('T4d: aynı yarı mamulü iki düğümde taşıyan çok katmanlı emirde düğümlerin ve kökün ayarı karışmaz, oynamaz', async () => {
    const alt = await r.urunAc(r.ucAdim(), 'yarimamul');
    const orta = await r.urunAc([r.adim('B', 4, { bilesenler: [{ malzemeId: alt.urun, miktar: 1, fireYuzde: 0 }] })], 'yarimamul');
    const ana = await r.urunAc([r.adim('B', 3, { bilesenler: [{ malzemeId: alt.urun, miktar: 1, fireYuzde: 0 }, { malzemeId: orta.urun, miktar: 1, fireYuzde: 0 }] })]);
    const { emir } = await r.emirAc(ana.rev, { cokKatmanli: true });
    await planla();
    const siparisler = ((await oku()).C.D.siparisler as N[]).map((s) => String(s.id)).filter((s) => s === String(emir) || s.startsWith(`${String(emir)}-`));
    assert.equal(siparisler.length, 4);
    const once = await ayarla(...siparisler);
    await r.degistir(alt.urun, alt.rev, 'basa');
    assert.deepEqual(await emirAyarlari(...siparisler), once);
    await r.revizyonAc(ana.urun, ana.rev, (e) => [{ ...r.adim('A', 7, { bilesenler: e[0]!.bilesenler }), opNo: null } as AdimGirdisi, ...e.map((x) => ({ ...x, bilesenler: [] }))]);
    assert.deepEqual(await emirAyarlari(...siparisler), once);
  });

  // 5693: çok katmanlı emirde "Rotayı güncelle". Alt parçaların ve kökün siparişleri çalışmada ayrı satırdır ("<emir>-<düğüm yolu>").
  const katmanli = async () => {
    const [x, y] = [await r.urunAc(r.ucAdim(), 'yarimamul'), await r.urunAc(r.ucAdim(), 'yarimamul')];
    const ana = await r.urunAc([r.adim('B', 3, { bilesenler: [{ malzemeId: x.urun, miktar: 1, fireYuzde: 0 }, { malzemeId: y.urun, miktar: 2, fireYuzde: 0 }] }), r.adim('B', 4, { bilesenler: [] })]);
    return { x, y, ana, emir: (await r.emirAc(ana.rev, { cokKatmanli: true })).emir };
  };
  const satirlari = async (emir: number) => ((await oku()).C.D.siparisler as N[]).map((s) => String(s.id)).filter((s) => s === String(emir) || s.startsWith(`${String(emir)}-`));
  const butunAyarlar = async (emir: number): Promise<Record<string, unknown>> => Object.assign({}, ...(await emirAyarlari(...await satirlari(emir))) as Record<string, unknown>[]);

  test('5693: çok katmanlı emrin alt parçasına adım eklenince elle ayarlar kendi operasyonunda kalır; emir plana alınır ve canlıya çıkar', async () => {
    const { x, emir } = await katmanli();
    await planla();
    await ayarla(...await satirlari(emir));
    const once = await butunAyarlar(emir);
    assert.equal(Object.keys(once).length, 8);
    await r.degistir(x.urun, x.rev, 'basa');
    await r.guncelle(emir);
    assert.deepEqual(await butunAyarlar(emir), once);
    const { C, surum } = await oku();
    await calismaKaydet({ ...C, locks: {}, elleBol: {}, w: { ...C.w, adimEk: {}, durdurulan: {} }, D: { ...C.D, fasonTermin: {} } } as unknown as Calisma, surum);
    await yayinla({ calismaSurumu: await planla() });
    const isler = (await r.sahip().sorgu<{ id: number; dk: number }>('SELECT id, birim_sure_dk::float8 AS dk FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [emir]));
    const yerli = new Set((await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.map((y) => y.isEmriId));
    assert.deepEqual([isler.length, isler.filter((i) => !yerli.has(i.id)).length, isler.some((i) => i.dk === 31)], [9, 0, true]);
  });

  test('5693: bileşen sırası değişip düğüm yolu yer değiştirince hiçbir ayar başka parçaya geçmez', async () => {
    const { ana, emir } = await katmanli();
    await planla();
    await ayarla(...await satirlari(emir));
    const once = await butunAyarlar(emir);
    await r.revizyonAc(ana.urun, ana.rev, (e) => [{ ...e[0]!, bilesenler: [...e[0]!.bilesenler].reverse() }, e[1]!]);
    await r.guncelle(emir);
    const sonra = await butunAyarlar(emir);
    for (const [op, a] of Object.entries(sonra)) assert.deepEqual(a, once[op], `${op} (kaybolabilir, başkasının ayarını almaz)`);
    assert.ok(!Object.keys(sonra).some((op) => op.startsWith('?')));
  });

  test('T4e: kol birleşip ana emir güncellenince ananın ayarı kendi operasyonunda, kapanan kolunki kimseye geçmez', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.emreYaz(emir, 'bol', { adimSira: 1, adet: 4, birlesmeOpNo: 30 });
    const [kol] = await altEmirler(emir) as [number];
    await planla();
    const [once] = await ayarla(emir, kol);
    const kolSurumu = (await r.sahip().tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [kol]))!.s;
    await r.emreYaz(emir, 'birlestir', { kaynakEmirId: kol, kaynakSurum: kolSurumu });
    await r.degistir(urun, rev, 'basa');
    const degisen = await r.guncelle(emir), [son, kolSon] = await emirAyarlari(emir, kol);
    assert.ok(degisen.some((x) => x.includes('eklendi')), degisen.join(' | '));
    assert.deepEqual(son, once);
    assert.equal(Object.values(kolSon as Record<string, N>).some((x) => x.kilit?.S < 110), false);
  });

  test('T4f: partilere dağıtılmış emrin yalnız güncellenen partisinin ayarı taşınır', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await r.emreYaz(emir, 'partilere-dagit', { partiler: [{ adet: 6 }, { adet: 4 }] });
    const [p1, p2] = await altEmirler(emir) as [number, number];
    await planla();
    const once = await ayarla(p1, p2), { C: C0 } = await oku();
    await r.degistir(urun, rev, 'basa');
    const degisen = await r.guncelle(p1), { C } = await oku();
    assert.deepEqual([ayarlar(C, String(p1)), ayarlar(C, String(p2))], once, degisen.join(' | '));
    const kilitleri = (x: N, e: number) => Object.keys(x.locks).filter((id) => id.startsWith(`${String(e)}.`));
    assert.deepEqual(kilitleri(C, p2), kilitleri(C0, p2));
  });

  for (const tipli of [false, true]) test(`T5, T5b (tipli girdi ${tipli ? 'açık' : 'kapalı'}): yazılıp yeniden okununca, rota bir daha değişince ve çalışma eski sürümüne dönünce ayarlar kendi operasyonunda`, async (t) => {
    if (tipli) {
      await r.sahip().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('plan.tipli-girdi', 'true', $1)", [o.planOrtami.durum().yoneticiId]);
      t.after(() => r.sahip().sorgu("DELETE FROM ayar WHERE anahtar = 'plan.tipli-girdi'"));
    }
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await planla();
    const [once] = await ayarla(emir);
    const ikinci = await r.degistir(urun, rev, 'basa');
    await r.guncelle(emir);
    const x = await oku();
    const surum = await calismaKaydet({ ...x.C, locks: {} } as unknown as Calisma, x.surum);
    await tamam(c.planlama, 'POST', '/plan/planlama-calismasi/geri-al', { calismaSurumu: surum });
    assert.deepEqual(await emirAyarlari(emir), [once]);
    const y = await oku(); await calismaKaydet(y.C as Calisma, y.surum);
    await r.revizyonAc(urun, ikinci, (e) => [e[2]!, e[0]!, e[1]!, e[3]!].map((x, n) => ({ ...x, bilesenler: n === 0 ? e[0]!.bilesenler : [] })));
    await r.guncelle(emir);
    assert.deepEqual(await emirAyarlari(emir), [once]);
    assert.notDeepEqual(Object.keys((await oku()).C.locks), Object.keys(y.C.locks));
  });

  test('T9: tezgâhları okuyamayan kişi rota güncellendikten sonra okur ve yazar: ayar oynamaz, yetkili sonraki okumada doğrusunu görür', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await planla();
    const [once] = await ayarla(emir);
    await r.degistir(urun, rev, 'basa');
    // Çalışma eski rota kaydıyla (ürün~revizyon) yazılıdır; güncelleme emri ürünün kendisine döndürür.
    const e = await oku(); await calismaKaydet(e.C as Calisma, e.surum);
    await r.guncelle(emir);
    const rol = (await r.sahip().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kisitli_5557', 'kisitli_5557') RETURNING id"))!.id;
    await r.sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest(ARRAY['plan.yaz','plan.planlama-oku'])", [rol]);
    await o.kisiEkle('kisitli5557', rol);
    const kisitli = await o.girisCerezi('kisitli5557');
    const k = await oku(kisitli);
    assert.deepEqual(ayarlar(k.C, String(emir)), once);
    await calismaKaydet({ ...k.C, param: { ...k.C.param, chgTL: 51 } } as unknown as Calisma, k.surum, kisitli);
    assert.deepEqual(await emirAyarlari(emir), [once]);
  });

  test('T10, T10b: güncellemeden sonra arada yazma yokken taslaktan yazılan yer ve kilit kendi operasyonunda; para görmeyen yazınca tutarlar kalır', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    const calismaSurumu = await planla();
    const t = await tamam<CalismaTaslagiCevabi>(c.planlama, 'POST', '/plan/planlama-calismasi/taslak-yaz', { ad: 'Deneme 5557', calismaSurumu });
    const { C, surum } = await oku(), idler = rotasi(C, String(emir)).map((x) => `${String(emir)}.${String(x.k)}`);
    const beklenenYer = Object.fromEntries(Object.entries(ayarlar(C, String(emir)) as Record<string, N>).map(([op, x]) => [op, Number(x.yer.toFixed(2))]));
    // Kayıttaki plan ve kilit taslaktakinden ayrı: yazma hepsini taslağın yerine döndürmeli.
    const ops = { ...C.plan.ops }; for (const id of idler) ops[id] = { ...ops[id], S: ops[id].S + 5, C: ops[id].C + 5 };
    const kayitli = await calismaKaydet({ ...C, plan: { ...C.plan, ops }, locks: { [idler[1]!]: { m: o.makineA(), S: 1 } } } as unknown as Calisma, surum);
    const para = async () => (await r.sahip().tek<{ m: string }>(`SELECT jsonb_build_array(jsonb_path_query_array(deger, '$.D.siparisler[*].gelir'), jsonb_path_query_array(deger, '$.D.tezgahlar[*].ucret'))::text AS m FROM plan_planlama_kaydi WHERE anahtar = $1`, [PLANLAMA_ANAHTARI]))!.m;
    await r.sahip().sorgu(`UPDATE plan_planlama_kaydi SET deger = jsonb_set(deger, '{D,siparisler}', (SELECT jsonb_agg(s || '{"gelir": 777}') FROM jsonb_array_elements(deger #> '{D,siparisler}') s)) WHERE anahtar = $1`, [PLANLAMA_ANAHTARI]);
    const oncekiPara = await para();
    assert.match(oncekiPara, /777/);
    await r.degistir(urun, rev, 'basa');
    await r.guncelle(emir);
    await tamam(c.planlama, 'POST', '/plan/planlama-calismasi/taslaktan-yaz', { taslakId: t.taslak.id, taslakSurumu: t.taslak.surum, calismaSurumu: kayitli });
    const { C: S } = await oku(), son = ayarlar(S, String(emir)) as Record<string, N>;
    assert.deepEqual(Object.fromEntries(Object.entries(beklenenYer).map(([op]) => [op, Number(son[op]?.yer.toFixed(2))])), beklenenYer);
    assert.deepEqual(Object.values(son).filter((x) => x.kilit !== undefined), []);
    assert.equal(await para(), oncekiPara);
  });

  test('T7: kişinin taslağındaki taşıma, revizyon tek başına değişince yerinde kalır (koruma; güncellenen emirde ikinci dilim)', async () => {
    const { urun, rev } = await r.urunAc();
    const { emir } = await r.emirAc(rev);
    await yayinla({ calismaSurumu: await planla() });
    const { C } = await oku(), id = `${String(emir)}.${String(rotasi(C, String(emir))[1]!.k)}`, S = Math.ceil(C.plan.ops[id].S) + 30;
    await tasi(id, o.makineA(), S);
    await r.degistir(urun, rev, 'basa');
    const t = (await taslagim()).calisma as unknown as N;
    assert.equal(t.locks[id].S, S);
  });

  describe('T11: kilit kaldırma yetkisi olmayan planlamacı', () => {
    const yetkisiz = async <T,>(fn: () => Promise<T>): Promise<T> => {
      const roller = await r.sahip().sorgu<{ rol_id: number }>("DELETE FROM rol_islemi WHERE islem = 'plan.kilitle' RETURNING rol_id");
      try { return await fn(); } finally { for (const x of roller) await r.sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.kilitle')", [x.rol_id]); }
    };
    const kilitliEmir = async (i = 1) => {
      const { urun, rev } = await r.urunAc(), { emir } = await r.emirAc(rev);
      await planla();
      const { C, surum } = await oku(), id = `${String(emir)}.${String(rotasi(C, String(emir))[i]!.k)}`;
      await calismaKaydet({ ...C, locks: { ...C.locks, [id]: { m: o.makineA(), S: 150 } } } as unknown as Calisma, surum);
      return { urun, rev, emir, id, op: await opKimligi(emir, i) };
    };
    const yaz = (deger: N, beklenenSurum: number) => istek(c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum });
    const kilitsiz = (C: N, emir: number): N => Object.fromEntries(Object.entries(C.locks as N).filter(([id]) => !id.startsWith(`${String(emir)}.`)));
    const kilidi = async (emir: number, op: string) => ((await emirAyarlari(emir))[0]![op] as N | undefined)?.kilit;

    test('a, c: kilitli iş başka sıraya geçtikten sonra ilgisiz ayar yazılır; taşınmış kilidi kaldırıp eski sıraya yenisini koymak 403', () => yetkisiz(async () => {
      const k = await kilitliEmir();
      await r.degistir(k.urun, k.rev, 'basa');
      await r.guncelle(k.emir);
      const x = await oku();
      assert.equal(x.C.locks[k.id], undefined);
      const ret = await yaz({ ...x.C, locks: { ...kilitsiz(x.C, k.emir), [k.id]: { m: o.makineA(), S: 150 } } }, x.surum);
      assert.equal(ret.statusCode, 403, ret.body);
      const ilgisiz = await yaz({ ...x.C, param: { ...x.C.param, chgTL: 52 } }, x.surum);
      assert.equal(ilgisiz.statusCode, 200, ilgisiz.body);
      assert.deepEqual(await kilidi(k.emir, k.op), { m: o.makineA(), S: 150 });
    }));

    test('b: kilitli operasyon rotadan çıkınca ilgisiz yazma geçer, izi kalır', () => yetkisiz(async () => {
      const k = await kilitliEmir();
      await r.degistir(k.urun, k.rev, 'orta-cikti');
      await r.guncelle(k.emir);
      const x = await oku(), y = await yaz({ ...x.C, param: { ...x.C.param, chgTL: 53 } }, x.surum);
      assert.equal(y.statusCode, 200, y.body);
      const { C } = await oku(), no = (await r.sahip().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [k.emir]))!.n;
      assert.deepEqual(kilitsiz(C, k.emir), C.locks);
      assert.equal(((C.iz ?? []) as N[]).filter((z) => z.ne === 'Rota güncellendi' && String(z.ayrinti).includes(no)).length, 1);
    }));

    test('d: eski sürüme dönüşte yalnız yer değiştiren kilit geçer; kalkan kilit, sonradan eklenen operasyonunki dahil, 403', () => yetkisiz(async () => {
      const k = await kilitliEmir();
      await r.degistir(k.urun, k.rev, 'basa');
      await r.guncelle(k.emir);
      const x = await oku(), s1 = await calismaKaydet({ ...x.C, param: { ...x.C.param, chgTL: 54 } } as unknown as Calisma, x.surum);
      const don = (calismaSurumu: number) => istek(c.planlama, 'POST', '/plan/planlama-calismasi/geri-al', { calismaSurumu });
      const gecer = await don(s1);
      assert.equal(gecer.statusCode, 200, gecer.body);
      assert.deepEqual(await kilidi(k.emir, k.op), { m: o.makineA(), S: 150 });
      const y = await oku(), yeniOp = `${String(k.emir)}.${String(rotasi(y.C, String(k.emir))[0]!.k)}`;
      const s2 = await calismaKaydet({ ...y.C, locks: { ...y.C.locks, [yeniOp]: { m: o.makineB(), S: 160 } } } as unknown as Calisma, y.surum);
      const ret = await don(s2);
      assert.equal(ret.statusCode, 403, ret.body);
    }));

    test('e: rotayı değiştirip gönderen istek, kilitler yerinde dursa da eksilse de 403; kilit operasyonunda kalır', () => yetkisiz(async () => {
      const k = await kilitliEmir(), baska = await r.urunAc(), ikinci = await r.emirAc(baska.rev), x = await oku();
      const urunu = (emir: number) => (x.C.D.siparisler as N[]).find((s) => String(s.id) === String(emir))!.urun as string, u1 = urunu(k.emir), u2 = urunu(ikinci.emir);
      const rotali = (kur: (l: N[]) => N[]): N => ({ ...x.C.D, urunler: (x.C.D.urunler as N[]).map((u) => (u.id === u1 ? { ...u, rota: kur(u.rota as N[]) } : u)) });
      const kendi = (z: N) => String(z.opKimlik) === k.op;
      const sahte: Record<string, N> = {
        'uydurma kimlik': rotali((l) => l.map((z) => (kendi(z) ? { ...z, opKimlik: Number(z.opKimlik) + 90000 } : z))),
        'silinmiş adım': rotali((l) => l.filter((z) => !kendi(z))),
        'komşuyla takas': rotali((l) => l.map((z, n) => (n > 1 ? z : { ...z, opKimlik: l[1 - n]!.opKimlik }))),
        'başka emrin ürünü': { ...x.C.D, siparisler: (x.C.D.siparisler as N[]).map((s) => (String(s.id) === String(k.emir) ? { ...s, urun: u2 } : s)) },
      };
      for (const [ad, D] of Object.entries(sahte)) for (const locks of [x.C.locks as N, kilitsiz(x.C, k.emir)]) {
        const y = await yaz({ ...x.C, D, locks }, x.surum);
        assert.equal(y.statusCode, 403, `${ad}: ${y.body}`);
        assert.ok(await kilidi(k.emir, k.op), ad);
      }
      assert.equal((await yaz(x.C, x.surum)).statusCode, 200);
      assert.ok(await kilidi(k.emir, k.op));
    }));
  });
});
