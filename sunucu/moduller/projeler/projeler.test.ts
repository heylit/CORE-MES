import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  Proje, ProjeListesiCevabi, ProjeSiparisKalemleriCevabi, ProjeYonetimiCevabi, SiparisProjeleriCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { projeAdlari, projeGetir, projeKoduIleBul, projeNo, projeSecenekleri, siparisEmirCozucusuKaydet, siparisinProjeleri, siparistenProjeAc } from './disari.ts';

const PAROLA = 'dogru-parola-1';

describe('projeler (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let operator = '';
  let maliyetsizYazar = '';
  let yoneticiId = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisYap(rolKodu: string | null, yoneticiId: number | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `proje-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null && yoneticiId !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  // Finans firma ekleme tekrar korumalıdır; her POST kendi istek kimliğiyle gider.
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  // 224: yeni proje onaylı siparişle açılır; konusu sipariş olmayan testler ortak siparişi kullanır.
  let ortakSiparis = 0;
  async function ortak(): Promise<number> {
    if (ortakSiparis === 0) ortakSiparis = (await siparisAc(await firmaAc('Deneme Müşteri Ortak'), true)).id;
    return ortakSiparis;
  }
  // 4612 a: Projeler formunda kod kendiliğinden verilir; kodu ölçen testler siparişten açılış ucunun kod alanını kullanır.
  async function projeAc(govde: Record<string, unknown>): Promise<Proje> {
    const c = await siparistenAc(yonetici, await ortak(), govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<Proje>();
  }
  // 224 öncesi açılmış siparişsiz proje: bugün yalnız veritabanında var olabilir.
  async function eskiProjeAc(kod: string, ad: string, firmaId: number | null = null): Promise<Proje> {
    const satir = await vt().tek<{ id: number }>(
      'INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [kod, ad, firmaId, yoneticiId],
    );
    return (await oku(yonetici, `/projeler/${satir?.id ?? 0}`)).json<Proje>();
  }
  const guncelle = (p: Proje, degisen: Record<string, unknown>): Promise<LightMyRequestResponse> =>
    gonder(yonetici, `/projeler/${p.id}/guncelle`, {
      ad: p.ad, firmaId: p.firmaId, baslangic: p.baslangic, bitis: p.bitis, aciklama: p.aciklama, durum: p.durum, surum: p.surum, ...degisen,
    });
  async function firmaAc(ad: string): Promise<number> {
    const c = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri' });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number } }>().firma.id;
  }
  async function firmaPasif(id: number): Promise<void> {
    const f = (await oku(yonetici, `/musteri-tedarikci/firmalar/${id}`)).json<{ firma: { surum: number } }>();
    assert.equal((await gonder(yonetici, `/finans/firmalar/${id}/pasif`, { surum: f.firma.surum })).statusCode, 200);
  }

  // Sipariş Siparişler'in uçlarıyla açılır ve onaylanır; malzeme kartı doğrudan yazılır (kart açılışı bu testin konusu değil).
  async function mamulAc(): Promise<number> {
    if (!ortam) throw new Error('Test veritabanı yok');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PRJ-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const kimlik = `prj-dnm-${(sayac += 1)}`;
    const satir = await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'PRJ-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme mamul' } }), yoneticiId],
    );
    return satir?.no ?? 0;
  }
  async function siparisAc(firmaId: number, onayla: boolean, termin = '2026-11-15'): Promise<SiparisAyrintisi> {
    const c = await gonder(yonetici, '/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-10-19', termin, kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: await mamulAc(), miktar: '10', birimFiyat: '1', termin: null, aciklama: null }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SiparisAyrintisi>();
    if (!onayla) return s;
    const o = await gonder(yonetici, `/siparisler/${s.id}/onayla`, { surum: s.surum });
    assert.equal(o.statusCode, 200, o.body);
    return o.json<SiparisAyrintisi>();
  }
  const siparistenAc = (cerez: string, siparisId: number, govde: Record<string, unknown>): Promise<LightMyRequestResponse> =>
    gonder(cerez, `/projeler/siparisten/${siparisId}/ac`, govde);

  before(async () => {
    ortam = await testVeritabaniKur('projeler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null, null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    operator = (await girisYap('operator', y.id)).cerez;
    // Projeyi yazan ama maliyet görmeyen rol (180): bugün böyle yerleşik rol yok, test kendi rolünü açar.
    const rol = await vt().tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('prj_maliyetsiz', 'Deneme proje yazarı') RETURNING id");
    for (const islem of ['sayfa.projeler', 'projeler.yaz']) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    maliyetsizYazar = (await girisYap('prj_maliyetsiz', y.id)).cerez;
    // 3272: onayda kendiliğinden proje ve emir açılışı burada ölçülmez (uretim-emirleri/siparis-acilisi.test.ts); ayar kapalıdır.
    await vt().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [y.id]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki: yönetici açar ve listeler; sayfası olmayan rol 403 alır ve kayıt açılmaz; girişsiz 401', async () => {
    const p = await projeAc({ kod: 'YT.01', ad: 'Yetki projesi' });
    assert.equal((await oku(yonetici, '/projeler')).statusCode, 200);
    assert.equal((await oku(yonetici, `/projeler/${p.id}`)).statusCode, 200);
    assert.equal((await oku(operator, '/projeler')).statusCode, 403);
    assert.equal((await oku(operator, `/projeler/${p.id}`)).statusCode, 403);
    assert.equal((await oku(operator, '/projeler/firma-secenekleri')).statusCode, 403);
    const once = await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_proje');
    assert.equal((await gonder(operator, '/projeler', { kod: 'YT.02', ad: 'Yetkisiz', siparisId: await ortak() })).statusCode, 403);
    assert.equal((await gonder(operator, `/projeler/${p.id}/guncelle`, { ad: 'X', durum: 'aktif', surum: p.surum })).statusCode, 403);
    assert.deepEqual(await vt().tek('SELECT count(*)::int AS n FROM projeler_proje'), once);
    assert.equal((await app.inject({ method: 'GET', url: '/api/projeler' })).statusCode, 401);
  });

  test('PRJ-01 kod büyük harfe çevrilir; tire kabul (4525); boşluk ve 24 karakteri aşan kod reddedilir', async () => {
    const p = await projeAc({ kod: ' ab.12_x ', ad: 'Biçim projesi' });
    assert.equal(p.kod, 'AB.12_X');
    assert.equal((await projeAc({ kod: '01-26-orn', ad: 'Tireli proje' })).kod, '01-26-ORN');
    for (const kod of ['A B', 'A'.repeat(25), '', 'ÇAĞ']) {
      assert.equal((await siparistenAc(yonetici, await ortak(), { kod, ad: 'Ret' })).statusCode, 400, kod);
    }
    for (const kod of ['a-b', 'A B', 'A'.repeat(25)]) {
      await assert.rejects(vt().tx((db) => db.sorgu(
        'INSERT INTO projeler_proje (kod, ad, olusturan_id) SELECT $1, $2, id FROM kisi LIMIT 1', [kod, 'Doğrudan'],
      )), /projeler_proje_kod_bicim/, kod);
    }
    await vt().tx((db) => db.sorgu("INSERT INTO projeler_proje (kod, ad, olusturan_id) SELECT 'A-B.1_2', 'Doğrudan tireli', id FROM kisi LIMIT 1"));
  });

  test('PRJ-02 kod tekildir: ikinci açılış 409 ve alanı gösterir', async () => {
    await projeAc({ kod: 'TEK.1', ad: 'İlk' });
    const c = await siparistenAc(yonetici, await ortak(), { kod: 'tek.1', ad: 'İkinci' });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(c.json().mesaj, 'Bu proje kodu kullanılıyor.');
  });

  test('PRJ-03 kod açıldıktan sonra değişmez: güncelleme gövdesindeki kod yok sayılır, doğrudan yazma reddedilir', async () => {
    const p = await projeAc({ kod: 'SABIT.1', ad: 'Sabit' });
    const c = await guncelle(p, { kod: 'BASKA.1', ad: 'Sabit 2' });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([c.json<Proje>().kod, c.json<Proje>().ad], ['SABIT.1', 'Sabit 2']);
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE projeler_proje SET kod = 'BASKA.2' WHERE id = $1", [p.id])), /değişmez/);
    await vt().tx((db) => db.sorgu("UPDATE projeler_proje SET ad = 'Ad değişir' WHERE id = $1", [p.id]));
  });

  test('PRJ-04 bitiş başlangıçtan önce olamaz (uçta ve veritabanında); aynı gün ve sonrası kabul', async () => {
    const c = await gonder(yonetici, '/projeler', { kod: 'TRH.1', ad: 'Tarih', baslangic: '2026-11-10', bitis: '2026-11-09', siparisId: await ortak() });
    assert.equal(c.statusCode, 400, c.body);
    const p = await projeAc({ kod: 'TRH.2', ad: 'Tarih', baslangic: '2026-11-10', bitis: '2026-11-10' });
    assert.equal((await guncelle(p, { bitis: '2026-11-01' })).statusCode, 400);
    assert.equal((await guncelle(p, { bitis: '2026-12-01' })).statusCode, 200);
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE projeler_proje SET bitis = '2026-01-01' WHERE id = $1", [p.id])), /projeler_proje_tarih_sirasi/);
  });

  test('PRJ-05 siparişsiz eski projede firma finanstan: olmayan ve pasif firma seçilemez; bağlı firma pasifleşse de proje onda kalır', async () => {
    const firma = await firmaAc('Deneme Müşteri A');
    const p = await eskiProjeAc('FRM.1', 'Firmalı', firma);
    assert.deepEqual([p.firmaId, p.firmaAd], [firma, 'Deneme Müşteri A']);
    const olmayan = await guncelle(p, { firmaId: 999999 });
    assert.deepEqual([olmayan.statusCode, olmayan.json().mesaj], [400, 'Firma bulunamadı.']);
    const baska = await firmaAc('Deneme Müşteri A2');
    await firmaPasif(baska);
    const pasif = await guncelle(p, { firmaId: baska });
    assert.deepEqual([pasif.statusCode, pasif.json().mesaj], [400, 'Pasif firma projeye seçilemez.']);
    await firmaPasif(firma);
    assert.equal((await guncelle(p, { ad: 'Firmalı 2' })).statusCode, 200, 'mevcut bağ kalır');
    const secenek = (await oku(yonetici, '/projeler/firma-secenekleri?ara=Deneme')).json<{ firmalar: { id: number }[] }>();
    assert.ok(!secenek.firmalar.some((f) => f.id === firma), 'pasif firma seçicide yok');
  });

  test('PRJ-06 sürüm: eski sürümle güncelleme 409, kayıt değişmez; olmayan proje 404', async () => {
    const p = await projeAc({ kod: 'SRM.1', ad: 'Sürüm' });
    assert.equal((await guncelle(p, { ad: 'Birinci' })).statusCode, 200);
    const eski = await guncelle(p, { ad: 'İkinci' });
    assert.equal(eski.statusCode, 409, eski.body);
    assert.equal((await oku(yonetici, `/projeler/${p.id}`)).json<Proje>().ad, 'Birinci');
    assert.equal((await guncelle({ ...p, id: 999999, surum: 1 }, { ad: 'X' })).statusCode, 404);
  });

  test('PRJ-17 yeniden açma: kapanmış proje gerekçesiz aktife alınmaz; gerekçeli açılış statü geçmişine kişi ve notla yazılır', async () => {
    const p = await projeAc({ kod: 'YAC.1', ad: 'Yeniden açılacak' });
    const kapali = await guncelle(p, { durum: 'iptal' });
    assert.equal(kapali.statusCode, 200, kapali.body);
    for (const yenidenAcmaGerekcesi of [undefined, '   ']) {
      const ret = await guncelle(kapali.json<Proje>(), { durum: 'aktif', yenidenAcmaGerekcesi });
      assert.equal(ret.statusCode, 400, ret.body);
      assert.equal(ret.json<{ alan: string }>().alan, 'yenidenAcmaGerekcesi');
    }
    assert.equal((await oku(yonetici, `/projeler/${p.id}`)).json<Proje>().durum, 'iptal', 'reddedilen açılış kaydı değiştirmez');
    const acik = await guncelle(kapali.json<Proje>(), { durum: 'aktif', yenidenAcmaGerekcesi: 'Ek parti geldi' });
    assert.equal(acik.statusCode, 200, acik.body);
    const y = (await oku(yonetici, `/projeler/${p.id}/yonetim`)).json<ProjeYonetimiCevabi>();
    assert.deepEqual([y.statu?.ad, y.statu?.serbest, y.statuGecmisi[0]?.not], ['Yeniden açıldı', true, 'Ek parti geldi']);
    assert.ok(y.statuGecmisi[0]?.kisiAd, 'kişi sunucudan');
    const sade = await guncelle(acik.json<Proje>(), { ad: 'Açık kalır', yenidenAcmaGerekcesi: 'yok sayılır' });
    assert.equal(sade.statusCode, 200, sade.body);
    assert.equal((await oku(yonetici, `/projeler/${p.id}/yonetim`)).json<ProjeYonetimiCevabi>().statuGecmisi.length, 1, 'açık projede satır düşmez');
  });

  test('PRJ-16 kısmi gövde: gönderilmeyen alan silinmez, istek reddedilir; null açıkça siler; bütçe gönderilmezse kalır', async () => {
    const p = await projeAc({ kod: 'KSM.1', ad: 'Kısmi', baslangic: '2026-11-02', bitis: '2026-12-31', aciklama: 'Not', butceTutari: '700' });
    for (const eksik of ['firmaId', 'baslangic', 'bitis', 'aciklama']) {
      const govde: Record<string, unknown> = {
        ad: p.ad, firmaId: p.firmaId, baslangic: p.baslangic, bitis: p.bitis, aciklama: p.aciklama, durum: p.durum, surum: p.surum,
      };
      delete govde[eksik];
      const c = await gonder(yonetici, `/projeler/${p.id}/guncelle`, govde);
      assert.equal(c.statusCode, 400, `${eksik}: ${c.body}`);
      assert.equal(c.json<{ alan: string }>().alan, eksik);
    }
    const kayit = (await oku(yonetici, `/projeler/${p.id}`)).json<Proje>();
    assert.deepEqual([kayit.baslangic, kayit.bitis, kayit.aciklama, kayit.surum], ['2026-11-02', '2026-12-31', 'Not', p.surum], 'reddedilen istek kaydı değiştirmez');
    const butcesiz = await guncelle(p, { ad: 'Kısmi 2' });
    assert.equal(butcesiz.statusCode, 200, butcesiz.body);
    assert.deepEqual([butcesiz.json<Proje>().butceTutari, butcesiz.json<Proje>().butceParaBirimi], ['700.00', 'TRY'], 'gönderilmeyen bütçe kalır');
    const bosalt = await guncelle(butcesiz.json<Proje>(), { baslangic: null, bitis: null, aciklama: null });
    assert.equal(bosalt.statusCode, 200, bosalt.body);
    assert.deepEqual([bosalt.json<Proje>().baslangic, bosalt.json<Proje>().bitis, bosalt.json<Proje>().aciklama], [null, null, null], 'null açıkça siler');
  });

  test('liste: arama kod ve adda, durum süzgeci, sayfalı cevap; açan ve zaman sunucudan', async () => {
    const p = await projeAc({ kod: 'LST.1', ad: 'Listelenen gövde' });
    await projeAc({ kod: 'LST.2', ad: 'Kapanacak' }).then((k) => guncelle(k, { durum: 'tamamlandi' }));
    const ara = (await oku(yonetici, '/projeler?ara=listelenen')).json<ProjeListesiCevabi>();
    assert.deepEqual(ara.satirlar.map((s) => s.kod), ['LST.1']);
    const tamam = (await oku(yonetici, '/projeler?ara=LST&durum=tamamlandi')).json<ProjeListesiCevabi>();
    assert.deepEqual(tamam.satirlar.map((s) => s.kod), ['LST.2']);
    assert.equal(tamam.toplam, 1);
    const kayit = await vt().tek<{ olusturan_id: number }>('SELECT olusturan_id FROM projeler_proje WHERE id = $1', [p.id]);
    assert.ok((kayit?.olusturan_id ?? 0) > 0);
    assert.match(p.olusturma, /T\d{2}:\d{2}/);
    assert.equal((await oku(yonetici, '/projeler?ara=%25')).json<ProjeListesiCevabi>().toplam, 0, 'joker karakter metin gibi aranır');
  });

  test('disari.ts: kod, özet, seçenekler (varsayılan yalnız aktif) ve adlar', async () => {
    const a = await projeAc({ kod: 'DIS.A', ad: 'Dış A' });
    const b = await eskiProjeAc('DIS.B', 'Dış B');
    await guncelle(b, { durum: 'iptal' });
    await vt().tx(async (db) => {
      assert.equal(await projeNo(db, a.id), 'DIS.A');
      assert.equal(await projeNo(db, 999999), null);
      assert.deepEqual(await projeGetir(db, b.id), {
        id: b.id, kod: 'DIS.B', ad: 'Dış B', durum: 'iptal', firmaId: null, siparisId: null, siparisIdleri: [], butceTutari: null, butceParaBirimi: null, firmaKodu: null, genel: false,
      });
      assert.equal(await projeGetir(db, 999999), null);
      assert.equal((await projeKoduIleBul(db, ' dis.a '))?.id, a.id);
      assert.equal(await projeKoduIleBul(db, 'dis-a'), null);
      const aktifler = (await projeSecenekleri(db)).map((p) => p.kod);
      assert.ok(aktifler.includes('DIS.A') && !aktifler.includes('DIS.B'));
      assert.ok((await projeSecenekleri(db, { yalnizAktif: false })).some((p) => p.kod === 'DIS.B'));
      const adlar = await projeAdlari(db, [a.id, a.id, 999999]);
      assert.deepEqual([...adlar], [[a.id, 'Dış A']]);
      assert.equal((await projeAdlari(db, [])).size, 0);
    });
  });

  test('PRJ-56 (4974) siparişten proje açma isteği iki kez gelince tek proje açılır, ikincisi hata değil aynı projeyi alır', async () => {
    const s = await siparisAc(await firmaAc('Deneme Çift Basış'), true);
    const istek = () => app.inject({
      method: 'POST', url: `/api/projeler/siparisten/${s.id}/ac`, payload: { kod: 'ORN.CIFT', ad: 'ORN çift basış' }, headers: { cookie: yonetici, 'istek-kimligi': kimlik },
    });
    const kimlik = randomUUID();
    const [a, b] = await Promise.all([istek(), istek()]);
    assert.deepEqual([a.statusCode, b.statusCode], [200, 200], `${a.body} ${b.body}`);
    assert.equal(a.json<Proje>().id, b.json<Proje>().id);
  });

  test('PRJ-07 proje onaylı siparişten açılır: firma siparişten gelir, bağ kaydedilir; taslak sipariş 400, olmayan 404', async () => {
    const firma = await firmaAc('Deneme Müşteri S');
    const onayli = await siparisAc(firma, true);
    const c = await siparistenAc(yonetici, onayli.id, { kod: 'SIP.1', ad: 'Siparişten', firmaId: 999999 });
    assert.equal(c.statusCode, 200, c.body);
    const p = c.json<Proje>();
    assert.deepEqual([p.siparisId, p.firmaId, p.firmaAd], [onayli.id, firma, 'Deneme Müşteri S'], 'gövdedeki firma yok sayılır');
    const taslak = await siparisAc(firma, false);
    const ret = await siparistenAc(yonetici, taslak.id, { kod: 'SIP.2', ad: 'Taslaktan' });
    assert.deepEqual([ret.statusCode, ret.json().mesaj], [400, 'Proje yalnız onaylı siparişten açılır.']);
    assert.equal((await siparistenAc(yonetici, 999999, { kod: 'SIP.3', ad: 'Yok' })).statusCode, 404);
    assert.equal((await vt().tek('SELECT 1 AS var FROM projeler_proje WHERE kod IN ($1, $2)', ['SIP.2', 'SIP.3'])), null);
    const formdan = await gonder(yonetici, '/projeler', { ad: 'Formdan', siparisId: onayli.id, firmaId: 999999 });
    assert.equal(formdan.statusCode, 200, formdan.body);
    assert.deepEqual([formdan.json<Proje>().siparisId, formdan.json<Proje>().firmaId, formdan.json<Proje>().kategori], [onayli.id, firma, 'PRJ'],
      'proje formu da aynı kuralla açar; siparişli proje Müşteri kategorisinde');
  });

  test('PRJ-07 disari.ts siparistenProjeAc (281): onaylı siparişe bağlı açar, firma siparişten; bütçe yalnız maliyet görenden; taslak reddedilir', async () => {
    const firma = await firmaAc('Deneme Müşteri Dis');
    const s = await siparisAc(firma, true);
    const temel = { baslangic: null, bitis: null, aciklama: null, butceTutari: '900', butceParaBirimi: null };
    const goren: Kullanici = { id: yoneticiId, ad: 'Deneme', islemler: ['projeler.yaz', 'finans.maliyet-oku'] };
    const gormeyen: Kullanici = { ...goren, islemler: ['projeler.yaz'] };
    const a = await vt().tx((db) => siparistenProjeAc(db, goren, s.id, { ...temel, kod: 'DSA.1', ad: 'Acil 1' }));
    const b = await vt().tx((db) => siparistenProjeAc(db, gormeyen, s.id, { ...temel, kod: 'DSA.2', ad: 'Acil 2' }));
    assert.deepEqual(Object.keys(a), ['projeId']);
    const pa = (await oku(yonetici, `/projeler/${a.projeId}`)).json<Proje>();
    const pb = (await oku(yonetici, `/projeler/${b.projeId}`)).json<Proje>();
    assert.deepEqual([pa.siparisId, pa.firmaId, pa.butceTutari], [s.id, firma, '900.00']);
    assert.deepEqual([pb.siparisId, pb.firmaId, pb.butceTutari], [s.id, firma, null], 'maliyet görmeyenin bütçesi yazılmaz');
    const taslak = await siparisAc(firma, false);
    await assert.rejects(vt().tx((db) => siparistenProjeAc(db, goren, taslak.id, { ...temel, kod: 'DSA.3', ad: 'Taslak' })), /yalnız onaylı siparişten/);
    assert.equal(await vt().tek("SELECT 1 AS var FROM projeler_proje WHERE kod = 'DSA.3'"), null);
  });

  test('PRJ-07 yetki: proje yazmayan rol siparişten açamaz (403, kayıt açılmaz); siparişin projelerini okuyamaz', async () => {
    const s = await siparisAc(await firmaAc('Deneme Müşteri Y'), true);
    assert.equal((await siparistenAc(operator, s.id, { kod: 'SIP.Y1', ad: 'Yetkisiz' })).statusCode, 403);
    assert.equal(await vt().tek("SELECT 1 AS var FROM projeler_proje WHERE kod = 'SIP.Y1'"), null);
    assert.equal((await oku(operator, `/projeler/siparis/${s.id}`)).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: `/api/projeler/siparisten/${s.id}/ac`, payload: { kod: 'SIP.Y2', ad: 'Girişsiz' } })).statusCode, 401);
  });

  test('siparişin projeleri: bir siparişten birden çok proje açılır; uç ve disari.ts açılış sırasıyla verir', async () => {
    const s = await siparisAc(await firmaAc('Deneme Müşteri C'), true);
    // 4612 a: sipariş kaydında müşteri projesi kendiliğinden açılır ve siparişin ana projesidir.
    const ilk = (await oku(yonetici, `/projeler/siparis/${s.id}`)).json<SiparisProjeleriCevabi>().projeler;
    assert.equal(ilk.length, 1);
    const a = (await siparistenAc(yonetici, s.id, { kod: 'COK.A', ad: 'Birinci' })).json<Proje>();
    const b = (await siparistenAc(yonetici, s.id, { kod: 'COK.B', ad: 'İkinci' })).json<Proje>();
    const cevap = (await oku(yonetici, `/projeler/siparis/${s.id}`)).json<SiparisProjeleriCevabi>();
    assert.deepEqual(cevap.projeler.map((p) => p.kod), [ilk[0]!.kod, 'COK.A', 'COK.B']);
    await vt().tx(async (db) => {
      const ozet = await siparisinProjeleri(db, s.id);
      assert.deepEqual(ozet.map((p) => [p.id, p.siparisId]), [[ilk[0]!.id, s.id], [a.id, s.id], [b.id, s.id]]);
      assert.deepEqual(await siparisinProjeleri(db, 999999), []);
      assert.equal((await projeGetir(db, a.id))?.siparisId, s.id);
    });
  });

  test('PRJ-08 siparişe bağlı projede firma değişmez; bağ doğrudan yazmayla da değişmez', async () => {
    const firma = await firmaAc('Deneme Müşteri D');
    const baska = await firmaAc('Deneme Müşteri E');
    const s = await siparisAc(firma, true);
    const p = (await siparistenAc(yonetici, s.id, { kod: 'SBT.1', ad: 'Bağlı' })).json<Proje>();
    const ret = await guncelle(p, { firmaId: baska });
    assert.deepEqual([ret.statusCode, ret.json().mesaj], [400, 'Siparişe bağlı projenin firması siparişin firmasıdır; değiştirilemez.']);
    assert.equal((await guncelle(p, { firmaId: null })).statusCode, 400, 'firma boşaltılamaz');
    const tamam = await guncelle(p, { ad: 'Bağlı 2' });
    assert.equal(tamam.statusCode, 200, tamam.body);
    assert.deepEqual([tamam.json<Proje>().firmaId, tamam.json<Proje>().siparisId], [firma, s.id]);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE projeler_proje SET siparis_id = NULL WHERE id = $1', [p.id])), /sipariş değişmez/);
    const elle = await eskiProjeAc('SBT.ELLE', 'Elle');
    assert.equal((await guncelle(elle, { firmaId: baska })).statusCode, 200, 'siparişsiz projede firma serbest');
    // 4020 c: siparişsiz projenin ana siparişi boştan dolabilir (ara tabloya ana yazılır); dolduktan sonra değişmez.
    await vt().tx((db) => db.sorgu('UPDATE projeler_proje SET siparis_id = $2 WHERE id = $1', [elle.id, s.id]));
    assert.deepEqual(await vt().sorgu('SELECT siparis_id, ana FROM projeler_proje_siparis WHERE proje_id = $1', [elle.id]), [{ siparis_id: s.id, ana: true }]);
    const ikinci = await siparisAc(firma, true);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE projeler_proje SET siparis_id = $2 WHERE id = $1', [elle.id, ikinci.id])), /sipariş değişmez/);
  });

  test('PRJ-18 bitiş sipariş terminine bağlı: boş ya da termine eşit bitiş bağlı açılır; elle değişen bitiş bağı koparır, Bağla geri bağlar', async () => {
    const s = await siparisAc(await firmaAc('Deneme Müşteri BG'), true);
    const p = (await siparistenAc(yonetici, s.id, { kod: 'BAG.1', ad: 'Bağlı bitiş' })).json<Proje>();
    assert.deepEqual([p.bitis, p.bitisBagli], [s.termin, true]);
    const esit = (await siparistenAc(yonetici, s.id, { kod: 'BAG.2', ad: 'Termine eşit', bitis: s.termin })).json<Proje>();
    assert.equal(esit.bitisBagli, true);
    const farkli = (await siparistenAc(yonetici, s.id, { kod: 'BAG.3', ad: 'Başka bitiş', bitis: '2026-11-20' })).json<Proje>();
    assert.deepEqual([farkli.bitis, farkli.bitisBagli], ['2026-11-20', false]);
    const gec = (await siparistenAc(yonetici, s.id, { kod: 'BAG.4', ad: 'Geç başlangıç', baslangic: '2026-11-20' })).json<Proje>();
    assert.deepEqual([gec.bitis, gec.bitisBagli], [null, false], 'başlangıç terminden sonraysa bitiş boş kalır');

    const ad = await guncelle(p, { ad: 'Yalnız ad' });
    assert.equal(ad.statusCode, 200, ad.body);
    assert.equal(ad.json<Proje>().bitisBagli, true, 'bitiş değişmeyince bağ kalır');
    const elle = await guncelle(ad.json<Proje>(), { bitis: '2026-11-18' });
    assert.deepEqual([elle.json<Proje>().bitis, elle.json<Proje>().bitisBagli], ['2026-11-18', false]);

    const eski = await gonder(yonetici, `/projeler/${p.id}/bitis-bagla`, { surum: p.surum });
    assert.equal(eski.statusCode, 409, 'eski sürümle bağlanmaz');
    const bag = await gonder(yonetici, `/projeler/${p.id}/bitis-bagla`, { surum: elle.json<Proje>().surum });
    assert.equal(bag.statusCode, 200, bag.body);
    assert.deepEqual([bag.json<Proje>().bitis, bag.json<Proje>().bitisBagli], [s.termin, true]);
    const gecBag = await gonder(yonetici, `/projeler/${gec.id}/bitis-bagla`, { surum: gec.surum });
    assert.deepEqual([gecBag.statusCode, gecBag.json().mesaj], [400, 'Başlangıç sipariş termininden sonra; bitiş termine bağlanamaz.']);

    const siparissiz = await eskiProjeAc('BAG.ELLE', 'Siparişsiz');
    const ret = await gonder(yonetici, `/projeler/${siparissiz.id}/bitis-bagla`, { surum: siparissiz.surum });
    assert.deepEqual([ret.statusCode, ret.json().mesaj], [400, 'Bu proje siparişten açılmadı; bitiş bir termine bağlanamaz.']);
    assert.equal((await gonder(operator, `/projeler/${p.id}/bitis-bagla`, { surum: 1 })).statusCode, 403);
  });

  test('3244 projenin sipariş kalemleri: termin siparişten (bağlı), parti, malzeme ve teslim takvimi (4323 D4b); fiyat gelmez; siparişsiz projede boş', async () => {
    const s = await siparisAc(await firmaAc('Deneme Müşteri KL'), true);
    const p = (await siparistenAc(yonetici, s.id, { kod: 'KLM.1', ad: 'Kalemli' })).json<Proje>();
    const c = await oku(yonetici, `/projeler/${p.id}/siparis-kalemleri`);
    assert.equal(c.statusCode, 200, c.body);
    const k = c.json<ProjeSiparisKalemleriCevabi>();
    assert.deepEqual([k.siparisler.map((x) => [x.no, x.ana, x.emirli]), k.enGecTermin, k.siparisler[0]?.kalemler.length], [[[s.no, true, false]], s.termin, 1]);
    const [kalem] = k.siparisler[0]?.kalemler ?? [];
    assert.deepEqual([kalem?.termin, kalem?.terminElle, kalem?.partiler, kalem?.miktar], [s.termin, false, [], '10.000']);
    assert.equal(kalem !== undefined && 'birimFiyat' in kalem, false, 'fiyat taşınmaz');
    assert.deepEqual(kalem?.takvim, [], '4323 D4b: takvimsiz kalem');
    // 4323 D4b: kalemin teslim takvimi sırasıyla gelir (adet ve termin; ekran satır başına gösterir).
    await ortam!.sahip.sorgu("INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 1, 4, '2027-01-10'), ($1, 2, 6, '2027-01-20')", [kalem!.id]);
    const t = (await oku(yonetici, `/projeler/${p.id}/siparis-kalemleri`)).json<ProjeSiparisKalemleriCevabi>().siparisler[0]?.kalemler[0]?.takvim;
    assert.deepEqual(t?.map((x) => [x.sira, Number(x.adet), x.termin]), [[1, 4, '2027-01-10'], [2, 6, '2027-01-20']]);
    const elle = await eskiProjeAc('KLM.ELLE', 'Siparişsiz');
    const bos = await oku(yonetici, `/projeler/${elle.id}/siparis-kalemleri`);
    assert.deepEqual(bos.json(), { enGecTermin: null, siparisler: [] });
    assert.equal((await oku(operator, `/projeler/${p.id}/siparis-kalemleri`)).statusCode, 403);
    assert.equal((await oku(yonetici, '/projeler/999999/siparis-kalemleri')).statusCode, 404);
  });

  test('4020 c projeye birden çok sipariş: ekleme, en geç termin, kalemler sipariş başına, çıkarma kuralları, yetki', async () => {
    const firma = await firmaAc('Deneme Müşteri Çoklu');
    const ana = await siparisAc(firma, true, '2026-11-15');
    const ek = await siparisAc(firma, true, '2026-12-20');
    const p = (await siparistenAc(yonetici, ana.id, { kod: 'COK.1', ad: 'Çoklu' })).json<Proje>();
    assert.deepEqual([p.siparisId, p.bitis, p.bitisBagli], [ana.id, '2026-11-15', true]);
    const emirli = new Set<number>();
    siparisEmirCozucusuKaydet(async (_db, idler) => new Set(idler.filter((i) => emirli.has(i))));
    try {
      const ekle = (siparisId: number, surum: number) => gonder(yonetici, `/projeler/${p.id}/siparisler/ekle`, { siparisId, surum });
      assert.equal((await ekle(ek.id, p.surum + 5)).statusCode, 409, 'eski sürüm');
      const e = await ekle(ek.id, p.surum);
      assert.equal(e.statusCode, 200, e.body);
      const sonra = e.json<Proje>();
      // Ana değişmez; bitiş termine bağlı olduğundan en geç termine kayar.
      assert.deepEqual([sonra.siparisId, sonra.bitis, sonra.bitisBagli, sonra.surum > p.surum], [ana.id, '2026-12-20', true, true]);
      const k = (await oku(yonetici, `/projeler/${p.id}/siparis-kalemleri`)).json<ProjeSiparisKalemleriCevabi>();
      assert.deepEqual(k.siparisler.map((x) => [x.id, x.ana, x.kalemler.length]), [[ana.id, true, 1], [ek.id, false, 1]]);
      assert.equal(k.enGecTermin, '2026-12-20');
      assert.ok((await siparisinProjeleri(vt(), ek.id)).some((x) => x.id === p.id));
      assert.deepEqual((await projeGetir(vt(), p.id))?.siparisIdleri, [ana.id, ek.id]);
      // Ret: aynı sipariş, başka firma, onaysız. 4612 a: başka aktif projedeki sipariş de eklenir (kalemler ayrı projelerde olabilir).
      const ret = async (siparisId: number) => { const c = await ekle(siparisId, (await oku(yonetici, `/projeler/${p.id}`)).json<Proje>().surum); return [c.statusCode, c.json<{ mesaj: string }>().mesaj]; };
      assert.deepEqual(await ret(ek.id), [400, 'Sipariş bu projeye zaten bağlı.']);
      assert.deepEqual(await ret((await siparisAc(await firmaAc('Deneme Başka Firma'), true)).id), [400, 'Sipariş projenin firmasına ait değil.']);
      assert.deepEqual(await ret((await siparisAc(firma, false)).id), [400, 'Projeye yalnız onaylı sipariş eklenir.']);
      const baskaninki = await siparisAc(firma, true);
      assert.equal((await siparistenAc(yonetici, baskaninki.id, { kod: 'COK.2', ad: 'Başka' })).statusCode, 200);
      assert.deepEqual(await ret(baskaninki.id), [200, undefined]);
      // Çıkarma: ana çıkmaz, emirli çıkmaz; emirsiz ek çıkar ve bitiş kalan siparişe döner.
      const cikar = async (siparisId: number) => gonder(yonetici, `/projeler/${p.id}/siparisler/${siparisId}/cikar`, { surum: (await oku(yonetici, `/projeler/${p.id}`)).json<Proje>().surum });
      const anaCik = await cikar(ana.id);
      assert.deepEqual([anaCik.statusCode, anaCik.json<{ mesaj: string }>().mesaj], [409, 'Projenin ana siparişi çıkarılamaz.']);
      emirli.add(ek.satirlar[0]?.id ?? 0);
      assert.equal((await oku(yonetici, `/projeler/${p.id}/siparis-kalemleri`)).json<ProjeSiparisKalemleriCevabi>().siparisler[1]?.emirli, true);
      const emirliCik = await cikar(ek.id);
      assert.deepEqual([emirliCik.statusCode, emirliCik.json<{ mesaj: string }>().mesaj], [409, 'Bu siparişin kalemlerine bağlı üretim emri var; sipariş çıkarılamaz.']);
      emirli.clear();
      assert.equal((await gonder(operator, `/projeler/${p.id}/siparisler/${ek.id}/cikar`, { surum: 1 })).statusCode, 403);
      const c = await cikar(ek.id);
      assert.equal(c.statusCode, 200, c.body);
      assert.deepEqual([c.json<Proje>().bitis, (await projeGetir(vt(), p.id))?.siparisIdleri], ['2026-11-15', [ana.id, baskaninki.id]]);
      assert.deepEqual((await cikar(ek.id)).statusCode, 400, 'bağlı olmayan sipariş');
      assert.equal((await gonder(operator, `/projeler/${p.id}/siparisler/ekle`, { siparisId: ek.id, surum: 1 })).statusCode, 403);
      // Ana bağ veritabanında da çıkmaz.
      await assert.rejects(vt().tx((db) => db.sorgu('DELETE FROM projeler_proje_siparis WHERE proje_id = $1', [p.id])), /ana siparişi çıkarılamaz/);
      // Ana işaret elle kaldırılamaz, bağ başka projeye taşınamaz (4020-2, Risk N3).
      await assert.rejects(vt().tx((db) => db.sorgu('UPDATE projeler_proje_siparis SET ana = false WHERE proje_id = $1', [p.id])), /bağı değişmez/);
      await assert.rejects(vt().tx((db) => db.sorgu('UPDATE projeler_proje_siparis SET siparis_id = $2 WHERE proje_id = $1', [p.id, ek.id])), /bağı değişmez/);
    } finally {
      siparisEmirCozucusuKaydet(null);
    }
  });

  test('4020 c siparişsiz eski projeye eklenen ilk sipariş ana olur; firma eşleşmeli; sipariş seçici firmaya süzülür', async () => {
    const firma = await firmaAc('Deneme Müşteri Eski');
    const eski = await eskiProjeAc('COK.ESKI', 'Eski', firma);
    const s = await siparisAc(firma, true);
    const sec = (await oku(yonetici, `/projeler/siparis-secenekleri?firmaId=${firma}`)).json<{ siparisler: { id: number }[] }>();
    assert.deepEqual(sec.siparisler.map((x) => x.id), [s.id]);
    const c = await gonder(yonetici, `/projeler/${eski.id}/siparisler/ekle`, { siparisId: s.id, surum: eski.surum });
    assert.equal(c.statusCode, 200, c.body);
    // 4020-2: aktif projeye bağlı sipariş "bagsiz" seçicide yok; yeni proje formunun seçicisinde (süzgeçsiz) var.
    assert.deepEqual((await oku(yonetici, `/projeler/siparis-secenekleri?firmaId=${firma}&bagsiz=1`)).json<{ siparisler: unknown[] }>().siparisler, []);
    assert.equal((await oku(yonetici, `/projeler/siparis-secenekleri?firmaId=${firma}`)).json<{ siparisler: unknown[] }>().siparisler.length, 1);
    assert.equal(c.json<Proje>().siparisId, s.id);
    const k = (await oku(yonetici, `/projeler/${eski.id}/siparis-kalemleri`)).json<ProjeSiparisKalemleriCevabi>();
    assert.deepEqual(k.siparisler.map((x) => x.ana), [true]);
    // Kapanmış projeye sipariş eklenmez (Test1 M1).
    const kapali = await eskiProjeAc('COK.KPL', 'Kapalı', firma);
    await vt().sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [kapali.id]);
    const kr = await gonder(yonetici, `/projeler/${kapali.id}/siparisler/ekle`, { siparisId: (await siparisAc(firma, true)).id, surum: kapali.surum });
    assert.deepEqual([kr.statusCode, kr.json<{ mesaj: string }>().mesaj], [400, 'Kapanmış projenin siparişleri değişmez.']);
    const firmasiz = await eskiProjeAc('COK.FRMSZ', 'Firmasız');
    const r = await gonder(yonetici, `/projeler/${firmasiz.id}/siparisler/ekle`, { siparisId: (await siparisAc(firma, true)).id, surum: firmasiz.surum });
    assert.deepEqual([r.statusCode, r.json<{ mesaj: string }>().mesaj], [400, 'Sipariş projenin firmasına ait değil.']);
  });

  test('PRJ-09 bütçe: maliyet gören girer ve görür; para birimi verilmezse TRY; biçimsiz ve eksi tutar reddedilir', async () => {
    const p = await projeAc({ kod: 'BTC.1', ad: 'Bütçeli', butceTutari: '250000.50' });
    assert.deepEqual([p.butceTutari, p.butceParaBirimi], ['250000.50', 'TRY']);
    const bos = await projeAc({ kod: 'BTC.2', ad: 'Bütçesiz' });
    assert.deepEqual([bos.butceTutari, bos.butceParaBirimi], [null, null], 'girilmeyen bütçe null kalır, sıfır uydurulmaz');
    const usd = await guncelle(p, { butceTutari: '1000', butceParaBirimi: 'usd' });
    assert.equal(usd.statusCode, 200, usd.body);
    assert.deepEqual([usd.json<Proje>().butceTutari, usd.json<Proje>().butceParaBirimi], ['1000.00', 'USD']);
    const sil = await guncelle(usd.json<Proje>(), { butceTutari: null, butceParaBirimi: 'USD' });
    assert.deepEqual([sil.json<Proje>().butceTutari, sil.json<Proje>().butceParaBirimi], [null, null], 'tutarsız para birimi saklanmaz');
    for (const butceTutari of ['-5', '1,5', '1.234', 'abc']) {
      assert.equal((await gonder(yonetici, '/projeler', { kod: 'BTC.X', ad: 'Ret', butceTutari, siparisId: await ortak() })).statusCode, 400, butceTutari);
    }
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE projeler_proje SET butce_tutari = 10 WHERE id = $1", [bos.id])), /projeler_proje_butce_butun/);
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE projeler_proje SET butce_tutari = -1, butce_para_birimi = 'TRY' WHERE id = $1", [bos.id])), /projeler_proje_butce_tutar/);
    await vt().tx(async (db) => {
      const ozet = await projeGetir(db, p.id);
      assert.deepEqual([ozet?.butceTutari, ozet?.butceParaBirimi], [null, null], 'disari.ts güncel bütçeyi verir');
    });
  });

  test('PRJ-09 bütçe gizliliği: maliyet görmeyen alanı hiç almaz; gönderdiği bütçe yok sayılır ve var olan değer kalır', async () => {
    const p = await projeAc({ kod: 'GZL.1', ad: 'Gizli bütçe', butceTutari: '5000' });
    const ayrinti = await oku(maliyetsizYazar, `/projeler/${p.id}`);
    assert.equal(ayrinti.statusCode, 200, ayrinti.body);
    const gorunen = ayrinti.json<Record<string, unknown>>();
    assert.ok(!('butceTutari' in gorunen) && !('butceParaBirimi' in gorunen), 'ayrıntıda bütçe yok');
    const liste = (await oku(maliyetsizYazar, '/projeler?ara=GZL')).json<ProjeListesiCevabi>();
    assert.ok(liste.satirlar.every((s) => !('butceTutari' in s)), 'listede bütçe yok');
    const c = await gonder(maliyetsizYazar, `/projeler/${p.id}/guncelle`, {
      ad: 'Gizli bütçe 2', firmaId: p.firmaId, baslangic: null, bitis: null, aciklama: null, durum: 'aktif', surum: p.surum, butceTutari: '1',
    });
    assert.equal(c.statusCode, 200, c.body);
    assert.ok(!('butceTutari' in c.json<Record<string, unknown>>()));
    const sonra = (await oku(yonetici, `/projeler/${p.id}`)).json<Proje>();
    assert.deepEqual([sonra.ad, sonra.butceTutari, sonra.butceParaBirimi], ['Gizli bütçe 2', '5000.00', 'TRY'], 'bütçe değişmedi, ad değişti');
    const yeni = await gonder(maliyetsizYazar, '/projeler', { ad: 'Yeni', butceTutari: '9', siparisId: await ortak() });
    assert.equal(yeni.statusCode, 200, yeni.body);
    const kayit = await vt().tek<{ butce_tutari: string | null }>('SELECT butce_tutari FROM projeler_proje WHERE id = $1', [yeni.json<Proje>().id]);
    assert.equal(kayit?.butce_tutari, null, 'görmeyenin açtığı projede bütçe yazılmaz');
  });

  test('PRJ-10 (4612 a, 224 kalktı) taslak ve olmayan siparişle açılmaz; sipariş seçici yalnız onaylıları verir', async () => {
    const firma = await firmaAc('Deneme Müşteri Z');
    const taslak = await siparisAc(firma, false);
    const once = await vt().tek('SELECT count(*)::int AS n FROM projeler_proje');
    const ret = await gonder(yonetici, '/projeler', { ad: 'Taslak', siparisId: taslak.id });
    assert.deepEqual([ret.statusCode, ret.json().mesaj], [400, 'Proje yalnız onaylı siparişten açılır.']);
    assert.equal((await gonder(yonetici, '/projeler', { ad: 'Olmayan', siparisId: 999999 })).statusCode, 404);
    assert.deepEqual(await vt().tek('SELECT count(*)::int AS n FROM projeler_proje'), once);
    const onayli = await siparisAc(firma, true);
    const secenek = await oku(yonetici, `/projeler/siparis-secenekleri?ara=${encodeURIComponent(onayli.no)}`);
    assert.equal(secenek.statusCode, 200, secenek.body);
    const siparisler = secenek.json<{ siparisler: { id: number; no: string; firmaAd: string | null }[] }>().siparisler;
    assert.deepEqual(siparisler.map((x) => [x.id, x.firmaAd]), [[onayli.id, 'Deneme Müşteri Z']]);
    const hepsi = (await oku(yonetici, '/projeler/siparis-secenekleri')).json<{ siparisler: { id: number }[] }>().siparisler;
    assert.ok(!hepsi.some((x) => x.id === taslak.id), 'taslak sipariş seçicide yok');
    assert.equal((await oku(operator, '/projeler/siparis-secenekleri')).statusCode, 403);
  });

  test('3458-2 a şablon proje açılınca sessiz uygulanmaz (Görevleri dağıt bekler); kapalı şablon seçilemez', async () => {
    const kalem = { ad: 'Açılış görevi', dayanak: 'baslangic', gun: 1, sureGun: 2 };
    const ekle = async (ad: string, varsayilan: boolean, etkin = true): Promise<number> => {
      const c = await gonder(yonetici, '/projeler/sablonlar', { ad, varsayilan, etkin, kalemler: [kalem] });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ sablonlar: { id: number; ad: string }[] }>().sablonlar.find((x) => x.ad === ad)?.id ?? 0;
    };
    const gorevSayisi = async (projeId: number): Promise<number> =>
      (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_gorev WHERE proje_id = $1', [projeId]))?.n ?? -1;
    const secilen = await ekle('Seçilen açılış şablonu', false);
    const kapali = await ekle('Kapalı açılış şablonu', false, false);
    const a = await projeAc({ kod: 'SBL.1', ad: 'Şablonlu', baslangic: '2026-11-20', sablonId: secilen });
    assert.equal(await gorevSayisi(a.id), 0, 'seçilen şablon da açılışta uygulanmaz');
    const ret = await gonder(yonetici, '/projeler', { kod: 'SBL.2', ad: 'Kapalı', siparisId: await ortak(), sablonId: kapali });
    assert.equal(ret.statusCode, 400, ret.body);
    assert.equal(await vt().tek('SELECT 1 AS var FROM projeler_proje WHERE kod = $1', ['SBL.2']), null, 'proje de açılmaz');

    const varsayilan = await ekle('Varsayılan açılış şablonu', true);
    const b = await projeAc({ kod: 'SBL.3', ad: 'Varsayılanlı' });
    const c = await projeAc({ kod: 'SBL.4', ad: 'Şablonsuz', sablonId: null });
    assert.deepEqual([await gorevSayisi(b.id), await gorevSayisi(c.id)], [0, 0], 'varsayılan şablon sessiz uygulanmaz');
    const don = await vt().sorgu<{ proje_id: number; sablon_id: number }>(
      'SELECT proje_id, sablon_id FROM projeler_proje_sablonu WHERE proje_id = ANY($1::int[]) ORDER BY proje_id', [[a.id, b.id, c.id]],
    );
    assert.deepEqual(don, [], 'dağıtılmadan şablon donmaz');
    // Sonraki testler varsayılan şablonsuz açılışı bekler.
    const liste = (await oku(yonetici, '/projeler/sablonlar/liste')).json<{ sablonlar: { id: number; surum: number }[] }>().sablonlar;
    const v = liste.find((x) => x.id === varsayilan);
    const kapat = await gonder(yonetici, `/projeler/sablonlar/${varsayilan}/guncelle`, {
      ad: 'Varsayılan açılış şablonu', varsayilan: false, etkin: true, kalemler: [kalem], surum: v?.surum,
    });
    assert.equal(kapat.statusCode, 200, kapat.body);
  });
  test('3399 a: firma kodu siparişten projeye akar; projede değişir, boşaltılır; listede olmayan ya da pasif kod 400', async () => {
    for (const [kod, varsayilan] of [['ORNA', true], ['ORNB', false], ['ORNP', false]] as const) {
      const c = await gonder(yonetici, '/firma-kodlari/ekle', { kod, ad: `Deneme ${kod}`, varsayilan });
      assert.equal(c.statusCode, 200, c.body);
    }
    const firma = await firmaAc('Deneme Müşteri FK');
    const varsayilanli = await siparisAc(firma, false);
    assert.equal(varsayilanli.firmaKodu, 'ORNA', 'seçilmeyen sipariş varsayılan kodu alır');
    const c = await gonder(yonetici, '/siparisler/ekle', {
      firmaId: firma, musteriSiparisNo: null, siparisTarihi: '2026-10-19', termin: '2026-11-15', kdvOrani: '20', odemeKosulu: null, aciklama: null, firmaKodu: 'ORNB',
      satirlar: [{ malzemeNo: await mamulAc(), miktar: '10', birimFiyat: '1', termin: null, aciklama: null }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const s0 = c.json<SiparisAyrintisi>();
    assert.equal(s0.firmaKodu, 'ORNB');
    const s = (await gonder(yonetici, `/siparisler/${s0.id}/onayla`, { surum: s0.surum })).json<SiparisAyrintisi>();
    const p = (await siparistenAc(yonetici, s.id, { kod: 'FKD.1', ad: 'Firma kodlu' })).json<Proje>();
    assert.equal(p.firmaKodu, 'ORNB', 'proje siparişin kodunu alır');
    const secilen = (await siparistenAc(yonetici, s.id, { kod: 'FKD.2', ad: 'Seçilen', firmaKodu: 'ORNA' })).json<Proje>();
    assert.equal(secilen.firmaKodu, 'ORNA');
    const degisti = await guncelle(p, { firmaKodu: 'ORNA' });
    assert.equal(degisti.statusCode, 200, degisti.body);
    assert.equal(degisti.json<Proje>().firmaKodu, 'ORNA');
    const adi = await guncelle(degisti.json<Proje>(), { ad: 'Firma kodlu 2' });
    assert.equal(adi.statusCode, 200, adi.body);
    assert.equal(adi.json<Proje>().firmaKodu, 'ORNA', 'gönderilmeyen firma kodu yerinde kalır');
    assert.equal((await guncelle(adi.json<Proje>(), { firmaKodu: 'YOK' })).statusCode, 400);
    const bos = await guncelle(adi.json<Proje>(), { firmaKodu: null });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal(bos.json<Proje>().firmaKodu, null);
    const kodlar = (await oku(yonetici, '/firma-kodlari')).json<{ firmaKodlari: { id: number; kod: string; surum: number }[] }>().firmaKodlari;
    const pasif = kodlar.find((k) => k.kod === 'ORNP');
    assert.ok(pasif);
    assert.equal((await gonder(yonetici, `/firma-kodlari/${pasif.id}/duzenle`, { ad: 'Deneme ORNP', varsayilan: false, aktif: false, surum: pasif.surum })).statusCode, 200);
    assert.equal((await guncelle(bos.json<Proje>(), { firmaKodu: 'ORNP' })).statusCode, 400, 'pasif kod seçilemez');
    assert.equal((await siparistenAc(yonetici, s.id, { kod: 'FKD.3', ad: 'Pasif', firmaKodu: 'ORNP' })).statusCode, 400);
  });
});
