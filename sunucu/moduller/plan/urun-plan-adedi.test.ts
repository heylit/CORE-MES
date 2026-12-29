import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, mock, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import type { KapasiteUrunu, PlanAdediGovdesi, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { aydanSonra } from '#paylasilan/urun-kapasitesi.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { urunKapasitesi } from './urun-kapasitesi.ts';

const SIMDI = Date.parse('2027-03-10T10:00:00+03:00');
type Ay = PlanAdediGovdesi['aylar'][number];

// 5548 D2: ürünün elle yazılan aylık plan adedi gerçek PostgreSQL'de. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): elle yazılan plan adedi (5548 D2)', () => {
  const o = planTestOrtami();
  const { c, vt, istek, tamam, yeniAdim, mamulAc, yururlugeAlinmisRota, durum } = o;
  const sahip = () => o.ortamAl().sahip;
  const yol = '/plan/urun-kapasitesi', yaz = `${yol}/plan-adedi`;
  const buAy = tesisGunu(SIMDI).slice(0, 7);
  const ay = (n: number): string => aydanSonra(buAy, n);
  let firmaId = 0, sayac = 0, yoneticiId = 0, istasyonA = 0, istasyonB = 0, makineA = 0, makineB = 0, projeId = 0;
  before(async () => {
    ({ yoneticiId, istasyonA, istasyonB, makineA, makineB, denemeProjeId: projeId } = durum());
    firmaId = (await sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    mock.timers.enable({ apis: ['Date'], now: SIMDI });
  });
  after(() => { mock.timers.reset(); });

  const oku = (simdi = SIMDI, islemler: readonly string[] = ISLEMLER, ilkAy?: string): Promise<UrunKapasitesiCevabi> =>
    vt().tx((db) => urunKapasitesi(db, { id: yoneticiId, ad: 'Deneme', islemler: [...islemler] as typeof ISLEMLER[number][] }, { ilkAy }, simdi));
  const urunu = async (id: number, simdi = SIMDI): Promise<KapasiteUrunu> => (await oku(simdi)).urunler.find((u) => u.id === id)!;
  const iki = () => [
    yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 60, birimSureDk: 2 }), yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 0, birimSureDk: 5, bilesenler: [] }),
  ];
  const urunAc = async (rotali = true) => { const m = await mamulAc(); return { m, rota: rotali ? await yururlugeAlinmisRota(m, iki()) : 0 }; };
  const siparis = async (m: number, miktar: number, n: number): Promise<{ id: number; satir: number }> => {
    sayac += 1;
    const id = (await sahip().tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani) VALUES ($1, 'onayli', $2, '2020-01-01', $3, 20, $4, $4, now()) RETURNING id`,
      [`ORN-D2-${String(sayac)}`, firmaId, `${ay(n)}-15`, yoneticiId]))!.id;
    return { id, satir: (await sahip().tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, $3, 5) RETURNING id', [id, m, miktar]))!.id };
  };
  const emir = async (rota: number, adet: number, n: number, satir: number) => {
    const isler = (await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${String(rota)}/emre-kopyala`, { projeId, adet, teslim: `${ay(n)}-15` })).isEmriIdleri;
    const id = (await sahip().tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isler[0]]))!.id;
    await sahip().sorgu("UPDATE uretim_emri SET siparis_satiri_id = $1, durum = 'basladi', baslama = now() WHERE id = $2", [satir, id]);
    return { id, isler };
  };
  const say = (id: number, is: number, istasyon: number, adet: number) => sahip().sorgu(
    `INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman, duzeltme) VALUES ($1, $2, $3, $4, 'saglam', $5, now(), $5 < 0)`, [id, is, yoneticiId, istasyon, adet]);
  const planYaz = (malzemeNo: number, surum: number | null, aylar: Ay[], cerez = c.yonetici) => istek(cerez, 'POST', yaz, { malzemeNo, surum, aylar } satisfies PlanAdediGovdesi);
  const yazildi = async (malzemeNo: number, surum: number | null, aylar: Ay[]): Promise<number> => { const r = await planYaz(malzemeNo, surum, aylar); assert.equal(r.statusCode, 200, r.body); return r.json<{ surum: number }>().surum; };
  const satirlar = (m: number) => sahip().sorgu<{ ay: string; adet: number; gelen: number }>("SELECT to_char(ay, 'YYYY-MM') AS ay, adet::float8 AS adet, gelen_adet::float8 AS gelen FROM plan_urun_aylik_adet WHERE malzeme_no = $1 ORDER BY ay", [m]);
  const aylik = (u: KapasiteUrunu) => Object.fromEntries(u.aylik.map((a) => [a.ay, a.adet]));
  const yuk = (u: KapasiteUrunu) => u.oplar.map((x) => [x.adet.slice(0, 4), x.yukDk.slice(0, 4)]);

  test('K2, K4: yarısı sonraki aya kaydırılan işin adedi ve dakikası operasyon operasyon taşınır, toplam değişmez; geç kalan yazar', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 1);
    const once = await urunu(m);
    assert.deepEqual([once.plan, once.aylik, yuk(once)], [null, [{ ay: ay(1), adet: 100, gelen: 100 }], [[[0, 100, 0, 0], [0, 260, 0, 0]], [[0, 100, 0, 0], [0, 500, 0, 0]]]]);
    const surum = await yazildi(m, null, [{ ay: ay(1), adet: 50, gelen: 100 }, { ay: ay(2), adet: 50, gelen: 0 }]);
    const u = await urunu(m);
    assert.deepEqual(yuk(u), [[[0, 50, 50, 0], [0, 130, 130, 0]], [[0, 50, 50, 0], [0, 250, 250, 0]]], 'hazırlık ikinci kez eklenmez');
    assert.deepEqual([u.plan!.surum, u.plan!.gec.slice(0, 4), u.plan!.gecToplam, u.plan!.tahmin, u.plan!.plansiz, u.acilmamis[1]], [surum, [0, 0, 50, 0], 50, 0, 0, 100]);
    assert.deepEqual(u.plan!.aylar, [{ ay: ay(1), adet: 50, gelen: 100 }, { ay: ay(2), adet: 50, gelen: 0 }]);
    await yazildi(m, surum, [{ ay: ay(0), adet: 100, gelen: 0 }, { ay: ay(1), adet: 0, gelen: 100 }]);
    const erken = await urunu(m);
    assert.deepEqual([erken.plan!.gecToplam, erken.oplar[0]!.adet.slice(0, 2)], [0, [100, 0]], 'öne alınan geç değildir');
  });

  test('K2, K10: ilk operasyonu biten emrin yarısı kaydırılınca o operasyona yük gelmez; bütün operasyonlar ilerleyince plan düşer, geri alınca döner', async () => {
    const { m, rota } = await urunAc();
    const s = await siparis(m, 100, 0);
    const e = await emir(rota, 100, 0, s.satir);
    await say(e.id, e.isler[0]!, istasyonA, 100);
    await yazildi(m, null, [{ ay: ay(0), adet: 50, gelen: 100 }, { ay: ay(1), adet: 50, gelen: 0 }]);
    const u = await urunu(m);
    assert.deepEqual([u.oplar[0]!.yukDk.slice(0, 2), u.oplar[1]!.yukDk.slice(0, 2)], [[0, 0], [250, 250]]);
    await say(e.id, e.isler[1]!, istasyonB, 40);
    const uretildi = await urunu(m);
    assert.deepEqual([aylik(uretildi), uretildi.oplar[1]!.yukDk.slice(0, 2)], [{ [ay(0)]: 10, [ay(1)]: 50 }, [50, 250]], 'üretim en erken aydan düşer');
    await say(e.id, e.isler[1]!, istasyonB, -40);
    assert.deepEqual(aylik(await urunu(m)), { [ay(0)]: 50, [ay(1)]: 50 });
  });

  test('K10: iki operasyonluda yalnız ilki sayılınca plan adedi durur, o operasyonun yükü iner', async () => {
    const { m, rota } = await urunAc();
    const e = await emir(rota, 100, 0, (await siparis(m, 100, 0)).satir);
    await yazildi(m, null, [{ ay: ay(1), adet: 100, gelen: 0 }, { ay: ay(0), adet: 0, gelen: 100 }]);
    await say(e.id, e.isler[0]!, istasyonA, 40);
    const u = await urunu(m);
    assert.deepEqual([aylik(u), u.oplar.map((x) => x.adet.slice(0, 2))], [{ [ay(0)]: 0, [ay(1)]: 100 }, [[0, 60], [0, 100]]]);
  });

  test('K3, K1d, K1f: siparişi aşan adet, aynı adetlik açılmamış siparişin yükünü ister ve hep adıyla döner; siparişi gelince yerini doldurur', async () => {
    const a = await mamulAc(), b = await mamulAc();
    const fireli = () => [yeniAdim({ ayarSuresiDk: 60, birimSureDk: 2, firePayiYuzde: 5 })];
    await yururlugeAlinmisRota(a, fireli()); await yururlugeAlinmisRota(b, fireli());
    await siparis(a, 500, 1);
    // Açık işi olmayan ürün: yalnız elle yazılan adet vardır.
    await yazildi(b, null, [{ ay: ay(1), adet: 500, gelen: 0 }]);
    const [gercek, tahmin] = [await urunu(a), await urunu(b)];
    assert.equal(tahmin.oplar[0]!.yukDk[1], gercek.oplar[0]!.yukDk[1]);
    assert.ok(gercek.oplar[0]!.yukDk[1]! > 60 + 500 * 2, 'fire payı ve hazırlık içinde');
    assert.deepEqual([tahmin.plan!.tahmin, tahmin.plan!.gecToplam], [500, 0]);
    await siparis(b, 500, 1);
    const geldi = await urunu(b);
    assert.deepEqual([geldi.plan!.tahmin, aylik(geldi), geldi.plan!.eklenen], [0, { [ay(1)]: 500 }, [{ ay: ay(1), adet: 500 }]]);
  });

  test('açık işi kalmayan üründe yalnız tahmin varsa ürün listede kalır; rotası yoksa söylenir; iptal edilen siparişin planı düşer', async () => {
    const { m } = await urunAc(false);
    const s = await siparis(m, 80, 1);
    await yazildi(m, null, [{ ay: ay(1), adet: 100, gelen: 80 }]);
    await sahip().sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [s.id]);
    const u = await urunu(m);
    assert.deepEqual([aylik(u), u.rotaYok, u.plan!.tahmin], [{ [ay(1)]: 20 }, true, 20]);
    await yazildi(m, u.plan!.surum, []);
    assert.equal(await urunu(m), undefined);
  });

  test('U7, K4: 14 ay sonraki siparişten öne çekilen adet kendi yükünü taşır; pencereden sonraya kaydırılan kaybolmaz; ilkAy sonucu değiştirmez', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 14);
    assert.deepEqual([(await urunu(m)).sonraki, (await urunu(m)).aylik], [100, [{ ay: ay(14), adet: 100, gelen: 100 }]]);
    const surum = await yazildi(m, null, [{ ay: ay(1), adet: 40, gelen: 0 }, { ay: ay(14), adet: 60, gelen: 100 }]);
    const u = await urunu(m);
    assert.deepEqual([u.sonraki, u.oplar.map((x) => [x.adet[1], x.yukDk[1]])], [60, [[40, 260 * 0.4], [40, 200]]]);
    const ileri = (await oku(SIMDI, ISLEMLER, ay(3))).urunler.find((x) => x.id === m)!;
    assert.deepEqual([ileri.oplar.map((x) => x.yukDk.slice(0, 12)), ileri.sonraki], [u.oplar.map((x) => x.yukDk), 0]);
    await yazildi(m, surum, [{ ay: ay(13), adet: 100, gelen: 0 }, { ay: ay(14), adet: 0, gelen: 100 }]);
    assert.equal((await urunu(m)).sonraki, 100);
  });

  test('K11: ay dönümünde (tesis saati) kaydırılmış adet bir kez sayılır', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 0);
    await yazildi(m, null, [{ ay: ay(0), adet: 60, gelen: 100 }, { ay: ay(1), adet: 40, gelen: 0 }]);
    const sinir = tesisGunBasi(`${ay(1)}-01`);
    assert.deepEqual(aylik(await urunu(m, sinir - 1_800_000)), { [ay(0)]: 60, [ay(1)]: 40 });
    const sonra = await urunu(m, sinir + 1_800_000);
    assert.deepEqual([aylik(sonra), sonra.plan!.aylar], [{ [ay(1)]: 100 }, [{ ay: ay(1), adet: 100, gelen: 100 }]]);
  });

  test('K5, K18: eski sürüm ve aynı anda ilk yazma 409 alır, ilk yazılan durur; siparişe dönüp yeniden yazmak çalışır', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 1);
    const kodlar = (await Promise.all([10, 20].map((adet) => planYaz(m, null, [{ ay: ay(1), adet, gelen: 100 }])))).map((r) => r.statusCode).sort();
    assert.deepEqual(kodlar, [200, 409]);
    const ilk = await satirlar(m);
    const eski = await planYaz(m, 7, [{ ay: ay(1), adet: 30, gelen: 100 }]);
    assert.deepEqual([eski.statusCode, eski.json<{ ayrinti: { neden: string } }>().ayrinti.neden, await satirlar(m)], [409, 'eski-surum', ilk]);
    const don = await yazildi(m, 1, []);
    const u = await urunu(m);
    assert.deepEqual([don, u.plan!.surum, u.plan!.aylar, aylik(u)], [2, 2, [], { [ay(1)]: 100 }]);
    assert.equal((await planYaz(m, null, [{ ay: ay(1), adet: 5, gelen: 100 }])).statusCode, 409, 'eski sekme yeniden açamaz');
    assert.equal(await yazildi(m, 2, [{ ay: ay(1), adet: 5, gelen: 100 }]), 3);
  });

  test('K7: geri al, önceki planı kendi dayanağıyla yazınca geçerli adetler öncekiyle aynıdır', async () => {
    const { m } = await urunAc();
    const s = await siparis(m, 1000, 1);
    let surum = await yazildi(m, null, [{ ay: ay(1), adet: 1000, gelen: 1000 }]);
    await sahip().sorgu('UPDATE siparisler_siparis_satiri SET miktar = 600 WHERE id = $1', [s.satir]);
    const once = await urunu(m);
    assert.deepEqual(aylik(once), { [ay(1)]: 600 });
    surum = await yazildi(m, surum, [{ ay: ay(0), adet: 300, gelen: 0 }, { ay: ay(1), adet: 300, gelen: 600 }]);
    await yazildi(m, surum, once.plan!.aylar);
    const sonra = await urunu(m);
    assert.deepEqual([sonra.aylik, sonra.plan!.aylar, sonra.plan!.tahmin], [once.aylik, once.plan!.aylar, 0]);
  });

  test('K6, K9: aralık, yineleme, geçmiş ve uzak ay, olmayan ürün reddedilir ve hiçbir satır değişmez; 0 adet, 119. ay ve boş liste geçer', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 1);
    const surum = await yazildi(m, null, [{ ay: ay(1), adet: 0, gelen: 100 }]);
    const once = await satirlar(m);
    const kotu: [string, Record<string, unknown>][] = [
      ['geçmiş ay', { aylar: [{ ay: ay(1), adet: 5, gelen: 1 }, { ay: ay(-1), adet: 1, gelen: 0 }] }], ['120. ay', { aylar: [{ ay: ay(120), adet: 1, gelen: 0 }] }],
      ['eksi', { aylar: [{ ay: ay(1), adet: -1, gelen: 0 }] }], ['10 milyon', { aylar: [{ ay: ay(1), adet: 10_000_000, gelen: 0 }] }], ['eksi gelen', { aylar: [{ ay: ay(1), adet: 1, gelen: -1 }] }],
      ['NaN', { aylar: [{ ay: ay(1), adet: Number.NaN, gelen: 0 }] }], ['aynı ay', { aylar: [{ ay: ay(1), adet: 1, gelen: 0 }, { ay: ay(1), adet: 2, gelen: 0 }] }],
      ['121 satır', { aylar: Array.from({ length: 121 }, (_, i) => ({ ay: ay(i), adet: 1, gelen: 0 })) }], ['olmayan ürün', { malzemeNo: 999_999, surum: null, aylar: [{ ay: ay(1), adet: 1, gelen: 0 }] }],
      ['yazılmamış plana dönüş', { malzemeNo: 999_999, surum: null, aylar: [] }],
    ];
    for (const [ad, g] of kotu) { const r = await istek(c.yonetici, 'POST', yaz, { malzemeNo: m, surum, ...g }); assert.ok(r.statusCode === 400 || r.statusCode === 404, `${ad}: ${String(r.statusCode)} ${r.body}`); }
    // On iki ayın yedincisi veritabanında reddedilirse öncekiler de yazılmaz.
    await assert.rejects(vt().tx(async (db) => {
      const { urunPlaniAylariniYaz, urunPlaniSurumle } = await import('./sorgular.ts');
      await urunPlaniSurumle(db, m, surum, yoneticiId);
      await urunPlaniAylariniYaz(db, m, Array.from({ length: 12 }, (_, i) => ({ ay: ay(i), adet: i === 6 ? -1 : 5, gelen: 0 })));
    }));
    assert.deepEqual([await satirlar(m), (await urunu(m)).plan!.surum], [once, surum]);
    await yazildi(m, surum, [{ ay: ay(119), adet: 100, gelen: 0 }, { ay: ay(1), adet: 0, gelen: 100 }]);
  });

  test('K8: siparişi ya da emri göremeyen yazamaz ve elle planı görmez; planlama okuyan sayıyı görür, kutu verilmez', async () => {
    const { m } = await urunAc();
    await siparis(m, 100, 1);
    await yazildi(m, null, [{ ay: ay(1), adet: 40, gelen: 100 }, { ay: ay(2), adet: 60, gelen: 0 }]);
    const olmadan = (l: readonly string[]) => ISLEMLER.filter((x) => !l.includes(x));
    for (const l of [['siparisler.oku'], KAYNAK_OKUMA.emir]) {
      const r = await oku(SIMDI, olmadan(l));
      assert.deepEqual([r.yazabilir, r.planGizli, r.urunler.every((u) => u.plan === null)], [false, true, true], String(l));
    }
    const okur = await oku(SIMDI, olmadan(['plan.yaz']));
    assert.deepEqual([okur.yazabilir, okur.planGizli, okur.urunler.find((u) => u.id === m)!.plan!.gecToplam], [false, false, 60]);
    assert.equal((await oku()).yazabilir, true);
    assert.equal((await planYaz(m, 1, [], c.operator)).statusCode, 403);
  });

  test('K19: planı olan kart iptal edilmez, nedeni söyler; siparişten gelene dönülmüş kart iptal edilir', async () => {
    const { m } = await urunAc(false);
    const kimlik = (await sahip().tek<{ kimlik: string }>('SELECT kimlik FROM malzeme_katalog_karti WHERE no = $1', [m]))!.kimlik;
    const surum = await yazildi(m, null, [{ ay: ay(1), adet: 40, gelen: 0 }]);
    const ret = await istek(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/iptal`);
    assert.deepEqual([ret.statusCode, ret.json<{ kod: string }>().kod], [409, 'BAGIMLI_KAYIT'], ret.body);
    assert.match(ret.json<{ mesaj: string }>().mesaj, /Kullanıldığı yerler: 1 aylık plan adedi \(Ürün kapasite planı\)\. Silinemez/);
    await yazildi(m, surum, []);
    const tamamdir = await istek(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/iptal`);
    assert.equal(tamamdir.statusCode, 200, tamamdir.body);
  });

  test('süresi yazılmamış operasyonun adedi planla birlikte taşınır', async () => {
    const { m, rota } = await urunAc();
    const e = await emir(rota, 100, 14, (await siparis(m, 100, 14)).satir);
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [e.isler[0]]);
    await yazildi(m, null, [{ ay: ay(1), adet: 40, gelen: 0 }, { ay: ay(14), adet: 60, gelen: 100 }]);
    assert.deepEqual((await urunu(m)).oplar.map((x) => [x.adet[1], x.suresizAdet]), [[0, 40], [40, 0]]);
  });

  test('adedi ve geleni sıfır olan ay reddedilmez, satır da yazılmaz', async () => {
    const { m } = await urunAc();
    await yazildi(m, null, [{ ay: ay(1), adet: 5, gelen: 0 }, { ay: ay(2), adet: 0, gelen: 0 }]);
    assert.deepEqual(await satirlar(m), [{ ay: ay(1), adet: 5, gelen: 0 }]);
  });

  test('kullanımdan kalkmış karta plan yazılmaz, var olan plan siparişten gelene döndürülür', async () => {
    const { m } = await urunAc();
    const surum = await yazildi(m, null, [{ ay: ay(1), adet: 5, gelen: 0 }]);
    await sahip().sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'pasif' WHERE no = $1", [m]);
    const r = await planYaz(m, surum, [{ ay: ay(1), adet: 6, gelen: 0 }]);
    assert.ok(r.statusCode >= 400 && r.statusCode < 500, r.body);
    assert.deepEqual(await satirlar(m), [{ ay: ay(1), adet: 5, gelen: 0 }]);
    await yazildi(m, surum, []);
  });

  test('aynı istek kimliğiyle yeniden gönderilen plan ikinci kez yazılmaz, ilk cevabı alır', async () => {
    const { m } = await urunAc();
    const kimlik = randomUUID(), g = { malzemeNo: m, surum: null, aylar: [{ ay: ay(1), adet: 5, gelen: 0 }] };
    const ilk = await istek(c.yonetici, 'POST', yaz, g, kimlik), ikinci = await istek(c.yonetici, 'POST', yaz, g, kimlik);
    assert.deepEqual([ilk.statusCode, ikinci.statusCode, ikinci.json()], [200, 200, ilk.json()], ikinci.body);
  });

  test('K14: sorgu sayısı ürün ve elle plan sayısıyla büyümez', async () => {
    const say2 = async (): Promise<{ n: number; urun: number; planli: number }> => vt().tx(async (db) => {
      let n = 0;
      const sayan: Db = { sorgu: (q, p) => { n += 1; return db.sorgu(q, p); }, tek: (q, p) => { n += 1; return db.tek(q, p); } };
      const r = await urunKapasitesi(sayan, { id: yoneticiId, ad: 'Deneme', islemler: [...ISLEMLER] }, {}, SIMDI);
      return { n, urun: r.urunler.length, planli: r.urunler.filter((u) => (u.plan?.aylar.length ?? 0) > 0).length };
    });
    const { m } = await urunAc();
    await siparis(m, 100, 1);
    await yazildi(m, null, [{ ay: ay(1), adet: 90, gelen: 100 }]);
    const once = await say2();
    for (let i = 0; i < 12; i += 1) {
      const y = await mamulAc();
      await siparis(y, 100, 1);
      await yazildi(y, null, [{ ay: ay(1), adet: 40, gelen: 100 }, { ay: ay(2), adet: 60, gelen: 0 }]);
    }
    const sonra = await say2();
    assert.deepEqual([sonra.urun - once.urun, sonra.planli - once.planli], [12, 12]);
    assert.equal(sonra.n, once.n);
  });

  test('U3, K15: gerçek çalışma ve sayımla ölçü okunur; 39 saat yetersizdir, 40 saatten sonra ölçülen hız kullanılır', async () => {
    const { m, rota } = await urunAc();
    const e = await emir(rota, 5000, 1, (await siparis(m, 5000, 1)).satir);
    const calis = (gunOnce: number, saat: number) => sahip().sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
       VALUES ($1, $2, $3, $4, $5, to_timestamp($6::float8 / 1000), to_timestamp($7::float8 / 1000), $5)`, [e.id, e.isler[1], istasyonB, makineB, yoneticiId, SIMDI - gunOnce * 86_400_000, SIMDI - gunOnce * 86_400_000 + saat * 3_600_000]);
    const oranlar = async () => {
      const r = await vt().tx((db) => urunKapasitesi(db, { id: yoneticiId, ad: 'Deneme', islemler: [...ISLEMLER] }, { etkinlik: 'gerceklesen' }, SIMDI));
      const i = r.istasyonlar.find((x) => x.id === istasyonB)!;
      return [i.olcum, i.olcumSaat, Math.round(i.hizOrani * 1000) / 1000];
    };
    for (let g = 1; g <= 4; g += 1) await calis(g + 1, g === 4 ? 9 : 10);
    // Parça 5 dakika; 41 saatte 246 parça planın yarı hızıdır.
    await sahip().sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman) VALUES ($1, $2, $3, $4, 'saglam', 246, to_timestamp($5::float8 / 1000))`, [e.id, e.isler[1], yoneticiId, istasyonB, SIMDI - 2 * 86_400_000 + 3_600_000]);
    assert.deepEqual(await oranlar(), ['yetersiz', 39, 1]);
    await calis(7, 2);
    assert.deepEqual(await oranlar(), ['olculdu', 41, 0.5]);
  });
});
