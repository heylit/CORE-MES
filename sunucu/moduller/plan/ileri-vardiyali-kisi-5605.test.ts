import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KuyrukYazCevabi, MotorYerlesimiCevabi, PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { calismaTakvimleri } from '../vardiya/disari.ts';
import { atolye } from './adim-nedenleri-ortak.test.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 5605: vardiyası ileri bir günde başlayan ya da kalkan kişi, vardiyasız gününde çalışmaz; plan o güne iş yazmaz, kapasiteye saymaz.
// Merkez iki yarım gün vardiyayla tam gün açıktır, kişinin vardiyası 00:00-12:00'dir. Veriler uydurmadır.
describe('vardiyası ileride başlayan ya da kalkan kişi (5605)', { timeout: 280_000 }, () => {
  const o = planTestOrtami();
  const w = atolye(o);
  const g = (n: number) => tesisGunu(ileriAn(n, 12));
  const ani = (n: number, saat: number) => ileriAn(n, saat).toISOString();
  const kisi = (id: number) => ({ tur: 'kisi' as const, id });
  const sabah = () => o.durum().tamGun[0]!;
  const ileri = (kisiId: number, vardiyaId: number | null, gun = 3) => w.sahip().sorgu(
    "INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, 'kisi', $2, NULL, $3, $4)", [g(gun), kisiId, JSON.stringify(vardiyaId), o.durum().yoneticiId]);
  const kur = async () => { const m = await w.merkez(true); return { m, el: await w.istasyon(m.id, true) }; };
  const baslayan = async (el: number, vardiya = sabah()) => { const k = await w.kisi([el], null); await ileri(k.id, vardiya); return k; };
  const kalkan = async (el: number) => { const k = await w.kisi([el], 'merkezde'); await ileri(k.id, null); return k; };
  const bul = (p: PlanCevabi, id: number) => [...p.yerlesimler, ...p.yerlesmemis].find((x) => x.isEmriId === id)!;
  const basi = (p: PlanCevabi, id: number) => p.yerlesimler.find((x) => x.isEmriId === id)?.baslangic ?? null;
  const motor = async (id: number) => (await o.tamam<MotorYerlesimiCevabi>(o.c.planlama, 'GET', '/plan/motor-yerlesimi')).yerlesimler.find((x) => x.isEmriId === id) ?? null;
  type Taslak = { id: number; surum: number };
  const kuyruk = async (id: number, kaynak: { tur: 'kisi' | 'makine'; id: number }, taslak?: Taslak) => {
    const y = bul(await o.planOku(taslak?.id), id);
    const r = await o.istek(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', { ...(taslak ? { taslak } : {}), kuyruklar: [{ kaynak, baslangic: ani(1, 8), isler: [{ emirNo: y.emirNo, opNo: y.opNo, dondurulmus: false, elle: false }] }] });
    assert.equal(r.statusCode, 200, r.body);
    return o.planOku(r.json<KuyrukYazCevabi>().taslak);
  };
  const elleIste = (id: number, kaynak: { tur: 'kisi' | 'makine'; id: number }, gun: number, saat: number, taslak: Taslak | null = null) =>
    o.istek(o.c.planlama, 'POST', '/plan/yerlestir', { taslak, isEmriId: id, kaynak, baslangic: ani(gun, saat) });
  // Elle yerleştirilen işin başladığı an; reddedilirse kod.
  const elle = async (id: number, kisiId: number, gun: number, saat: number) => {
    const r = await elleIste(id, kisi(kisiId), gun, saat);
    if (r.statusCode === 200) return basi(r.json<PlanCevabi>(), id);
    assert.match(r.body, /için planlama ufkunda çalışma zamanı yok\./);
    return r.statusCode;
  };
  // Yarından başlayan altı günün dakikaları.
  const takvim = async (kaynak: { tur: 'kisi'; id: number; istasyonId?: number }, vardiyasizGunKapali = true) => {
    const [t] = (await o.vt().tx((db) => calismaTakvimleri(db, [kaynak], { baslangic: g(1), bitis: g(6) }, ...(vardiyasizGunKapali ? [false, true] : [])))).values();
    return t!.gunler.map((x) => x.dakika);
  };
  const mesaiYaz = async (kisiId: number, merkezId: number, gun: number) => {
    const f = await w.id("INSERT INTO vardiya_fazla_mesai (tarih, baslangic, bitis, kapsam, is_merkezi_id, yazan_id) VALUES ($1, '08:00', '12:00', 'is-merkezi', $2, $3) RETURNING id", [g(gun), merkezId, o.durum().yoneticiId]);
    await w.sahip().sorgu('INSERT INTO vardiya_fazla_mesai_kisi (fazla_mesai_id, kisi_id) VALUES ($1, $2)', [f, kisiId]);
  };

  test('K1, K2, K4: üç yerleştirme de vardiyanın olduğu güne düşer; hep vardiyalı ve hiç vardiyasız kişide sonuç değişmez', async () => {
    const { el } = await kur();
    const [bas, bit, yok, hep] = [await baslayan(el.id), await kalkan(el.id), await w.kisi([el.id], null), await w.kisi([el.id], 'merkezde')];
    const isi = async (k: { id: number }) => w.is(kisi(k.id));
    const a = await isi(bas), b = await isi(bit), c = await isi(yok), d = await isi(hep);
    assert.equal((await motor(a))?.baslangic, ani(3, 0));
    assert.equal(basi(await kuyruk(a, kisi(bas.id)), a), ani(3, 0), 'kuyruk yazımı motorla aynı güne yazar');
    assert.deepEqual([await elle(a, bas.id, 1, 8), await elle(a, bas.id, 4, 8)], [ani(3, 0), ani(4, 8)]);

    assert.ok((await motor(b))!.baslangic < ani(3, 0));
    assert.equal(basi(await kuyruk(b, kisi(bit.id)), b), ani(1, 8));
    assert.deepEqual([await elle(b, bit.id, 2, 8), await elle(b, bit.id, 3, 8), await elle(b, bit.id, 4, 8)], [ani(2, 8), 409, 409]);

    assert.deepEqual([await motor(c), await elle(c, yok.id, 1, 8)], [null, 409]);
    assert.deepEqual([basi(await kuyruk(d, kisi(hep.id)), d), await elle(d, hep.id, 1, 8), await elle(d, hep.id, 4, 8)], [ani(1, 8), ani(1, 8), ani(4, 8)]);
  });

  test('K3, K5, K6: vardiyasız gün 0 dakikadır, istasyona göre okunan takvimde de; seçenek verilmeyen okuma değişmez, iş merkezinin kişi kapasitesi doğrudur', async () => {
    const { m, el } = await kur();
    const [bas, bit, yok, hep] = [await baslayan(el.id), await kalkan(el.id), await w.kisi([el.id], null), await w.kisi([el.id], 'merkezde')];
    const beklenen: [{ id: number }, number[], number[]][] = [
      [bas, [0, 0, 720, 720, 720, 720], [1440, 1440, 720, 720, 720, 720]],
      [bit, [720, 720, 0, 0, 0, 0], [720, 720, 1440, 1440, 1440, 1440]],
      [yok, [0, 0, 0, 0, 0, 0], [1440, 1440, 1440, 1440, 1440, 1440]],
      [hep, [720, 720, 720, 720, 720, 720], [720, 720, 720, 720, 720, 720]],
    ];
    for (const [k, kapali, acik] of beklenen) {
      await w.sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, 100)', [el.id, k.id]);
      assert.deepEqual([await takvim(kisi(k.id)), await takvim({ ...kisi(k.id), istasyonId: el.id }), await takvim(kisi(k.id), false)], [kapali, kapali, acik]);
    }
    await w.is(kisi(hep.id));
    const kapasite = (await o.planOku()).personelYuku.find((x) => x.isMerkeziId === m.id)!.kapasite;
    assert.deepEqual(kapasite.slice(1), kapasite.slice(1).map(() => 1440), 'her gün iki kişi yarımşar gün; vardiyasız günler sayılmaz');
  });

  test('K7: vardiyasız günde yazılmış mesai çalışma verir; motor onu kullanmaz (bilinen fark)', async () => {
    const { m, el } = await kur();
    const k = await baslayan(el.id);
    await mesaiYaz(k.id, m.id, 1);
    const is = await w.is(kisi(k.id));
    assert.deepEqual(await takvim(kisi(k.id)), [240, 0, 720, 720, 720, 720]);
    assert.equal(basi(await kuyruk(is, kisi(k.id)), is), ani(1, 8));
    assert.deepEqual([await elle(is, k.id, 1, 9), await elle(is, k.id, 1, 14)], [ani(1, 9), ani(3, 0)]);
    assert.equal((await motor(is))?.baslangic, ani(3, 0));
  });

  test('K9: gece vardiyası kalkınca önceki gecenin sabahı çalışır, sonrası kapalıdır; başlayınca ilk gecesinden önce çalışmaz', async () => {
    const { m, el } = await kur();
    const gece = await w.id("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('İV gece', '22:00', '06:00') RETURNING id");
    await w.sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [m.id, gece]);
    const bas = await baslayan(el.id, gece), bit = await w.kisi([el.id], null);
    await w.vardiyaVer(bit.id, gece);
    await ileri(bit.id, null);
    const a = await w.is(kisi(bas.id)), b = await w.is(kisi(bit.id));
    assert.deepEqual([await elle(a, bas.id, 2, 23), await elle(a, bas.id, 3, 2), await elle(a, bas.id, 4, 2)], [ani(3, 22), ani(3, 22), ani(4, 2)]);
    assert.deepEqual([await elle(b, bit.id, 2, 23), await elle(b, bit.id, 3, 2), await elle(b, bit.id, 3, 10), await elle(b, bit.id, 3, 23)], [ani(2, 23), ani(3, 2), 409, 409]);
  });

  test('K10: kapalı güne düşen eski yer başka işin taşınmasını ve yazımını durdurmaz; canlıya alma reddeder, işin kendi yazımı doğru güne gider', async () => {
    const { m, el } = await kur();
    const t = await w.makine((await w.istasyon(m.id)).id);
    const k = await w.kisi([el.id], 'merkezde'), iyi = await w.kisi([el.id], 'merkezde');
    const eski = await w.is(kisi(k.id)), saglam = await w.is(kisi(iyi.id)), makineIsi = await w.is({ tur: 'makine', id: t.id });
    const tg = (p: PlanCevabi): Taslak => ({ id: p.taslak!.id, surum: p.taslak!.surum });
    let p = (await elleIste(eski, kisi(k.id), 4, 8)).json<PlanCevabi>();
    await ileri(k.id, null);
    const r = await elleIste(saglam, kisi(iyi.id), 1, 8, tg(p));
    assert.equal(r.statusCode, 200, r.body);
    p = await kuyruk(makineIsi, { tur: 'makine', id: t.id }, tg(r.json<PlanCevabi>()));
    assert.deepEqual([basi(p, eski), basi(p, saglam), basi(p, makineIsi) !== null], [ani(4, 8), ani(1, 8), true]);
    await o.tamam(o.c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/onaya-gonder`, { surum: p.taslak!.surum, not: null });
    p = await o.planOku(p.taslak!.id);
    const al = await o.istek(o.c.mudur, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/canliya-al`, { surum: p.taslak!.surum, dortSaatGerekcesi: 'Deneme' });
    assert.equal(al.statusCode, 409);
    assert.match(al.body, /kapalı saate düşen iş var/);
    assert.equal(basi(await kuyruk(eski, kisi(k.id)), eski), ani(1, 8));
  });

  test('K11: süren işin kalanı vardiyanın olduğu günlerde biter; kalan süre yetmezse plan okuması düşmez', async () => {
    const { el } = await kur();
    const id = o.durum().operatorId;
    await w.sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [id, el.id]);
    await w.sahip().sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 1, 100)', [el.id, id]);
    const kullanici = (await o.vt().tx((db) => kullaniciYukle(db, id)))!;
    const suren = await w.is(kisi(id), { birimSureDk: 100 });
    await o.vt().tx(async (db) => emirBaslat(db, kullanici, (await db.tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [suren]))!.e));
    await ileri(id, sabah());
    assert.equal((await motor(suren))?.bitis, ileriAn(4, 4 + 40 / 60).toISOString(), '1000 dakikanın 720 si ilk vardiya gününde');
    // Vardiya bir gün sonra kalkar, 1000 dakika sığmaz: biteceği an bilinmeyen süren iş duvar saatiyle sayılır.
    await ileri(id, null, 4);
    const y = (await motor(suren))!;
    assert.equal(Date.parse(y.bitis) - Date.parse(y.baslangic), 1000 * 60_000);
    assert.equal(bul(await o.planOku(), suren).isEmriId, suren);
  });

  test('K12, K13: vardiyası değişen kişide boş gün yoktur; kalkıp yeniden başlayan kişide yalnız aradaki günler kapalıdır', async () => {
    const { el } = await kur();
    const degisen = await w.kisi([el.id], 'merkezde'), ara = await w.kisi([el.id], 'merkezde');
    await ileri(degisen.id, o.durum().tamGun[1]!);
    await ileri(ara.id, null, 2);
    await ileri(ara.id, sabah(), 4);
    assert.deepEqual(await takvim(kisi(degisen.id)), await takvim(kisi(degisen.id), false));
    assert.deepEqual(await takvim(kisi(ara.id)), [720, 0, 0, 720, 720, 720]);
    const a = await w.is(kisi(degisen.id)), b = await w.is(kisi(ara.id));
    assert.deepEqual([await elle(a, degisen.id, 2, 8), await elle(a, degisen.id, 3, 8)], [ani(2, 8), ani(3, 12)]);
    assert.deepEqual([await elle(b, ara.id, 1, 8), await elle(b, ara.id, 2, 8)], [ani(1, 8), ani(4, 0)]);
  });

  test('vardiyasız günü olan kişinin izni planda yine düşer', async () => {
    const { m, el } = await kur();
    const k = await baslayan(el.id), y = o.durum().yoneticiId;
    const departman = (await w.sahip().tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('iv_dep', 'Deneme departman', $1, $1) RETURNING no", [y]))!.no;
    await w.sahip().sorgu("INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, departman_no, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('iv_personel', 'Ad', 'Deneme', $1, $2, $3, $4, $4)", [k.id, departman, m.id, y]);
    await w.sahip().sorgu(`INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, gun, durum, olusturan_kisi_id, guncelleyen_kisi_id)
      SELECT 'iv_izin', no, 'Yıllık izin', $2, $2, 1, 'Onaylandı', $3, $3 FROM ik_personel WHERE kisi_id = $1`, [k.id, g(3), y]);
    assert.deepEqual(await takvim(kisi(k.id)), [0, 0, 0, 720, 720, 720]);
    assert.equal(await elle(await w.is(kisi(k.id)), k.id, 1, 8), ani(4, 0));
  });

  test('teslime kalan bolluk: vardiyanın ilk sabahında biten iş, kişinin çalışmadığı önceki geceye sayılmaz', async () => {
    const m = await w.merkez(false), el = await w.istasyon(m.id, true);
    const gece = await w.id("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('İV gece 2', '22:00', '06:00') RETURNING id");
    await w.sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, v FROM generate_series(1, 7) g, unnest($2::int[]) v', [m.id, [sabah(), gece]]);
    const k = await baslayan(el.id);
    const [is] = await o.isEmirleriAc([o.yeniAdim({ kaynak: kisi(k.id), ayarSuresiDk: 0, birimSureDk: 24 })], 10, g(6)) as [number];
    const c = await o.tamam<MotorYerlesimiCevabi>(o.c.planlama, 'GET', '/plan/motor-yerlesimi');
    const y = c.yerlesimler.find((x) => x.isEmriId === is)!;
    assert.deepEqual([y.baslangic, y.bitis], [ani(3, 0), ani(3, 4)]);
    // Teslim günü sonu altıncı günün sonu; iş üçüncü günün 720 dakikasının 240'ında biter.
    assert.ok(Math.abs(c.emirler.find((x) => x.uretimEmriId === y.uretimEmriId)!.bollukGun! - (7 - 3 - 240 / 720)) < 1e-9);
  });
});
