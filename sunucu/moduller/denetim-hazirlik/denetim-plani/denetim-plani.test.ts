import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { EksiklerCevabi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { DenetciKademeleriCevabi, DenetimPlani, DenetimPlanlariCevabi } from '#paylasilan/sozlesme/denetim-plani.ts';
import type { SoruListesiCevabi } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import type { IcDenetimCevabi, IcDenetimlerCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { dofBagiKaydet, kisiDepartmaniKaynagiKaydet } from '../ic-denetimler/kaynaklar.ts';
import { icDenetimBaslat, icDenetimBitir, icDenetimCevapla, icDenetimDuzenle, icDenetimIptal, icDenetimPlanla } from '../ic-denetimler/servis.ts';
import { departmanKaynagiKaydet } from '../sorular/kaynaklar.ts';
import { denetimPlanlari, planEksikleri, planOnayla } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const BUGUN = '2031-02-10';
const YOK = { gorulen: null, bakilmamaNedeni: null, sorumluId: null, takipTarihi: null, seviye: null };

describe('yıllık denetim planının onayı ve denetçi kademesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let listeler: [number, number] = [0, 0];
  let bolumler: [number, number] = [0, 0];
  let kapali: number | null = null;
  const kisiler = new Map<string, { id: number; cerez: string }>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const k = (ad: string) => { const x = kisiler.get(ad); if (!x) throw new Error(ad); return x; };
  async function kisiAc(ad: string, islemler: string[]): Promise<void> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, yeni, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    kisiler.set(ad, { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
  }
  const istek = (method: 'GET' | 'POST', yol: string, kim: string, govde?: object, kimlik: string = crypto.randomUUID()) =>
    app.inject({ method, url: `/api/denetim-hazirlik${yol}`, headers: { cookie: k(kim).cerez, 'istek-kimligi': kimlik }, ...(govde ? { payload: govde } : {}) });
  const kisiyle = <T>(ad: string, f: (db: Db, kim: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>) => Promise<T>): Promise<T> =>
    vt().tx(async (db) => f(db, (await kullaniciYukle(db, k(ad).id))!));
  const govde = (planTarihi: string, ek: object = {}) => ({ departmanNo: bolumler[0], listeId: listeler[0], denetciId: k('denetci').id, planTarihi, ...ek });
  const planla = (planTarihi: string, ek: object = {}) => kisiyle('denetci', (db, kim) => icDenetimPlanla(db, kim, govde(planTarihi, ek), BUGUN));
  const duzenle = (d: IcDenetimCevabi, planTarihi: string, ek: object = {}) =>
    kisiyle('denetci', (db, kim) => icDenetimDuzenle(db, kim, d.id, { ...govde(planTarihi, ek), surum: d.surum }));
  const oku = async (yil: number, bugun = BUGUN): Promise<DenetimPlani> => {
    const p = (await vt().tx((db) => denetimPlanlari(db, bugun))).planlar.find((x) => x.yil === yil);
    assert.ok(p, `${String(yil)} planı görünmüyor`);
    return p;
  };
  const onayla = (yil: number, ozet: string, ad = 'mudur', bugun = BUGUN) => kisiyle(ad, (db, kim) => planOnayla(db, kim, yil, ozet, bugun));
  const hata = (neden: string) => (h: { kod?: string; ayrinti?: { neden?: string } }) => { assert.equal(h.kod, 'CAKISMA'); assert.equal(h.ayrinti?.neden, neden); return true; };
  const ozetle = (p: DenetimPlani) => p.fark.map((f) => [f.tur, f.alanlar.map((a) => a.alan)]);

  before(async () => {
    ortam = await testVeritabaniKur('denetim_plani');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const YAZ = ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz'];
    await kisiAc('denetci', YAZ);
    await kisiAc('ikinci', YAZ);
    await kisiAc('mudur', [...YAZ, 'denetim-hazirlik.plan-onayla']);
    await kisiAc('mudur2', ['denetim-hazirlik.oku', 'denetim-hazirlik.plan-onayla']);
    await kisiAc('okur', ['denetim-hazirlik.oku']);
    const bolumAc = async (kimlik: string, ad: string) =>
      (await vt().tek<{ no: number }>('INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, $3, $3) RETURNING no', [kimlik, ad, yoneticiId]))!.no;
    bolumler = [await bolumAc('orn-1', 'Örnek Depo'), await bolumAc('orn-2', 'Örnek Kalite')];
    departmanKaynagiKaydet(async (db) => (await db.sorgu<{ no: number; ad: string }>('SELECT no, ad FROM ik_departman ORDER BY no')).filter((b) => b.no !== kapali));
    kisiDepartmaniKaynagiKaydet(() => Promise.resolve(new Map()));
    dofBagiKaydet.ac(() => Promise.reject(new Error('Bu testte bulgu yok')));
    dofBagiKaydet.durumlar(() => Promise.resolve(new Map()));
    const listeAc = async (): Promise<number> => {
      const l: SoruListesiCevabi = (await istek('POST', '/soru-listeleri', 'denetci', { ad: `Örnek liste ${crypto.randomUUID()}`, departmanNo: null })).json();
      const t: SoruListesiCevabi = (await istek('POST', `/soru-listeleri/${String(l.id)}/taslak`, 'denetci', { surum: l.surum, sorular: [{ metin: 'Örnek soru', maddeler: [{ belge: 'iso9001', madde: '9.2' }] }] })).json();
      assert.equal((await istek('POST', `/soru-listeleri/${String(l.id)}/yayimla`, 'denetci', { surum: t.surum })).statusCode, 200);
      return l.id;
    };
    listeler = [await listeAc(), await listeAc()];
  });
  after(async () => { await ortam?.kaldir(); });

  test('A1, A2, A8, A13, T-c, T-f: kopya değişmez; fark son onaya göredir; taşınan denetim eski yıldan çıkar', async () => {
    const [a, b] = [await planla('2032-03-01'), await planla('2032-05-01')];
    const ilk = await oku(2032);
    assert.deepEqual([ilk.satirlar.length, ilk.onaylar, ilk.engel], [2, [], null]);
    await onayla(2032, ilk.ozet);
    assert.deepEqual([(await oku(2032)).fark, (await oku(2032)).onaylar[0]?.kisi.ad], [[], 'Deneme mudur']);

    const a2 = await duzenle(a, '2033-01-15');
    const c = await planla('2032-06-01', { departmanNo: bolumler[1], listeId: listeler[1] });
    const fark = await oku(2032);
    assert.deepEqual(fark.fark.map((f) => [f.no, f.tur]), [[a.no, 'cikti'], [c.no, 'eklendi']]);
    assert.deepEqual((await oku(2033)).satirlar.map((s) => s.no), [a.no]);
    assert.deepEqual(fark.onaylar[0]?.satirlar.map((s) => [s.no, s.planTarihi]), [[a.no, '2032-03-01'], [b.no, '2032-05-01']]);
    await onayla(2032, fark.ozet, 'mudur2');
    const son = await oku(2032);
    assert.deepEqual([son.fark, son.onaylar.map((o) => [o.sira, o.kisi.ad, o.satirlar.length])], [[], [[2, 'Deneme mudur2', 2], [1, 'Deneme mudur', 2]]]);

    await duzenle(a2, '2032-03-01');
    assert.deepEqual(ozetle(await oku(2032)), [['eklendi', []]], 'fark ikinci onaya göredir');
    assert.deepEqual((await oku(2032)).onaylar[1]?.satirlar.map((s) => s.no), [a.no, b.no]);
  });

  test('T-a, T-b, T-d, T-e: birlikte değişen iki alan birdir, geri dönen sıfırdır; hepsi iptal edilince fark söylenir', async () => {
    const a = await planla('2034-03-01');
    await onayla(2034, (await oku(2034)).ozet);
    const a2 = await duzenle(a, '2034-04-01', { denetciId: k('ikinci').id });
    assert.deepEqual(ozetle(await oku(2034)), [['degisti', ['denetci', 'tarih']]]);
    const a3 = await duzenle(a2, '2034-03-01');
    const donen = await oku(2034);
    assert.deepEqual(donen.fark, []);
    await assert.rejects(onayla(2034, donen.ozet), hata('plan-onayli'));
    const x = await planla('2034-09-01');
    const iptal = (d: IcDenetimCevabi) => kisiyle('denetci', (db, kim) => icDenetimIptal(db, kim, d.id, { neden: 'Örnek neden', surum: d.surum }));
    await iptal(x);
    assert.deepEqual((await oku(2034)).fark, []);
    await iptal(a3);
    const bos = await oku(2034);
    assert.deepEqual([bos.fark.map((f) => [f.no, f.tur]), bos.satirlar.length, bos.onaylar.length], [[[a.no, 'cikti']], 0, 1]);
    await assert.rejects(onayla(2034, bos.ozet), /planlanmış denetim yok/);
  });

  test('A3, A14, T-p: plan değiştiyse onay yazılmaz; denetimin başlaması ve bitmesi onayı bozmaz', async () => {
    const a = await planla('2035-03-01');
    const eski = (await oku(2035)).ozet;
    await planla('2035-04-01');
    await assert.rejects(onayla(2035, eski), hata('plan-degisti'));
    await assert.rejects(onayla(2035, eski), hata('plan-degisti'), 'ikinci basış da görülmemiş planı onaylamaz');
    const gorulen = (await oku(2035)).ozet;
    const s = await kisiyle('denetci', (db, kim) => icDenetimBaslat(db, kim, a.id, a.surum));
    await kisiyle('denetci', (db, kim) => icDenetimCevapla(db, kim, a.id, { soruId: s.sorular[0]!.id, sonuc: 'uygun', ...YOK, surum: 0 }));
    await kisiyle('denetci', (db, kim) => icDenetimBitir(db, kim, a.id, BUGUN));
    await onayla(2035, gorulen);
    assert.deepEqual((await oku(2035)).fark, []);
  });

  test('A4, A17: aynı anda gelen iki onaydan biri yazılır; A15: onay sürerken eklenen denetim "eklendi" görünür', async () => {
    await planla('2036-03-01');
    const { ozet } = await oku(2036);
    const sonuc = await Promise.allSettled([onayla(2036, ozet, 'mudur'), onayla(2036, ozet, 'mudur2')]);
    assert.deepEqual(sonuc.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await oku(2036)).onaylar.length, 1);

    await planla('2037-03-01');
    const gorulen = (await oku(2037)).ozet;
    await kisiyle('denetci', async (db, kim) => {
      await icDenetimPlanla(db, kim, govde('2037-04-01'), BUGUN);
      await onayla(2037, gorulen);
    });
    const son = await oku(2037);
    assert.deepEqual([son.onaylar[0]?.satirlar.length, ozetle(son)], [1, [['eklendi', []]]]);
  });

  test('A16, T-m: bölümün ve listenin adı değişir, bölüm kapanır, onaylayan ayrılır: fark yok, kopya eski adı gösterir', async () => {
    await planla('2038-03-01', { departmanNo: bolumler[1], listeId: listeler[1] });
    await onayla(2038, (await oku(2038)).ozet, 'mudur2');
    const [once] = (await oku(2038)).onaylar[0]!.satirlar;
    await vt().sorgu("UPDATE ik_departman SET ad = 'Örnek Yeni Ad', surum = surum + 1 WHERE no = $1", [bolumler[1]]);
    await vt().sorgu("UPDATE denetim_hazirlik_soru_listesi SET ad = 'Örnek yeni liste', surum = surum + 1 WHERE id = $1", [listeler[1]]);
    kapali = bolumler[1];
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [k('mudur2').id]);
    const p = await oku(2038);
    kapali = null;
    await vt().sorgu('UPDATE kisi SET aktif = true WHERE id = $1', [k('mudur2').id]);
    assert.deepEqual([p.fark, p.onaylar[0]?.satirlar[0], p.onaylar[0]?.kisi.ad, once?.bolum], [[], once, 'Deneme mudur2', 'Örnek Kalite']);
    assert.equal(p.satirlar[0]?.liste, 'Örnek yeni liste');
  });

  test('T-h, T-i: geçmiş yıl onaylanmaz; yılbaşı gecesi yeni yıldır', async () => {
    await planla('2039-03-01');
    const { ozet } = await oku(2039);
    await assert.rejects(onayla(2039, ozet, 'mudur', '2040-01-01'), /2039 yılı geçti/);
    await onayla(2039, ozet, 'mudur', '2039-12-31');
    assert.equal((await oku(2039, '2041-05-01')).onaylar.length, 1, 'onaylı geçmiş yıl okunur kalır');
  });

  test('T-g: onay, kopyası ve kademe veritabanında da değiştirilemez, silinemez, boşaltılamaz', async () => {
    assert.ok((await vt().sorgu('SELECT 1 FROM denetim_hazirlik_plan_onayi_satiri')).length > 0);
    await kademeYaz('denetci', { kisiId: k('okur').id });
    for (const [tablo, sutun] of [['plan_onayi', 'sira = sira'], ['plan_onayi_satiri', 'plan_tarihi = plan_tarihi'], ['denetci_kademesi', 'kademe = kademe']] as const) {
      const t = `denetim_hazirlik_${tablo}`;
      for (const sql of [`UPDATE ${t} SET ${sutun}`, `DELETE FROM ${t}`, `TRUNCATE ${t} CASCADE`]) await assert.rejects(ortam!.sahip.sorgu(sql), /yalnız ekleme yapılır/, sql);
    }
  });

  test('A5, T-n: okuyan planı görür, onaylayamaz; onay uçtan yazılır', async () => {
    const buYil = (await istek('GET', '/denetim-planlari', 'okur')).json<DenetimPlanlariCevabi>();
    const yil = Number(buYil.bugun.slice(0, 4)) + 1;
    await planla(`${String(yil)}-06-01`);
    const l = (await istek('GET', '/denetim-planlari', 'okur')).json<DenetimPlanlariCevabi>();
    const p = l.planlar.find((x) => x.yil === yil)!;
    for (const kim of ['okur', 'denetci']) assert.equal((await istek('POST', `/denetim-planlari/${String(yil)}/onayla`, kim, { ozet: p.ozet })).statusCode, 403, kim);
    const c = await istek('POST', `/denetim-planlari/${String(yil)}/onayla`, 'mudur', { ozet: p.ozet });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<DenetimPlanlariCevabi>().planlar.find((x) => x.yil === yil)?.onaylar.length, 1);
  });

  test('Eksikler: bu yılın onaysız planı, onaydan sonraki fark ve üç yıldır denetlenmeyen bölüm kayıttan gelir', async () => {
    const oncesi = await vt().tx((db) => planEksikleri(db, '2035-03-01'));
    assert.deepEqual([oncesi.onay.onayli, oncesi.onay.basladi, oncesi.onay.fark], [true, true, 0]);
    await planla('2035-10-01');
    assert.equal((await vt().tx((db) => planEksikleri(db, '2035-03-01'))).onay.fark, 1);
    // Bugün biten denetim üç yılı çok aşan günde listelenir; ileri tarihli planı kalmayan bölüm.
    const { bolumler: b } = await vt().tx((db) => planEksikleri(db, '2090-01-01'));
    assert.deepEqual([b.ucYil.map((x) => x.ad), b.kayitsiz], [['Örnek Depo'], ['Örnek Yeni Ad']]);
    const c = await istek('GET', '/eksikler', 'okur');
    assert.equal(c.statusCode, 200, c.body);
    const anahtarlar = c.json<EksiklerCevabi>().satirlar.map((s) => s.anahtar);
    assert.ok(!anahtarlar.includes('defter-okunamadi'), JSON.stringify(anahtarlar));
  });

  const kademeYaz = async (kim: string, ek: object = {}, kimlik?: string) =>
    istek('POST', '/denetci-kademeleri', kim, { kisiId: k('ikinci').id, kademe: 'aday', dayanak: 'Örnek kurs belgesi', gecerlilik: '2026-01-05', ...ek }, kimlik);
  const gecmis = async (ad: string) => (await istek('GET', '/denetci-kademeleri', 'okur')).json<DenetciKademeleriCevabi>().kademeler.find((x) => x.kisi.id === k(ad).id)?.gecmis ?? [];

  test('D4b: kademe değişince eskisi durur, son satır geçerlidir, kaldırma da satırdır; hiçbir seçim engellenmez', async () => {
    const kademeler = async () => (await istek('GET', '/ic-denetimler', 'okur')).json<IcDenetimlerCevabi>().denetciler.find((x) => x.id === k('ikinci').id)?.kademe;
    assert.equal(await kademeler(), null, 'yazılmamış kademe uydurulmaz');
    assert.equal((await kademeYaz('okur')).statusCode, 403);
    const kimlik = crypto.randomUUID();
    assert.equal((await kademeYaz('denetci', {}, kimlik)).statusCode, 200);
    assert.equal((await kademeYaz('denetci', {}, kimlik)).statusCode, 200);
    assert.equal((await gecmis('ikinci')).length, 1, 'aynı basış iki satır olmaz');
    // Aday tek başına denetim planlayıp başlatabilir.
    const d = await planla('2040-03-01', { denetciId: k('ikinci').id });
    assert.equal((await kisiyle('ikinci', (db, kim) => icDenetimBaslat(db, kim, d.id, d.surum))).durum, 'suruyor');
    const ikisi = await Promise.all([kademeYaz('denetci', { kademe: 'ic_denetci' }), kademeYaz('mudur', { kademe: 'bas_denetci' })]);
    assert.deepEqual(ikisi.map((c) => c.statusCode), [200, 200]);
    const [son, ...eski] = await gecmis('ikinci');
    assert.deepEqual([eski.length, eski.at(-1)?.kademe, await kademeler()], [2, 'aday', son?.kademe]);
    assert.equal((await kademeYaz('denetci', { kademe: 'yok', dayanak: 'Örnek görev değişikliği' })).statusCode, 200);
    assert.equal(await kademeler(), 'yok');
  });

  test('D4b: dayanaksız, ileri tarihli ve kapanmış hesaba kademe yazılmaz; kapanan hesabın kademesi adıyla durur', async () => {
    assert.equal((await kademeYaz('denetci', { dayanak: '  ' })).statusCode, 400);
    assert.match((await kademeYaz('denetci', { gecerlilik: '2099-01-01' })).body, /bugünden ileri olamaz/);
    await vt().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [k('ikinci').id]);
    assert.match((await kademeYaz('denetci')).body, /Etkin bir kişi/);
    const l = (await istek('GET', '/denetci-kademeleri', 'okur')).json<DenetciKademeleriCevabi>();
    assert.equal(l.kademeler.find((x) => x.kisi.id === k('ikinci').id)?.kisi.ad, 'Deneme ikinci');
    assert.ok(!l.kisiler.some((x) => x.id === k('ikinci').id));
  });
});
