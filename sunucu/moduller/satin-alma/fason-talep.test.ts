import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, DisOperasyonAyrintisiCevabi, DisOperasyonlarCevabi, Talebim, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ILETILER } from './kurallar.ts';
import * as servis from './servis.ts';
import * as sorgular from './sorgular.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';

// 2428 p2: fason talebi dış işlem emri açar ya da bağlar (SA-FAS-1). Kişi, firma, parça ve parti uydurmadır.
describe('satin-alma fason talebi ve dış işlem emri (2428, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let talepKisiId = 0;
  let cerezYonetici = '';
  let cerezTalep = '';
  let cerezOkur = '';
  let firmaId = 0;
  let parcaNo = 0;
  let hizmetNo = 0;
  let tipId = 0;
  let istasyonId = 0;

  const giris = async (k: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const kisiKur = async (kullaniciAdi: string, islemler: readonly string[]): Promise<{ cerez: string; id: number }> => {
    const sahip = ortam!.sahip;
    const yoneticiRolu = (await sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!;
    const gecici = (await sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]))!;
    for (const islem of islemler) await sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    const id = await ortam!.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    return { cerez: await giris(kullaniciAdi), id };
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: object) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' ? { 'istek-kimligi': crypto.randomUUID() } : {}) },
    ...(govde === undefined ? {} : { payload: govde }),
  });
  const fasonTalebi = (kalemler: object[], ek: object = {}) => ({
    kategori: 'Kalite', id: crypto.randomUUID(), tur: 'fason', ihtiyacTarihi: '2026-12-01', aciklama: '', uretimEmriId: null, kalemler, ...ek,
  });
  const partiKalemi = (ek: object = {}) => ({ malzemeNo: hizmetNo, miktar: '5', aciklama: 'Deneme not', uygulananMalzemeNo: parcaNo, partiId: 900001, konumId: 7, ...ek });
  const emirKalemi = (isEmriId: number, ek: object = {}) => ({ ad: 'Deneme ısıl işlem', birim: 'adet', miktar: '12', isEmriId, ...ek });
  const red = async (govde: object, ileti: string) => {
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', govde);
    assert.equal(r.statusCode, 400, r.body);
    assert.equal((r.json() as { mesaj: string }).mesaj, ileti);
  };
  const belgeSayisi = async () => Number((await ortam!.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM uretim_emirleri_dis_islem_emri'))!.n);
  const kalemDiesi = async (talepId: string) => (await ortam!.sahip.sorgu<{ dieId: number | null; isEmriId: number | null }>(
    'SELECT die_id AS "dieId", is_emri_id AS "isEmriId" FROM satin_alma_talep_kalemi WHERE talep_id = $1 ORDER BY sira', [talepId]));

  // Fason iş emri doğrudan yazılır (on-talep.test.ts ile aynı kalıp); plandan açılma tetikleyicisi belgeyi kendisi açar.
  async function fasonIsEmri(): Promise<{ isEmriId: number; emirId: number }> {
    const sahip = ortam!.sahip;
    const e = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no)
       VALUES ('P-FT', 'Deneme parça', 12, $1, $2, 'planli', $3) RETURNING id`, [istasyonId, yoneticiId, parcaNo]))!;
    const ie = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun) VALUES ($1, 1, 30, $2, 'Deneme fason', $3, 4) RETURNING id",
      [e.id, tipId, firmaId]))!;
    return { isEmriId: ie.id, emirId: e.id };
  }
  const kartKaydet = async (kimlik: string, kayit: object, anahtar: string | null) => {
    const r = await istek(cerezYonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
      kayit: { id: kimlik, ...kayit, onay: { durum: 'aktif' } }, ozet: { benzersiz_anahtar: anahtar, mukerrer_gerekcesi: null }, surum: null,
    });
    assert.equal(r.statusCode, 200, r.body);
    return (await ortam!.sahip.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no;
  };

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_fason_talep');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    cerezYonetici = await giris('yonetici');
    ({ cerez: cerezTalep, id: talepKisiId } = await kisiKur('talep', ['satin-alma.talep-ac', 'satin-alma.on-talep']));
    cerezOkur = (await kisiKur('okur', ['satin-alma.oku'])).cerez;
    const firma = await istek(cerezYonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Fason A', tur: 'tedarikci' });
    assert.equal(firma.statusCode, 200, firma.body);
    firmaId = (firma.json() as { firma: { id: number } }).firma.id;
    const ayar = await istek(cerezYonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } });
    assert.equal(ayar.statusCode, 200, ayar.body);
    parcaNo = await kartKaydet('ft-parca-1', {
      tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SAT-00001', ad: 'Deneme mil', birim: 'adet' },
    }, 'hammadde|fason-talep|ft-parca-1');
    hizmetNo = await kartKaydet('ft-hizmet-1', {
      tur: 'hizmet', com: { kod: 'HZ-SAT-00001', ad: 'Deneme ısıl işlem', birim: 'adet' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Isıl işlem' },
    }, null);
    tipId = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('FTM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('FTI', 'Deneme istasyon', $1, true) RETURNING id", [im!.id]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('SA-FAS-1: fason kalemi tek kaynak taşır; partide işlem kartı, parça ve tam sayı adet zorunlu; parti yalnız fasonda; reddedilen talep belge açmaz', async () => {
    const { isEmriId } = await fasonIsEmri();
    const once = await belgeSayisi();
    await red(fasonTalebi([{ ad: 'Deneme', birim: 'adet', miktar: '1' }]), ILETILER.fasonKaynakTek);
    await red(fasonTalebi([partiKalemi({ isEmriId })]), ILETILER.fasonKaynakTek);
    await red(fasonTalebi([partiKalemi({ malzemeNo: null, ad: 'Deneme', birim: 'adet' })]), ILETILER.fasonIslemYok);
    await red(fasonTalebi([partiKalemi({ uygulananMalzemeNo: null })]), ILETILER.fasonParcaYok);
    await red(fasonTalebi([partiKalemi({ miktar: '2.5' })]), ILETILER.fasonAdetTam);
    await red(fasonTalebi([emirKalemi(isEmriId, { konumId: 7 })]), ILETILER.partiYalnizFasonda);
    await red(fasonTalebi([partiKalemi()], { tur: 'hizmet' }), ILETILER.partiYalnizFasonda);
    await red(fasonTalebi([partiKalemi()], { tur: 'malzeme' }), ILETILER.partiYalnizFasonda);
    await red(fasonTalebi([partiKalemi({ malzemeNo: parcaNo })]), ILETILER.kartTuruTalepteYok);
    // Bir kalem düşünce talep de diğer kalemin belgesi de açılmaz.
    await red(fasonTalebi([partiKalemi(), emirKalemi(2147483647)]), ILETILER.fasonOnTalepYok);
    assert.equal(await belgeSayisi(), once);
    assert.equal((await istek(cerezOkur, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([partiKalemi()]))).statusCode, 403);
  });

  // 3579: sıradaki adımı fason olan emrin istasyonu boştur. Talep formu emri açık emir listesinden seçer; liste bu emri vermezse
  // üretim emrinden açılan talebin bağı formda düşer ve talep emirsiz açılır.
  test('3579: sıradaki adımı fason (istasyonsuz) emir talep formunun emir listesinde gelir ve talebe bağlanır', async () => {
    const { emirId } = await fasonIsEmri();
    await ortam!.sahip.sorgu('UPDATE uretim_emri SET istasyon_id = NULL WHERE id = $1', [emirId]);
    const r = await istek(cerezTalep, 'GET', '/satin-alma-acik-emirler');
    assert.equal(r.statusCode, 200, r.body);
    assert.ok((r.json() as { emirler: { id: number }[] }).emirler.some((e) => e.id === emirId));
    const talep = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', {
      kategori: 'Kalite', id: crypto.randomUUID(), tur: 'malzeme', ihtiyacTarihi: null, aciklama: '', uretimEmriId: emirId, kalemler: [{ ad: 'Deneme serbest', birim: 'adet', miktar: '1', aciklama: '' }] });
    assert.equal(talep.statusCode, 200, talep.body);
    assert.match((talep.json() as Talebim).uretimEmriNo ?? '', /^UE-\d+$/);
  });

  test('emrin fason adımında var olan belge bağlanır, ikincisi açılmaz; partide talepten yeni belge açılır', async () => {
    const { isEmriId } = await fasonIsEmri();
    const plandan = (await ortam!.sahip.tek<{ id: number; acilis: string }>(
      'SELECT id, acilis FROM uretim_emirleri_dis_islem_emri WHERE is_emri_id = $1', [isEmriId]))!;
    assert.equal(plandan.acilis, 'plan');
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([emirKalemi(isEmriId, { uygulananMalzemeNo: parcaNo }), partiKalemi()]));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    assert.equal(t.kaynak, 'fason');
    const [emirBagi, partiBagi] = await kalemDiesi(t.id);
    assert.deepEqual(emirBagi, { dieId: plandan.id, isEmriId });
    assert.equal(Number((await ortam!.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM uretim_emirleri_dis_islem_emri WHERE is_emri_id = $1', [isEmriId]))!.n), 1);
    const parti = (await ortam!.sahip.tek<Record<string, unknown>>(
      `SELECT parti_id AS "partiId", konum_id AS "konumId", malzeme_no AS "malzemeNo", hizmet_no AS "hizmetNo", adet, termin::text AS termin,
              aciklama, acilis, olusturan_kisi_id AS kisi, fason_firma_id AS firma FROM uretim_emirleri_dis_islem_emri WHERE id = $1`, [partiBagi!.dieId]))!;
    assert.deepEqual(parti, {
      partiId: 900001, konumId: 7, malzemeNo: parcaNo, hizmetNo, adet: 5, termin: '2026-12-01', aciklama: 'Deneme not', acilis: 'talep', kisi: talepKisiId, firma: null,
    });
    assert.equal(partiBagi!.isEmriId, null);
  });

  test('Dış operasyonlar emir satırında belgeyi, parti belgesini ayrı listede verir; ayrıntı bağlı kalem ve sipariş satırını taşır', async () => {
    const { isEmriId } = await fasonIsEmri();
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([partiKalemi({ partiId: 900002, konumId: null, miktar: '3' })]));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    const dieId = (await kalemDiesi(t.id))[0]!.dieId!;
    const s = ortam!.sahip;
    const kalemId = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [t.id]))!.id;
    const teklif = crypto.randomUUID();
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', current_date, 'TRY', 1)", [t.id, teklif]);
    await s.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [t.id, teklif, kalemId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [t.id, teklif]);
    await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'SA-FT-1', 'SA-FT-1', current_date)", [t.id, teklif]);
    const satir = (await s.tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 3, 'adet') RETURNING id", [t.id, teklif, kalemId]))!.id;

    assert.equal((await istek(cerezTalep, 'GET', '/satin-alma-dis-operasyonlar')).statusCode, 403);
    const l = await istek(cerezOkur, 'GET', '/satin-alma-dis-operasyonlar');
    assert.equal(l.statusCode, 200, l.body);
    const c = l.json() as DisOperasyonlarCevabi;
    const emirSatiri = c.operasyonlar.find((x) => x.isEmriId === isEmriId);
    assert.match(emirSatiri?.dieNo ?? '', /^DIE-\d{6}$/);
    assert.equal(emirSatiri?.durum, 'acik');
    // 4708: takip tablosu adımın siparişine gider; siparişi yoksa bağlantı uydurulmaz.
    assert.equal(emirSatiri?.siparis, null);
    await s.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [satir, isEmriId]);
    const bagli = ((await istek(cerezOkur, 'GET', '/satin-alma-dis-operasyonlar')).json() as DisOperasyonlarCevabi).operasyonlar.find((x) => x.isEmriId === isEmriId);
    const siparisId = (await s.tek<{ id: number }>('SELECT id FROM satin_alma_siparis WHERE talep_id = $1', [t.id]))!.id;
    assert.deepEqual([bagli?.siparisSatirId, bagli?.siparis], [satir, { id: siparisId, no: 'SA-FT-1' }]);
    await s.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = NULL WHERE id = $1', [satir]);
    const p = c.partiOperasyonlari.find((x) => x.id === dieId);
    assert.deepEqual(p && [p.kaynak, p.durum, p.adet, p.malzeme?.kod, p.hizmet?.kod, p.siparisSatirId, p.firmaAdi],
      [{ tur: 'parti', partiId: 900002, konumId: null }, 'acik', 3, 'HM-SAT-00001', 'HZ-SAT-00001', satir, null]);

    const a = await istek(cerezOkur, 'GET', `/satin-alma-dis-operasyonlar/${dieId}`);
    assert.equal(a.statusCode, 200, a.body);
    const ay = a.json() as DisOperasyonAyrintisiCevabi;
    assert.equal(ay.disIslemEmri.id, dieId);
    assert.deepEqual(ay.talepKalemleri.map((x) => [x.talepId, x.kalemId, x.miktar, x.durum]), [[t.id, kalemId, '3', 'taslak']]);
    assert.deepEqual(ay.siparisSatirlari, [{ id: satir, talepId: t.id, siparisNo: 'SA-FT-1', miktar: '3', birim: 'adet', tedarikciAdi: 'Deneme fasoncu' }]);
    assert.equal((await istek(cerezOkur, 'GET', '/satin-alma-dis-operasyonlar/2147483647')).statusCode, 404);
    assert.equal((await istek(cerezTalep, 'GET', `/satin-alma-dis-operasyonlar/${dieId}`)).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api/satin-alma-dis-operasyonlar/${dieId}` })).statusCode, 401);
  });

  // 5589: bağ elle yazılmaz; talep, teklif, karar, onay ve sipariş ürünün kendi uçlarından geçer.
  test('5589, 3257 a: talepten verilen fason siparişinin numarası ve teslim tarihi Dış operasyonlarda görünür; gecikme siparişin tarihinden sayılır', async () => {
    const s = ortam!.sahip;
    const { isEmriId } = await fasonIsEmri();
    const baska = (await fasonIsEmri()).isEmriId;
    const dis = async (id = isEmriId) => ((await istek(cerezOkur, 'GET', '/satin-alma-dis-operasyonlar')).json() as DisOperasyonlarCevabi).operasyonlar.find((x) => x.isEmriId === id)!;
    const gorunen = async (id = isEmriId) => { const x = await dis(id); return [x.siparis?.no ?? null, x.termin, x.gecikmeGun, x.gecikmeSonDonus, x.gecikmeAgirlikli]; };
    const tamam = <T>(r: { statusCode: number; body: string; json: () => unknown }): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
    const oku = async (id: string) => tamam<AcilisCevabi>(await istek(cerezYonetici, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;
    const kaydet = async (cerez: string, id: string, ek: object) => {
      const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...govde } = await oku(id);
      return tamam<Talep>(await istek(cerez, 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...govde, ...ek }));
    };
    const gun = async (fark: number) => (await s.tek<{ g: string }>("SELECT to_char(current_date + $1::int, 'YYYY-MM-DD') AS g", [fark]))!.g;
    const { cerez: cerezMudur } = await kisiKur('mudur5589', ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac', 'satin-alma.onayla']);
    await s.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) VALUES ($1, 'onayli', 'elle', 'Deneme', $2) ON CONFLICT DO NOTHING", [firmaId, yoneticiId]);
    await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);

    const talep = tamam<Talebim>(await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([emirKalemi(isEmriId, { malzemeNo: hizmetNo, uygulananMalzemeNo: parcaNo })])));
    assert.deepEqual(await gorunen(), [null, null, null, null, null], 'siparişi yok');
    const kalemId = (await oku(talep.id)).kalemler[0]!.id;
    const teklifId = crypto.randomUUID();
    await kaydet(cerezYonetici, talep.id, { durum: 'degerlendirme', teklifler: [{
      id: teklifId, firmaId, tedarikciAdi: 'Deneme Fason A', teklifTarihi: await gun(-20), gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
      notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId, birimFiyat: '10' }],
    }] });
    await kaydet(cerezYonetici, talep.id, { durum: 'onayda', karar: {
      mod: 'tek', teklifId, bolunme: [], gerekce: 'Deneme gerekçe', kararVerenKisiId: yoneticiId, kararTarihi: await gun(-15), ogrenilenler: '', sabitKurlar: [], siparisler: [],
    } });
    const onayli = await kaydet(cerezMudur, talep.id, { onaylar: [{ id: crypto.randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] });
    const verilen = tamam<Talep>(await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${talep.id}/siparis-ver`, {
      siparisler: [{ teklifId, siparisNo: '', siparisTarihi: await gun(-10), beklenenTeslim: await gun(-3), teslimYeri: '', tedarikciNotu: '', icNot: '', tedarikciGerekcesi: 'Deneme gerekçe' }],
      paylar: [{ kalemId, teklifId, miktar: '12', birimFiyat: '10', beklenenTeslim: null, notlar: '' }], gerekce: 'Deneme gerekçe', surum: onayli.surum,
    }));
    assert.equal(verilen.durum, 'siparis_verildi');
    const satir = (await s.tek<{ id: number; isEmriId: number | null; no: string }>(
      `SELECT x.id, x.is_emri_id AS "isEmriId", coalesce(p.no, p.siparis_no) AS no FROM satin_alma_siparis_satiri x
         JOIN satin_alma_siparis p ON p.talep_id = x.talep_id AND p.teklif_id = x.teklif_id WHERE x.talep_id = $1`, [talep.id]))!;
    assert.equal(satir.isEmriId, null, 'ürün bağı sipariş satırına yazmaz; okuma kalemden bulmalıdır');
    assert.deepEqual(await gorunen(), [satir.no, await gun(-3), 3, 3, 3]);
    assert.equal((await dis()).siparisSatirId, satir.id);
    assert.deepEqual(await gorunen(baska), [null, null, null, null, null], 'başka emrin adımına sızmaz');

    // Adımın termin günü (4) gidişten sayılır; siparişte tarih varken siparişinki kalır.
    for (const id of [isEmriId, baska]) await s.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, zaman, kisi_id) VALUES ($1, 'gidis', 12, now() - interval '9 days', $2)", [id, yoneticiId]);
    assert.deepEqual((await gorunen()).slice(0, 3), [satir.no, await gun(-3), 3]);
    assert.deepEqual((await gorunen(baska)).slice(0, 3), [null, await gun(-5), 5]);
    await s.sorgu('UPDATE satin_alma_siparis_satiri SET beklenen_teslim = $2 WHERE id = $1', [satir.id, await gun(2)]);
    assert.deepEqual((await gorunen()).slice(0, 3), [satir.no, await gun(2), 0], 'satırın kendi tarihi başlığınkinin önündedir');
    await s.sorgu('UPDATE satin_alma_siparis_satiri SET beklenen_teslim = NULL WHERE id = $1', [satir.id]);
    await s.sorgu('UPDATE satin_alma_siparis SET beklenen_teslim = NULL WHERE talep_id = $1', [talep.id]);
    assert.deepEqual((await gorunen()).slice(0, 3), [satir.no, await gun(-5), 5], 'tarihsiz siparişte adımın termini');
    await s.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [talep.id]);
    assert.equal((await gorunen())[0], null, 'iptal talebin siparişi gösterilmez');
  });

  test('Mimar p2 notu: taslakta silinen fason iş emri belgesini götürür; talep kalemi kalır, bağları boşalır', async () => {
    const { isEmriId } = await fasonIsEmri();
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([emirKalemi(isEmriId)]));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    assert.notEqual((await kalemDiesi(t.id))[0]!.dieId, null);
    await ortam!.sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]);
    assert.deepEqual(await kalemDiesi(t.id), [{ dieId: null, isEmriId: null }]);
  });
  test('4047: talepten açılan parti belgesi talep iptalinde, kalem çıkarılınca ve taslak silinince iptal olur; iptal geri alınınca yeni belge bağlanır', async () => {
    const durum = async (id: number) => (await ortam!.sahip.tek<{ durum: string }>(
      "SELECT CASE WHEN iptal_zamani IS NOT NULL THEN 'iptal' ELSE 'acik' END AS durum FROM uretim_emirleri_dis_islem_emri WHERE id = $1", [id]))!.durum;
    const talepAl = async (id: string) => ((await istek(cerezYonetici, 'GET', '/satin-alma-acilis')).json() as AcilisCevabi).talepler.find((x) => x.id === id)!;
    const govde = (x: Talep) => {
      const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = x;
      return g;
    };
    const kaydet = async (x: Record<string, unknown> & { id: string }) => {
      const r = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${x.id}/kaydet`, x);
      assert.equal(r.statusCode, 200, r.body);
    };
    const ac = async (kalemler: object[]) => {
      const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi(kalemler));
      assert.equal(r.statusCode, 200, r.body);
      const id = (r.json() as Talebim).id;
      return { id, dieler: (await kalemDiesi(id)).map((x) => x.dieId!) };
    };

    const cikan = await ac([partiKalemi({ partiId: 900011 }), partiKalemi({ partiId: 900012 })]);
    const t1 = await talepAl(cikan.id);
    await kaydet({ ...govde(t1), kalemler: t1.kalemler.slice(0, 1) });
    assert.deepEqual([await durum(cikan.dieler[0]!), await durum(cikan.dieler[1]!)], ['acik', 'iptal']);

    const iptal = await ac([partiKalemi({ partiId: 900013 })]);
    const t2 = await talepAl(iptal.id);
    await kaydet({ ...govde(t2), durum: 'iptal', iptalNedeni: 'Deneme iptal' });
    assert.equal(await durum(iptal.dieler[0]!), 'iptal');
    const geri = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${iptal.id}/iptali-geri-al`, { gerekce: 'Deneme geri', surum: (await talepAl(iptal.id)).surum });
    assert.equal(geri.statusCode, 200, geri.body);
    const yeniDie = (await kalemDiesi(iptal.id))[0]!.dieId!;
    assert.notEqual(yeniDie, iptal.dieler[0]);
    assert.equal(await durum(yeniDie), 'acik');
    assert.equal(await durum(iptal.dieler[0]!), 'iptal');
    const yeni = (await ortam!.sahip.tek<Record<string, unknown>>(
      'SELECT parti_id AS "partiId", malzeme_no AS "malzemeNo", hizmet_no AS "hizmetNo", adet, acilis FROM uretim_emirleri_dis_islem_emri WHERE id = $1', [yeniDie]))!;
    assert.deepEqual(yeni, { partiId: 900013, malzemeNo: parcaNo, hizmetNo, adet: 5, acilis: 'talep' });

    const silinen = await ac([partiKalemi({ partiId: 900014 })]);
    const sil = await istek(cerezTalep, 'POST', `/satin-alma-talepleri/${silinen.id}/sil`, { surum: (await talepAl(silinen.id)).surum });
    assert.equal(sil.statusCode, 200, sil.body);
    assert.equal(await durum(silinen.dieler[0]!), 'iptal');

    const { isEmriId } = await fasonIsEmri();
    const emirli = await ac([emirKalemi(isEmriId, { uygulananMalzemeNo: parcaNo })]);
    const t3 = await talepAl(emirli.id);
    await kaydet({ ...govde(t3), durum: 'iptal', iptalNedeni: 'Deneme iptal' });
    assert.equal(await durum(emirli.dieler[0]!), 'acik');

    // Parçası firmaya gitmiş belge talep iptalinde açık kalır; iptal geri alınınca ikinci belge açılmaz.
    const gidisli = await ac([partiKalemi({ partiId: 900015 })]);
    await ortam!.sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (die_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 2, $2, now())", [gidisli.dieler[0], yoneticiId]);
    const t4 = await talepAl(gidisli.id);
    await kaydet({ ...govde(t4), durum: 'iptal', iptalNedeni: 'Deneme iptal' });
    assert.equal(await durum(gidisli.dieler[0]!), 'acik');
    const geri2 = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${gidisli.id}/iptali-geri-al`, { gerekce: 'Deneme geri', surum: (await talepAl(gidisli.id)).surum });
    assert.equal(geri2.statusCode, 200, geri2.body);
    assert.deepEqual((await kalemDiesi(gidisli.id)).map((x) => x.dieId), [gidisli.dieler[0]]);
    assert.equal(Number((await ortam!.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM uretim_emirleri_dis_islem_emri WHERE parti_id = 900015'))!.n), 1);

    // Sipariş değişikliğiyle iptal edilen (siparişten ve talepten çıkan) kalemin belgesi iptal olur.
    const sipli = await ac([partiKalemi({ partiId: 900016 }), partiKalemi({ partiId: 900017 })]);
    const s = ortam!.sahip;
    const kalemler = (await s.sorgu<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1 ORDER BY sira', [sipli.id])).map((x) => x.id);
    const teklif = crypto.randomUUID();
    // 4661: kayıtsız firmanın siparişi değiştirilmez; sipariş kayıtlı firmayla kurulur.
    await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', $3, current_date, 'TRY', 1)", [sipli.id, teklif, firmaId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [sipli.id, teklif]);
    await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'SA-FT-7', 'SA-FT-7', current_date)", [sipli.id, teklif]);
    for (const k of kalemler) {
      await s.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [sipli.id, teklif, k]);
      await s.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 5, 'adet')", [sipli.id, teklif, k]);
    }
    await s.sorgu("UPDATE satin_alma_talep SET durum = 'siparis_verildi' WHERE id = $1", [sipli.id]);
    const t5 = await talepAl(sipli.id);
    const sp = t5.karar!.siparisler[0]!;
    const q = t5.teklifler.find((x) => x.id === teklif)!;
    const d = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${sipli.id}/siparis-degistir`, {
      teklifId: teklif,
      satirlar: sp.satirlar.map((r) => ({
        kalemId: r.kalemId, miktar: r.miktar, birim: r.birim, birimFiyat: q.fiyatlar.find((f) => f.kalemId === r.kalemId)!.birimFiyat,
        beklenenTeslim: r.beklenenTeslim ?? null, notlar: r.notlar ?? '', iptal: r.kalemId === kalemler[1],
      })),
      baslik: { vadeGun: q.vadeGun, kdvOrani: sp.kdvOrani ?? null, teslimYeri: sp.teslimYeri ?? '', tedarikciNotu: sp.tedarikciNotu ?? '', icNot: sp.icNot ?? '' },
      gerekce: 'Deneme gerekçe', teyitKisi: 'Deneme telefon', teyitTarihi: '2026-11-24', surum: t5.surum,
    });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual([await durum(sipli.dieler[0]!), await durum(sipli.dieler[1]!)], ['acik', 'iptal']);
  });

  // 3712 (Test2): Taleplerim bloğu parça bağlı kalemde kod, ad ve yürürlükteki revizyonu taşır; parçasız kalemde alanlar gelmez.
  test('4068: emre bağlı fason sipariş satırı sevkiyata emir, parça ve adetle ayrı alım düşer; bağsız satır firma alımında kalır', async () => {
    const { isEmriId, emirId } = await fasonIsEmri();
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([emirKalemi(isEmriId, { miktar: '12' })]));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    const s = ortam!.sahip;
    const kalemId = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [t.id]))!.id;
    const duzKalem = crypto.randomUUID();
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 2, 'Deneme ambalaj', 4, 'adet')", [t.id, duzKalem]);
    const teklif = crypto.randomUUID();
    await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', $3, '2026-12-01', 'TRY', 1)", [t.id, teklif, firmaId]);
    for (const k of [kalemId, duzKalem]) await s.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [t.id, teklif, k]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [t.id, teklif]);
    // Tarihler sabit: beklenen teslim sabitken sipariş, teklif ve karar günü current_date olursa takvim ilerleyince CHECK (beklenen_teslim >= siparis_tarihi) bozulur.
    await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi, beklenen_teslim) VALUES ($1, $2, 'SA-FT-9', 'SA-FT-9', '2026-12-01', '2026-12-10')", [t.id, teklif]);
    const satir = (await s.tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, beklenen_teslim) VALUES ($1, $2, $3, 12, 'adet', '2026-12-08') RETURNING id", [t.id, teklif, kalemId]))!.id;
    await s.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 4, 'adet')", [t.id, teklif, duzKalem]);
    await s.sorgu("UPDATE satin_alma_talep SET durum = 'siparis_verildi' WHERE id = $1", [t.id]);
    const alimlar = async () => s.sorgu<{ firma: number; gun: string; satir: number | null; emir: number | null; is: number | null; malzeme: number | null; adet: string | null }>(
      `SELECT firma_id AS firma, istenen_tarih::text AS gun, siparis_satiri_id AS satir, uretim_emri_id AS emir, is_emri_id AS is, malzeme_no AS malzeme, adet::text AS adet
         FROM sevkiyat_bekleyen WHERE kaynak = 'alim' AND talep_id = $1 AND kaldirildi IS NULL ORDER BY id`, [t.id]);
    const surum = async () => (await s.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [t.id]))!.surum;
    const y = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/teslim-yontemi`, { teslimYontemi: 'biz_alacagiz', surum: await surum() });
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual(await alimlar(), [
      { firma: firmaId, gun: '2026-12-10', satir: null, emir: null, is: null, malzeme: null, adet: null },
      { firma: firmaId, gun: '2026-12-08', satir, emir: emirId, is: isEmriId, malzeme: parcaNo, adet: '12.0000' },
    ]);
    // Satırın adedi değişince alım izler; yöntem kalkınca ikisi de düşer.
    await s.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 10 WHERE id = $1', [satir]);
    const z = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/teslim-yontemi`, { teslimYontemi: 'firma_getirir', surum: await surum() });
    assert.equal(z.statusCode, 200, z.body);
    assert.deepEqual((await alimlar()).map((x) => [x.satir, x.adet]), [[null, null], [satir, '10.0000']]);
    // Sipariş değişikliğiyle fason kalemi çıkınca satır silinir (bağı boşalır), fason alımı düşer, firma alımı kalır.
    const tt = ((await istek(cerezYonetici, 'GET', '/satin-alma-acilis')).json() as AcilisCevabi).talepler.find((x) => x.id === t.id)!;
    const sp = tt.karar!.siparisler[0]!;
    const q = tt.teklifler.find((x) => x.id === teklif)!;
    const d = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/siparis-degistir`, {
      teklifId: teklif,
      satirlar: sp.satirlar.map((r) => ({
        kalemId: r.kalemId, miktar: r.miktar, birim: r.birim, birimFiyat: q.fiyatlar.find((f) => f.kalemId === r.kalemId)!.birimFiyat,
        beklenenTeslim: r.beklenenTeslim ?? null, notlar: r.notlar ?? '', iptal: r.kalemId === kalemId,
      })),
      baslik: { vadeGun: q.vadeGun, kdvOrani: sp.kdvOrani ?? null, teslimYeri: sp.teslimYeri ?? '', tedarikciNotu: sp.tedarikciNotu ?? '', icNot: sp.icNot ?? '' },
      gerekce: 'Deneme gerekçe', teyitKisi: 'Deneme telefon', teyitTarihi: '2026-11-24', surum: tt.surum,
    });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual((await alimlar()).map((x) => [x.satir, x.emir]), [[null, null]]);
    const b = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/teslim-yontemi`, { teslimYontemi: null, surum: await surum() });
    assert.equal(b.statusCode, 200, b.body);
    assert.deepEqual(await alimlar(), []);
  });

  // 4661 a (Test): eski kayıtsız fason siparişi firmaya bağlanınca firma fason işaretli olmalı; bağlanınca ilk siparişin yan işleri kurulur.
  test('4661 D1: kayıtsız fason siparişi fason işaretsiz firmaya bağlanmaz; fason firmaya bağlanınca ödeme planı, adım firması ve alım satırı kurulur', async () => {
    const { isEmriId, emirId } = await fasonIsEmri();
    const s = ortam!.sahip;
    const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([emirKalemi(isEmriId, { miktar: '12' })]));
    assert.equal(r.statusCode, 200, r.body);
    const t = r.json() as Talebim;
    // Adım firması seçilmemiş (fason, firmasız); kayıtsız teklifin siparişi verilmiş eski veri.
    await s.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [isEmriId]);
    const kalemId = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [t.id]))!.id;
    const teklif = crypto.randomUUID();
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'ORN Kayitsiz', NULL, '2026-12-01', 'TRY', 1)", [t.id, teklif]);
    await s.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [t.id, teklif, kalemId]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [t.id, teklif]);
    await s.sorgu(`INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi, beklenen_teslim, logo_gonderim_durumu, logo_hata, logo_gonderim_zamani)
      VALUES ($1, $2, 'SA-FT-K', 'SA-FT-K', '2026-12-01', '2026-12-10', 'hata', $3, now())`, [t.id, teklif, ILETILER.logoKayitsizTedarikci]);
    const satir = (await s.tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, beklenen_teslim) VALUES ($1, $2, $3, 12, 'adet', '2026-12-08') RETURNING id", [t.id, teklif, kalemId]))!.id;
    await s.sorgu("UPDATE satin_alma_talep SET durum = 'siparis_verildi', teslim_yontemi = 'biz_alacagiz' WHERE id = $1", [t.id]);
    const fasonFirma = await istek(cerezYonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Fason K', tur: 'tedarikci', fason: true });
    assert.equal(fasonFirma.statusCode, 200, fasonFirma.body);
    const fasonId = (fasonFirma.json() as { firma: { id: number } }).firma.id;
    const surum = async () => (await s.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [t.id]))!.surum;
    const bagla = async (firma: number) => istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/teklifler/${teklif}/firma-bagla`, { firmaId: firma, surum: await surum() });
    const planlar = async () => Number((await s.tek<{ n: string }>('SELECT count(*) AS n FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1 AND satin_alma_teklif_id = $2', [t.id, teklif]))!.n);
    const adimFirmasi = async () => (await s.tek<{ f: number | null }>('SELECT fason_firma_id AS f FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.f;
    const alimlar = async () => s.sorgu<{ firma: number; satir: number | null; emir: number | null }>(
      "SELECT firma_id AS firma, siparis_satiri_id AS satir, uretim_emri_id AS emir FROM sevkiyat_bekleyen WHERE kaynak = 'alim' AND talep_id = $1 AND kaldirildi IS NULL ORDER BY id", [t.id]);
    assert.deepEqual([await planlar(), await adimFirmasi(), await alimlar()], [0, null, []]);

    const red = await bagla(firmaId);
    assert.equal(red.statusCode, 422, red.body);
    assert.equal((red.json() as { mesaj: string }).mesaj, ILETILER.fasonFirmaDegil('Deneme Fason A'));
    assert.deepEqual([await planlar(), await adimFirmasi()], [0, null]);

    const ok = await bagla(fasonId);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.ok((await planlar()) > 0);
    assert.equal(await adimFirmasi(), fasonId);
    assert.deepEqual(await alimlar(), [{ firma: fasonId, satir, emir: emirId }]);
    assert.equal((await s.tek<{ d: string }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis WHERE talep_id = $1', [t.id]))!.d, 'bekliyor');
  });

  test('3712: talebim kalemi işlenen parçanın kodunu, adını ve revizyonunu taşır; parçasız kalemde alan yok', async () => {
    servis.parcaRevizyonuCozucusuKaydet(async (_db, nolar) => new Map(nolar.flatMap((n): [number, string][] => (n === parcaNo ? [[n, 'B']] : []))));
    try {
      const { isEmriId } = await fasonIsEmri();
      const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([partiKalemi({ partiId: 900004, konumId: null }), emirKalemi(isEmriId)]));
      assert.equal(r.statusCode, 200, r.body);
      const [bagli, bagsiz] = (r.json() as Talebim).kalemler;
      assert.deepEqual([bagli?.uygulananKod, bagli?.uygulananAd, bagli?.uygulananRevizyon], ['HM-SAT-00001', 'Deneme mil', 'B']);
      assert.deepEqual([bagsiz?.uygulanan, 'uygulananKod' in bagsiz!, 'uygulananAd' in bagsiz!, 'uygulananRevizyon' in bagsiz!], [null, false, false, false]);
    } finally {
      servis.parcaRevizyonuCozucusuKaydet(async () => new Map());
    }
  });
  // 2881 (karar 2879 a): fason kaleminin revizyonu hizmet kartının değil uygulanacak parçanındır. Teklif anında yürürlükteki revizyon
  // kalem bağında gelir; sipariş satırına sipariş anında parçanın revizyonu sabitlenir; stoka giden satır revizyonun kartını taşır.
  test('2881: fason sipariş satırının revizyonu uygulanacak parçadan; teklifte o anki, siparişte sabitlenen', async () => {
    const revizyon = new Map<number, string>([[parcaNo, 'C'], [hizmetNo, 'HZ']]);
    servis.parcaRevizyonuCozucusuKaydet(async (_db, nolar) => new Map(nolar.flatMap((n): [number, string][] => (revizyon.has(n) ? [[n, revizyon.get(n)!]] : []))));
    try {
      const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([partiKalemi({ partiId: 900003, konumId: null, miktar: '2' })]));
      assert.equal(r.statusCode, 200, r.body);
      const t = r.json() as Talebim;
      const s = ortam!.sahip;
      const kalemId = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [t.id]))!.id;
      const teklif = crypto.randomUUID();
      await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', current_date, 'TRY', 1)", [t.id, teklif]);
      await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [t.id, teklif]);
      await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'SA-FT-2', 'SA-FT-2', current_date)", [t.id, teklif]);
      const satir = (await s.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 2, 'adet') RETURNING id", [t.id, teklif, kalemId]))!.id;

      // Kataloğa bağlanmamış (kart bekleyen) ama uygulanacak parçası seçilmiş kalem de parçasının revizyonunu alır (Test 2).
      const kartsizKalem = crypto.randomUUID();
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, uygulanan_malzeme_no) VALUES ($1, $2, 2, 'Deneme kartsız işlem', $3)", [t.id, kartsizKalem, parcaNo]);
      const kartsiz = (await s.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 1, 'adet') RETURNING id", [t.id, teklif, kartsizKalem]))!.id;

      // Revizyonu yazılacak satırın kartı parçadır, hizmet kartı değil.
      assert.deepEqual(await ortam!.vt.tx((db) => sorgular.revizyonsuzSiparisSatirlari(db, t.id)),
        [{ id: satir, malzemeNo: parcaNo }, { id: kartsiz, malzemeNo: parcaNo }]);
      // Bu kayıttan önce var olan satır yazılmaz (Test B1).
      assert.deepEqual(await ortam!.vt.tx((db) => sorgular.revizyonsuzSiparisSatirlari(db, t.id, [satir])), [{ id: kartsiz, malzemeNo: parcaNo }]);
      await s.sorgu('DELETE FROM satin_alma_siparis_satiri WHERE id = $1', [kartsiz]);
      // Stok: eşleşme hizmet kartıyla kalır, revizyon parçadan sorulur.
      const [okunan] = await ortam!.vt.tx((db) => servis.siparisSatirlari(db, [satir]));
      assert.deepEqual([okunan?.malzemeNo, okunan?.revizyonMalzemeNo], [hizmetNo, parcaNo]);

      await s.sorgu("UPDATE satin_alma_siparis_satiri SET parca_revizyonu = 'B' WHERE id = $1", [satir]);
      assert.deepEqual(await ortam!.vt.tx((db) => sorgular.revizyonsuzSiparisSatirlari(db, t.id)), []);
      const a = await istek(cerezOkur, 'GET', '/satin-alma-acilis');
      assert.equal(a.statusCode, 200, a.body);
      const talep = (a.json() as AcilisCevabi).talepler.find((x) => x.id === t.id)!;
      assert.equal(talep.kalemBaglari?.[0]?.uygulanan?.revizyon, 'C');
      assert.equal(talep.karar?.siparisler[0]?.satirlar[0]?.parcaRevizyonu, 'B');
    } finally {
      servis.parcaRevizyonuCozucusuKaydet(async () => new Map());
    }
  });

  // 2881 Test B1: revizyon yalnız o kayıtta yeni açılan sipariş satırına yazılır. Revizyonsuz kalmış eski satır (2881 öncesi fason
  // siparişi) talep sonradan kaydedilince kayıt anının revizyonuyla dolmaz; sipariş anındaki revizyon bilinmez, boş kalır.
  test('2881: talep yeniden kaydedilince revizyonsuz eski sipariş satırı dolmaz', async () => {
    servis.parcaRevizyonuCozucusuKaydet(async (_db, nolar) => new Map(nolar.map((n): [number, string] => [n, 'D'])));
    try {
      const r = await istek(cerezTalep, 'POST', '/satin-alma-talepleri/hizli-ac', fasonTalebi([partiKalemi({ partiId: 900004, konumId: null, miktar: '2' })]));
      assert.equal(r.statusCode, 200, r.body);
      const t = r.json() as Talebim;
      const s = ortam!.sahip;
      const kalemId = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_talep_kalemi WHERE talep_id = $1', [t.id]))!.id;
      const teklif = crypto.randomUUID();
      await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', current_date, 'TRY', 1)", [t.id, teklif]);
      await s.sorgu('INSERT INTO satin_alma_teklif_satiri (talep_id, teklif_id, kalem_id, birim_fiyat) VALUES ($1, $2, $3, 10)', [t.id, teklif, kalemId]);
      await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [t.id, teklif]);
      await s.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'SA-FT-3', 'SA-FT-3', current_date)", [t.id, teklif]);
      const satir = (await s.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 2, 'adet') RETURNING id", [t.id, teklif, kalemId]))!.id;
      await s.sorgu("UPDATE satin_alma_talep SET durum = 'siparis_verildi' WHERE id = $1", [t.id]);

      const a = await istek(cerezYonetici, 'GET', '/satin-alma-acilis');
      assert.equal(a.statusCode, 200, a.body);
      const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...govde } = (a.json() as AcilisCevabi).talepler.find((x) => x.id === t.id)!;
      const k = await istek(cerezYonetici, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...govde, notlar: 'Deneme yeniden kayıt' });
      assert.equal(k.statusCode, 200, k.body);
      const rev = await s.tek<{ rev: string | null; n: number }>(
        'SELECT parca_revizyonu AS rev, (SELECT count(*)::int FROM satin_alma_siparis_satiri WHERE talep_id = $2) AS n FROM satin_alma_siparis_satiri WHERE id = $1', [satir, t.id]);
      assert.deepEqual(rev, { rev: null, n: 1 }, 'satır yerinde kalır, revizyonu boş kalır');
    } finally {
      servis.parcaRevizyonuCozucusuKaydet(async () => new Map());
    }
  });
});
