import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { MASRAF_ILETILERI } from './bolunen-masraf-kurallar.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 5462: bölünen talepte teklifin nakliyesi ve masrafı bir kez sayılır; taşıyan parçanın kararı kalkınca kaybolmaz.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma bölünen talepte nakliye ve masraf 5462 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let KATALOG = '';

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });

  type Masraf = Partial<{ nakliye: string; digerMasraf: string; baskaMasraf: string | null; nakliyeDahil: boolean }>;
  // K1 10, K2 4, K3 6 adet. A 9/5/3 TL (mal 128), nakliye 50, diğer masraf 10: bölünmemiş 188. B 12/5/2 TL (mal 152), masrafı mB.
  async function degerlendirmede(mA: Masraf = { nakliye: '50', digerMasraf: '10', nakliyeDahil: false }, mB: Masraf = {}): Promise<{ t: Talep; k: [string, string, string]; a: string; b: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN parçalı talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4'), kalem('ORN-VIDA-6', '6')], teklifIstekleri: [], teklifler: [],
      karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const k = t.kalemler.map((x) => x.id) as [string, string, string];
    const a = { ...teklif(firmaA, 'ORN Tedarik A', [[k[0], '9'], [k[1], '5'], [k[2], '3']]), ...mA };
    const b = { ...teklif(firmaB, 'ORN Tedarik B', [[k[0], '12'], [k[1], '5'], [k[2], '2']]), ...mB };
    return { t: tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a, b] })), k, a: a.id, b: b.id };
  }
  const kararTek = (teklifId: string) =>
    ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-24', ogrenilenler: '', sabitKurlar: [], siparisler: [] });
  const ayir = async (t: Talep, kalan: string[], karar: unknown) =>
    tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/parcali-onaya-gonder`, { ayrilanTalepId: randomUUID(), kalanKalemIdleri: kalan, karar, surum: t.surum }));
  const oku = async (id: string, cerez = c.sa) => tamam<{ talepler: Talep[] }>(await istek(cerez, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;
  const teklifi = (t: Talep, firma: number) => t.teklifler.find((q) => q.firmaId === firma)!;
  const kutular = (t: Talep, firma = firmaA) => { const q = teklifi(t, firma); return [q.nakliye, q.digerMasraf, q.baskaMasraf]; };
  const onayaGonder = async (t: Talep, firma: number) => tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'onayda', karar: kararTek(teklifi(t, firma).id) }));
  const kararVer = async (t: Talep, sonuc: 'onay' | 'ret') =>
    tamam<Talep>(await kaydet(c.mudur, { ...govde(t), ...(sonuc === 'ret' ? { durum: 'degerlendirme' } : {}),
      onaylar: [...t.onaylar, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc, dortGozsuz: false, notlar: sonuc === 'ret' ? 'ORN gerekçe' : '' }] }));
  const iptal = async (t: Talep) => tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
  const geriAl = async (t: Talep) => tamam<{ talep: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/iptali-geri-al`, { surum: t.surum, gerekce: 'ORN geri' })).talep;
  // Parçaların geçerli kararlarındaki tekliflerin toplamı: tedarikçiye ödenecek tutar.
  const odenecek = async (...idler: string[]) => Number((await vt().tx((db) => db.tek<{ t: string }>(
    `SELECT coalesce(sum(satin_alma_teklif_toplami(q.talep_id, q.id)), 0) AS t FROM satin_alma_teklif q JOIN satin_alma_talep t ON t.id = q.talep_id
      WHERE t.id = ANY($1::uuid[]) AND t.durum IN ('onayda', 'siparis_verildi')
        AND (EXISTS (SELECT 1 FROM satin_alma_karar k WHERE k.talep_id = t.id AND k.teklif_id = q.id) OR EXISTS (SELECT 1 FROM satin_alma_karar_kalemi k WHERE k.talep_id = t.id AND k.teklif_id = q.id))`,
    [idler])))!.t);
  const gecmisi = (t: Talep, metin: string) => t.hareketler.filter((h) => h.metin === metin).length;

  test('üç parçaya bölünen talep aynı tedarikçiye giderse karar ve sipariş toplamı bölünmemişle aynı', async () => {
    const { t, k, a } = await degerlendirmede();
    const bir = await ayir(t, [k[1], k[2]], kararTek(a));
    assert.deepEqual([kutular(bir.kaynak), kutular(bir.ayrilan)], [['50', '10', null], ['0', '0', null]]);
    assert.equal(gecmisi(bir.ayrilan, MASRAF_ILETILERI.baskaKararda(t.no)), 1);
    const iki = await ayir(bir.ayrilan, [k[2]], kararTek(teklifi(bir.ayrilan, firmaA).id));
    const uc = await onayaGonder(iki.ayrilan, firmaA);
    assert.equal(await odenecek(t.id, iki.kaynak.id, uc.id), 188);
    const karar = async (id: string) => Number(tamam<{ karar: { tlToplam: string } }>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${id}/degerlendirme`)).karar.tlToplam);
    assert.equal(await karar(t.id) + await karar(iki.kaynak.id) + await karar(uc.id), 188);
    for (const id of [t.id, iki.kaynak.id, uc.id]) {
      const p = await kararVer(await oku(id), 'onay'), q = teklifi(p, firmaA);
      const siparis = { teklifId: q.id, siparisNo: '', siparisTarihi: '2026-11-25', beklenenTeslim: '2026-12-20', teslimYeri: '', tedarikciNotu: '', tedarikciGerekcesi: 'ORN gerekçe' };
      tamam(await istek(c.sa, 'POST', `/satin-alma-talepleri/${id}/siparis-ver`, { siparisler: [siparis], gerekce: '', surum: p.surum,
        paylar: p.kalemler.map((x) => ({ kalemId: x.id, teklifId: q.id, miktar: x.miktar, birimFiyat: q.fiyatlar.find((f) => f.kalemId === x.id)!.birimFiyat, beklenenTeslim: null, notlar: '' })) }));
      assert.equal((await oku(id)).durum, 'siparis_verildi');
    }
    assert.equal(await odenecek(t.id, iki.kaynak.id, uc.id), 188);
  });

  test('kuruşlu masraf bölünürken kuruş kaybolmaz; ilk toplam iki tarafta masraf payıyla, revizyon aynı', async () => {
    const { t, k, a } = await degerlendirmede({ nakliye: '33.3333', digerMasraf: '0.01', baskaMasraf: '7.77', nakliyeDahil: false });
    const r = await ayir(t, [k[2]], kararTek(a));
    const son = await onayaGonder(r.ayrilan, firmaA);
    assert.equal(await odenecek(t.id, son.id), 128 + 33.3333 + 0.01 + 7.77);
    const q = [teklifi(r.kaynak, firmaA), teklifi(r.ayrilan, firmaA)];
    assert.ok(Math.abs(Number(q[0]!.ilkToplam) + Number(q[1]!.ilkToplam) - 169.1133) < 0.001);
    assert.deepEqual(q.map((x) => x.revizyon), [0, 0]);
  });

  test('kalan başka tedarikçiye giderse her tedarikçinin masrafı bir kez sayılır; bölünmüş kararda ikisi de kaynakta kalır', async () => {
    const mB = { nakliye: '20', nakliyeDahil: false };
    const x = await degerlendirmede(undefined, mB);
    const r = await ayir(x.t, [x.k[2]], kararTek(x.a));
    assert.deepEqual([kutular(r.ayrilan)[0], kutular(r.ayrilan, firmaB)[0]], ['0', '20']);
    const son = await onayaGonder(r.ayrilan, firmaB);
    assert.equal(await odenecek(x.t.id, son.id), (90 + 20 + 60) + (12 + 20));
    const y = await degerlendirmede(undefined, mB);
    const bolunmus = { ...kararTek(y.a), mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: y.k[0], teklifId: y.a }, { kalemId: y.k[1], teklifId: y.b }] };
    const p = await ayir(y.t, [y.k[2]], bolunmus);
    assert.deepEqual([kutular(p.ayrilan)[0], kutular(p.ayrilan, firmaB)[0]], ['0', '0']);
  });

  test('nakliye fiyata dahilse ya da masraf yoksa geçmişe masraf satırı yazılmaz', async () => {
    const { t, k, a } = await degerlendirmede({ nakliye: '0', digerMasraf: '0', nakliyeDahil: true });
    const r = await ayir(t, [k[2]], kararTek(a));
    assert.equal(gecmisi(r.ayrilan, MASRAF_ILETILERI.baskaKararda(t.no)), 0);
    assert.equal(teklifi(r.ayrilan, firmaA).nakliyeDahil, true);
  });

  for (const [ad, birak] of [['reddedilir', (t: Talep) => kararVer(t, 'ret')], ['iptal edilir', iptal],
    ['geri çekilir', async (t: Talep) => tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme' }))],
    ['talep onayı kaldırılır', async (t: Talep) => {
      await vt().tx((db) => db.sorgu("INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, notlar) VALUES ($1, 'gonder', $2, ''), ($1, 'onay', $2, '')", [t.id, yoneticiId]));
      tamam(await istek(c.yonetici, 'POST', '/ayarlar/satin-alma.talep-onayi/degistir', { deger: true }));
      try { return tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/onayi-kaldir`, { surum: t.surum, gerekce: 'ORN gerekçe' })); }
      finally { tamam(await istek(c.yonetici, 'POST', '/ayarlar/satin-alma.talep-onayi/degistir', { deger: false })); }
    }]] as const) {
    test(`masrafı taşıyan parça ${ad}: masraf kalana geri geçer, siparişte görünür`, async () => {
      const { t, k, a } = await degerlendirmede();
      const r = await ayir(t, [k[2]], kararTek(a));
      await birak(r.kaynak);
      const kalan = await oku(r.ayrilan.id);
      assert.deepEqual(kutular(kalan), ['50', '10', null]);
      assert.equal(gecmisi(kalan, MASRAF_ILETILERI.geriGeldi), 1);
      assert.ok(kalan.surum > r.ayrilan.surum, 'açık formdaki eski masraf geri yazılamaz');
      assert.equal((await kaydet(c.sa, govde(r.ayrilan))).statusCode, 409);
      const son = await onayaGonder(kalan, firmaA);
      assert.equal(await odenecek(t.id, son.id), 18 + 60);
      const q = teklifi(son, firmaA);
      assert.deepEqual([Number(q.ilkToplam), q.revizyon], [78, 0]);
    });
  }

  test('reddedilen parça yeniden gönderilince masraf iki kararda birden olmaz; hangisi önce giderse o taşır', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    await kararVer(r.kaynak, 'ret');
    const son = await onayaGonder(await oku(r.ayrilan.id), firmaA);
    const kaynak = await oku(t.id);
    assert.deepEqual([kutular(kaynak), kutular(son)], [['0', '0', null], ['50', '10', null]]);
    await onayaGonder(kaynak, firmaA);
    assert.equal(await odenecek(t.id, son.id), 188);
  });

  test('iptali geri alınan parça, masraf bu arada kalanın kararına geçtiyse onu yeniden saymaz', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const iptalli = await iptal(r.kaynak);
    const son = await onayaGonder(await oku(r.ayrilan.id), firmaA);
    const donen = await geriAl(iptalli);
    assert.equal(donen.durum, 'onayda');
    assert.deepEqual(kutular(donen), ['0', '0', null]);
    assert.equal(await odenecek(t.id, son.id), 188);
  });

  test('kalan onaydayken taşıyan parça reddedilirse onaydaki tutar sessizce değişmez, geçmişe uyarı yazılır', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const kalan = await onayaGonder(r.ayrilan, firmaA);
    await kararVer(r.kaynak, 'ret');
    const son = await oku(kalan.id);
    assert.deepEqual([kutular(son), son.surum, gecmisi(son, MASRAF_ILETILERI.sahipsiz(t.no))], [['0', '0', null], kalan.surum, 1]);
    // Kaynak aynı tedarikçiye yeniden giderse masraf yine bir kez sayılır.
    await onayaGonder(await oku(t.id), firmaA);
    assert.equal(await odenecek(t.id, kalan.id), 188);
  });

  test('kişinin ayrı teslimat için yazdığı masraf ezilmez', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const elle = tamam<Talep>(await kaydet(c.sa, { ...govde(r.ayrilan), teklifler: r.ayrilan.teklifler.map((q) => (q.firmaId === firmaA ? { ...q, nakliye: '15' } : q)) }));
    const kalan = await onayaGonder(elle, firmaA);
    assert.deepEqual(kutular(kalan), ['15', '0', null]);
    await kararVer(r.kaynak, 'ret');
    assert.deepEqual(kutular(await oku(kalan.id)), ['15', '0', null]);
  });

  test('ret sonrası bir parçada nakliye değişip iki parça da onaya giderse tutar ezilmez, iki geçmişe de uyarı yazılır', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const kaynak = await kararVer(r.kaynak, 'ret');
    const ucuz = tamam<Talep>(await kaydet(c.sa, { ...govde(kaynak), teklifler: kaynak.teklifler.map((q) => (q.firmaId === firmaA ? { ...q, nakliye: '40' } : q)) }));
    await onayaGonder(ucuz, firmaA);
    const kalan = await onayaGonder(await oku(r.ayrilan.id), firmaA);
    assert.deepEqual([kutular(await oku(t.id)), kutular(kalan)], [['40', '10', null], ['50', '10', null]]);
    assert.deepEqual([gecmisi(await oku(t.id), MASRAF_ILETILERI.farkli(kalan.no)), gecmisi(kalan, MASRAF_ILETILERI.farkli(t.no))], [1, 1]);
  });

  test('iki parça da iptal edilip yalnız masrafsız olan geri alınırsa masraf ona yazılır', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const iptalli = await iptal(r.ayrilan);
    await iptal(r.kaynak);
    assert.deepEqual(kutular(await oku(iptalli.id)), ['0', '0', null]);
    const son = await onayaGonder(await geriAl(iptalli), firmaA);
    assert.deepEqual(kutular(son), ['50', '10', null]);
    assert.equal(await odenecek(t.id, son.id), 78);
  });

  test('iki parça aynı anda onaya giderse masraf tek kararda kalır', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    await kararVer(r.kaynak, 'ret');
    const [x, y] = [await oku(t.id), await oku(r.ayrilan.id)];
    const gonder = (q: Talep) => kaydet(c.sa, { ...govde(q), durum: 'onayda', karar: kararTek(teklifi(q, firmaA).id) });
    const cevaplar = await Promise.all([gonder(x), gonder(y)]);
    // Ötekinin masrafı sıfırlanınca sürümü de ilerler; ikinci gönderim eski sürümle düşer, yeniden okuyup gider.
    assert.deepEqual(cevaplar.map((c2) => c2.statusCode).sort(), [200, 409]);
    const dusen = cevaplar[0]!.statusCode === 409 ? x.id : y.id;
    await onayaGonder(await oku(dusen), firmaA);
    assert.equal(await odenecek(t.id, r.ayrilan.id), 188);
  });

  test('siparişi verilmiş taşıyan parça iptal edilirse masraf açık parçaya geri geçer', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const p = await kararVer(await oku(t.id), 'onay'), q = teklifi(p, firmaA);
    tamam(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [{ teklifId: q.id, siparisNo: '', siparisTarihi: '2026-11-25', beklenenTeslim: '2026-12-20', teslimYeri: '', tedarikciNotu: '', tedarikciGerekcesi: 'ORN gerekçe' }],
      gerekce: '', surum: p.surum,
      paylar: p.kalemler.map((x) => ({ kalemId: x.id, teklifId: q.id, miktar: x.miktar, birimFiyat: q.fiyatlar.find((f) => f.kalemId === x.id)!.birimFiyat, beklenenTeslim: null, notlar: '' })),
    }));
    assert.equal((await iptal(await oku(t.id))).durum, 'iptal');
    assert.deepEqual(kutular(await oku(r.ayrilan.id)).slice(0, 2).map(Number), [50, 10]);
    await onayaGonder(await oku(r.ayrilan.id), firmaA);
    assert.equal(await odenecek(t.id, r.ayrilan.id), 78);
  });

  test('ret sonrası bölünmüş kararla yeniden gönderilen parça masrafı taşır; öteki parça saymaz', async () => {
    const { t, k, a, b } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const x = await kararVer(r.kaynak, 'ret');
    const bolunme = x.kalemler.map((y, i) => ({ kalemId: y.id, teklifId: i === 0 ? a : b }));
    tamam(await kaydet(c.sa, { ...govde(x), durum: 'onayda', karar: { ...kararTek(a), mod: 'bolunmus', teklifId: null, bolunme, gerekce: 'ORN gerekçe' } }));
    await onayaGonder(await oku(r.ayrilan.id), firmaA);
    const masraf = [await oku(t.id), await oku(r.ayrilan.id)].map((y) => Number(teklifi(y, firmaA).nakliye));
    assert.deepEqual(masraf, [50, 0]);
  });

  test('üç parça aynı anda rastgele yürürken masraf iki karara girmez, istekler birbirini kilitlemez', async () => {
    let s = 11;
    const z = (n: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
    for (let i = 0; i < 8; i += 1) {
      const { t, k, a } = await degerlendirmede();
      const r = await ayir(t, [k[1], k[2]], kararTek(a));
      const q = await ayir(r.ayrilan, [k[2]], kararTek(teklifi(r.ayrilan, firmaA).id));
      const idler = [t.id, r.ayrilan.id, q.ayrilan.id];
      for (let j = 0; j < 5; j += 1) {
        const isler = await Promise.all(idler.map(async (id) => {
          const x = await oku(id), n = z(2);
          if (x.durum === 'onayda') return () => kaydet(c.sa, n === 0 ? { ...govde(x), durum: 'iptal', iptalNedeni: 'ORN' } : { ...govde(x), durum: 'degerlendirme' });
          if (x.durum === 'iptal') return () => istek(c.sa, 'POST', `/satin-alma-talepleri/${id}/iptali-geri-al`, { surum: x.surum, gerekce: 'ORN geri' });
          return () => kaydet(c.sa, { ...govde(x), durum: 'onayda', karar: kararTek(teklifi(x, firmaA).id) });
        }));
        const kodlar = (await Promise.all(isler.map((f) => f()))).map((x) => x.statusCode);
        assert.ok(kodlar.every((x) => x === 200 || x === 409), kodlar.join(' '));
        const son = await Promise.all(idler.map((id) => oku(id)));
        assert.ok(son.filter((x) => x.durum === 'onayda' && Number(teklifi(x, firmaA).nakliye) > 0).length <= 1);
      }
    }
  });

  test('teklifi olan parçalar yeniden birleştirilemez: masraf birleşmeyle ikilenmez', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = await ayir(t, [k[2]], kararTek(a));
    const kaynak = await kararVer(r.kaynak, 'ret');
    const kalan = await oku(r.ayrilan.id);
    const c2 = await istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [kaynak.id, kalan.id] });
    assert.equal(c2.statusCode, 422, c2.body);
  });
  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_bolunen_masraf');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-sp-1/kaydet', {
      kayit: { id: 'sa-sp-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SPS-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-sp-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const MALZEME = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-SPS-00001')).malzemeler.find((m) => m.kod === 'HM-SPS-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: MALZEME, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });
});
