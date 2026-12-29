import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, DisOperasyonlarCevabi, EmirOnerileriCevabi, FasonOnTalep, OnTalepleriCevabi, PlanOnTalep, TaleplerimCevabi, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { planIhtiyaciCozucusu, planIhtiyaclariniYaz, planlananGidisCozucusu } from './disari.ts';
import { planlananGidisCozucusuKaydet } from './servis.ts';
import { planIhtiyaclariOku } from './sorgular.ts';
import { ILETILER } from './kurallar.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';

describe('satin-alma fason ön talep (898 a, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let cerezYonetici = '';
  let cerezTalep = '';
  let cerezYalnizTalep = '';
  let cerezOkur = '';
  let cerezSatinAlma = '';
  let firmaId = 0;
  let parcaNo = 0;
  let tipId = 0;
  let istasyonId = 0;
  let acik = 0;
  let acikEmir = 0;
  let gonderilmis = 0;
  let digerEmir = 0;

  const giris = async (k: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const kisiKur = async (kullaniciAdi: string, islemler: readonly string[]): Promise<string> => {
    const sahip = ortam!.sahip;
    const yoneticiRolu = (await sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!;
    const gecici = (await sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]))!;
    for (const islem of islemler) await sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await ortam!.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
    });
    return giris(kullaniciAdi);
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: object) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' ? { 'istek-kimligi': crypto.randomUUID() } : {}) },
    ...(govde === undefined ? {} : { payload: govde }),
  });
  const tumu = async (cerez = cerezTalep): Promise<OnTalepleriCevabi> => {
    const r = await istek(cerez, 'GET', '/satin-alma-on-talepleri');
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const onTalepler = async (cerez = cerezTalep) => {
    const c = await tumu(cerez);
    return { ...c, onTalepler: c.onTalepler.filter((x): x is FasonOnTalep => x.kaynak === 'fason') };
  };
  const planlar = async () => (await tumu()).onTalepler.filter((x): x is PlanOnTalep => x.kaynak === 'plan');
  const hizmetTalebi = (kalemler: object[], uretimEmriId: number | null = null) => ({
    kategori: 'Kalite', id: crypto.randomUUID(), tur: 'hizmet', ihtiyacTarihi: null, aciklama: '', uretimEmriId, kalemler,
  });
  const fasonKalemi = (ek: object = {}) => ({ ad: 'Deneme ısıl işlem', birim: 'adet', miktar: '12', ...ek });

  // Fason iş emri doğrudan yazılır: emir ve rota akışı bu testin konusu değildir (fason-sure.test.ts ile aynı kalıp).
  async function fasonIsEmri(g: { durum?: string; teslim?: string | null; gonderilen?: number; donen?: number }): Promise<{ isEmriId: number; emirId: number }> {
    const sahip = ortam!.sahip;
    const e = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no, teslim, iptal)
       VALUES ('P-OT', 'Deneme parça', 12, $1, $2, $3, $4, $5, CASE WHEN $3 = 'iptal' THEN now() END) RETURNING id`,
      [istasyonId, yoneticiId, g.durum ?? 'planli', parcaNo, g.teslim ?? null]))!;
    const ie = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun) VALUES ($1, 1, 30, $2, 'Deneme fason', $3, 4) RETURNING id",
      [e.id, tipId, firmaId]))!;
    if (g.gonderilen) {
      await sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', $2, $3, now())", [ie.id, g.gonderilen, yoneticiId]);
    }
    if (g.donen) {
      await sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman) VALUES ($1, 'donus', $2, 0, $3, now())", [ie.id, g.donen, yoneticiId]);
    }
    return { isEmriId: ie.id, emirId: e.id };
  }

  before(async () => {
    // 4890: bu dosyada ihtiyaç testin yazdığı listedir; canlı plandan okuma plan/on-talep-stok.test.ts'tedir.
    planIhtiyaciCozucusu(planIhtiyaclariOku);
    ortam = await testVeritabaniKur('satin_alma_on_talep');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    cerezYonetici = await giris('yonetici');
    cerezTalep = await kisiKur('talep', ['satin-alma.talep-ac', 'satin-alma.on-talep']);
    cerezYalnizTalep = await kisiKur('yalniztalep', ['satin-alma.talep-ac']);
    cerezOkur = await kisiKur('okur', ['satin-alma.oku']);
    cerezSatinAlma = await kisiKur('satinalma', ['satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.on-talep']);
    const firma = await istek(cerezYonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Fason A', tur: 'tedarikci' });
    assert.equal(firma.statusCode, 200, firma.body);
    firmaId = (firma.json() as { firma: { id: number } }).firma.id;
    const ayar = await istek(cerezYonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } });
    assert.equal(ayar.statusCode, 200, ayar.body);
    const kart = await istek(cerezYonetici, 'POST', '/malzeme-katalogu-kartlari/ot-kart-1/kaydet', {
      kayit: { id: 'ot-kart-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SAT-00001', ad: 'Deneme mil', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|on-talep|ot-kart-1', mukerrer_gerekcesi: null }, surum: null,
    });
    assert.equal(kart.statusCode, 200, kart.body);
    parcaNo = (await ortam.sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'ot-kart-1'"))!.no;
    tipId = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('OTM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('OTI', 'Deneme istasyon', $1, true) RETURNING id", [im!.id]))!.id;
    ({ isEmriId: acik, emirId: acikEmir } = await fasonIsEmri({ teslim: '2026-11-03' }));
    gonderilmis = (await fasonIsEmri({ gonderilen: 3, donen: 1 })).isEmriId;
    await fasonIsEmri({ durum: 'iptal' });
    await fasonIsEmri({ durum: 'taslak', teslim: '2026-10-01' });
    digerEmir = (await fasonIsEmri({})).emirId;
  });
  after(async () => { await ortam?.kaldir(); });

  test('talep açabilen açık, bağsız fason adımları görür (3918 b: siparişsiz gönderilmiş dahil); satın almayı yalnız okuyan ve oturumsuz göremez', async () => {
    const l = await onTalepler();
    const ilk = l.onTalepler.find((x) => x.isEmriId === acik);
    assert.deepEqual(ilk && [ilk.kaynak, ilk.uretimEmriId, ilk.opNo, ilk.adim, ilk.miktar, ilk.birim, ilk.gerekenTarih, ilk.terminGun, ilk.firmaAdi, ilk.parca?.kod],
      ['fason', acikEmir, 30, 'Deneme fason', 12, 'adet', null, 4, 'Deneme Fason A', 'HM-SAT-00001']);
    const gonderilen = l.onTalepler.find((x) => x.isEmriId === gonderilmis);
    assert.ok(gonderilen?.kaynak === 'fason', '3918 b: siparişsiz gönderilmiş adım siparişe bağlanana kadar ön talepte kalır');
    assert.equal(gonderilen.firmada, 2, '3979: firmadaki adet gönderilen eksi siparişsiz dönen (stok mal kabulü fason işi kolu)');
    assert.equal(ilk?.kaynak === 'fason' ? ilk.firmada : undefined, null, '3979: gönderilmemiş adımda firmada boş');
    // 4702 (K3): planda olmayan emrin adımı tarihsiz listelenir; emrin teslim günü (2026-11-03) gereken tarih sayılmaz.
    assert.deepEqual(l.onTalepler.map((x) => x.gerekenTarih), [null, null, null], 'iptal ve taslak emrin adımı gelmez');
    assert.equal(l.onTalepler[0]?.isEmriId, acik, 'planda olmayanlar emrin teslimine göre sıralanır, teslimsiz emir sonda');
    assert.deepEqual(l.yoksayilanlar, []);
    assert.equal((await istek(cerezOkur, 'GET', '/satin-alma-on-talepleri')).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: '/api/satin-alma-on-talepleri' })).statusCode, 401);
  });

  test('4541 a: ön talebi yalnız satin-alma.on-talep olan görür, yoksayar, geri alır ve talebe çevirir; satın alma ve yönetici dahil; yalnız talep açan bağsız talebi açar', async () => {
    for (const c of [cerezTalep, cerezSatinAlma, cerezYonetici]) assert.ok((await tumu(c)).onTalepler.some((x) => x.kaynak === 'fason' && x.isEmriId === acik), 'yetkisi olan görür');
    assert.equal((await istek(cerezYalnizTalep, 'GET', '/satin-alma-on-talepleri')).statusCode, 403);
    assert.equal((await istek(cerezYalnizTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'fason', isEmriId: acik, neden: 'Deneme' })).statusCode, 403);
    assert.equal((await istek(cerezYalnizTalep, 'POST', '/satin-alma-on-talepleri/geri-al', { id: 2147483647 })).statusCode, 403);
    const reddi = await istek(cerezYalnizTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik })], acikEmir));
    assert.equal(reddi.statusCode, 403, reddi.body);
    assert.equal((JSON.parse(reddi.body) as { mesaj: string }).mesaj, ILETILER.onTalepSatinAlmaya);
    assert.ok((await onTalepler()).onTalepler.some((x) => x.isEmriId === acik), 'reddedilen çevirme ön talebi düşürmez');
    const bagsiz = await istek(cerezYalnizTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi()]));
    assert.equal(bagsiz.statusCode, 200, bagsiz.body);
  });

  test('5442: emir önerisinde yalnız o emrin açık fason adımı gelir; ön talep yetkisi olmayana hizmet kapalıdır', async () => {
    const oneri = async (cerez: string, emir: number) => {
      const r = await istek(cerez, 'GET', `/satin-alma-talepleri/emir-onerileri?emir=${String(emir)}`);
      assert.equal(r.statusCode, 200, r.body);
      return r.json<EmirOnerileriCevabi>().hizmet;
    };
    assert.deepEqual(await oneri(cerezTalep, acikEmir), (await onTalepler()).onTalepler.filter((x) => x.isEmriId === acik));
    assert.equal(await oneri(cerezYalnizTalep, acikEmir), null);
  });

  test('yoksayma nedenle yazılır, kişi sunucudan; geri alınır; açık olmayan adım ve boş neden reddedilir', async () => {
    assert.equal((await istek(cerezOkur, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'fason', isEmriId: acik, neden: 'Deneme' })).statusCode, 403);
    assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'fason', isEmriId: acik, neden: '  ' })).statusCode, 400);
    const yok = await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'fason', isEmriId: 2147483647, neden: 'Deneme' });
    assert.equal(yok.statusCode, 400);
    assert.equal((yok.json() as { mesaj: string }).mesaj, ILETILER.fasonOnTalepYok);
    for (let i = 0; i < 2; i++) {
      assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'fason', isEmriId: acik, neden: i === 0 ? 'Atölyede yapılacak' : 'İkinci' })).statusCode, 200);
    }
    const l = await onTalepler();
    assert.equal(l.onTalepler.some((x) => x.isEmriId === acik), false);
    assert.equal(l.yoksayilanlar.length, 1, 'ikinci yoksayma ilk kararı bozmaz');
    const y = l.yoksayilanlar[0]!;
    assert.deepEqual([y.neden, y.kisiAdi, y.baslik.includes('Op 30')], ['Atölyede yapılacak', 'Deneme talep', true]);
    assert.equal((await istek(cerezOkur, 'POST', '/satin-alma-on-talepleri/geri-al', { id: y.id })).statusCode, 403);
    assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/geri-al', { id: y.id })).statusCode, 200);
    assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/geri-al', { id: y.id })).statusCode, 404);
    assert.equal((await onTalepler()).onTalepler.some((x) => x.isEmriId === acik), true);
  });

  test('talebe çevrilen fason adım ön talepten düşer, ikinci kez çevrilmez; talep iptal olunca geri gelir', async () => {
    assert.equal((await istek(cerezOkur, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik })]))).statusCode, 403);
    const farkli = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik })], digerEmir));
    assert.equal(farkli.statusCode, 400);
    assert.equal((farkli.json() as { mesaj: string }).mesaj, ILETILER.fasonEmirFarkli);
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik, uygulananMalzemeNo: parcaNo })], acikEmir));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    assert.equal(t.kaynak, 'fason');
    assert.deepEqual([t.kalemler[0]!.uygulanan, t.kalemler[0]!.fasonAdim?.endsWith('· Op 30')], ['HM-SAT-00001 · Deneme mil', true]);
    assert.equal((await onTalepler()).onTalepler.some((x) => x.isEmriId === acik), false);
    const ikinci = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik })]));
    assert.equal(ikinci.statusCode, 400);
    assert.equal((ikinci.json() as { mesaj: string }).mesaj, ILETILER.fasonOnTalepYok);
    const liste = await istek(cerezTalep, 'GET', '/satin-alma-taleplerim');
    const bulunan = (liste.json() as TaleplerimCevabi).talepler.find((x) => x.id === t.id);
    assert.deepEqual(bulunan && [bulunan.kaynak, bulunan.kalemler[0]!.uygulanan], ['fason', 'HM-SAT-00001 · Deneme mil']);
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [t.id]);
    assert.equal((await onTalepler()).onTalepler.some((x) => x.isEmriId === acik), true, 'iptal talebin bağı ön talebi tutmaz');
  });

  test('3918 b: siparişsiz gönderilmiş fason adımına talep bağlanır, adım ön talepten düşer', async () => {
    const { isEmriId, emirId } = await fasonIsEmri({ gonderilen: 2 });
    assert.equal((await onTalepler()).onTalepler.some((x) => x.isEmriId === isEmriId), true);
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId })], emirId));
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await onTalepler()).onTalepler.some((x) => x.isEmriId === isEmriId), false, 'talebe bağlanan adım ön talepten düşer');
  });

  test('bağlar yalnız hizmette; uygulanan kart var olmalı; bağsız elle talep "elle" kalır', async () => {
    const malzeme = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', { ...hizmetTalebi([fasonKalemi({ uygulananMalzemeNo: parcaNo })]), tur: 'malzeme' });
    assert.equal(malzeme.statusCode, 400);
    assert.equal((malzeme.json() as { mesaj: string }).mesaj, ILETILER.bagYalnizHizmette);
    const kartsiz = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ uygulananMalzemeNo: 2147483647 })]));
    assert.equal(kartsiz.statusCode, 400);
    assert.equal((kartsiz.json() as { mesaj: string }).mesaj, ILETILER.uygulananKartYok);
    const ayni = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ isEmriId: acik }), fasonKalemi({ isEmriId: acik })]));
    assert.equal((ayni.json() as { mesaj: string }).mesaj, ILETILER.fasonTekrar);
    const elle = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', hizmetTalebi([fasonKalemi({ uygulananMalzemeNo: parcaNo })]));
    assert.equal(elle.statusCode, 200, elle.body);
    const t = elle.json() as Talebim;
    assert.deepEqual([t.kaynak, t.kalemler[0]!.uygulanan, t.kalemler[0]!.fasonAdim], ['elle', 'HM-SAT-00001 · Deneme mil', null]);
  });
  test('2429: açılış verisi ve talep kalem bağlarını taşır (parça, fason adımı, firma); değişmeyen kalemde bağ kalır, silinen kalemle gider', async () => {
    const { isEmriId, emirId } = await fasonIsEmri({});
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac',
      hizmetTalebi([fasonKalemi({ isEmriId, uygulananMalzemeNo: parcaNo }), fasonKalemi({ ad: 'Deneme kaplama', uygulananMalzemeNo: parcaNo })], emirId));
    assert.equal(r.statusCode, 200, r.body);
    const id = (r.json() as Talebim).id;
    const acilis = async () => ((await istek(cerezYonetici, 'GET', '/satin-alma-acilis')).json() as AcilisCevabi).talepler.find((x) => x.id === id)!;
    let t = await acilis();
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    assert.deepEqual(t.kalemBaglari, [
      { kalemId: k1, uygulanan: { no: parcaNo, kod: 'HM-SAT-00001', ad: 'Deneme mil' },
        fason: { isEmriId, uretimEmriId: emirId, emirNo: t.uretimEmriNo, opNo: 30, adim: 'Deneme fason', firmaId, firmaAdi: 'Deneme Fason A',
          parcaHali: { adim: { opNo: 30, ad: 'Deneme fason' }, gectigi: [], cikti: false, durum: 'gidecek', adet: null } } },
      { kalemId: k2, uygulanan: { no: parcaNo, kod: 'HM-SAT-00001', ad: 'Deneme mil' }, fason: null },
    ]);
    // Satın almacı kaydeder (geri gönderilen kalemBaglari gövdede atılır): değişmeyen kalemin bağı korunur, çıkarılan kalemle bağı gider.
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    const k = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...g, kalemler: [{ ...t.kalemler[0]!, ozellik: 'Deneme değişiklik' }] });
    assert.equal(k.statusCode, 200, k.body);
    t = await acilis();
    assert.deepEqual(t.kalemBaglari?.map((b) => [b.kalemId, b.fason?.isEmriId ?? null, b.uygulanan?.no ?? null]), [[k1, isEmriId, parcaNo]]);
    assert.equal(await ortam!.sahip.tek('SELECT 1 FROM satin_alma_talep_kalemi WHERE talep_id = $1 AND id = $2', [id, k2]), null);
  });
  test('Dal 2: plan ihtiyacından açık talep ve yoksayılan düşer; artan ihtiyaç yeniden düşer; tam liste eskiyi siler', async () => {
    const yaz = (miktar: number) => ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, [{ malzemeNo: parcaNo, miktar, gerekenTarih: '2026-11-10', emirler: ['E-1'], stokBilinmiyor: true }]));
    await yaz(10);
    let p = await planlar();
    assert.deepEqual(p.map((x) => [x.malzeme.kod, x.miktar, x.birim, x.gerekenTarih, x.emirler, x.stokBilinmiyor, x.hesap]),
      [['HM-SAT-00001', 10, 'adet', '2026-11-10', ['E-1'], true, { eksik: 10, siparis: 0, talep: 0, yoksayilan: 0 }]]);
    const tekrar = await ortam!.vt.tx(async (db) => {
      try { await planIhtiyaclariniYaz(db, [{ malzemeNo: parcaNo, miktar: 1, gerekenTarih: '2026-11-10', emirler: ['E-1'], stokBilinmiyor: false }, { malzemeNo: parcaNo, miktar: 1, gerekenTarih: '2026-11-10', emirler: ['E-1'], stokBilinmiyor: false }]); return null; } catch (h) { return (h as Error).message; }
    });
    assert.equal(tekrar, ILETILER.planIhtiyaciTekrar);

    const talep = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', {
      kategori: 'Kalite', id: crypto.randomUUID(), tur: 'malzeme', ihtiyacTarihi: '2026-11-10', aciklama: '', uretimEmriId: null,
      kalemler: [{ ad: 'Deneme mil', birim: 'adet', miktar: '4', malzemeNo: parcaNo, uygulananMalzemeNo: null, isEmriId: null }],
    });
    assert.equal(talep.statusCode, 200, talep.body);
    p = await planlar();
    assert.deepEqual(p.map((x) => [x.miktar, x.hesap.talep]), [[6, 4]], 'açık talep düşer');

    const bos = await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: parcaNo, neden: ' ' });
    assert.equal(bos.statusCode, 400);
    const yok = await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: 2147483647, neden: 'Stoktan' });
    assert.equal((yok.json() as { mesaj: string }).mesaj, ILETILER.planOnTalepYok);
    assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: parcaNo, neden: 'Stoktan karşılanacak' })).statusCode, 200);
    assert.deepEqual(await planlar(), []);
    const y = (await tumu()).yoksayilanlar.find((x) => x.kaynak === 'plan');
    assert.deepEqual(y && [y.baslik, y.neden, y.kisiAdi], ['HM-SAT-00001 Deneme mil', 'Stoktan karşılanacak', 'Deneme talep']);

    await yaz(16);
    p = await planlar();
    assert.deepEqual(p.map((x) => [x.miktar, x.hesap.yoksayilan]), [[6, 6]], 'ihtiyaç artınca yalnız artan kısım düşer');
    assert.equal((await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/geri-al', { id: y!.id })).statusCode, 200);
    assert.deepEqual((await planlar()).map((x) => x.miktar), [12]);

    await ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, []));
    assert.deepEqual(await planlar(), []);
    assert.equal((await tumu()).yoksayilanlar.some((x) => x.kaynak === 'plan'), false);
  });

  test('4216 A: plan ihtiyacının emir kırılımı saklanır; emre bağlı açık talep kendi emrinden, bağsız en erken emirden düşer', async () => {
    const dagilim = [
      { emirId: acikEmir, emirNo: 'E-1', miktar: 6, gerekenTarih: '2026-11-10' },
      { emirId: digerEmir, emirNo: 'E-2', miktar: 4, gerekenTarih: '2026-11-12' },
    ];
    await ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, [{ malzemeNo: parcaNo, miktar: 10, gerekenTarih: '2026-11-10', emirler: ['E-1', 'E-2'], dagilim, stokBilinmiyor: false }]));
    const once = (await planlar())[0]!;
    // Önceki testin emirsiz açık talebi (4) en erken emirden düşer.
    assert.deepEqual([once.miktar, once.dagilim?.map((d) => [d.emirId, d.miktar, d.gerekenTarih])], [6, [[acikEmir, 2, '2026-11-10'], [digerEmir, 4, '2026-11-12']]]);
    const talep = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', {
      kategori: 'Kalite', id: crypto.randomUUID(), tur: 'malzeme', ihtiyacTarihi: '2026-11-12', aciklama: '', uretimEmriId: null,
      kalemler: [{ ad: '', birim: '', miktar: '3', malzemeNo: parcaNo, uygulananMalzemeNo: null, isEmriId: null, uretimEmriId: digerEmir }],
    });
    assert.equal(talep.statusCode, 200, talep.body);
    const sonra = (await planlar())[0]!;
    assert.deepEqual([sonra.miktar, sonra.dagilim?.map((d) => [d.emirId, d.miktar])], [3, [[acikEmir, 2], [digerEmir, 1]]], 'bağlı 3 E-2 payından');
    const red = await ortam!.sahip.sorgu("UPDATE satin_alma_plan_ihtiyaci SET dagilim = '{}'::jsonb").then(() => null, (h: Error) => h.message);
    assert.match(String(red), /satin_alma_plan_ihtiyaci_dagilim/);
    await ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, []));
  });

  test('1849 (C17): dış operasyon satırı fason adımının sırada olup olmadığını taşır; önceki adım bitmemişse sırada değildir', async () => {
    const sahip = ortam!.sahip;
    const e = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no) VALUES ('P-OT', 'Deneme parça', 12, $1, $2, 'planli', $3) RETURNING id`,
      [istasyonId, yoneticiId, parcaNo]))!;
    await sahip.sorgu("INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, 1, 10, $2, 'Deneme tornalama')", [e.id, tipId]);
    const sonra = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id) VALUES ($1, 2, 20, $2, 'Deneme kaplama', $3) RETURNING id",
      [e.id, tipId, firmaId]))!.id;
    const l = await istek(cerezYonetici, 'GET', '/satin-alma-dis-operasyonlar');
    assert.equal(l.statusCode, 200, l.body);
    const sira = new Map((l.json() as DisOperasyonlarCevabi).operasyonlar.map((x) => [x.isEmriId, x.sirada]));
    assert.deepEqual([sira.get(acik), sira.get(sonra)], [true, false]);
    // 2426: sipariş satırı ve fason kutusu yoksa boş; firmanın fason kutusu açılınca dolar (stoktan çözücüyle, konum açılmaz).
    const satir = async () => ((await istek(cerezYonetici, 'GET', '/satin-alma-dis-operasyonlar')).json() as DisOperasyonlarCevabi).operasyonlar.find((x) => x.isEmriId === sonra)!;
    assert.deepEqual([(await satir()).siparisSatirId, (await satir()).fasonKonumId], [null, null]);
    assert.equal(await sahip.tek("SELECT id FROM stok_konum WHERE firma_id = $1", [firmaId]), null, 'okuma konum açmaz');
    const depo = (await sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad) VALUES ('D2426', 'Deneme depo') RETURNING id"))!.id;
    const kutu = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad, firma_id) VALUES ($1, 'FSN-D2426', 'fason', 'Deneme fason', $2) RETURNING id", [depo, firmaId]))!.id;
    assert.equal((await satir()).fasonKonumId, kutu);
  });

  test('2874: firması seçilmemiş fason adım ön talepte ve dış operasyonlarda "firma bekleniyor" olarak görünür; firma uydurulmaz', async () => {
    const sahip = ortam!.sahip;
    const e = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no, teslim)
       VALUES ('P-OT', 'Deneme parça', 12, $1, $2, 'planli', $3, '2026-12-01') RETURNING id`, [istasyonId, yoneticiId, parcaNo]))!;
    const ie = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firmasiz) VALUES ($1, 1, 30, $2, 'Firmasız fason', true) RETURNING id",
      [e.id, tipId]))!;
    const ot = (await onTalepler()).onTalepler.find((x) => x.isEmriId === ie.id);
    assert.deepEqual(ot && [ot.firmaAdi, ot.firmaBekleniyor, ot.terminGun, ot.gerekenTarih], [null, true, null, null]);
    assert.equal((await onTalepler()).onTalepler.find((x) => x.isEmriId === acik)?.firmaBekleniyor, undefined, 'firmalı satırda alan yok');
    const d = await istek(cerezYonetici, 'GET', '/satin-alma-dis-operasyonlar');
    assert.equal(d.statusCode, 200, d.body);
    const satir = (d.json() as DisOperasyonlarCevabi).operasyonlar.find((x) => x.isEmriId === ie.id);
    assert.deepEqual(satir && [satir.firmaId, satir.firmaAdi, satir.firmaBekleniyor, satir.fasonKonumId], [null, null, true, null]);
    await sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e.id]);
  });
  test('3709, 4702: fason ön talebin gidişi ve gereken tarihi yalnız plandan; planda olmayan adım tarihsiz kalır ve sonda gelir', async () => {
    const once = (await fasonIsEmri({ teslim: '2026-10-05' })).isEmriId;
    const siparis = (await ortam!.sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('ORN-4702', 'onayli', $1, '2026-10-01', '2026-11-03', 20, $2, $2, now()) RETURNING id`, [firmaId, yoneticiId]))!.id;
    await ortam!.sahip.sorgu(
      `WITH satir AS (INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 12, 5) RETURNING id)
       UPDATE uretim_emri SET siparis_satiri_id = (SELECT id FROM satir) WHERE id = $3`, [siparis, parcaNo, acikEmir]);
    const satirlar = async () => (await onTalepler()).onTalepler.filter((x) => x.isEmriId === acik || x.isEmriId === once)
      .map((x) => [x.isEmriId, x.gidis, x.gerekenTarih, x.musteriTermini]);
    assert.deepEqual(await satirlar(), [[once, null, null, undefined], [acik, null, null, '2026-11-03']], 'plan yok: teslim ve sipariş termini olsa da tarih türetilmez');
    planlananGidisCozucusu(async () => [{ isEmriId: acik, baslangic: '2026-10-28T21:30:00Z', bitis: '2026-11-02T14:00:00Z' }]);
    try {
      assert.deepEqual(await satirlar(), [[acik, '2026-10-29', '2026-11-02', '2026-11-03'], [once, null, null, undefined]], 'tesis günü Europe/Istanbul: 21:30Z ertesi gündür');
      const dis = (await istek(cerezYonetici, 'GET', '/satin-alma-dis-operasyonlar')).json() as DisOperasyonlarCevabi;
      assert.deepEqual([acik, once].map((id) => dis.operasyonlar.find((x) => x.isEmriId === id)?.planlananGidis), ['2026-10-29', null], 'dış operasyonlarda gidiş günüdür, dönüş değil');
    } finally {
      planlananGidisCozucusuKaydet(null);
    }
  });

  test('5450: ihtiyacı üretim adımı çıkardıysa kategori ve proje sorulmaz: rolüne Hizmet kapalı kişi de açar, DOP ile numaralanır, projesiz kalır', async () => {
    const e = await fasonIsEmri({});
    const { kategori: _k, ...govde } = hizmetTalebi([fasonKalemi({ isEmriId: e.isEmriId })], e.emirId);
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', govde);
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json<{ no: string; kategori: string; proje: unknown }>();
    assert.match(t.no, /^DOP-\d{4}-\d{3}$/);
    assert.deepEqual([t.kategori, t.proje ?? null], ['Hizmet', null]);
    const secilen = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', { ...hizmetTalebi([fasonKalemi()]), kategori: 'Hizmet' });
    assert.equal(secilen.statusCode, 403, 'kişinin kendi açtığı talepte kategori rolüne sorulur');
  });

  test('5459: planın istediği müşteri malzemesi ön talep değil "müşteriden beklenen"dir; ihtiyaç bitince düşer; birlikte seçilen kart ön talep kalır', async () => {
    const musteri = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const kartNo = (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ot-kart-mm', 'hammadde', 'HM-SAT-', 90001, 'aktif', '{"id": "ot-kart-mm", "com": {"ad": "Deneme çubuk", "birim": "adet"}}', $1, $1) RETURNING no`, [yoneticiId]))!.no;
    const sec = (tedarik: string[]) => ortam!.sahip.sorgu(
      `UPDATE malzeme_katalog_karti SET sahip_firma_id = $2, kayit = jsonb_set(kayit, '{g}', jsonb_build_object('tedarik', $3::jsonb)) WHERE no = $1`, [kartNo, musteri, JSON.stringify(tedarik)]);
    const yaz = (miktar: number) => ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, miktar === 0 ? [] : [{ malzemeNo: kartNo, miktar, gerekenTarih: '2026-11-10', emirler: ['E-7'], stokBilinmiyor: false }]));
    const oku = async () => { const c = await tumu(); return { on: c.onTalepler.flatMap((x) => (x.kaynak === 'plan' ? [[x.malzeme.kod, x.miktar]] : [])), beklenen: c.musteridenBeklenenler?.map((x) => [x.malzeme.no, x.musteriAdi, x.miktar, x.gerekenTarih, x.isler]) }; };
    await sec(['Müşteri malzemesi']);
    await yaz(10);
    assert.deepEqual(await oku(), { on: [], beklenen: [[kartNo, 'Deneme Müşteri', 10, '2026-11-10', ['E-7']]] });
    const yoksay = await istek(cerezTalep, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: kartNo, neden: 'Stoktan' });
    assert.equal((yoksay.json() as { mesaj: string }).mesaj, ILETILER.planOnTalepYok, 'satın alınmayan ihtiyaç yoksayılmaz');
    await yaz(3);
    assert.deepEqual((await oku()).beklenen?.map((x) => x[2]), [3], 'stok geldikçe azalır');
    await sec(['Satın alma', 'Müşteri malzemesi']);
    const birlikte = await oku();
    assert.deepEqual([birlikte.on.map((x) => x[1]), birlikte.beklenen], [[3], []]);
    await yaz(0);
    assert.deepEqual(await oku(), { on: [], beklenen: [] });
    await sec(['Müşteri malzemesi']);
    await yaz(5);
    assert.equal((await istek(cerezYalnizTalep, 'GET', '/satin-alma-on-talepleri')).statusCode, 403, 'ön talep yetkisi olmayan görmez');
    await yaz(0);
  });
});
