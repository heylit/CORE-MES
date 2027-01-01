import assert from 'node:assert/strict';
import { after, before, describe, mock, test } from 'node:test';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import type { KapasiteUrunu, UrunKapasitesiCevabi, UrunKapasitesiSorgusu } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { aydanSonra } from '#paylasilan/urun-kapasitesi.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planlanacakIsler } from './servis.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { urunKapasitesi } from './urun-kapasitesi.ts';

const GUN_DK = 1440;
const SIMDI = Date.parse('2027-03-10T10:00:00+03:00');

// 5548: ürün kapasite planının okuma ucu gerçek PostgreSQL'de. Merkez her gün tam gün çalışır (makine başına günde 1440 dk). Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): ürün kapasite planı (5548)', () => {
  const o = planTestOrtami();
  const { c, vt, istek, tamam, yeniAdim, mamulAc, yururlugeAlinmisRota, durum, tip } = o;
  const sahip = () => o.ortamAl().sahip;
  const yol = '/plan/urun-kapasitesi';
  let firmaId = 0;
  let sayac = 0;
  let istasyonA = 0, istasyonB = 0, makineA = 0, makineB = 0, yoneticiId = 0, projeId = 0, merkezId = 0;
  const buAy = tesisGunu(SIMDI).slice(0, 7);
  const gunu = (ay: number, gun = 15): string => `${aydanSonra(buAy, ay)}-${String(gun).padStart(2, '0')}`;
  before(async () => {
    ({ istasyonA, istasyonB, makineA, makineB, yoneticiId, merkezId, denemeProjeId: projeId } = durum());
    firmaId = (await sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri Gizli', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 991)");
    mock.timers.enable({ apis: ['Date'], now: SIMDI });
  });
  after(() => { mock.timers.reset(); });

  const oku = (sorgu: Partial<UrunKapasitesiSorgusu> = {}, simdi = SIMDI): Promise<UrunKapasitesiCevabi> =>
    vt().tx((db) => urunKapasitesi(db, { id: yoneticiId, ad: 'Deneme', islemler: [...ISLEMLER] }, { ...sorgu }, simdi));
  const urunu = async (malzemeNo: number, sorgu: Partial<UrunKapasitesiSorgusu> = {}): Promise<KapasiteUrunu | undefined> => (await oku(sorgu)).urunler.find((u) => u.id === malzemeNo);
  const iki = () => [
    yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 60, birimSureDk: 2 }),
    yeniAdim({ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 0, birimSureDk: 5, bilesenler: [] }),
  ];
  const siparisAc = async (kalemler: { malzemeNo: number; miktar: number; takvim?: [number, string][] }[], termin: string | null, durumu: 'onayli' | 'taslak' = 'onayli', proje: number | null = null) => {
    sayac += 1;
    const id = (await sahip().tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani, proje_id)
       VALUES ($1, $2, $3, '2020-01-01', $4, 20, $5, CASE WHEN $2 = 'onayli' THEN $5::int END, CASE WHEN $2 = 'onayli' THEN now() END, $6) RETURNING id`,
      [`ORN-5548-${String(sayac)}`, durumu, firmaId, termin, yoneticiId, proje]))!.id;
    const satirlar: number[] = [];
    const takvimler: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      const satir = (await sahip().tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, $2, $3, $4, 5) RETURNING id', [id, i + 1, k.malzemeNo, k.miktar]))!.id;
      satirlar.push(satir);
      for (const [x, [adet, t]] of (k.takvim ?? []).entries()) {
        takvimler.push((await sahip().tek<{ id: number }>('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satir, x + 1, adet, t]))!.id);
      }
    }
    return { id, satirlar, takvimler };
  };
  const emirAc = async (rota: number, adet: number, teslim: string | null, satir: number | null = null, proje = projeId): Promise<{ emir: number; isler: number[] }> => {
    const isler = (await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${String(rota)}/emre-kopyala`, { projeId: proje, adet, teslim })).isEmriIdleri;
    const emir = (await sahip().tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isler[0]]))!.id;
    if (satir !== null) await sahip().sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satir, emir]);
    return { emir, isler };
  };
  const emriKapat = (emir: number, sonuc: 'iptal' | 'bitti', saglam: number | null = null) => sahip().sorgu(
    sonuc === 'iptal' ? "UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1" : "UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = $2 WHERE id = $1",
    sonuc === 'iptal' ? [emir] : [emir, saglam]);
  const say = (emir: number, is: number, istasyon: number, tur: 'saglam' | 'hurda', adet: number) => sahip().sorgu(
    `INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman, duzeltme, hurda_nedeni_id)
     VALUES ($1, $2, $3, $4, $5, $6, now(), $6 < 0, CASE WHEN $5 = 'hurda' THEN (SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN') END)`, [emir, is, yoneticiId, istasyon, tur, adet]);
  const toplam = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0);
  const talep = (u: KapasiteUrunu | undefined) => (u === undefined ? null : [toplam(u.emirli), toplam(u.acilmamis)]);

  test('boş veri: ürün ve istasyon yok, 12 ay döner; sayı uydurulmaz', async () => {
    const r = await tamam<UrunKapasitesiCevabi>(c.yonetici, 'GET', yol);
    assert.deepEqual([r.urunler, r.istasyonlar, r.aylar.length, r.aylar[0], r.ilkAy], [[], [], 12, buAy, buAy]);
    assert.deepEqual([r.kullanilabilirlik, r.varsayilanOran, r.gizli, r.etkinlik], [0.85, true, [], 'hedef']);
  });

  test('K4, K3, K19: 100 kalem ve 60 emirde talep 100; sayımla yalnız o operasyonun yükü ve hazırlığı düşer; iptalde kalem geri gelir', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const s = await siparisAc([{ malzemeNo: m, miktar: 100 }], gunu(2));
    const once = (await urunu(m))!;
    assert.deepEqual([once.acilmamis[2], talep(once)], [100, [0, 100]]);
    // Emirsiz 100 adet: OP10 60 hazırlık + 200 dk, OP20 500 dk.
    assert.deepEqual(once.oplar.map((x) => [x.tur, x.istasyonId, x.adet[2], x.yukDk[2], x.birimDk]), [['rota', istasyonA, 100, 260, 2], ['rota', istasyonB, 100, 500, 5]]);

    const e = await emirAc(rota, 60, gunu(2), s.satirlar[0]);
    const sonra = (await urunu(m))!;
    assert.deepEqual([talep(sonra), sonra.oplar.length], [[60, 40], 2], 'emrin adımı rotanın satırına yazılır');
    assert.equal(sonra.oplar[1]!.yukDk[2], 500);
    assert.equal(sonra.oplar[0]!.yukDk[2], 60 + 120 + 60 + 80);

    await sahip().sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [e.emir]);
    await say(e.emir, e.isler[0]!, istasyonA, 'saglam', 45);
    const sayildi = (await urunu(m))!;
    assert.equal(sayildi.oplar[0]!.yukDk[2], 30 + 60 + 80, 'OP10: 15 adet, hazırlığı yapılmış');
    assert.equal(sayildi.oplar[1]!.yukDk[2], 500, 'OP20 durur');
    assert.deepEqual(talep(sayildi), [60, 40], 'son adımı işlenmemiş adet hâlâ talep');
    await say(e.emir, e.isler[0]!, istasyonA, 'hurda', 5);
    assert.equal((await urunu(m))!.oplar[0]!.yukDk[2], 20 + 60 + 80, 'hurda kalanı düşürür, hedefi artırmaz');
    await say(e.emir, e.isler[0]!, istasyonA, 'saglam', -45);
    assert.equal((await urunu(m))!.oplar[0]!.adet[2], 55 + 40, 'sayım geri alınınca yük geri gelir');

    await emriKapat(e.emir, 'iptal');
    assert.deepEqual(talep(await urunu(m)), [0, 100]);
  });

  test('K13, K17: biten emir kapanış sağlamıyla düşer; eksik kalan yeniden talep olur; fazla emirde sıfır', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const s = await siparisAc([{ malzemeNo: m, miktar: 100 }], gunu(1));
    const e = await emirAc(rota, 100, gunu(1), s.satirlar[0]);
    assert.deepEqual(talep(await urunu(m)), [100, 0]);
    await emriKapat(e.emir, 'bitti', 95);
    assert.deepEqual(talep(await urunu(m)), [0, 5]);
    await emirAc(rota, 30, gunu(1), s.satirlar[0]);
    assert.deepEqual(talep(await urunu(m)), [30, 0]);
  });

  test('K16: gerçek onayla açılan taslak emirde talep 100 ve taslak 100; planlanınca 100; taslak iptalinde 100', async () => {
    const m = await mamulAc();
    await yururlugeAlinmisRota(m, iki());
    const s = await siparisAc([{ malzemeNo: m, miktar: 100 }], gunu(1), 'taslak');
    assert.equal(await urunu(m), undefined, 'onaysız sipariş talep değildir');
    const surum = (await sahip().tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [s.id]))!.surum;
    const onay = await istek(c.yonetici, 'POST', `/siparisler/${String(s.id)}/onayla`, { surum });
    assert.equal(onay.statusCode, 200, onay.body);
    const emir = (await sahip().sorgu<{ id: number; durum: string }>('SELECT id, durum FROM uretim_emri WHERE siparis_satiri_id = $1', [s.satirlar[0]]));
    assert.deepEqual(emir.map((x) => x.durum), ['taslak'], 'onay taslak emri kendiliğinden açar');
    const taslak = (await urunu(m))!;
    assert.deepEqual([talep(taslak), taslak.taslak, taslak.elleTaslak], [[0, 100], 100, 0]);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [emir[0]!.id]);
    const planli = (await urunu(m))!;
    assert.deepEqual([talep(planli), planli.taslak], [[100, 0], 0]);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [emir[0]!.id]);
    assert.deepEqual(talep(await urunu(m)), [0, 100]);
  });

  test('K5, K11: üç teslim üç aya; geçmiş termin ilk aya gecikmiş; terminsiz ve 12 aydan sonraki hiçbir aya; projeye bağlı kalemsiz emir iki kez sayılmaz', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.PROJE', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    const s = await siparisAc([{ malzemeNo: m, miktar: 100, takvim: [[20, gunu(-2)], [30, gunu(1)], [50, gunu(14)]] }], gunu(1), 'onayli', proje);
    const u = (await urunu(m))!;
    assert.deepEqual([u.acilmamis.slice(0, 3), u.gecikmis, u.sonraki, u.terminsiz], [[20, 30, 0], 20, 50, 0]);
    await emirAc(rota, 40, gunu(1), null, proje);
    const e = (await urunu(m))!;
    assert.deepEqual([e.emirli[1], e.acilmamis.slice(0, 2), e.sonraki], [40, [0, 10], 50]);
    await emirAc(rota, 10, gunu(3), s.satirlar[0], proje);
    await sahip().sorgu('UPDATE uretim_emri SET siparis_takvim_id = $1 WHERE siparis_satiri_id = $2', [s.takvimler[2], s.satirlar[0]]);
    assert.equal((await urunu(m))!.sonraki, 40, 'bağlı emir kendi teslimini düşürür');
    await emirAc(rota, 7, null);
    assert.equal((await urunu(m))!.terminsiz, 7);
  });

  test('K18: ilkAy ileri alınınca ortak ayların talebi, yükü ve kapasitesi aynı; en çok 24 ay ileri, 12 ay geri', async () => {
    const a = await oku();
    const b = await oku({ ilkAy: aydanSonra(buAy, 2) });
    assert.deepEqual([b.aylar.length, b.aylar[0], b.ilkAy], [14, buAy, aydanSonra(buAy, 2)]);
    assert.ok(a.istasyonlar.length > 0);
    assert.deepEqual(b.istasyonlar.map((i) => i.kapasiteDk.slice(0, 12)), a.istasyonlar.map((i) => i.kapasiteDk));
    assert.deepEqual(b.urunler.map((u) => [u.id, u.emirli.slice(0, 12), u.oplar.map((x) => x.yukDk.slice(0, 12))]), a.urunler.map((u) => [u.id, u.emirli, u.oplar.map((x) => x.yukDk)]));
    assert.equal((await tamam<UrunKapasitesiCevabi>(c.yonetici, 'GET', `${yol}?ilkAy=${aydanSonra(buAy, 24)}`)).aylar.length, 36, '36 ay üç takvim okumasıyla');
    for (const [ay, kod] of [[aydanSonra(buAy, 25), 400], [aydanSonra(buAy, -13), 400], [aydanSonra(buAy, -12), 200], ['2027-13', 400]] as const) {
      assert.equal((await istek(c.yonetici, 'GET', `${yol}?ilkAy=${ay}`)).statusCode, kod, ay);
    }
  });

  test('K9, K11: kapasite takvimden; içinde bulunulan ay kalan süre; planlı duruş yalnız kendi ayını düşürür; ay sınırı tesis saatidir', async () => {
    const ay1 = aydanSonra(buAy, 1);
    const simdi = tesisGunBasi(`${ay1}-01`) + 10 * 86_400_000;
    const gunSayisi = (ay: string) => Math.round((tesisGunBasi(`${aydanSonra(ay, 1)}-01`) - tesisGunBasi(`${ay}-01`)) / 86_400_000);
    const a = (await oku({}, simdi)).istasyonlar.find((i) => i.id === istasyonA)!;
    assert.deepEqual([a.takvimDk[0], a.gun[0]], [(gunSayisi(ay1) - 10) * GUN_DK, gunSayisi(ay1) - 10]);
    assert.equal(a.takvimDk[1], gunSayisi(aydanSonra(ay1, 1)) * GUN_DK);
    assert.equal(a.kapasiteDk[1], a.takvimDk[1]! * 0.85);
    // Tesis saatiyle ay sınırına yarım saat kala ay hâlâ önceki aydır; yarım saat sonra yenisidir.
    const sinir = tesisGunBasi(`${aydanSonra(ay1, 1)}-01`);
    const kala = await oku({}, sinir - 1_800_000), sonra = await oku({}, sinir + 1_800_000);
    assert.deepEqual([kala.buAy, sonra.buAy], [ay1, aydanSonra(ay1, 1)]);
    assert.equal(kala.istasyonlar.find((i) => i.id === istasyonA)!.takvimDk[0], 30);
    assert.equal(sonra.istasyonlar.find((i) => i.id === istasyonA)!.takvimDk[0], gunSayisi(aydanSonra(ay1, 1)) * GUN_DK - 30);

    const durus = gunu(3);
    await sahip().sorgu(
      `INSERT INTO vardiya_planli_durus (baslik, kapsam, is_merkezi_id, baslangic, bitis, yazan_id)
       VALUES ('ORN bakım', 'is-merkezi', $1, $2::timestamptz, $3::timestamptz, $4)`,
      [merkezId, new Date(tesisGunBasi(durus)).toISOString(), new Date(tesisGunBasi(durus) + 86_400_000).toISOString(), yoneticiId]);
    const x = (await oku({}, simdi)).istasyonlar.find((i) => i.id === istasyonA)!;
    assert.equal(x.takvimDk[2], a.takvimDk[2]! - GUN_DK);
    assert.equal(x.gun[2], a.gun[2]! - 1);
    assert.deepEqual([x.takvimDk[1], x.takvimDk[3]], [a.takvimDk[1], a.takvimDk[3]]);
    await sahip().sorgu("UPDATE vardiya_planli_durus SET aktif = false, surum = surum + 1 WHERE baslik = 'ORN bakım'");
  });

  test('K14, K8: vardiyası girilmemiş istasyon ve süresi olmayan adım sıfır değildir; rotasız ürün ve elle taslak adıyla döner; fasonda yük yok', async () => {
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ORN-VY', ad: 'ORN vardiyasız', aciklama: null });
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ORN-VY1', ad: 'ORN vardiyasız istasyon', isMerkeziId: merkez.id })).id;
    const mak = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'ORN-VYM', ad: 'ORN makine', istasyonId: ist })).id;
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, [
      yeniAdim({ kaynak: { tur: 'makine', id: mak } }), yeniAdim({ kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, bilesenler: [], terminGun: 7 }),
    ]);
    await siparisAc([{ malzemeNo: m, miktar: 10 }], gunu(1));
    const r = await oku();
    const i = r.istasyonlar.find((x) => x.id === ist)!;
    assert.deepEqual([i.neden, i.takvimsiz, i.kapasiteDk[1], i.gun[1]], ['vardiya-yok', 1, null, null]);
    const u = r.urunler.find((x) => x.id === m)!;
    assert.deepEqual(u.oplar.map((x) => [x.fason, x.terminGun, x.istasyonId, x.adet[1], x.yukDk[1], x.suresizAdet]), [[false, null, ist, 10, 50, 0], [true, 7, null, 10, 0, 0]]);

    const e = await emirAc(rota, 4, gunu(1));
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET birim_sure_dk = NULL WHERE id = $1', [e.isler[0]]);
    const suresiz = (await urunu(m))!.oplar[0]!;
    assert.deepEqual([suresiz.suresizAdet, suresiz.adet[1], suresiz.yukDk[1]], [4, 10, 50]);
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = $1", [e.emir]);
    const t = (await urunu(m))!;
    assert.deepEqual([t.elleTaslak, talep(t)], [4, [0, 10]]);

    const rotasiz = await mamulAc();
    await siparisAc([{ malzemeNo: rotasiz, miktar: 3 }], gunu(1));
    const y = (await urunu(rotasiz))!;
    assert.deepEqual([y.rotaYok, y.oplar, talep(y)], [true, [], [0, 3]]);
  });

  test('bugünkü rotada olmayan operasyon ayrı satırdır ve yükü sayılır; alt parçası üretilen üründe emirsiz adet söylenir; fire yalnız emirsiz adette', async () => {
    const m = await mamulAc();
    const eski = await yururlugeAlinmisRota(m, [yeniAdim({ operasyonTipiId: tip('FRZ'), ad: 'Eski iş', kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 0, birimSureDk: 3 })]);
    await emirAc(eski, 10, gunu(1));
    await yururlugeAlinmisRota(m, [yeniAdim({ ayarSuresiDk: 10, birimSureDk: 2, firePayiYuzde: 5 })]);
    await siparisAc([{ malzemeNo: m, miktar: 95 }], gunu(1));
    const u = (await urunu(m))!;
    assert.deepEqual(u.oplar.map((x) => [x.tur, x.ad, x.adet[1], Math.round(x.yukDk[1]! * 100) / 100]), [['rota', 'Deneme adım', 95, 210], ['eski', 'Eski iş', 10, 30]]);
    const ust = await mamulAc();
    await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: m, miktar: 2, fireYuzde: 0 }] })]);
    await siparisAc([{ malzemeNo: ust, miktar: 6 }], gunu(1));
    assert.equal((await urunu(ust))!.altParcali, 6);
    assert.equal((await urunu(m))!.altParcali, 0);
  });

  test('K15: açık adım kümesi Kokpit\'inkiyle aynı: ürünlerin açık emir adımları planlanacak işlerin istasyonlarını bire bir verir', async () => {
    const r = await oku();
    const isler = (await vt().tx((db) => planlanacakIsler(db, { taslakDahil: false })));
    const beklenen = new Set(isler.map((i) => `${String(i.malzemeNo)}|${String(i.istasyonId)}`));
    const donen = new Set(r.urunler.flatMap((u) => u.oplar.filter((x) => !x.fason && toplam(u.emirli) + u.terminsiz > 0).map((x) => `${String(u.id)}|${String(x.istasyonId)}`)));
    assert.ok(beklenen.size > 0);
    for (const b of beklenen) assert.ok(donen.has(b), b);
  });

  test('K15: partilere dağıtılan emirde talep partilerindir, iki kez sayılmaz; kolu olup kendisi yürüyen emrin yükü durur', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const e = await emirAc(rota, 100, gunu(1));
    const surum = (await sahip().tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.emir]))!.surum;
    await tamam(c.planlama, 'POST', `/adimli-emirler/${String(e.emir)}/partilere-dagit`, { surum, partiler: [{ adet: 60 }, { adet: 40 }] });
    const dagitilmis = (await urunu(m))!;
    assert.deepEqual([talep(dagitilmis), dagitilmis.oplar.map((x) => [x.adet[1], x.yukDk[1]])], [[100, 0], [[100, 2 * 60 + 200], [100, 500]]]);

    const n = await mamulAc();
    const nRota = await yururlugeAlinmisRota(n, iki());
    const ana = await emirAc(nRota, 50, gunu(1)), kol = await emirAc(nRota, 10, gunu(1));
    await sahip().sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [ana.emir, kol.emir]);
    assert.deepEqual((await urunu(n))!.oplar.map((x) => x.adet[1]), [60, 60]);
  });

  test('K20: kalem 200, açık emir 100; emrin ürününden sevk edilen 50 ikinci kez düşmez, emirsiz depodan çıkan 30 düşer', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const s = await siparisAc([{ malzemeNo: m, miktar: 200 }], gunu(1));
    const e = await emirAc(rota, 100, gunu(1), s.satirlar[0]);
    const cik = (kaynak: 'urun' | 'siparis', adet: number) => sahip().sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, satis_siparis_satiri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id)
       VALUES ($1, 'gidis', $2, $3, $4, $5, $6, now(), 'biz', now(), $7)`,
      [kaynak, kaynak === 'urun' ? e.emir : null, kaynak === 'siparis' ? s.satirlar[0] : null, kaynak === 'siparis' ? firmaId : null, m, adet, yoneticiId]);
    await cik('urun', 50);
    assert.deepEqual(talep(await urunu(m)), [100, 100]);
    await cik('siparis', 30);
    assert.deepEqual(talep(await urunu(m)), [100, 70]);
  });

  test('projeye bağlı, siparişe bağlanmamış emir bitince de kalemi karşılar; kapanmış siparişin üretimi yeni siparişten düşülmez', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.PROJE2', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    const s = await siparisAc([{ malzemeNo: m, miktar: 100 }], gunu(1), 'onayli', proje);
    const e = await emirAc(rota, 100, gunu(1), null, proje);
    assert.deepEqual(talep(await urunu(m)), [100, 0]);
    await emriKapat(e.emir, 'bitti', 95);
    assert.deepEqual(talep(await urunu(m)), [0, 5], 'biten emir kapanış sağlamıyla düşer');
    await sahip().sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [s.id]);
    await siparisAc([{ malzemeNo: m, miktar: 40 }], gunu(2), 'onayli', proje);
    assert.deepEqual(talep(await urunu(m)), [0, 40], 'eski üretim kapanan siparişindir');
  });

  test('projenin bağsız emrinden üretilip kalemden sevk edilen adet iki kez düşmez; üretilmemiş adet emirden çıkmış sayılmaz', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const projeAc = async (kod: string) => (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'ORN proje', $2) RETURNING id", [kod, yoneticiId]))!.id;
    const cik = (satir: number, urunNo: number, adet: number) => sahip().sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, satis_siparis_satiri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id)
       VALUES ('siparis', 'gidis', $1, $2, $3, $4, now(), 'biz', now(), $5)`, [satir, firmaId, urunNo, adet, yoneticiId]);
    const proje = await projeAc('ORN.PROJE4');
    const s = await siparisAc([{ malzemeNo: m, miktar: 200 }], gunu(1), 'onayli', proje);
    const e = await emirAc(rota, 100, gunu(1), null, proje);
    await emriKapat(e.emir, 'bitti', 100);
    assert.deepEqual(talep(await urunu(m)), [0, 100]);
    await cik(s.satirlar[0]!, m, 100);
    assert.deepEqual(talep(await urunu(m)), [0, 100], 'biten emrin sevk edilen adedi');
    await cik(s.satirlar[0]!, m, 30);
    assert.deepEqual(talep(await urunu(m)), [0, 70], 'emrin ürettiğinden fazlası eski stoktan çıkmıştır');

    const m2 = await mamulAc();
    const rota2 = await yururlugeAlinmisRota(m2, iki());
    const proje2 = await projeAc('ORN.PROJE5');
    const s2 = await siparisAc([{ malzemeNo: m2, miktar: 200 }], gunu(1), 'onayli', proje2);
    const a = await emirAc(rota2, 100, gunu(1), null, proje2);
    await cik(s2.satirlar[0]!, m2, 40);
    assert.deepEqual(talep(await urunu(m2)), [100, 60], 'açık emir üretmeden çıkan stoktandır');
    await sahip().sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [a.emir]);
    await say(a.emir, a.isler[0]!, istasyonA, 'saglam', 40);
    await say(a.emir, a.isler[1]!, istasyonB, 'saglam', 40);
    assert.deepEqual(talep(await urunu(m2)), [60, 100], 'açık emrin üretip sevk edilen adedi');
  });

  test('5818: müşteriden dönenin yerine açılan emir siparişin istediği adedi karşılamaz, kendi yükü sayılır', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.PROJE6', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    const s = await siparisAc([{ malzemeNo: m, miktar: 100 }], gunu(1), 'onayli', proje);
    const e = await emirAc(rota, 20, gunu(1), null, proje);
    assert.deepEqual(talep(await urunu(m)), [20, 80]);
    await sahip().sorgu('UPDATE uretim_emri SET iade_siparis_satiri_id = $1 WHERE id = $2', [s.satirlar[0], e.emir]);
    assert.deepEqual(talep(await urunu(m)), [20, 100]);
    await emriKapat(e.emir, 'bitti', 20);
    assert.deepEqual(talep(await urunu(m)), [0, 100]);
  });

  test('projeye bağlı telafi emri kalemi ikinci kez karşılamaz', async () => {
    const m = await mamulAc();
    const rota = await yururlugeAlinmisRota(m, iki());
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.PROJE3', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    await siparisAc([{ malzemeNo: m, miktar: 200 }], gunu(1), 'onayli', proje);
    const e = await emirAc(rota, 100, gunu(1), null, proje);
    const t = await emirAc(rota, 5, gunu(1), null, proje);
    await sahip().sorgu("UPDATE uretim_emri SET emir_turu = 'telafi', telafi_kaynak_emir_id = $1 WHERE id = $2", [e.emir, t.emir]);
    assert.deepEqual(talep(await urunu(m)), [105, 100]);
    await emriKapat(e.emir, 'bitti', 95);
    assert.deepEqual(talep(await urunu(m)), [5, 100], 'biten emrin eksiğini telafisi tamamlar');
  });

  test('K6: Gerçekleşen istenince ölçü okunur; iş yapmamış istasyon hedef oranla ve "yetersiz"', async () => {
    const r = await tamam<UrunKapasitesiCevabi>(c.yonetici, 'GET', `${yol}?etkinlik=gerceklesen`);
    assert.equal(r.etkinlik, 'gerceklesen');
    const a = r.istasyonlar.find((i) => i.id === istasyonA)!;
    assert.deepEqual([a.olcum, a.hizOrani], ['yetersiz', 1]);
    assert.equal((await oku()).istasyonlar.find((i) => i.id === istasyonA)!.olcum, null);
  });

  test('insanlı istasyon kişilerin takvimiyle ve payıyla sayılır; kişi yoksa "kaynak-yok"', async () => {
    const ist = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ORN-EL', ad: 'ORN el işi', isMerkeziId: merkezId })).id;
    await sahip().sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [ist]);
    const m = await mamulAc();
    await yururlugeAlinmisRota(m, [yeniAdim({ kaynak: { tur: 'istasyon', id: ist } })]);
    await siparisAc([{ malzemeNo: m, miktar: 10 }], gunu(1));
    const bul = async () => (await oku()).istasyonlar.find((i) => i.id === ist)!;
    const bos = await bul();
    assert.deepEqual([bos.kaynak, bos.neden, bos.kapasiteDk[1]], ['insan', 'kaynak-yok', null]);
    await sahip().sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2020-01-01', 50)", [ist, durum().operatorId]);
    assert.equal((await bul()).neden, 'vardiya-yok', 'vardiyası seçilmemiş kişinin saati bilinmez');
    await sahip().sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [durum().operatorId, durum().tamGun[0]]);
    const dolu = await bul();
    assert.deepEqual([dolu.neden, dolu.kaynakSayisi], [null, 1]);
    assert.ok(dolu.gun[1]! > 27);
    assert.equal(dolu.takvimDk[1], dolu.gun[1]! * (GUN_DK / 2) * 0.5);

    // 5605: vardiyası sonraki ayın 16'sında başlayan kişi o günden önce çalışmaz; takvimin ayrı okunan önceki parçasında da.
    await sahip().sorgu('DELETE FROM vardiya_kisi WHERE kisi_id = $1', [durum().operatorId]);
    assert.equal((await bul()).neden, 'vardiya-yok');
    const ileri = async (gun: string, vardiya: number | null) => sahip().sorgu("INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, 'kisi', $2, NULL, $3, $4)", [gun, durum().operatorId, JSON.stringify(vardiya), yoneticiId]);
    await ileri(gunu(1, 16), durum().tamGun[0]!);
    const ayinGunu = (ay: number) => new Date(Date.UTC(Number(gunu(ay).slice(0, 4)), Number(gunu(ay).slice(5, 7)), 0)).getUTCDate();
    const yari = await bul();
    assert.equal(yari.neden, null);
    assert.deepEqual(yari.takvimDk.slice(0, 3), [0, (ayinGunu(1) - 15) * (GUN_DK / 2) * 0.5, ayinGunu(2) * (GUN_DK / 2) * 0.5]);
    await sahip().sorgu("DELETE FROM vardiya_ileri_degisiklik WHERE tur = 'kisi' AND hedef_id = $1", [durum().operatorId]);
    await sahip().sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [durum().operatorId, durum().tamGun[0]]);

    // Kişileri okuyamayan kişi insanlı istasyonun saatini görmez; tezgâhlınınkini görür.
    const kisisiz = await vt().tx((db) => urunKapasitesi(db, { id: yoneticiId, ad: 'Deneme', islemler: ISLEMLER.filter((x) => !KAYNAK_OKUMA.kisi.includes(x)) }, {}, SIMDI));
    const gizli = kisisiz.istasyonlar.find((i) => i.id === ist)!;
    assert.deepEqual([gizli.neden, gizli.kapasiteDk[1], gizli.takvimDk[1], gizli.kaynakSayisi, kisisiz.gizli], ['yetki', null, null, null, ['kisi']]);
    assert.ok(kisisiz.istasyonlar.find((i) => i.id === istasyonA)!.kapasiteDk[1]! > 0);
  });

  test('K10: planlama okuyan açar, operatör 403, oturumsuz 401; siparişi okuyamayan yalnız emirleri görür; oee okuyamayana Gerçekleşen kapalı; para ve müşteri adı çıkmaz', async () => {
    const m = await mamulAc();
    await yururlugeAlinmisRota(m, iki());
    await siparisAc([{ malzemeNo: m, miktar: 10 }], gunu(1));
    assert.equal((await istek(c.operator, 'GET', yol)).statusCode, 403);
    assert.equal((await istek('', 'GET', yol)).statusCode, 401);
    const tam = await istek(c.yonetici, 'GET', yol);
    assert.equal(tam.statusCode, 200);
    assert.doesNotMatch(tam.body, /Müşteri Gizli|fiyat|ucret|musteri|firma|maliyet/i);

    const rol = (await sahip().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_dar', 'ORN dar') RETURNING id"))!.id;
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [rol]);
    await o.kisiEkle('orndar', rol);
    const dar = await o.girisCerezi('orndar');
    const r = await tamam<UrunKapasitesiCevabi>(dar, 'GET', `${yol}?etkinlik=gerceklesen`);
    assert.ok(r.gizli.includes('siparis'), 'görülemeyen kaynak adıyla döner');
    assert.deepEqual([r.gerceklesenAcik, r.etkinlik, toplam(r.urunler.flatMap((u) => u.acilmamis))], [false, 'hedef', 0]);
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'siparisler.oku'), ($1, 'oee.oku')", [rol]);
    const acik = await tamam<UrunKapasitesiCevabi>(dar, 'GET', yol);
    assert.ok(!acik.gizli.includes('siparis'));
    assert.ok(acik.gerceklesenAcik);
    assert.equal(acik.stokGorunur, false);
    assert.ok(acik.urunler.every((u) => u.serbestStok === null), 'stoğu okuyamayana sıfır yazılmaz');
    assert.ok(toplam(acik.urunler.flatMap((u) => u.acilmamis)) > 0);
  });
});
