import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KomutCevabi, RevizyonAyrintisi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { ilkParcaOlculeri } from './ilk-parca-olcusu/servis.ts';
import { isEmriAqlKurallari, isEmriIlkParcaPlanlari } from './studyo.ts';

const PAROLA = 'dogru-parola-1';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

// 4999: kontrol planının proses satırı ve numune planı OP numarasını değil operasyonu izler. Rota gerçek uçlarla yeniden dizilir.
describe('Kalite Merkezi operasyon kimliği (gerçek PostgreSQL, gerçek rota)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let onaylayan = '';
  let yonId = 0;
  let flans = 0;
  let resimId = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = async <T>(url: string): Promise<T> => {
    const r = await app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: yonetici } });
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as T;
  };
  const iste = (url: string, govde: unknown, cerez = yonetici): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
  });
  const yaz = async <T>(url: string, govde: unknown, cerez = yonetici): Promise<T> => {
    const r = await iste(url, govde, cerez);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as T;
  };
  const parca = () => oku<KmStudyoParcaCevabi>(`/kalite-merkezi/studyo/parcalar/${String(flans)}`);
  const opAdi = async (): Promise<Map<number, string | undefined>> => new Map(((await parca()).operasyonlar ?? []).map((x) => [x.opNo, x.ad]));

  type Adim = RevizyonAyrintisi['adimlar'][number];
  const govdeye = (a: Adim) => ({
    opNo: a.opNo, operasyonTipiId: a.operasyonTipi.id, ad: a.ad, kaynak: a.kaynak === null ? null : { tur: a.kaynak.tur, id: a.kaynak.id },
    ayarSuresiDk: a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), birimSureDk: a.birimSureDk === null ? null : Number(a.birimSureDk),
    terminGun: a.terminGun, bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: Number(a.firePayiYuzde), makineKullanimi: a.makineKullanimi,
    enKucukParca: a.enKucukParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca, adaylar: [],
    bilesenler: a.bilesenler.map((b) => ({ malzemeId: b.malzeme.id, miktar: Number(b.miktar), fireYuzde: Number(b.fireYuzde) })), yanUrunler: [],
  });
  // Yürürlükteki rotadan yeni revizyon açar, adımları verilen sıraya dizer ve yürürlüğe alır. Girenler ilk adımda toplanır (rota ilk adımda giren ister).
  async function yenidenDiz(diz: (adimlar: Adim[]) => Adim[]): Promise<void> {
    const rev = (await o().sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [flans]))!.id;
    const t = await yaz<KomutCevabi>(`/rota/urunler/${String(flans)}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: rev } });
    const adimlar = diz((await oku<RevizyonAyrintisi>(`/rota/revizyonlar/${String(t.id)}`)).adimlar);
    const k = await yaz<KomutCevabi>(`/rota/revizyonlar/${String(t.id)}/kaydet`, { surum: t.surum, aciklama: null, adimlar: adimlar.map(govdeye).map((a, i, hepsi) => ({ ...a, bilesenler: i === 0 ? hepsi.flatMap((x) => x.bilesenler) : [] })) });
    const g = await yaz<KomutCevabi>(`/rota/revizyonlar/${String(t.id)}/onaya-gonder`, { surum: k.surum });
    await yaz(`/rota/revizyonlar/${String(t.id)}/onayla`, { surum: g.surum, yururlugeAl: true }, onaylayan);
  }

  before(async () => {
    ortam = await testVeritabaniKur('km_op_kimligi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kop-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    const mudurRolu = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'"))!.id;
    await ortam.vt.tx(async (db) => { await rolAta(db, yonId, await yoneticiOlustur(db, { ad: 'Deneme Müdür', kullaniciAdi: 'kop-mudur', parola: PAROLA }), mudurRolu); });
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      return String(r.headers['set-cookie']).split(';')[0] ?? '';
    };
    yonetici = await giris('kop-yon');
    onaylayan = await giris('kop-mudur');
    flans = (await ortam.vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
    await ortam.sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES (repeat('a', 64), 10, 'pdf', $1)", [yonId]);
    const belge = (await ortam.sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('Deneme resmi', 'teknik-resim', $1) RETURNING id", [yonId]))!.id;
    resimId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id)
       VALUES ($1, 'resim', $2, repeat('a', 64), 'Deneme resmi', $3, $3) RETURNING id`, [flans, belge, yonId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', $2)", [resimId, yonId]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const PROSES = { karakteristik: 'ORN- takım ömrü', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: null };
  const prosesYaz = async (satirlar: readonly object[]): Promise<LightMyRequestResponse> => {
    const r = (await parca()).resimler[0]!;
    return iste(`/kalite-merkezi/studyo/resimler/${String(resimId)}/kontrol-tablosu`, {
      surum: r.kontrolTablosuSurum, planSurum: r.surum, asama: 'seri', tepkiler: [], prosesKarakteristikleri: satirlar.map((x) => ({ ...PROSES, ...x })) });
  };
  const prosesOku = async () => (await parca()).resimler[0]!.prosesKarakteristikleri!.map((x) => [x.operasyonId, x.kayitliOpNo, x.opNo]);
  // İki operasyon yer değiştirmeden önceki hâl: A OP 10, B OP 20. Açık emrin adımları bu numaralarla kalır.
  let opA = 0, opB = 0, acikEmir = 0;

  test('KM-OK1 iki operasyon yer değiştirince proses satırı ve numune planı kendi operasyonunda kalır', async () => {
    const once = await opAdi();
    const [adA, adB] = [once.get(10), once.get(20)];
    assert.ok(adA && adB && adA !== adB, JSON.stringify([...once]));
    const kimlikler = new Map(((await parca()).operasyonlar ?? []).map((x) => [x.opNo, x.operasyonId]));
    [opA, opB] = [kimlikler.get(10)!, kimlikler.get(20)!];
    const y = await prosesYaz([{ operasyonId: opA, kayitliOpNo: 10 }]);
    assert.equal(y.statusCode, 200, y.body);
    await yaz(`/kalite-merkezi/studyo/parcalar/${String(flans)}/numune-planlari/10`, {
      surum: null, operasyonId: opA, kurallar: [
        { kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true },
        { kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' } }] });
    const tekSayi = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const [rev, projeId, makine] = [
      await tekSayi("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [flans]), await tekSayi("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.KOP', 'Deneme proje', $1) RETURNING id", [yonId]),
      await tekSayi("SELECT min(m.id) AS id FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE i.tip = 'talasli' AND m.aktif AND i.aktif")];
    const rotaAdimlari = await o().sahip.sorgu<{ op: number; ad: string; tip: number }>('SELECT op_no AS op, ad, operasyon_tipi_id AS tip FROM rota_adimi WHERE revizyon_id = $1 AND op_no IN (10, 20) ORDER BY sira', [rev]);
    const kisi = (await o().vt.tx((db) => kullaniciYukle(db, yonId)))!;
    acikEmir = (await o().vt.tx((db) => uretimEmriAc(db, kisi, {
      projeId, malzemeNo: flans, adet: 5, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: rotaAdimlari.map((x, i) => ({
        bilesenler: [], sira: i + 1, opNo: x.op, ad: x.ad, operasyonTipiId: x.tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [] })),
    }))).uretimEmriId;
    await yenidenDiz(([a, b, ...kalan]) => [b!, a!, ...kalan]);
    const sonra = await opAdi();
    assert.deepEqual([sonra.get(10), sonra.get(20)], [adB, adA], 'rota yeniden dizildi');
    const p = await parca();
    assert.deepEqual(p.numunePlanlari.map((x) => sonra.get(x.opNo)), [adA], 'numune planı');
    assert.deepEqual(p.resimler[0]!.prosesKarakteristikleri!.map((x) => (x.opNo === null ? null : sonra.get(x.opNo))), [adA], 'proses satırı');
    assert.deepEqual(await prosesOku(), [[opA, 10, 20]], 'kayıtlı numara değişmez, bugünkü numara rotadandır');
  });

  test('KM-OK3 açık emrin adımı eski numarasıyla kalır; ilk parça gereği, AQL ve ölçü beklentisi adımın kendi operasyonundan gelir', async () => {
    const adimlar = await o().sahip.sorgu<{ id: number; emir: number; op: number; k: number }>(
      'SELECT id, uretim_emri_id AS emir, op_no AS op, operasyon_id AS k FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [acikEmir]);
    const [a, b] = [adimlar.find((x) => x.k === opA), adimlar.find((x) => x.k === opB)];
    assert.deepEqual([a?.op, b?.op], [10, 20], 'emir yer değiştirmeden önce açıldı');
    const [ie, ieB] = [a!, b!];
    const adim = [ie, ieB].map((x) => ({ isEmriId: x.id, malzemeNo: flans, opNo: x.op }));
    assert.deepEqual([...await o().vt.tx((db) => isEmriIlkParcaPlanlari(db, adim))].map(([id, p]) => [id, p.ilkParca, p.aql]), [[ie.id, true, true]]);
    assert.deepEqual([...(await o().vt.tx((db) => isEmriAqlKurallari(db, adim))).keys()], [ie.id]);
    const olcu = await o().vt.tx((db) => ilkParcaOlculeri(db, [ie, ieB].map((x) => ({ uretimEmriId: x.emir, isEmriId: x.id, opNo: x.op, malzemeNo: flans }))));
    assert.deepEqual(olcu.map((x) => [x.durum, x.beklenen]), [['eksik', 1], ['plansiz', 0]]);
    // Terminal paketi operasyonun kimliğini taşır; ilk parça işareti adımın kendi operasyonunun planından gelir.
    const paketler = (await oku<{ belgeler: { kimlik: string; govde: { tmi: { operasyonId?: number; opNo: number }; rules?: { q?: { firstPiece?: boolean } } } }[] }>('/arkon/belgeler/pkgs')).belgeler;
    const paket = (k: number) => adimlar.filter((x) => x.k === k).flatMap((x) => paketler.filter((p) => p.kimlik === `tmi-ie-${String(x.id)}`))[0]?.govde;
    assert.deepEqual([opA, opB].map((k) => [paket(k)?.tmi.operasyonId, paket(k)?.tmi.opNo, paket(k)?.rules?.q?.firstPiece]), [[opA, 10, true], [opB, 20, false]]);
  });

  test('KM-OK6 ölçü beklentisi adımın operasyonuna atanmış balon grubundandır; kimliksiz adım numarasını bugün taşıyan operasyonun planını ve grubunu alır', async () => {
    const { sahip } = o();
    await sahip.sorgu("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 2, 'Ø20', '19.95', '20.05', $2)", [resimId, yonId]);
    const grup = (await sahip.tek<{ id: number }>("INSERT INTO kalite_merkezi_balon_grubu (resim_id, ad, guncelleyen_id) VALUES ($1, 'ORN grup', $2) RETURNING id", [resimId, yonId]))!.id;
    await sahip.sorgu('INSERT INTO kalite_merkezi_balon_grubu_uye (grup_id, balon_id) SELECT $1, id FROM kalite_merkezi_balon WHERE resim_id = $2 AND no = 1', [grup, resimId]);
    await sahip.sorgu('INSERT INTO kalite_merkezi_balon_grubu_operasyon (grup_id, resim_id, operasyon_id) VALUES ($1, $2, $3)', [grup, resimId, opA]);
    const adimlar = await sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no IN (10, 20) ORDER BY op_no', [acikEmir]);
    const olcu = async () => (await o().vt.tx((db) => ilkParcaOlculeri(db, adimlar.map((x) => ({ uretimEmriId: acikEmir, isEmriId: x.id, opNo: x.op, malzemeNo: flans }))))).map((x) => [x.durum, x.beklenen]);
    assert.deepEqual(await olcu(), [['eksik', 1], ['plansiz', 0]]);
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = NULL WHERE uretim_emri_id = $1', [acikEmir]);
    assert.deepEqual(await olcu(), [['plansiz', 0], ['eksik', 1]], 'kimliksiz: OP 20 bugün planın operasyonudur');
    await sahip.sorgu('DELETE FROM kalite_merkezi_balon_grubu_operasyon WHERE grup_id = $1', [grup]);
    await sahip.sorgu('DELETE FROM kalite_merkezi_balon_grubu_uye WHERE grup_id = $1', [grup]);
    await sahip.sorgu('DELETE FROM kalite_merkezi_balon_grubu WHERE id = $1', [grup]);
    await sahip.sorgu('DELETE FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 2', [resimId]);
  });

  test('KM-OK4 operasyonu belirsiz eski satır görünür ve kaydedince korunur; yenisi yazılamaz; kişi operasyonu seçince bağlanır', async () => {
    await o().sahip.sorgu('UPDATE kalite_merkezi_proses_karakteristigi SET operasyon_id = NULL WHERE resim_id = $1', [resimId]);
    assert.deepEqual(await prosesOku(), [[null, 10, null]], 'OP 10 bugün var ama satır onun sayılmaz');
    const ayni = await prosesYaz([{ operasyonId: null, kayitliOpNo: 10 }, { operasyonId: opB, kayitliOpNo: 999 }]);
    assert.equal(ayni.statusCode, 200, ayni.body);
    assert.deepEqual(await prosesOku(), [[null, 10, null], [opB, 20, 10]], 'bağlı satırın kayıtlı numarası defterdendir, gövdeden değil');
    const baskaParcanin = (await o().sahip.tek<{ id: number }>('SELECT min(id) AS id FROM rota_op_numarasi WHERE malzeme_id <> $1', [flans]))!.id;
    for (const x of [{ operasyonId: null, kayitliOpNo: 20 }, { operasyonId: baskaParcanin, kayitliOpNo: 10 }]) assert.equal((await prosesYaz([x])).statusCode, 400, JSON.stringify(x));
    assert.equal((await prosesYaz([{ operasyonId: opA, kayitliOpNo: 10 }])).statusCode, 200);
    assert.deepEqual(await prosesOku(), [[opA, 10, 20]]);
  });

  test('KM-OK5 ekran açıkken rota yeniden dizildiyse numune planı başka operasyona yazılmaz', async () => {
    const r = await iste(`/kalite-merkezi/studyo/parcalar/${String(flans)}/numune-planlari/10`, { surum: 1, operasyonId: opA, kurallar: [] });
    assert.equal(r.statusCode, 409, r.body);
    assert.deepEqual((await parca()).numunePlanlari.map((x) => [x.operasyonId, x.opNo, x.surum]), [[opA, 20, 1]]);
  });

  test('KM-OK7 operasyonu bilinmeyen eski plan, numarasını başkası taşımıyorsa numarasıyla durur; kişi o operasyona plan yazınca yerini alır', async () => {
    const { sahip } = o();
    await sahip.sorgu("INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 990, '[]'::jsonb, $2)", [flans, yonId]);
    assert.deepEqual((await parca()).numunePlanlari.map((x) => [x.operasyonId, x.opNo]), [[opA, 20], [null, 990]]);
    await sahip.sorgu('DELETE FROM kalite_merkezi_numune_plani WHERE malzeme_no = $1 AND op_no = 990', [flans]);
    await sahip.sorgu('UPDATE kalite_merkezi_numune_plani SET operasyon_id = NULL WHERE operasyon_id = $1', [opA]);
    const p = await parca();
    assert.deepEqual([p.numunePlanlari, p.bagsizNumunePlanlari?.map((x) => [x.operasyonId, x.opNo])], [[], [[null, 10]]], 'OP 10 bugün başka operasyondur');
    const kurallar = [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }];
    await yaz(`/kalite-merkezi/studyo/parcalar/${String(flans)}/numune-planlari/20`, { surum: null, operasyonId: opA, kurallar });
    const y = await parca();
    assert.deepEqual([y.numunePlanlari.map((x) => [x.operasyonId, x.opNo, x.surum, x.kurallar.length]), y.bagsizNumunePlanlari], [[[opA, 20, 2, 1]], []]);
    const ezme = await iste(`/kalite-merkezi/studyo/parcalar/${String(flans)}/numune-planlari/20`, { surum: null, operasyonId: opA, kurallar: [] });
    assert.equal(ezme.statusCode, 409, 'operasyonu belli plan sürümsüz yazımla ezilmez');
  });

  test('KM-OK2 operasyon rotadan çıkınca planı, onun numarasını alan operasyona geçmez', async () => {
    const once = await opAdi();
    const cikan = once.get(20);
    // Plan OP 20'deki operasyonundur (kayıtlı numarası 10); o çıkınca OP 10'da başka operasyon durur.
    await yenidenDiz((adimlar) => adimlar.filter((a) => a.ad !== cikan));
    const sonra = await opAdi();
    assert.ok(![...sonra.values()].includes(cikan));
    const p = await parca();
    assert.deepEqual(p.numunePlanlari.filter((x) => sonra.has(x.opNo)).map((x) => x.opNo), [], 'numune planı rotadaki hiçbir operasyonda görünmez');
    assert.deepEqual((p.bagsizNumunePlanlari ?? []).map((x) => [x.operasyonId, x.opNo]), [[opA, 10]], 'plan kaybolmaz, bağsız olarak görünür');
    assert.deepEqual(await prosesOku(), [[opA, 10, null]]);
  });
});
