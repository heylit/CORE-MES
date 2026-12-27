import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { type Adim, GUN_MS, kokpitCanliOrtami } from './kokpit-canli-ortak.test.ts';

// kokpit-canli-esitligi.test.ts'in fason sonrası bölümü; ayrı dosyada durur ki testler yan yana koşsun. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): Kokpit ile canlı aynı planı gösterir', () => {
  const {
    c, tamam, istek, yeniAdim, isEmirleriAc, temizle, planla, calismaOku, calismaKaydet, CANLIYA, govde, ortamAl, vt,
    istasyon, makineler, fasoncu, vardiyaNo, gun, ist, operatorler, kisitlariAc, kokpit, canliAyni, firmaAyari, VARSAYILAN,
  } = kokpitCanliOrtami();

  // Kokpit fasonu firmanın çıkış gününde ve saatinde yollar, süresi kadar sonra döndürür; canlı plan da aynı dönüşü bekler.
  describe('5186: fason sonrası adım', () => {
    const fason = (terminGun: number, firma = 'Kaplama') => yeniAdim({ ad: `ORN ${firma}`, kaynak: { tur: 'fason', id: fasoncu[firma]! }, ayarSuresiDk: null, birimSureDk: null, terminGun, bilesenler: [] });
    const once = (birim = 6) => yeniAdim({ kaynak: ist('D'), ayarSuresiDk: 0, birimSureDk: birim });
    const sonra = (k: Adim['kaynak'] = ist('E')) => yeniAdim({ ad: 'ORN son işlem', kaynak: k, ayarSuresiDk: 0, birimSureDk: 6, bilesenler: [] });
    const kur = async () => { await temizle(); await kisitlariAc(['personel']); };
    type Fason = { S: number; C: number; fas?: unknown; m: string };
    const fasonlar = async (): Promise<Fason[]> => Object.values((await calismaOku()).calisma.plan!.ops as unknown as Record<string, Fason>).filter((r) => r.fas).sort((a, b) => a.S - b.S);

    test('varsayılan çıkış (16:00): ardıl iki ekranda da firmadan dönüşü bekler; art arda iki fason ve kişi adımı da', async () => {
      await kur();
      await operatorler([{ vardiya: vardiyaNo.gunduz, istasyonlar: ['EL'] }]);
      await isEmirleriAc([once(), fason(2), sonra()], 10, gun(20));
      await isEmirleriAc([once(3), fason(1), fason(1, 'Isıl işlem'), sonra()], 30, gun(20));
      await isEmirleriAc([once(4), fason(1), sonra(ist('EL'))], 20, gun(20));
      // Kişi kuyruğunda öndeki iş: arkasındaki, onun bitişine değil fason dönüşüne konur.
      await isEmirleriAc([yeniAdim({ kaynak: ist('EL'), ayarSuresiDk: 0, birimSureDk: 5 })], 10, gun(3), { oncelik: 1 });
      const canli = await canliAyni(await planla(), 'varsayılan çıkış');
      assert.deepEqual([...new Set((await fasonlar()).map((f) => f.S % 24))], [16]);
      assert.ok([...canli.values()].some((y) => y.kaynak.tur === 'kisi'));
    });

    test('Kokpit\'te değiştirilen çıkış günü, saati ve aynı anda iş sınırı canlıda da geçerlidir; sınır firmanındır, iki emir sırayla gider', async () => {
      await kur();
      await isEmirleriAc([once(), fason(2), sonra()], 10, gun(20));
      await isEmirleriAc([once(), fason(2), sonra()], 20, gun(25));
      try {
        await firmaAyari('Kaplama', { cikisGunleri: ['sal', 'per'], cikisSaat: 11, kapasite: 1 });
        await canliAyni(await planla(), 'değişen çıkış');
        const [a, b] = await fasonlar() as [Fason, Fason];
        assert.deepEqual([a.S % 24, b.S % 24], [11, 11]);
        assert.ok(b.S >= a.C, 'ikinci parti birincinin dönüşünü bekler');
      } finally { await firmaAyari('Kaplama', VARSAYILAN); }
    });

    for (const gunOnce of [0, 1, 6]) {
      test(`${String(gunOnce)} gün önce gönderilen 4 günlük fason yeni çıkış beklemez, dönüşü gidişinden sayılır`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([once(), fason(4), sonra()], 10, gun(20)) as [number, number];
        const s = ortamAl().sahip, gidis = Date.now() - gunOnce * 86_400_000;
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2::timestamptz - interval '2 days', bitis = $2::timestamptz - interval '1 day', saglam_adet = 10 WHERE id = $1", [a, new Date(gidis)]);
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, new Date(gidis)]);
        await canliAyni(await planla(), `${String(gunOnce)} gün önce`);
        const [f] = await fasonlar() as [Fason], D = (await calismaOku()).calisma['D'] as { meta: { baslangic: string } };
        const donus = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + f.C * 3_600_000;
        // Süresi geçmiş fason planın şimdisinde döner; planın şimdisi çeyrek saate yuvarlıdır.
        const beklenen = gidis + 4 * 86_400_000;
        // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
        assert.ok(beklenen < Date.now() ? Math.abs(donus - Date.now()) <= 16 * 60_000 : Math.abs(donus - beklenen) < 60_000, new Date(donus).toISOString());
      });
    }

    // İlk adımı bitmiş üç emir; terminler kaç gün sonra (4 olan acil). gidisler: fasona kaç gün önce gitti, null gitmedi.
    const bitmisUc = async (terminler: number[], gidisler: (number | null)[]) => {
      await kur();
      const s = ortamAl().sahip;
      for (const [i, termin] of terminler.entries()) {
        const [a, b] = await isEmirleriAc([once(), fason(3), sonra()], 10, gun(termin)) as [number, number];
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now() - interval '9 days', bitis = now() - interval '8 days', saglam_adet = 10 WHERE id = $1", [a]);
        const g = gidisler[i] ?? null;
        // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
        if (g !== null) await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, new Date(Date.now() - g * GUN_MS)]);
      }
    };
    for (const [ad, kapasite, terminler, gidisler] of [
      ['hiçbiri gitmemiş, sınır 1', 1, [4, 30, 25], [null, null, null]], ['hiçbiri gitmemiş, sınır 2', 2, [25, 4, 30], [null, null, null]],
      ['biri firmada, sınır 1', 1, [4, 30, 25], [null, 1, null]], ['ikisi firmada, sınır 1', 1, [30, 25, 4], [1, 0, null]],
    ] as [string, number, number[], (number | null)[]][]) {
      test(`ilk adımı bitmiş üç emir (${ad}): firmada sınırdan çok iş durmaz, acil iş önce gider, canlı aynı sıradadır`, async () => {
        await bitmisUc(terminler, gidisler);
        try {
          await firmaAyari('Kaplama', { ...VARSAYILAN, kapasite });
          await canliAyni(await planla(), ad);
          const l = (await fasonlar() as (Fason & { job: string })[]).sort((x, y) => Number(x.job) - Number(y.job));
          assert.equal(l.length, 3);
          // Gidip gitmediği emirden bilinir, saatten değil: test çıkış saatinde koşarsa gitmiş fason da 16 görünür.
          const yeni = l.filter((_, i) => gidisler[i] === null);
          for (const f of yeni) assert.equal(f.S % 24, 16);
          for (const f of yeni) assert.ok(l.filter((x) => x !== f && x.S <= f.S && x.C > f.S).length < kapasite, JSON.stringify(l));
          assert.equal(l[terminler.indexOf(4)]!.S, Math.min(...yeni.map((f) => f.S)), 'acil emir ilk çıkışta gider');
        } finally { await firmaAyari('Kaplama', VARSAYILAN); }
      });
    }

    for (const gunOnce of [1, 6]) {
      test(`öncülü sürerken ${String(gunOnce)} gün önce kısmi giden fason: kalan parça bir sonraki çıkışta gider, süre kısalmaz`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([once(60), fason(4), sonra()], 20, gun(20)) as [number, number];
        const s = ortamAl().sahip;
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '7 days', makine_id = $2 WHERE id = $1", [a, makineler['ES-D1']]);
        // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, new Date(Date.now() - gunOnce * GUN_MS)]);
        const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
        assert.equal(r.statusCode, 200, r.body.slice(0, 400));
        const sonrakiKokpit = (await kokpit()).find((x) => x.is.endsWith('|30'))!, sonrakiCanli = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((y) => y.opNo === 30)!;
        assert.ok(Math.abs(Date.parse(sonrakiCanli.baslangic) - sonrakiKokpit.baslangic) <= 60_000, JSON.stringify([sonrakiKokpit, sonrakiCanli]));
        const ops = Object.entries((await calismaOku()).calisma.plan!.ops as unknown as Record<string, Fason>);
        const onc = ops.find(([k]) => k.endsWith('.10'))![1], [f] = await fasonlar() as [Fason];
        assert.ok(f.S >= onc.C - 1e-6, JSON.stringify([onc, f]));
        assert.deepEqual([f.S % 24, f.C - f.S], [16, 96]);
      });
    }

    // [gönderilen adet, kaç gün önce]; saglam: önceki adımın sağlamı; gidis: dönüşün sayıldığı gidiş kaç gün önce, null ise sonraki çıkış.
    for (const [ad, giden, saglam, gidis] of [
      ['4/10', [[4, 6]], 10, null], ['4 ve 6', [[4, 6], [6, 1]], 10, 1], ['10/10', [[10, 1]], 10, 1], ['iki hurdadan sonra 8', [[8, 1]], 8, 1],
      ['12/10', [[12, 1]], 10, 1], ['10, 6\'sı geri alınmış', [[10, 1], [-6, 1]], 10, null],
    ] as [string, [number, number][], number, number | null][]) {
      test(`5222: önceki adımı bitmiş, fasona giden parça ${ad}: dönüş ancak hepsi gidince gidişten sayılır`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([once(), fason(4), sonra()], 10, gun(20)) as [number, number];
        // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
        const s = ortamAl().sahip, an = (g: number) => new Date(Date.now() - g * GUN_MS);
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = $4 WHERE id = $1", [a, an(9), an(8), saglam]);
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, an(giden[0]![1])]);
        let onceki: number | null = null;
        for (const [adet, g] of giden) {
          onceki = (await s.tek<{ id: number }>(`INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman, ters_hareket_id, gerekce)
            VALUES ($1, 'gidis', $2::int, NULL, (SELECT min(id) FROM kisi), $3, $4, $5) RETURNING id`, [b, adet, an(g), adet < 0 ? onceki : null, adet < 0 ? 'ORN gerekçe' : null]))!.id;
        }
        await canliAyni(await planla(), ad);
        const [f] = await fasonlar() as [Fason], D = (await calismaOku()).calisma['D'] as { meta: { baslangic: string } };
        if (gidis === null) { assert.deepEqual([f.S % 24, f.C - f.S], [16, 96]); return; }
        assert.ok(Math.abs(Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + f.C * 3_600_000 - an(gidis - 4).getTime()) < 60_000, String(f.C));
      });
    }

    test('5222: on parçanın beşi gidip dönmüş, beşi atölyede: tamamı gitmiş sayılmaz, kalan sonraki çıkışta gider', async () => {
      await kur();
      const [a, b] = await isEmirleriAc([once(), fason(4), sonra()], 10, gun(20)) as [number, number];
      // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
      const s = ortamAl().sahip, an = (g: number) => new Date(Date.now() - g * GUN_MS);
      await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 10 WHERE id = $1", [a, an(9), an(8)]);
      await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, an(6)]);
      for (const [yon, g] of [['gidis', 6], ['donus', 2]] as const) {
        await s.sorgu(`INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, $2, 5, $3, (SELECT min(id) FROM kisi), $4)`, [b, yon, yon === 'donus' ? 0 : null, an(g)]);
      }
      await canliAyni(await planla(), 'beşi dönmüş');
      const [f] = await fasonlar() as [Fason];
      assert.deepEqual([f.S % 24, f.C - f.S], [16, 96]);
    });

    // [sipariş günü kaç gün sonra, gidiş kaç gün önce (null: gitmedi), beklenen]: 'sure' fasonun kendi 4 günü, 'gidis' gidişten 4 gün, 'siparis' o gün 08:00, 'bugun' gün içinde.
    for (const [ad, siparis, gidis, beklenen] of [
      ['gitmemiş, gün geçmiş', -1, null, 'sure'], ['gitmemiş, gün tutuyor', 15, null, 'siparis'], ['firmada, gün geçmiş', -1, 1, 'gidis'], ['firmada, gün tutuyor', 15, 1, 'siparis'],
      ['firmada, dönüş bugün', 0, 1, 'bugun'], ['gitmemiş, gün çıkıştan önce', 0, null, 'sure'],
    ] as [string, number, number | null, string][]) {
      test(`siparişte dönüş günü olan fason (${ad}): tutmayan gün sayılmaz, tutan gün esastır`, async () => {
        await kur();
        const [a, b] = await isEmirleriAc([once(), fason(4), sonra()], 10, gun(25)) as [number, number];
        // saat-serbest: ortak kurulum saati testin başladığı anda durdurur
        const s = ortamAl().sahip, an = (g: number) => new Date(Date.now() - g * GUN_MS);
        await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = $2, bitis = $3, saglam_adet = 10 WHERE id = $1", [a, an(9), an(8)]);
        if (gidis !== null) await s.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = $2 WHERE id = $1", [b, an(gidis)]);
        const [t, kl, tk] = [randomUUID(), randomUUID(), randomUUID()];
        await s.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum)
          SELECT $1, 2099, 83000 + $2::int, 'ORN fason talebi', min(id), min(id), 'siparis_verildi' FROM kisi`, [t, b]);
        await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim, is_emri_id) VALUES ($1, $2, 1, 'ORN kaplama', 10, 'adet', $3)", [t, kl, b]);
        await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
        await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [t, tk]);
        await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, beklenen_teslim) VALUES ($1, $2, $3, $4)', [t, tk, `ORN-SP-${String(b)}`, gun(siparis)]);
        await s.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet')", [t, tk, kl]);
        await canliAyni(await planla(), ad);
        const [f] = await fasonlar() as [Fason], { calisma } = await calismaOku(), D = calisma['D'] as { meta: { baslangic: string } };
        const donus = Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + f.C * 3_600_000;
        if (beklenen === 'bugun') assert.ok(donus < Date.parse(`${gun(1)}T01:00:00+03:00`), new Date(donus).toISOString());
        else if (beklenen === 'sure') assert.deepEqual([f.S % 24, f.C - f.S], [16, 96]);
        else assert.ok(Math.abs(donus - (beklenen === 'gidis' ? an(gidis! - 4).getTime() : Date.parse(`${gun(siparis)}T08:00:00+03:00`))) < 60_000, new Date(donus).toISOString());
      });
    }

    test('ilk iş terminalde başlatılınca fason sonrası işin canlıdaki yeri değişmez; çıkış saati 11:00', async () => {
      await kur();
      const [ilk] = await isEmirleriAc([once(), fason(2), sonra()], 10, gun(20)) as [number];
      try {
        await firmaAyari('Kaplama', { ...VARSAYILAN, cikisSaat: 11 });
        const onceki = await canliAyni(await planla(), 'başlamadan');
        assert.deepEqual((await fasonlar()).map((f) => f.S % 24), [11]);
        const { id: operatorId } = (await ortamAl().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'"))!;
        await vt().tx((db) => db.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [operatorId, istasyon['D']]));
        const op = (await vt().tx((db) => kullaniciYukle(db, operatorId)))!;
        const { uretim_emri_id: emir } = (await ortamAl().sahip.sorgu<{ uretim_emri_id: number }>('SELECT uretim_emri_id FROM uretim_emirleri_is_emri WHERE id = $1', [ilk]))[0]!;
        await vt().tx((db) => emirBaslat(db, op, emir));
        const canli = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler;
        assert.equal(canli.find((y) => y.isEmriId === ilk)!.durum, 'basladi');
        const son = canli.find((y) => y.opNo === 30)!, eski = onceki.get(`${son.emirNo}|30`)!;
        assert.deepEqual([son.kaynak, son.baslangic, son.bitis], [eski.kaynak, eski.baslangic, eski.bitis]);
      } finally { await firmaAyari('Kaplama', VARSAYILAN); }
    });

    test('elle girilen dönüş termini ve dönüş katsayısı canlıda da geçerlidir', async () => {
      await kur();
      await isEmirleriAc([once(), fason(4), sonra()], 10, gun(30));
      const yaz = async (D: Record<string, unknown>) => { await planla(); const { calisma, surum } = await calismaOku(); await calismaKaydet({ ...calisma, D: { ...calisma['D'] as object, ...D } } as typeof calisma, surum); };
      await planla();
      const id = Object.entries((await calismaOku()).calisma.plan!.ops as unknown as Record<string, Fason>).find(([, r]) => r.fas)![0];
      try {
        for (const [ad, donus] of [['geç', 12], ['erken', 5]] as const) {
          await yaz({ fasonTermin: { [id]: `${gun(donus)} 16:00` } });
          await canliAyni(await planla(), `elle ${ad}`);
        }
        await yaz({ fasonTermin: {}, terminAyar: { katFas: 2 } });
        await canliAyni(await planla(), 'katsayı');
        const [f] = await fasonlar() as [Fason];
        assert.equal(f.C - f.S, 8 * 24);
      } finally { await yaz({ fasonTermin: {}, terminAyar: {} }); }
    });

    test('fason sonrası elle bölünen iş dönüşten önce başlamaz, canlıda Kokpit\'teki saatindedir', async () => {
      await kur();
      await isEmirleriAc([once(), fason(2), sonra()], 30, gun(20));
      await planla();
      const { calisma, surum } = await calismaOku();
      const id = Object.keys(calisma.plan!.ops).find((k) => k.endsWith('.30'))!;
      const pay = (n: number, adet: number) => ({ adet, m: String(makineler[`ES-E${String(n)}`]) });
      await calismaKaydet({ ...calisma, elleBol: { [id]: [pay(1, 12), pay(2, 18)] } }, surum);
      const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: await planla() }));
      assert.equal(r.statusCode, 200, r.body.slice(0, 400));
      const son = (await calismaOku()).calisma, D = son['D'] as { meta: { baslangic: string } };
      const an = (x: number) => Math.round((Date.parse(`${D.meta.baslangic}T00:00:00+03:00`) + x * 3_600_000) / 60_000);
      const beklenen = Object.entries(son.plan!.ops).filter(([k]) => k.startsWith(id)).map(([, y]) => [String(y.m), an(y.S)]).sort();
      const y = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.find((x) => x.opNo === 30)!;
      assert.deepEqual(y.parcalar!.map((p) => [String(p.kaynak.id), Math.round(Date.parse(p.baslangic) / 60_000)]).sort(), beklenen);
      await calismaKaydet({ ...son, elleBol: {} }, (await calismaOku()).surum);
    });

    test('dönüşten önceye kilitlenmiş ardıl canlıya almayı kapatmaz: canlı, Kokpit\'teki yerini verir', async () => {
      await kur();
      await isEmirleriAc([once(), fason(2), sonra()], 10, gun(20));
      await planla();
      const { calisma, surum } = await calismaOku();
      const [id, y] = Object.entries(calisma.plan!.ops).find(([k]) => k.endsWith('.30'))!;
      await calismaKaydet({ ...calisma, locks: { [id]: { m: String(y.m), S: y.S - 6 } } }, surum);
      // Kilit işi dönüşten önce bitirir; emrin bitişi Kokpit'te dönüştür, canlı ortadaki fasonu sormaz.
      try { await canliAyni(await planla(), 'erken kilit', false); } finally { const k = await calismaOku(); await calismaKaydet({ ...k.calisma, locks: {} }, k.surum); }
    });

    test('hiç çıkış günü olmayan firmada ardıl sessizce yazılmaz: iki ekranda da yerleşmez', async () => {
      await kur();
      await isEmirleriAc([once(), fason(2), sonra()], 10, gun(20));
      try {
        await firmaAyari('Kaplama', { cikisGunleri: [] });
        const surum = await planla();
        assert.deepEqual((await kokpit()).map((x) => x.is.split('|')[1]), ['10']);
        const r = await istek(c.planlama, 'POST', CANLIYA, govde({ calismaSurumu: surum }));
        const canli = (await tamam<PlanCevabi>(c.planlama, 'GET', '/plan')).yerlesimler.map((y) => y.opNo);
        assert.ok(!canli.includes(30), `${String(r.statusCode)} ${r.body.slice(0, 300)}`);
      } finally { await firmaAyari('Kaplama', VARSAYILAN); }
    });
  });
});
