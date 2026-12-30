// 4889 (kullanıcı kararı "Depo ve istasyon"): fasondaki malzeme serbest değildir, ama açık bir işin adıyla gitmişse yeniden istenmez. Dört hesap aynı
// cevabı verir: satın almaya yazılan ihtiyaç, malzeme ihtiyacı (MRP), emrin malzeme ihtiyacı ve plan motorunun stoğu. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { MalzemeKalaniCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { MalzemeIhtiyaciCevabi, ReceteRotaDurumCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { KaliteDurumu, KonumTuru, StokOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { parcaRevizyonuCozucusu } from '../stok/disari.ts';
import { canliPlanIhtiyaclari } from './plan-ihtiyaci.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { planCozumKaynagi } from './planlama-servis.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

describe('işlerin fasondaki malzemesi ihtiyaç hesaplarında (4889, gerçek PostgreSQL)', () => {
  const { c, tamam, istek, girisCerezi, kisiEkle, kartAc, yeniAdim, isEmirleriAc, yururlugeAlinmisRota, taslaktaOner, durum } = planTestOrtami();
  const sahip = () => durum().ortam!.sahip;
  let sira = 0;

  const canliyaAl = async (p: PlanCevabi): Promise<void> => {
    const surum = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/onaya-gonder`, { surum: p.taslak!.surum })).senaryolar.find((x) => x.id === p.taslak!.id)!.surum;
    const r = await istek(c.mudur, 'POST', `/plan/senaryolar/${p.taslak!.id}/canliya-al`, { surum, cakismalariKabul: true });
    assert.equal(r.statusCode, 200, r.body);
  };
  const emri = async (isEmriId: number): Promise<number> => (await sahip().tek<{ u: number }>('SELECT uretim_emri_id AS u FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.u;
  // `ham`dan 10 (birim x adet) isteyen, canlı plandaki emir.
  const isAc = async (ham: number, adet = 5, birim = 2): Promise<number> => {
    const [is] = await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: birim, fireYuzde: 0 }] })], adet);
    return emri(is!);
  };
  const konum = async (tur: KonumTuru): Promise<number> => {
    const firma = tur !== 'fason' && tur !== 'yolda' ? null
      : (await sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN fason ${String(sira += 1)}`, durum().yoneticiId]))!.id;
    return (await sahip().tek<{ id: number }>(
      `INSERT INTO stok_konum (depo_id, kod, tur, firma_id, bolme_no, kat_no) SELECT id, $1, $2, $3, CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END
         FROM stok_depo WHERE kod = 'ANA' RETURNING id`, [`ORN-DM${String(sira += 1)}`, tur, firma]))!.id;
  };
  const bakiye = async (m: number, konumId: number, fark: number, kalite: KaliteDurumu, parti: number | null = null): Promise<void> => {
    const anahtar = 'malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3 AND parti_id IS NOT DISTINCT FROM $4::bigint';
    const vardi = Number((await sahip().tek<{ m: string }>(`SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE ${anahtar}`, [m, konumId, kalite, parti]))!.m);
    await sahip().sorgu(`DELETE FROM stok_bakiye WHERE ${anahtar}`, [m, konumId, kalite, parti]);
    if (vardi + fark !== 0) await sahip().sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [m, konumId, kalite, parti, vardi + fark]);
  };
  // Fason akışının yazdığı taşıma: işin adıyla (emir null: elle, iş adı olmadan).
  const tasi = async (m: number, kaynak: number, hedef: number, miktar: number, emir: number | null, g: { kalite?: KaliteDurumu; hedefKalite?: KaliteDurumu; parti?: number } = {}): Promise<void> => {
    const kalite = g.kalite ?? 'serbest';
    await sahip().sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id, akis) VALUES ('transfer', pg_current_xact_id(), $3, CASE WHEN $4::int IS NULL THEN NULL ELSE 'fason' END) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kisi_id, uretim_emri_id, kaynak_konum_id, hedef_konum_id, kaynak_kalite_durumu, hedef_kalite_durumu, parti_id, parti_secimi)
       VALUES ('transfer', $1, $2, $3, $4, $5, $6, $7, $8, $9::bigint, CASE WHEN $9::bigint IS NULL THEN NULL ELSE 'kisi' END) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [m, miktar, durum().yoneticiId, emir, kaynak, hedef, kalite, g.hedefKalite ?? kalite, g.parti ?? null]);
    await bakiye(m, kaynak, -miktar, kalite, g.parti ?? null);
    await bakiye(m, hedef, miktar, g.hedefKalite ?? kalite, g.parti ?? null);
  };
  const mrp = async (m: number, cerez = c.planlama) => (await tamam<MrpIhtiyaciCevabi>(cerez, 'GET', '/plan/mrp-ihtiyaci')).satirlar.find((x) => x.malzeme.id === m)!;
  // Motorun okuduğu stok ve ekranın "eldeki" sayısı.
  const motorGirdisi = async (m: number): Promise<{ motorStogu: number | null; eldeki: unknown }> => {
    const simdi = Date.UTC(2026, 10, 2, 9);
    const kaynak = await durum().ortam!.vt.okumaTx((db) => planCozumKaynagi(db, simdi));
    const D = (planGirdisi({ ...kaynak, bugun: new Date(simdi).toISOString().slice(0, 10) }, simdi)!.S as { D: { malzemeler: { kod: string; stok: number | null }[] } }).D;
    return { motorStogu: D.malzemeler.find((x) => x.kod === String(m))!.stok, eldeki: (kaynak.kaynak!.durum as { items: { id: string; stock: unknown }[] }).items.find((x) => x.id === String(m))!.stock };
  };
  // Dört hesabın yeni alımı: [satın alma ihtiyacı, MRP, emirlerin ihtiyacı, motorun stoğundan geriye kalan eksik].
  const alim = async (m: number, emirler: number[], ihtiyac: number): Promise<number[]> => {
    const satinAlma = await durum().ortam!.vt.okumaTx((db) => canliPlanIhtiyaclari(db));
    const emirIhtiyaci = await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', '/recete-rota/malzeme-ihtiyaci');
    return [
      satinAlma.filter((x) => x.malzemeNo === m).reduce((t, x) => t + Number(x.miktar), 0), (await mrp(m)).net ?? 0,
      emirIhtiyaci.emirler.filter((e) => emirler.includes(e.emirId)).flatMap((e) => e.hammadde).filter((h) => h.malzemeNo === m).reduce((t, h) => t + Number(h.alinacak), 0),
      Math.max(0, ihtiyac - ((await motorGirdisi(m)).motorStogu ?? 0)),
    ];
  };

  test('F6, F7, F20, F24, F31: iş için fasona giden malzeme yolda, firmada ve girişte beklerken istenmez; red ve işi kapanan istenir', async () => {
    const ham = await kartAc('hammadde');
    const emir = await isAc(ham);
    await canliyaAl(await taslaktaOner());
    const [raf, yolda, fason, karantina] = [await konum('raf_gozu'), await konum('yolda'), await konum('fason'), await konum('karantina')];
    assert.deepEqual(await alim(ham, [emir], 10), [10, 0, 10, 10], 'stok yokken; kaydı olmayan kartta MRP neti bilinmez');
    await bakiye(ham, raf, 10, 'serbest');
    assert.deepEqual(await alim(ham, [emir], 10), [0, 0, 0, 0]);
    for (const [kaynak, hedef] of [[raf, yolda], [yolda, fason]] as const) {
      await tasi(ham, kaynak, hedef, 10, emir);
      assert.deepEqual(await alim(ham, [emir], 10), [0, 0, 0, 0]);
      const s = await mrp(ham);
      assert.deepEqual([s.serbest, s.disarida, s.net], [0, 10, 0]);
    }
    const satir = (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(emir)}`)).emirler[0]!.hammadde.find((h) => h.malzemeNo === ham)!;
    assert.deepEqual([Number(satir.stoktan), Number(satir.disaridan), Number(satir.alinacak)], [10, 10, 0]);
    assert.deepEqual(await motorGirdisi(ham), { motorStogu: 10, eldeki: 0 }, 'F30: eldeki sayısı şişmez');
    const rol = (await sahip().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_dm_okur', 'test_dm_okur') RETURNING id"))!.id;
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [rol]);
    await kisiEkle('dmokur', rol);
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.malzemeler'), ($1, 'recete-rota.oku')", [rol]);
    const mrpOkur = await mrp(ham, await girisCerezi('dmokur'));
    assert.deepEqual([mrpOkur.serbest, mrpOkur.disarida, mrpOkur.net], [null, null, null], 'F27: stok görmeyen dışarıdaki miktarı da görmez');
    const kalem = (await tamam<ReceteRotaDurumCevabi>(await girisCerezi('dmokur'), 'GET', '/recete-rota/durum')).items!.find((x) => x.id === String(ham))!;
    assert.deepEqual([kalem.stock, 'disarida' in kalem], [null, false]);

    await tasi(ham, fason, karantina, 10, emir, { hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await alim(ham, [emir], 10), [0, 0, 0, 0], 'dönüp karar bekliyor');
    await tasi(ham, karantina, raf, 6, emir, { kalite: 'karar_bekliyor', hedefKalite: 'serbest' });
    await tasi(ham, karantina, karantina, 4, emir, { kalite: 'karar_bekliyor', hedefKalite: 'red' });
    assert.deepEqual(await alim(ham, [emir], 10), [4, 4, 4, 4], 'red parça ihtiyacı yeniden açar');
  });

  test('5195: Planlama ekranının alacağı satın alma ihtiyacıyla aynıdır; girişte bekleyen ve işin adıyla fasonda duran yeniden istenmez', async () => {
    const ham = await kartAc('hammadde');
    const [a, b] = [await isAc(ham), await isAc(ham, 6, 1)];
    await canliyaAl(await taslaktaOner());
    const [raf, fason, krn] = [await konum('raf_gozu'), await konum('fason'), await konum('karantina')];
    await sahip().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ham]);
    const oku = (cerez = c.yonetici) => tamam<MalzemeKalaniCevabi>(cerez, 'GET', '/plan/malzeme-kalani');
    const olc = async (beklenen: [satinAlma: number, serbest: number, yolda: number]): Promise<void> => {
      const { emirler, stok } = await oku();
      assert.deepEqual([a, b].map((e) => emirler![String(e)]), [[{ kod: String(ham), dugum: null, opNo: 10, kalan: 10 }], [{ kod: String(ham), dugum: null, opNo: 10, kalan: 6 }]]);
      const s = stok![String(ham)]!;
      const satinAlma = (await durum().ortam!.vt.okumaTx((db) => canliPlanIhtiyaclari(db))).filter((x) => x.malzemeNo === ham).reduce((t, x) => t + Number(x.miktar), 0);
      assert.deepEqual([satinAlma, s.serbest, s.yolda], beklenen);
      assert.equal(Math.max(0, 16 - s.serbest - s.yolda), satinAlma);
    };
    await olc([16, 0, 0]);
    await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '9', konumId: krn, parti: { tedarikciPartiNo: 'ORN-5195', dokumNo: null, sertifikaNo: null } }] });
    await olc([7, 0, 9]);
    const { konum: kabul, parti } = (await sahip().tek<{ konum: number; parti: number }>('SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1', [ham]))!;
    await tasi(ham, kabul, raf, 9, null, { parti, kalite: 'karar_bekliyor', hedefKalite: 'serbest' });
    await olc([7, 9, 0]);
    await tasi(ham, raf, fason, 5, a, { parti });
    await olc([7, 4, 5]);
    await tasi(ham, raf, fason, 4, null, { parti });
    await olc([11, 0, 5]);
    const rol = (await sahip().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_kalan_okur', 'test_kalan_okur') RETURNING id"))!.id;
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [rol]);
    await kisiEkle('kalanokur', rol);
    assert.deepEqual(await oku(await girisCerezi('kalanokur')), { emirler: null, stok: null }, 'stoğu okuyamayana miktar gitmez');
    await sahip().sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.stok')", [rol]);
    assert.ok((await oku(await girisCerezi('kalanokur'))).emirler !== null);
  });

  test('F10, F11, F12: A işinin malzemesi fasondayken raftaki B işine yeter; iş adı olmadan giden ihtiyacı karşılamaz', async () => {
    const ham = await kartAc('hammadde');
    const [a, b] = [await isAc(ham, 4, 1), await isAc(ham, 4, 1)];
    await canliyaAl(await taslaktaOner());
    const [raf, fason] = [await konum('raf_gozu'), await konum('fason')];
    await bakiye(ham, raf, 8, 'serbest');
    await tasi(ham, raf, fason, 4, a);
    assert.deepEqual(await alim(ham, [a, b], 8), [0, 0, 0, 0]);
    await tasi(ham, raf, fason, 4, null);
    assert.deepEqual(await alim(ham, [a, b], 8), [4, 4, 4, 4]);
  });

  // MRP istasyonu olan emirleri okurdu: sıradaki adımı fason işin ihtiyacı görünmez, dışarıdaki malzemesi öteki işin eksiğini örterdi.
  test('5075: ilk adımı fason ya da kaynaksız işin ihtiyacı dört hesapta da görünür, fasondaki malzemesi başka işin eksiğini örtmez', async () => {
    const ham = await kartAc('hammadde');
    const ilkAdimi = async (kaynak: { tur: 'fason'; id: null } | null) => emri((await isEmirleriAc([
      yeniAdim({ kaynak, ...(kaynak === null ? {} : { ayarSuresiDk: null, birimSureDk: null }), bilesenler: [{ malzemeId: ham, miktar: 2, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] }),
    ], 5))[0]!);
    const eksikEmir = async () => (await tamam<StokOzetiCevabi>(c.yonetici, 'GET', '/stok/ozet')).eksikEmir!;
    const once = await eksikEmir();
    const a = await ilkAdimi({ tur: 'fason', id: null });
    assert.equal(await eksikEmir(), once + 1, 'stok panosunun eksik emir sayısı');
    const b = await isAc(ham);
    const [raf, fason] = [await konum('raf_gozu'), await konum('fason')];
    assert.deepEqual([(await mrp(ham)).brut, (await mrp(ham)).emirler.length], [20, 2]);
    await bakiye(ham, raf, 10, 'serbest');
    await tasi(ham, raf, fason, 10, a);
    assert.equal((await mrp(ham)).net, 10, 'B işinin 10\'u alınır');
    assert.deepEqual((await alim(ham, [a, b], 20)).slice(1), [10, 10, 10]);
    // Gönderim firmadakini işe ayırır (5464); ihtiyaç iki kez karşılanmış ya da açılmış sayılmaz.
    await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 10)', [ham, a]);
    assert.deepEqual((await alim(ham, [a, b], 20)).slice(1), [10, 10, 10]);
    await ilkAdimi(null);
    assert.equal((await mrp(ham)).net, 20, 'kaynağı seçilmemiş iş');
  });

  test('F29: satın alınıp fasona giden ve dönüşte karar bekleyen lot bir kez sayılır (4890 girişte bekleyeni ayrıca sayar)', async () => {
    const ham = await kartAc('hammadde');
    const emir = await isAc(ham, 10);
    await canliyaAl(await taslaktaOner());
    const [raf, fason, krn] = [await konum('raf_gozu'), await konum('fason'), await konum('karantina')];
    await sahip().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ham]);
    await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', konumId: krn, parti: { tedarikciPartiNo: 'ORN-F29', dokumNo: null, sertifikaNo: null } }] });
    const gelen = (await sahip().sorgu<{ konum: number; parti: number; q: KaliteDurumu; m: string }>(
      'SELECT konum_id AS konum, parti_id::int AS parti, kalite_durumu AS q, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [ham]));
    assert.deepEqual(gelen.map((x) => [x.q, Number(x.m)]), [['karar_bekliyor', 10]]);
    const { konum: kabul, parti } = gelen[0]!;
    const satinAlma = async () => (await alim(ham, [emir], 20))[0];
    assert.equal(await satinAlma(), 10, 'girişte bekleyen');
    await tasi(ham, kabul, raf, 10, null, { parti, kalite: 'karar_bekliyor', hedefKalite: 'serbest' });
    await tasi(ham, raf, fason, 10, emir, { parti });
    assert.deepEqual(await alim(ham, [emir], 20), [10, 10, 10, 10]);
    await tasi(ham, fason, krn, 10, emir, { parti, hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await alim(ham, [emir], 20), [10, 10, 10, 10]);
  });

  test('F21: muadilin ve açılan yarı mamulün ağacındaki kartın fasondaki malzemesi satın alma ihtiyacında ve MRP\'de sayılır', async () => {
    const [ham, es] = [await kartAc('hammadde'), await kartAc('hammadde')];
    await sahip().sorgu('INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) SELECT x, $1, (SELECT min(id) FROM kisi) FROM unnest($2::int[]) x', [Math.min(ham, es), [ham, es]]);
    const emir = await isAc(ham);
    const [yari, agacHami] = [await kartAc('yarimamul'), await kartAc('hammadde')];
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: agacHami, miktar: 1, fireYuzde: 0 }] })]);
    const ana = await isAc(yari);
    await canliyaAl(await taslaktaOner());
    const [raf, fason] = [await konum('raf_gozu'), await konum('fason')];
    const ihtiyac = async (m: number) => {
      const satinAlma = await durum().ortam!.vt.okumaTx((db) => canliPlanIhtiyaclari(db));
      return [satinAlma.filter((x) => x.malzemeNo === m).reduce((t, x) => t + Number(x.miktar), 0), (await mrp(m)).net];
    };
    await bakiye(yari, raf, 0.001, 'serbest');
    await bakiye(es, raf, 10, 'serbest');
    await bakiye(agacHami, raf, 10, 'serbest');
    assert.deepEqual([await ihtiyac(ham), (await ihtiyac(agacHami))[1]], [[0, 0], 0]);
    await tasi(es, raf, fason, 10, emir);
    await tasi(agacHami, raf, fason, 10, ana);
    assert.deepEqual([await ihtiyac(ham), await ihtiyac(agacHami)], [[0, 0], [0, 0]]);
  });

  test('F28: fasondaki eski revizyon yarı mamul ihtiyacı karşılamaz', async () => {
    const [ym, mamul] = [await kartAc('yarimamul'), await kartAc('mamul')];
    await yururlugeAlinmisRota(ym, [yeniAdim()]);
    const rota = await yururlugeAlinmisRota(mamul, [yeniAdim({ bilesenler: [{ malzemeId: ym, miktar: 1, fireYuzde: 0 }] })]);
    const { isEmriIdleri } = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${String(rota)}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null });
    const emir = await emri(isEmriIdleri[0]!);
    const [raf, fason] = [await konum('raf_gozu'), await konum('fason')];
    const lot = (await sahip().tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, lot_no, acan_kisi_id, parca_revizyonu) VALUES ($1, 'ORN-DM', 'ORN-DM', $2, 'B') RETURNING id::int AS id", [ym, durum().yoneticiId]))!.id;
    await bakiye(ym, raf, 10, 'serbest', lot);
    await tasi(ym, raf, fason, 10, emir, { parti: lot });
    const oku = async (yururlukte: string) => {
      parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, yururlukte])));
      try { const s = await mrp(ym); return [s.serbest, s.disarida, s.net]; } finally { parcaRevizyonuCozucusu(async () => new Map()); }
    };
    assert.deepEqual([await oku('B'), await oku('C')], [[0, 10, 0], [0, 0, 10]]);
  });

  test('5151 A9: rafta, fasonda ya da girişte karar bekleyen eski revizyon yarı mamul satın almada da karşılamaz, hammaddesi istenir', async () => {
    const [ham, ym, mamul] = [await kartAc('hammadde'), await kartAc('yarimamul'), await kartAc('mamul')];
    await yururlugeAlinmisRota(ym, [yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 2, fireYuzde: 0 }] })]);
    const rota = await yururlugeAlinmisRota(mamul, [yeniAdim({ bilesenler: [{ malzemeId: ym, miktar: 1, fireYuzde: 0 }] })]);
    const { isEmriIdleri } = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${String(rota)}/emre-kopyala`, { projeId: durum().denemeProjeId, adet: 10, teslim: null });
    const emir = await emri(isEmriIdleri[0]!);
    await canliyaAl(await taslaktaOner());
    const [raf, fason, krn] = [await konum('raf_gozu'), await konum('fason'), await konum('karantina')];
    await sahip().sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ym]);
    await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ym, miktar: '10', konumId: krn, parti: { tedarikciPartiNo: 'ORN-A9', dokumNo: null, sertifikaNo: null } }] });
    const g = (await sahip().tek<{ konum: number; parti: number }>('SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [ym]))!;
    const ihtiyac = async (parti: string | null, yururlukte: string) => {
      await sahip().sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
      await sahip().sorgu('UPDATE stok_parti SET parca_revizyonu = $2 WHERE id = $1', [g.parti, parti]);
      await sahip().sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER');
      parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.filter((id) => id === ym).map((id) => [id, yururlukte])));
      try { return (await durum().ortam!.vt.tx((db) => canliPlanIhtiyaclari(db))).find((x) => x.malzemeNo === ham)?.miktar ?? 0; } finally { parcaRevizyonuCozucusu(async () => new Map()); }
    };
    const uc = async () => [await ihtiyac('B', 'b '), await ihtiyac(null, 'C'), await ihtiyac('B', 'C')];
    assert.deepEqual(await uc(), [0, 0, 20], 'girişte karar bekliyor');
    await tasi(ym, g.konum, raf, 10, null, { parti: g.parti, kalite: 'karar_bekliyor', hedefKalite: 'serbest' });
    assert.deepEqual(await uc(), [0, 0, 20], 'rafta');
    await tasi(ym, raf, fason, 10, emir, { parti: g.parti });
    assert.deepEqual(await uc(), [0, 0, 20], 'fasonda');
  });

  // 5459: hem bizim hem müşterinin malı olabilen kartta başkasının lotu işin ihtiyacını karşılamaz.
  describe('müşterinin lotu', () => {
    const firma = async (): Promise<number> => (await sahip().tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(sira += 1)}`, durum().yoneticiId]))!.id;
    const musterisi = async (emir: number, f: number): Promise<void> => {
      const p = (await sahip().tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.DP${String(sira += 1)}`, f, durum().yoneticiId]))!.id;
      await sahip().sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [emir, p]);
    };
    const kart = async (f: number): Promise<number> => {
      const ham = await kartAc('hammadde');
      await sahip().sorgu(`UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', COALESCE(kayit -> 'g', '{}'::jsonb) || '{"tedarik": ["Satın alma", "Müşteri malzemesi"]}') WHERE no = $1`, [ham, f]);
      return ham;
    };
    const lot = async (ham: number, miktar: string, sahipFirmaId: number | null, konumId: number): Promise<number> => {
      await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', sahipFirmaId, satirlar: [{ malzemeId: ham, miktar, konumId }] });
      return (await sahip().tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [ham]))!.id;
    };
    // Satın almaya yazılan ihtiyaç, MRP neti, emirlerin ihtiyacı ve planlama ekranının (kalan eksi stok) alacağı.
    const alinacak = async (m: number, emirler: number[]): Promise<number[]> => {
      const l = await alim(m, emirler, 0);
      const { emirler: kalan, stok } = await tamam<MalzemeKalaniCevabi>(c.yonetici, 'GET', '/plan/malzeme-kalani');
      const s = stok![String(m)] ?? { serbest: 0, yolda: 0 };
      const ihtiyac = emirler.flatMap((e) => kalan![String(e)] ?? []).filter((x) => x.kod === String(m)).reduce((t, x) => t + x.kalan, 0);
      return [...l.slice(0, 3), Math.max(0, ihtiyac - s.serbest - s.yolda)];
    };

    test("elde 40 bizim, 60 A'nın: B'nin 100'ü 60 ister, A'nın 100'ü istemez, ikisi birden toplam 100 ister; hesabın sırası sonucu değiştirmez", async () => {
      const [a, b] = [await firma(), await firma()];
      const raf = await konum('raf_gozu');
      const hesap = async (sahipler: readonly number[]): Promise<{ ham: number; emirler: number[] }> => {
        const ham = await kart(a);
        const emirler: number[] = [];
        for (const f of sahipler) { const e = await isAc(ham, 50, 2); await musterisi(e, f); emirler.push(e); }
        await canliyaAl(await taslaktaOner());
        await lot(ham, '40', null, raf);
        await lot(ham, '60', a, raf);
        return { ham, emirler };
      };
      for (const [sahipler, beklenen] of [[[b], 60], [[a], 0], [[a, b], 100], [[b, a], 100]] as const) {
        const { ham, emirler } = await hesap(sahipler);
        assert.deepEqual(await alinacak(ham, emirler), [beklenen, beklenen, beklenen, beklenen], JSON.stringify(sahipler.map((x) => (x === a ? 'A' : 'B'))));
        const satir = await mrp(ham);
        assert.deepEqual([satir.serbest, satir.musterinin, satir.brut], [100, 60, 100 * sahipler.length]);
        const g = await motorGirdisi(ham);
        assert.equal(g.motorStogu, 40, 'plan yalnız bizim stoğu ortak sayar');
      }
    });

    test("A'nın işiyle fasona giden A'nın malı B'nin ihtiyacını karşılamaz", async () => {
      const [a, b] = [await firma(), await firma()];
      const ham = await kart(a);
      const [ea, eb] = [await isAc(ham, 30, 2), await isAc(ham, 30, 2)];
      await musterisi(ea, a);
      await musterisi(eb, b);
      await canliyaAl(await taslaktaOner());
      const [raf, fason] = [await konum('raf_gozu'), await konum('fason')];
      const parti = await lot(ham, '100', a, raf);
      await tasi(ham, raf, fason, 60, ea, { parti });
      assert.deepEqual(await alinacak(ham, [ea, eb]), [60, 60, 60, 60]);
    });

    test('bütün miktarı müşterinin olan kart eskisi gibi hesaplanır', async () => {
      const a = await firma(), ham = await kart(a), raf = await konum('raf_gozu');
      const e = await isAc(ham, 50, 2);
      await musterisi(e, a);
      await canliyaAl(await taslaktaOner());
      await lot(ham, '60', a, raf);
      await sahip().sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{g,tedarik}', '["Müşteri malzemesi"]') WHERE no = $1`, [ham]);
      assert.deepEqual(await alinacak(ham, [e]), [40, 40, 40, 40]);
      assert.equal((await mrp(ham)).musterinin, undefined);
    });
  });
});
