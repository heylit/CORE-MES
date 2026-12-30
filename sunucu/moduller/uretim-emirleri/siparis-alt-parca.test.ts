import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kalemAltParcaKarari } from '#paylasilan/alt-parca-karari.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { emirlerinMalzemeIhtiyaci } from './is-emri-servis.ts';

// 5666: siparişten açılan emir rotalı alt parçalarını da taşır. Tarihler sabittir, veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Emir { id: number; ust: number | null; adet: number; teslim: string | null; bagli: boolean; takvim: number | null; ustKayit: boolean; durum: string }

describe('5666 siparişten açılan emirde alt parçalar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaId = 0;
  let makine = 0;
  let tipId = 0;
  let hammadde = 0;
  let sayac = 0;
  const c = { yazan: '', onayci: '' };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) } });
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(cerez, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  const kart = async (tur: 'mamul' | 'hammadde'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornap-${sayac}`, tur, sayac, JSON.stringify({ id: `ornap-${sayac}`, com: { ad: 'Deneme malzeme' } }), yoneticiId]))!.no;
  };
  const adim = (): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tipId, ad: 'Deneme adım', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [],
  });
  interface Kalem { malzemeNo: number; miktar: string; termin: string; takvim?: readonly (readonly [string, string])[]; karsilama?: 'stok'; partiler?: readonly (readonly [EmirTuru, string])[] }
  type Secim = { kalem: number; malzemeNo: number; secim: 'uret' | 'stok' };
  // Sipariş taslak yazılır (takvim satırı adet ve termin; kalem termini en geç satırdır, D1 kuralı), sonra uçtan onaylanır.
  interface Sip { id: number; satirlar: number[]; takvim: number[][]; uyarilar: string[] }
  async function siparisYaz(kalemler: readonly Kalem[]): Promise<Sip> {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, '2026-12-01', '2027-02-01', 20, $3) RETURNING id`, [`ORN-AP-${sayac}`, firmaId, yoneticiId]);
    const satirlar: number[] = [];
    const takvim: number[][] = [];
    for (const [i, k] of kalemler.entries()) {
      const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, termin, karsilama) VALUES ($1, $2, $3, $4, 5, $5, $6) RETURNING id',
        [id, i + 1, k.malzemeNo, k.miktar, k.termin, k.karsilama ?? 'uret']);
      for (const [j, [tur, adet]] of (k.partiler ?? []).entries()) await o().sahip.sorgu('INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, $2, $3, $4)', [satir, j + 1, tur, adet]);
      const idler: number[] = [];
      for (const [j, [adet, termin]] of (k.takvim ?? []).entries()) {
        idler.push(await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satir, j + 1, adet, termin]));
      }
      satirlar.push(satir);
      takvim.push(idler);
    }
    return { id, satirlar, takvim, uyarilar: [] };
  }
  async function onayla(s: Sip, secimler: readonly Secim[] = []): Promise<Sip> {
    const g = { surum: await surum('siparisler_siparis', s.id), ...(secimler.length === 0 ? {} : { altParcaSecimleri: secimler.map((x) => ({ kalemId: s.satirlar[x.kalem], partiId: null, malzemeNo: x.malzemeNo, secim: x.secim })) }) };
    return { ...s, uyarilar: (await tamam<SiparisAyrintisi>(c.yazan, 'POST', `/siparisler/${s.id}/onayla`, g)).acilisUyarilari ?? [] };
  }
  const siparisOnayla = async (kalemler: readonly Kalem[], secimler?: readonly Secim[]): Promise<Sip> => onayla(await siparisYaz(kalemler), secimler);
  const SECIM = `SELECT e.id, e.ust_emir_id AS ust, e.adet, to_char(e.teslim, 'YYYY-MM-DD') AS teslim, e.teslim_bagli AS bagli, e.siparis_takvim_id AS takvim,
                        e.ust_kayit AS "ustKayit", e.durum FROM uretim_emri e`;
  const emirler = (satir: number): Promise<Emir[]> => o().sahip.sorgu<Emir>(`${SECIM} WHERE e.siparis_satiri_id = $1 ORDER BY e.ust_emir_id NULLS FIRST, e.id`, [satir]);
  const acilis = (id: number) => tamam<SiparisAcilisiCevabi>(c.yazan, 'GET', `/uretim-emirleri/siparis-acilisi/${id}`);
  const surum = async (tablo: string, id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>(`SELECT surum FROM ${tablo} WHERE id = $1`, [id]))!.surum;

  before(async () => {
    ortam = await testVeritabaniKur('siparis_alt_parca');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Onaycı', kullaniciAdi: 'onayci', parola: PAROLA }));
    c.yazan = await giris('yonetici');
    c.onayci = await giris('onayci');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const merkez = await tamam<{ id: number }>(c.yazan, 'POST', '/is-merkezleri', { kod: 'ORN-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yazan, 'POST', '/istasyonlar', { kod: 'ORN-I', ad: 'Deneme istasyon', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yazan, 'POST', '/makineler', { kod: 'ORN-M', ad: 'Deneme makine', istasyonId: istasyon })).id;
    const tipler = (await tamam<SeceneklerCevabi>(c.yazan, 'GET', '/rota/secenekler')).operasyonTipleri;
    tipId = (tipler.find((t) => t.kod === 'TRN') ?? tipler[0])!.id;
    hammadde = await kart('hammadde');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });
  type Bilesen = readonly [malzemeId: number, miktar: number, fireYuzde?: number];
  // Rota: her eleman bir adımın girdileridir.
  async function urunAc(adimlar: readonly (readonly Bilesen[])[]): Promise<number> {
    const urun = await kart('mamul');
    const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, {
      surum: 1, aciklama: null, adimlar: adimlar.map((b) => ({ ...adim(), bilesenler: b.map(([malzemeId, miktar, fireYuzde]) => ({ malzemeId, miktar, fireYuzde: fireYuzde ?? 0 })) })),
    });
    await yururlugeAl(id, k.surum);
    return urun;
  }
  async function yururlugeAl(id: number, s: number): Promise<void> {
    const g = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: s });
    await tamam(c.onayci, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
  }
  const parca = (adimSayisi = 2): Promise<number> => urunAc(Array.from({ length: adimSayisi }, (_, i) => (i === 0 ? [[hammadde, 1] as const] : [])));
  // Montaj: ilk adım a1'den 1, ikinci adım a2'den 2 tane alır.
  async function montaj(): Promise<{ a1: number; a2: number; m: number }> {
    const [a1, a2] = [await parca(2), await parca(3)];
    return { a1, a2, m: await urunAc([[[a1, 1]], [[a2, 2]]]) };
  }
  const rotaKalksin = (malzeme: number) => o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli' WHERE malzeme_id = $1 AND durum = 'yururlukte'", [malzeme]);
  const stokGir = (malzemeId: number, miktar: string) => tamam(c.yazan, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
  const adimlari = async (id: number): Promise<string[]> =>
    (await o().sahip.sorgu<{ op: number; dugum: string | null }>('SELECT op_no AS op, dugum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((x) => `${x.dugum ?? '-'}/${String(x.op)}`);
  const sayilar = async (id: number): Promise<Record<string, number>> => {
    const n: Record<string, number> = {};
    for (const a of await adimlari(id)) n[a.split('/')[0]!] = (n[a.split('/')[0]!] ?? 0) + 1;
    return n;
  };
  const ihtiyac = async (id: number): Promise<Map<number, number>> => {
    const l = (await o().vt.tx((db) => emirlerinMalzemeIhtiyaci(db, [id]))).get(id) ?? [];
    const t = new Map<number, number>();
    for (const x of l) t.set(x.malzemeNo, (t.get(x.malzemeNo) ?? 0) + Number(x.brut));
    return t;
  };
  const tekEmir = async (s: { satirlar: number[] }, i = 0): Promise<Emir> => (await emirler(s.satirlar[i]!)).filter((e) => e.durum !== 'iptal')[0]!;
  const siparis = (id: number) => tamam<SiparisAyrintisi>(c.yazan, 'GET', `/siparisler/${id}`);
  const T = '2027-01-20';
  const elleAc = async (urun: number, adet: number, projeId: number) => {
    const r = (await o().sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [urun]))!.id;
    return (await tamam<{ uretimEmriId: number }>(c.yazan, 'POST', `/rota/revizyonlar/${r}/emre-kopyala`, { projeId, adet, teslim: null, taslak: true, cokKatmanli: true })).uretimEmriId;
  };
  // Emrin tamamı: adım, düğüm, dal, çarpan, öncül, girdi ve sabitlenen talimat; kimlik ve tarih girmez.
  const tumEmir = (id: number) => o().sahip.sorgu(
    `SELECT to_jsonb(i) - 'id' - 'uretim_emri_id' - 'surum' - 'olusturma' - 'olusma' - 'guncelleme' AS satir, d.dal, d.adet_carpani,
            (SELECT json_agg(json_build_array(b.malzeme_no, b.miktar, b.fire_yuzde) ORDER BY b.malzeme_no) FROM uretim_emirleri_is_emri_bileseni b WHERE b.is_emri_id = i.id) AS girdi,
            (SELECT json_agg(p.op_no ORDER BY p.op_no) FROM uretim_emirleri_is_emri_onculu x JOIN uretim_emirleri_is_emri p ON p.id = x.oncul_is_emri_id WHERE x.is_emri_id = i.id) AS oncul
       FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [id]);

  test('stok yokken alt parçaların bütün adımları emre girer; emir elle çok katmanlı açılanla aynıdır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    const e = await tekEmir(s);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
    const proje = (await o().sahip.tek<{ p: number }>('SELECT proje_id AS p FROM uretim_emri WHERE id = $1', [e.id]))!.p;
    assert.deepEqual(await tumEmir(e.id), await tumEmir(await elleAc(m, 7, proje)));
  });

  test('stoğu yeten parça emre girmez, montaj adımında girdi kalır; ikisi de yeterse emir tek katmanlıdır', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '7');
    const e = await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]));
    assert.deepEqual(await sayilar(e.id), { '0.2': 3, 0: 2 });
    assert.deepEqual([...await ihtiyac(e.id)].sort(([x], [y]) => x - y), [[hammadde, 14], [a1, 7]].sort(([x], [y]) => x! - y!));
    const iki = await montaj();
    await stokGir(iki.a1, '7');
    await stokGir(iki.a2, '14');
    const s = await siparisOnayla([{ malzemeNo: iki.m, miktar: '7', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(s)).id), s.uyarilar], [{ '-': 2 }, []]);
    assert.deepEqual((await ihtiyac((await tekEmir(s)).id)).get(a2), undefined);
  });

  test('gereken 7: 6 stok yetmez, tamamı üretilir; 7 stok yeter; bitmemiş girişin durumu sayılmaz', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '6');
    await stokGir(a2, '14');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 2 });
    const b = await montaj();
    await stokGir(b.a2, '14');
    await stokGir(b.a1, '7');
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE malzeme_id = $1", [b.a1]);
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: b.m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 2 }, 'kontrol bekleyen giriş serbest değildir');
  });

  test('ikinci sipariş birincinin beklediği stoğu saymaz; birinci iptal edilince yeniden sayar', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const s1 = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    assert.deepEqual(await sayilar((await tekEmir(s1)).id), { '-': 1 });
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '0.1': 2, 0: 1 });
    await tamam(c.yazan, 'POST', `/siparisler/${s1.id}/iptal`, { surum: await surum('siparisler_siparis', s1.id), neden: 'Deneme' });
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]))).id), { '-': 1 });
  });

  test('aynı siparişin kalemleri stoğu sırayla kullanır; stoktan satılan yedek parça da düşülür', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '10');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }, { malzemeNo: m, miktar: '5', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(s, 0)).id), await sayilar((await tekEmir(s, 1)).id)], [{ '-': 1 }, { '0.1': 2, 0: 1 }]);
    const p2 = await parca();
    const m2 = await urunAc([[[p2, 1]]]);
    await stokGir(p2, '10');
    const yedekli = await siparisYaz([{ malzemeNo: p2, miktar: '4', termin: T, karsilama: 'stok' }, { malzemeNo: m2, miktar: '7', termin: T }]);
    const on = await acilis(yedekli.id);
    assert.deepEqual(on.altParcaStogu?.map((x) => [x.malzemeNo, x.serbest, x.bekleyen]), [[p2, 6, 4]], 'önizleme henüz onaylanmamış siparişin stoktan kalemini de düşer');
    await onayla(yedekli);
    assert.deepEqual(await sayilar((await tekEmir(yedekli, 1)).id), { '0.1': 2, 0: 1 });
  });

  test('aynı parça iki adımdaysa gerekenler toplanır; üç katta stoktaki parçanın altı üretilmez', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 3]], [[p, 4]]]);
    await stokGir(p, '6');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '1', termin: T }]);
    assert.deepEqual(await sayilar((await tekEmir(s)).id), { '0.1': 2, '0.2': 2, 0: 2 });
    const alt = await parca();
    const orta = await urunAc([[[alt, 2]]]);
    const ust = await urunAc([[[orta, 1]]]);
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '0.1.1': 2, '0.1': 1, 0: 1 });
    await stokGir(alt, '30');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '0.1': 1, 0: 1 });
    await stokGir(orta, '5');
    assert.deepEqual(await sayilar((await tekEmir(await siparisOnayla([{ malzemeNo: ust, miktar: '5', termin: T }]))).id), { '-': 1 });
  });

  test('gereken, fire ve ondalıkla da emrin malzeme ihtiyacına eşittir', async () => {
    const alt = await urunAc([[[hammadde, 1]]]);
    const orta = await urunAc([[[alt, 3, 7]], []]);
    const m = await urunAc([[[orta, 2, 5]]]);
    const s = await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }]);
    const { dugumler } = (await acilis(s.id)).satirlar[0]!.altParcalar!;
    const gereken = new Map(kalemAltParcaKarari(dugumler, 7, new Map(), new Map()).parcalar.map((x) => [x.malzemeNo, x.gereken]));
    await onayla(s, [{ kalem: 0, malzemeNo: alt, secim: 'stok' }]);
    const e = await tekEmir(s);
    assert.deepEqual(await sayilar(e.id), { '0.1': 2, 0: 1 });
    assert.equal((await ihtiyac(e.id)).get(alt), gereken.get(alt));
    const t = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }], [{ kalem: 0, malzemeNo: orta, secim: 'stok' }]);
    assert.equal((await ihtiyac((await tekEmir(t)).id)).get(orta), gereken.get(orta));
  });

  test('kişinin seçimi varsayılandan önce gelir; yetmeyen stok uyarı olur', async () => {
    const { a1, a2, m } = await montaj();
    await stokGir(a1, '7');
    await stokGir(a2, '3');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }], [{ kalem: 0, malzemeNo: a1, secim: 'uret' }, { kalem: 0, malzemeNo: a2, secim: 'stok' }]);
    assert.deepEqual(await sayilar((await tekEmir(s)).id), { '0.1': 2, 0: 2 });
    assert.deepEqual(s.uyarilar.map((u) => u.replace(/: .* stoktan/, ': KOD stoktan')), ['Kalem 1: KOD stoktan karşılanacak, 11 adet eksik.']);
  });

  test('emre giremeyen alt parça onayı durdurmaz: o kalem tek katmanlı açılır, neden döner', async () => {
    // Üst rota yürürlüğe girdikten sonra alt parçanın rotası yürürlükten kalkmış.
    const [satinAlinan, tam, taslak] = [await kart('hammadde'), await parca(), await parca()];
    const buyuk = await parca();
    const taslakli = await urunAc([[[taslak, 1], [tam, 1]]]);
    await rotaKalksin(taslak);
    const s = await siparisOnayla([
      { malzemeNo: taslakli, miktar: '3', termin: T },
      { malzemeNo: await urunAc([[[buyuk, 1.5]]]), miktar: '4', termin: T },
      { malzemeNo: await urunAc([[[tam, 1], [satinAlinan, 1]]]), miktar: '3', termin: T },
    ]);
    assert.deepEqual([await sayilar((await tekEmir(s, 0)).id), await sayilar((await tekEmir(s, 1)).id), await sayilar((await tekEmir(s, 2)).id)], [{ '-': 1 }, { '-': 1 }, { '0.1': 2, 0: 1 }]);
    assert.equal(s.uyarilar.length, 2, JSON.stringify(s.uyarilar));
    assert.match(s.uyarilar[0]!, /^Kalem 1: \S+ alt parçası emre eklenemedi: rotası yürürlükte değil\.$/);
    assert.match(s.uyarilar[1]!, /^Kalem 2: \S+ alt parçası emre eklenemedi: ürün başına adedi \(1,5\)/);
    await stokGir(taslak, '6');
    const r = await siparisOnayla([{ malzemeNo: taslakli, miktar: '3', termin: T }]);
    assert.deepEqual([await sayilar((await tekEmir(r)).id), r.uyarilar], [{ '0.1': 2, 0: 1 }, []], 'stoğu yeten parçanın rotası sorulmaz');
  });

  test('teslim takvimi: her parti bütün adımları kendi adediyle taşır, elle bölme yine kapalıdır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '90', termin: '2027-02-10', takvim: [['10', '2027-01-10'], ['30', '2027-01-20'], ['50', '2027-02-10']] }]);
    assert.deepEqual(s.uyarilar, []);
    const l = await emirler(s.satirlar[0]!);
    const ana = l.find((e) => e.ust === null)!;
    const p = l.filter((e) => e.ust !== null);
    assert.deepEqual(p.map((e) => [e.adet, e.teslim, e.takvim]), [[10, '2027-01-10', s.takvim[0]![0]], [30, '2027-01-20', s.takvim[0]![1]], [50, '2027-02-10', s.takvim[0]![2]]]);
    for (const e of p) {
      assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
      assert.deepEqual([...await ihtiyac(e.id)], [[hammadde, e.adet * 3]]);
    }
    const bol = await istek(c.yazan, 'POST', `/adimli-emirler/${String(p[1]!.id)}/partilere-dagit`, { surum: await surum('uretim_emri', p[1]!.id), partiler: [{ adet: 10 }, { adet: 20 }] });
    assert.equal(bol.statusCode, 409, bol.body);
    assert.match(bol.body, /Çok katmanlı emir bölünmez/);
    assert.equal(ana.ustKayit, true);
    const tasan = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: '2027-02-10', takvim: [['3.5', '2027-01-10'], ['3.5', '2027-02-10']] }]);
    assert.deepEqual(tasan.uyarilar, ['Kalem 1: teslim takvimi partileri açılamadı (teslim takviminde tam sayı olmayan adet var); emir tek parça kaldı, plan son teslime bakar.']);
    assert.equal((await acilis(tasan.id)).satirlar[0]!.dagitimUyarisi, tasan.uyarilar[0]);
  });

  test('rota sonradan yürürlüğe girince emir alt parçaları ve takvimiyle dolar; engelde tek katmanlı dolar', async () => {
    const p = await parca();
    const bekleyen = async (alt: number, takvim: boolean, kesirli = false) => {
      const urun = await kart('mamul');
      const { id } = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
      const k = await tamam<KomutCevabi>(c.yazan, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar: [{ ...adim(), bilesenler: [{ malzemeId: alt, miktar: kesirli ? 1.5 : 1, fireYuzde: 0 }] }] });
      const s = await siparisOnayla([{ malzemeNo: urun, miktar: '9', termin: '2027-02-10', ...(takvim ? { takvim: [['4', '2027-01-10'], ['5', '2027-02-10']] as const } : {}) }]);
      const e = await tekEmir(s);
      assert.deepEqual(await sayilar(e.id), {});
      await yururlugeAl(id, k.surum);
      return { s, e, urun };
    };
    const a = await bekleyen(p, false);
    const proje = (await o().sahip.tek<{ p: number }>('SELECT proje_id AS p FROM uretim_emri WHERE id = $1', [a.e.id]))!.p;
    assert.deepEqual(await tumEmir(a.e.id), await tumEmir(await elleAc(a.urun, 9, proje)));
    const b = await bekleyen(p, true);
    const partiler_ = (await emirler(b.s.satirlar[0]!)).filter((e) => e.ust !== null);
    assert.deepEqual(partiler_.map((e) => [e.adet, e.teslim]), [[4, '2027-01-10'], [5, '2027-02-10']]);
    assert.deepEqual(await sayilar(partiler_[0]!.id), { '0.1': 2, 0: 1 });
    const d = await bekleyen(await urunAc([[[hammadde, 1]]]), false, true);
    assert.deepEqual(await sayilar(d.e.id), { '-': 1 });
  });

  test('onayı geri alıp yeniden onaylayınca aynı emir bağlanır; stoktan beklenen yetmezse uyarı döner', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    const e = await tekEmir(s);
    const geriAl = async (): Promise<unknown> => tamam(c.yazan, 'POST', `/siparisler/${s.id}/onay-geri-al`, { surum: await surum('siparisler_siparis', s.id), neden: 'Deneme' });
    await geriAl();
    assert.deepEqual((await onayla(s)).uyarilar, []);
    await geriAl();
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 9 WHERE id = $1', [s.satirlar[0]]);
    const son = await onayla(s);
    assert.deepEqual([(await tekEmir(s)).id, (await tekEmir(s)).adet, (await emirler(s.satirlar[0]!)).length, await sayilar(e.id)], [e.id, 9, 1, { '-': 1 }]);
    assert.match(son.uyarilar.join('|'), /^Kalem 1: \S+ stoktan karşılanacak, 2 adet eksik\.$/);
  });

  test('ayar kapalıyken onaylanan siparişte "Eksik emirleri aç" aynı emri açar ve seçimi alır', async () => {
    const { a1, m } = await montaj();
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [yoneticiId]);
    let s: Sip;
    try { s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]); } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.siparis-onayinda-ac'"); }
    assert.equal((await emirler(s.satirlar[0]!)).length, 0);
    const ac = () => istek(c.yazan, 'POST', `/uretim-emirleri/siparis-acilisi/${s.id}/ac`, { altParcaSecimleri: [{ kalemId: s.satirlar[0], partiId: null, malzemeNo: a1, secim: 'stok' }] });
    const cevaplar = await Promise.all([ac(), ac()]);
    assert.deepEqual(cevaplar.map((x) => x.statusCode), [200, 200], cevaplar.map((x) => x.body).join());
    assert.deepEqual([(await emirler(s.satirlar[0]!)).length, await sayilar((await tekEmir(s)).id)], [1, { '0.2': 3, 0: 2 }]);
  });

  test('aynı anda onaylanan iki siparişten yalnız biri stoğa güvenir', async () => {
    const p = await parca();
    const m = await urunAc([[[p, 1]]]);
    await stokGir(p, '7');
    const [a, b] = [await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }]), await siparisYaz([{ malzemeNo: m, miktar: '7', termin: T }])];
    await Promise.all([onayla(a), onayla(b)]);
    const n = [await sayilar((await tekEmir(a)).id), await sayilar((await tekEmir(b)).id)].map((x) => Object.keys(x).length).sort();
    assert.deepEqual(n, [1, 2]);
  });

  test('FAI partisinde alt parça da FAI kuralıyla açılır; önizleme emrin türünü kullanır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '9', termin: T, partiler: [['fai', '1'], ['seri', '8']] }]);
    const l = await emirler(s.satirlar[0]!);
    assert.equal(l.length, 2);
    for (const e of l) assert.deepEqual(await sayilar(e.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });

  test('sipariş adedi artınca açılan ek emir aynı kuralla açılır', async () => {
    const { m } = await montaj();
    const s = await siparisOnayla([{ malzemeNo: m, miktar: '7', termin: T }]);
    // Emir başladığı için büyümez; fark yeni emirdir.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now() WHERE id = $1", [(await tekEmir(s)).id]);
    const x = await siparis(s.id);
    const govde = {
      firmaId: x.firmaId, musteriSiparisNo: x.musteriSiparisNo, siparisTarihi: x.siparisTarihi, termin: x.termin, paraBirimi: x.paraBirimi, kdvOrani: x.kdvOrani, odemeKosulu: x.odemeKosulu, aciklama: x.aciklama,
      cezaOraniGun: x.cezaOraniGun, cezaTavaniOrani: x.cezaTavaniOrani, odemeVadesiGun: x.odemeVadesiGun, surum: x.surum, gerekce: 'Müşteri adedi artırdı',
      satirlar: x.satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar: '12', birimFiyat: k.birimFiyat, termin: k.termin, aciklama: k.aciklama, karsilama: k.karsilama, siparisBirimiId: null, partiler: [] })),
    };
    const sor = await istek(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, govde);
    assert.equal(sor.statusCode, 409, sor.body);
    const ozet = (sor.json() as { ayrinti: { adetEtkisi: { ozet: string } } }).ayrinti.adetEtkisi.ozet;
    await tamam(c.yazan, 'POST', `/siparisler/${s.id}/yeni-surum`, { ...govde, adetOnayi: ozet });
    const l = await emirler(s.satirlar[0]!);
    assert.deepEqual(l.map((e) => e.adet), [7, 5]);
    assert.deepEqual(await sayilar(l[1]!.id), { '0.1': 2, '0.2': 3, 0: 2 });
  });
});
