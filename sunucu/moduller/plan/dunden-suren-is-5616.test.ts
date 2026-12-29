import assert from 'node:assert/strict';
import { before, beforeEach, describe, mock, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { calisanAdimlar } from './servis.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { GUN_MS, kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// 5616: dün ya da daha önce başlayan ve bugün sayılmamış işin bitişi Kokpit'te ve canlı planda aynıdır: son sayımdan bugüne kadarki
// çalışma saatleri iki tarafta da kalandan düşer. Eskiden canlı plan bugünden, Kokpit başlangıç gününden sayıyordu; arkadaki işin yeri
// kayıyor, canlıya alma "üst üste biniyor" diye reddediliyordu. Veriler uydurmadır.
const DK = 60_000;

describe('plan (gerçek PostgreSQL): dünden süren, bugün sayılmamış iş (5616)', () => {
  const { c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl, vt, tip, istasyon, makineler, vardiyaNo, gun, ist, operatorler, kisitlariAc, kokpit } = kokpitCanliOrtami();
  // saat-serbest: saat 10.00'a sabittir, yalnız gün gerçektir; motor planın ilk gününü kendi gerçek saatinden alır
  beforeEach(() => { mock.timers.setTime(Date.parse(`${tesisGunu(Date.now())}T10:00:00+03:00`)); });

  // Haftanın her günü iki vardiya: beklenen saatler koşunun gününe bağlı kalmaz. Gündüz 08-18 (12-13 mola), gece 20-06 (01.00-01.30 mola).
  before(async () => {
    for (const v of [vardiyaNo.gunduz, vardiyaNo.gece]) await ortamAl().sahip.sorgu(`INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id)
      SELECT m.is_merkezi_id, g, $1 FROM (SELECT DISTINCT is_merkezi_id FROM vardiya_matrisi) m, generate_series(1, 7) g ON CONFLICT DO NOTHING`, [v]);
  });
  // Bugüne göre gün ve tesis saati.
  const an = (gunFarki: number, saat: string) => Date.parse(`${gun(gunFarki)}T${saat}:00+03:00`);

  const baslangicGunu = async (once: number) => {
    const { calisma, surum } = await calismaOku();
    (calisma['D'] as { meta: { baslangic: string } }).meta.baslangic = gun(-once);
    await calismaKaydet(calisma, surum);
  };
  const say = async (id: number, adet: number, an: number) => {
    const s = ortamAl().sahip;
    const kisi = (await s.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'"))!.id;
    await s.sorgu(`INSERT INTO uretim_sayimi (is_emri_id, emir_id, kisi_id, istasyon_id, tur, adet, zaman)
      SELECT id, uretim_emri_id, $2, istasyon_id, 'saglam', $3, $4 FROM uretim_emirleri_is_emri WHERE id = $1`, [id, kisi, adet, new Date(an)]);
  };
  const canliya = async (surum: number) => istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
  // Aynı tezgâhta süren iş ve arkasında bekleyen iş; süren iş canlıya alındıktan sonra, verilen anda başlamıştır.
  const kur = async (adet: number, basladi: number, ek: { ayar?: number; elde?: boolean; ardil?: boolean } = {}) => {
    const kaynak = ist(ek.elde ? 'EL' : 'D');
    const adim = yeniAdim({ kaynak, ayarSuresiDk: ek.ayar ?? 0, birimSureDk: 60 });
    const sonraki = { kaynak: ek.ardil ? ist('E') : kaynak, ayarSuresiDk: 0, birimSureDk: 6 };
    const idler = ek.ardil
      ? await isEmirleriAc([adim, yeniAdim({ ad: 'ORN işlem 2', ...sonraki, bilesenler: [] })], adet, gun(20))
      : [...await isEmirleriAc([adim], adet, gun(20)), ...await isEmirleriAc([yeniAdim(sonraki)], 20, gun(20))];
    const [suren, bekleyen] = idler as [number, number];
    const ilk = await canliya(await planla());
    assert.equal(ilk.statusCode, 200, ilk.body.slice(0, 300));
    await ortamAl().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [suren, new Date(basladi), ek.elde ? null : makineler['ES-D1']]);
    return { suren, bekleyen };
  };
  const canliYer = async (id: number) => {
    const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.isEmriId === id)!;
    return { baslangic: Date.parse(y.baslangic), bitis: Date.parse(y.bitis) };
  };
  const yakin = (a: number, b: number, ne: string) => { assert.ok(Math.abs(a - b) <= 1 * DK, `${ne}: ${new Date(a).toISOString()} / ${new Date(b).toISOString()}`); };
  // Kokpit ile canlı süren işe beklenen bitişi verir, arkadaki iş iki yerde aynı saatte başlar ve süren işe binmez.
  const esit = async (x: { suren: number; bekleyen: number }, bitis: number, ne: string) => {
    const surum = await planla();
    const k = (await kokpit()).sort((a, b) => a.baslangic - b.baslangic);
    const r = await canliya(surum);
    assert.equal(r.statusCode, 200, `${ne}: ${r.body.slice(0, 300)}`);
    const [s, b] = [await canliYer(x.suren), await canliYer(x.bekleyen)];
    yakin(s.bitis, bitis, `${ne}, canlıda bitiş`);
    yakin(k[0]!.bitis, bitis, `${ne}, Kokpit'te bitiş`);
    yakin(k[1]!.baslangic, b.baslangic, `${ne}, arkadaki işin başlangıcı`);
    yakin(k[1]!.bitis, b.bitis, `${ne}, arkadaki işin bitişi`);
    assert.ok(b.baslangic >= Math.max(s.bitis, Date.now()) - DK, `${ne}: arkadaki iş süren işe binmez, geçmişe yazılmaz`);
  };
  const hazirla = async (once = 1) => { await temizle(); await kisitlariAc(['personel']); await baslangicGunu(once); };

  test('K1, K2: dün başlayan 20 saatlik iş, Kokpit hangi günden başlarsa başlasın bugün 11.30\'da biter ve canlıya alınır', async () => {
    for (const once of [0, 1, 6]) {
      await hazirla(once);
      await esit(await kur(20, an(-1, '10:00')), an(0, '11:30'), `ilk gün ${String(once)} gün önce`);
    }
  });

  test('K3: kalan son sayımdan sayılır; gece vardiyası gece yarısında ne iki kez sayılır ne atlanır', async () => {
    for (const [ne, adet, sayim, bitis] of [
      ['dün 16.00', 5, an(-1, '16:00'), an(0, '11:30')], ['bugün 09.00', 12, an(0, '09:00'), an(0, '18:00')],
      ['gece 23.30', 8, an(-1, '23:30'), an(0, '15:00')], ['gece 00.30', 8, an(0, '00:30'), an(0, '16:00')],
    ] as const) for (const once of [0, 1]) {
      await hazirla(once);
      const x = await kur(20, an(-1, '10:00'));
      await say(x.suren, adet, sayim);
      await esit(x, bitis, `sayım ${ne}, ilk gün ${String(once)} gün önce`);
    }
  });

  test('K4: kalanı çoktan bitmiş görünen iş dün biter, arkadaki iş şimdiden sonra başlar', async () => {
    for (const once of [0, 1]) { await hazirla(once); await esit(await kur(4, an(-1, '10:00')), an(-1, '15:00'), `ilk gün ${String(once)} gün önce`); }
  });

  test('K5: sayım gelmeden geçen üç günde canlıdaki bitiş aynı kalır', async () => {
    await hazirla(2);
    const bugun = Date.now(), bitis = an(1, '15:30');
    mock.timers.setTime(bugun - 2 * GUN_MS);
    const x = await kur(60, bugun - 2 * GUN_MS);
    for (const g of [2, 1, 0]) { mock.timers.setTime(bugun - g * GUN_MS); yakin((await canliYer(x.suren)).bitis, bitis, `${String(g)} gün önce okununca`); }
    await esit(x, bitis, 'bugün');
  });

  test('K6: dün kurulan plan bugün canlıya alınır; bekleyen işin saati geçtiyse yalnız plan eskidi denir, yenilenince alınır', async () => {
    const bugun = Date.now();
    for (const [adet, eskidi] of [[20, false], [12, true]] as const) {
      await hazirla();
      mock.timers.setTime(bugun - GUN_MS);
      const x = await kur(adet, bugun - GUN_MS), surum = await planla();
      mock.timers.setTime(bugun);
      const r = await canliya(surum);
      if (eskidi) { assert.equal(r.statusCode, 409); assert.match(r.body, /eski/); }
      else assert.equal(r.statusCode, 200, r.body.slice(0, 300));
      assert.ok(!r.body.includes('üst üste biniyor'));
      await esit(x, eskidi ? an(0, '01:00') : an(0, '11:30'), 'yenilenince');
    }
  });

  test('K6c: saati geçmiş ama kilitli bekleyen iş varken dünkü plan bugün canlıya alınır, kilit yerinde kalır', async () => {
    await hazirla();
    const bugun = Date.now();
    mock.timers.setTime(bugun - GUN_MS);
    const x = await kur(12, bugun - GUN_MS);
    await planla();
    const { calisma, surum } = await calismaOku();
    const [id, r] = Object.entries(calisma.plan!.ops).sort(([, a], [, b]) => a.S - b.S)[1]!;
    await calismaKaydet({ ...calisma, locks: { [id]: { m: r.m, S: r.S } } }, surum);
    const kilitli = await planla();
    mock.timers.setTime(bugun);
    const r1 = await canliya(kilitli);
    assert.equal(r1.statusCode, 200, r1.body.slice(0, 300));
    yakin((await canliYer(x.suren)).bitis, an(0, '01:00'), 'süren işin bitişi');
    yakin((await canliYer(x.bekleyen)).baslangic, an(0, '01:30'), 'kilitli işin yeri');
  });

  test('K7: dünkü planlı duruş ve canlıya kabul edilmiş ek vardiya geçmişin takvimindedir', async () => {
    const s = ortamAl().sahip;
    await hazirla();
    const x = await kur(20, an(-1, '10:00'));
    const { id: durus } = (await s.tek<{ id: number }>(`INSERT INTO vardiya_planli_durus (baslik, kapsam, istasyon_id, baslangic, bitis, yazan_id)
      SELECT 'ORN duruş', 'istasyon', $1, $2, $3, min(id) FROM kisi RETURNING id`, [istasyon['D'], new Date(an(-1, '13:00')), new Date(an(-1, '18:00'))]))!;
    await esit(x, an(0, '17:30'), 'duruşlu');
    await s.sorgu('DELETE FROM vardiya_planli_durus WHERE id = $1', [durus]);
    const { id: ara } = (await s.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN ara', '18:00', '20:00') RETURNING id"))!;
    await hazirla();
    const { calisma, surum } = await calismaOku();
    await calismaKaydet({ ...calisma, ekMesai: [0, 1].map((g) => ({ m: String(makineler['ES-D1']), gun: g, vardiya: String(ara) })) }, surum);
    // Dün ve bugün 18-20 arası da çalışılır: dünküler geçmişten, bugünküler plan takviminden, her biri bir kez düşer.
    await esit(await kur(29, an(-1, '10:00')), an(0, '19:30'), 'ek vardiyalı');
    const son = await calismaOku();
    await calismaKaydet({ ...son.calisma, ekMesai: [] }, son.surum);
  });

  test('K8: ayarı süren işte ve verimi yüzde 80 olan istasyonda da bitiş aynıdır', async () => {
    const s = ortamAl().sahip;
    await hazirla();
    await esit(await kur(10, an(-1, '10:00'), { ayar: 120 }), an(0, '01:00'), 'ayarı süren');
    const once = await s.sorgu<{ verim_yuzde: string }>('SELECT verim_yuzde FROM istasyonlar_plan_ayari WHERE istasyon_id = $1', [istasyon['D']]);
    await s.sorgu('INSERT INTO istasyonlar_plan_ayari (istasyon_id, verim_yuzde, operator_ihtiyaci, degistiren_kisi_id) SELECT $1, 80, 1, min(id) FROM kisi ON CONFLICT (istasyon_id) DO UPDATE SET verim_yuzde = 80', [istasyon['D']]);
    try {
      await hazirla();
      await esit(await kur(16, an(-1, '10:00')), an(0, '11:30'), 'verim yüzde 80');
    } finally {
      if (once.length === 0) await s.sorgu('DELETE FROM istasyonlar_plan_ayari WHERE istasyon_id = $1', [istasyon['D']]);
      else await s.sorgu('UPDATE istasyonlar_plan_ayari SET verim_yuzde = $2 WHERE istasyon_id = $1', [istasyon['D'], once[0]!.verim_yuzde]);
    }
  });

  test('K9: insanlı istasyonda kişinin kendi vardiyası düşer; aynı emrin sonraki adımı iki yerde aynı saatte başlar', async () => {
    await temizle();
    await operatorler([{ vardiya: vardiyaNo.gunduz, istasyonlar: ['EL'] }]);
    await kisitlariAc(['personel']); await baslangicGunu(1);
    await esit(await kur(12, an(-1, '10:00'), { elde: true }), an(0, '14:00'), 'kişide');
    await hazirla();
    await esit(await kur(20, an(-1, '10:00'), { ardil: true }), an(0, '11:30'), 'sonraki adım başka tezgâhta');
  });

  test('K11: 31 günden eski sayımda iki taraf aynı günden sayar', async () => {
    // 31 günde 573,5 saat düşer (günde 18,5); 600 saatlik işten kalan 26,5 saat bugün 00.00'dan yarın 10.30'a kadar sürer.
    await hazirla();
    const eski = await kur(600, an(-40, '10:00'));
    await esit(eski, an(1, '10:30'), '40 gün önce başlayan');
    // Dün başlayan işle yalnız kendi sayımından sonraki aralıklar gider, eski iş yüzünden listesi uzamaz.
    const [yeni] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 60 })], 20, gun(20)) as [number];
    await ortamAl().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [yeni, new Date(an(-1, '10:00')), makineler['ES-E1']]);
    const giden = (await vt().tx((db) => calisanAdimlar(db))).map((x) => x.gecmisCalisma!.araliklar.map((y) => Date.parse(y.baslangic)));
    assert.deepEqual(giden.find((l) => l.length < 10), [an(-1, '08:00'), an(-1, '13:00'), an(-1, '20:00')]);
    assert.ok(giden.some((l) => l.length > 90));
  });

  test('rotada olmayan süren ek adımın bitişi de iki yerde aynıdır', async () => {
    const s = ortamAl().sahip;
    for (const [birimSureDk, bitis] of [[60, an(0, '11:30')], [12, an(-1, '15:00')]] as const) {
      await hazirla();
      const [op10] = await isEmirleriAc([yeniAdim({ kaynak: ist('E'), ayarSuresiDk: 0, birimSureDk: 6 })], 20, gun(20)) as [number];
      const [bekleyen] = await isEmirleriAc([yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: 6 })], 20, gun(20)) as [number];
      const { emir } = (await s.tek<{ emir: number }>('SELECT uretim_emri_id AS emir FROM uretim_emirleri_is_emri WHERE id = $1', [op10]))!;
      const { surum: emirSurumu } = (await s.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [emir]))!;
      await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(emir)}/ek-adim`, {
        surum: emirSurumu, oncekiOpNo: 10, opNo: 12, tur: 'rework', ad: 'ORN çapak', operasyonTipiId: tip('TRN'), kaynak: { tur: 'makine', id: makineler['ES-D1'] },
        ayarSuresiDk: '0', birimSureDk: String(birimSureDk), terminGun: null });
      const { suren } = (await s.tek<{ suren: number }>('SELECT id AS suren FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 12', [emir]))!;
      assert.equal((await canliya(await planla())).statusCode, 200);
      await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 20 WHERE id = $1", [op10, new Date(an(-1, '08:00')), new Date(an(-1, '10:00'))]);
      await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2, makine_id = $3 WHERE id = $1", [suren, new Date(an(-1, '10:00')), makineler['ES-D1']]);
      const surum = await planla();
      const { calisma } = await calismaOku();
      const [ek] = calisma['ekAdimlar'] as [{ to: number }];
      yakin(an(-1, '00:00') + ek.to * 3_600_000, bitis, "Kokpit'te bitiş");
      const arkadaki = (await kokpit()).find((x) => x.tezgah === String(makineler['ES-D1']))!;
      const r = await canliya(surum);
      assert.equal(r.statusCode, 200, r.body.slice(0, 300));
      yakin((await canliYer(suren)).bitis, bitis, 'canlıda bitiş');
      yakin((await canliYer(bekleyen)).baslangic, arkadaki.baslangic, 'arkadaki işin başlangıcı');
    }
  });
});
