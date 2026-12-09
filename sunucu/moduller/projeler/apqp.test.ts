import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { DagitimCevabi, GorevAyrintisiCevabi, SablonListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { PROSES_HALKALARI } from '#paylasilan/sozlesme/proses.ts';
import type { ProsesHalkaDurumu } from '#paylasilan/sozlesme/proses.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { projelerBaglari } from '../../kablolama/projeler.ts';
import {
  apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet, apqpOnRotaCozucusuKaydet, apqpParcaCozucusuKaydet, apqpPfmeaCozucusuKaydet, apqpPpapCozucusuKaydet,
  projeGoreviKademeKayitlari,
} from './disari.ts';

const PAROLA = 'dogru-parola-1';

describe('APQP kaydı ve faz kapısı (3845 dilim 3; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let planlama = '';
  let planlamaId = 0;
  let proses = '';
  let kalite = '';
  let mudur = '';
  let satinAlma = '';
  let operator = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisYap(rolKodu: string | null, yonetenId: number | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `apqp-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null && yonetenId !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yonetenId, yeni, rol?.id ?? 0);
        await rolAl(db, yonetenId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const apqp = async (p: number): Promise<ApqpCevabi> => {
    const c = await oku(yonetici, `/projeler/${p}/apqp`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<ApqpCevabi>();
  };
  const surum = async (p: number): Promise<number> => (await apqp(p)).apqp?.surum ?? 0;
  const say = async (tablo: string): Promise<number> => (await vt().tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo}`))?.n ?? -1;

  // Teslimat okuması gerçek Proses yerine sahte halkalarla (bağ kablolamadadır); halka durumu test başına değişir.
  let halkaDurumu: ProsesHalkaDurumu = 'tamam';
  const sahteDosya = async (_db: unknown, no: number) => Promise.resolve({
    malzeme: { no, kod: `ORN-P-${String(no)}`, ad: 'ORN- parça' }, parcaRevizyonu: 'C', rota: { revizyon: 'B' },
    halkalar: PROSES_HALKALARI.map((anahtar) => ({ anahtar, durum: halkaDurumu, ozet: `ORN- ${anahtar}`, yol: '/proses' })),
  });

  // Sipariş Siparişler'in uçlarıyla açılır ve onaylanır; malzeme kartı doğrudan yazılır (projeler.test.ts ile aynı yol).
  let siparisId = 0;
  async function siparisHazirla(): Promise<void> {
    if (!ortam) throw new Error('Test veritabanı yok');
    const f = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN- APQP müşterisi', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('APQP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('apqp-dnm-1', 'mamul', 'APQP-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'apqp-dnm-1', com: { ad: 'ORN- mamul' } }), yoneticiId],
    );
    const c = await gonder(yonetici, '/siparisler/ekle', {
      firmaId: f.json<{ firma: { id: number } }>().firma.id, musteriSiparisNo: null, siparisTarihi: '2026-10-19', termin: '2026-11-15',
      kdvOrani: '20', odemeKosulu: null, aciklama: null, satirlar: [{ malzemeNo: kart?.no ?? 0, miktar: '10', birimFiyat: '1', termin: null, aciklama: null }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const sp = c.json<SiparisAyrintisi>();
    const o = await gonder(yonetici, `/siparisler/${sp.id}/onayla`, { surum: sp.surum });
    assert.equal(o.statusCode, 200, o.body);
    siparisId = sp.id;
  }

  async function projeAc(durum = 'aktif', siparisli = true): Promise<number> {
    const satir = await vt().tek<{ id: number }>(
      'INSERT INTO projeler_proje (kod, ad, durum, olusturan_id, siparis_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [`APQP.${(sayac += 1)}`, 'ORN- APQP projesi', durum, yoneticiId, siparisli ? siparisId : null],
    );
    return satir?.id ?? 0;
  }
  // Fazın elle kapanan PPAP öğelerini tamam yapar; kaynaklı teslimatlar sahte halkadan tamam gelir.
  async function hazir(p: number, faz: number): Promise<void> {
    for (const t of (await apqp(p)).teslimatlar.filter((x) => x.faz === faz && x.kaynak === 'elle' && x.ppapOge !== null)) {
      const c = await gonder(yonetici, `/projeler/${p}/apqp/ogeler/${String(t.ppapOge)}`, { durum: 'tamam', surum: await surum(p) });
      assert.equal(c.statusCode, 200, c.body);
    }
  }
  async function apqpliProje(seviye = 3): Promise<number> {
    const p = await projeAc();
    const c = await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye });
    assert.equal(c.statusCode, 200, c.body);
    return p;
  }
  const karar = async (cerez: string, p: number, faz: number, govde: Record<string, unknown>): Promise<LightMyRequestResponse> =>
    gonder(cerez, `/projeler/${p}/apqp/kapilar/${faz}/karar`, { surum: await surum(p), ...govde });

  before(async () => {
    ortam = await testVeritabaniKur('projeler_apqp');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null, null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    const pl = await girisYap('planlama_proje', y.id);
    planlama = pl.cerez;
    planlamaId = pl.id;
    proses = (await girisYap('proses_muhendisi', y.id)).cerez;
    kalite = (await girisYap('kalite', y.id)).cerez;
    mudur = (await girisYap('mudur', y.id)).cerez;
    satinAlma = (await girisYap('satin_alma', y.id)).cerez;
    operator = (await girisYap('operator', y.id)).cerez;
    apqpParcaCozucusuKaydet(sahteDosya);
    await siparisHazirla();
  });
  after(async () => {
    apqpParcaCozucusuKaydet(null); apqpPpapCozucusuKaydet(null); apqpPfmeaCozucusuKaydet(null);
    apqpOnRotaCozucusuKaydet(null); apqpKontrolPlaniCozucusuKaydet(null); apqpMsaCozucusuKaydet(null);
    await app?.close(); await ortam?.kaldir(); });

  test('PRJ-30 APQP açma: aktif projede bir kez, seviye 1-5; açılmamış projede kayıt null; kapanmış projede açılmaz; olmayan proje 404', async () => {
    const p = await projeAc();
    assert.deepEqual(await apqp(p), { apqp: null, kapilar: [], ogeler: [], parcalar: [], teslimatlar: [], acikKapiTaslari: [] });
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye: 0 })).statusCode, 400);
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, { seviye: 6 })).statusCode, 400);
    assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ac`, {})).statusCode, 400);
    const c = await gonder(planlama, `/projeler/${p}/apqp/ac`, { seviye: 3 });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.seviye, 3);
    assert.equal(a.apqp?.durdu, false);
    assert.equal(a.apqp?.pswDurumu, null);
    assert.equal(a.apqp?.gecilenFaz, 0);
    assert.equal(a.ogeler.length, 18);
    assert.ok(a.ogeler.every((o) => o.durum === null), 'elle işaretlenmemiş öğe null (sıfır uydurulmaz)');
    assert.equal((await gonder(planlama, `/projeler/${p}/apqp/ac`, { seviye: 2 })).statusCode, 409);

    const kapali = await projeAc('tamamlandi');
    assert.equal((await gonder(yonetici, `/projeler/${kapali}/apqp/ac`, { seviye: 3 })).statusCode, 400);
    assert.equal((await oku(yonetici, '/projeler/999999/apqp')).statusCode, 404);
    assert.equal((await gonder(yonetici, '/projeler/999999/apqp/ac', { seviye: 3 })).statusCode, 404);
  });

  test('yetki (3845 dilim 3 a): apqp-yaz planlama, proses, kalite, müdür; apqp-kapi yalnız müdür ve kalite; okuyan yazamaz; operatör okuyamaz; girişsiz 401', async () => {
    const p = await projeAc();
    // Okuyan (satın alma) APQP açamaz, öğe yazamaz, kapı kararı veremez; kayıt değişmez.
    assert.equal((await gonder(satinAlma, `/projeler/${p}/apqp/ac`, { seviye: 3 })).statusCode, 403);
    assert.equal((await apqp(p)).apqp, null);
    assert.equal((await gonder(proses, `/projeler/${p}/apqp/ac`, { seviye: 3 })).statusCode, 200);
    assert.equal((await oku(satinAlma, `/projeler/${p}/apqp`)).statusCode, 200);
    assert.equal((await gonder(satinAlma, `/projeler/${p}/apqp/ogeler/1`, { durum: 'tamam', surum: await surum(p) })).statusCode, 403);

    for (const yazan of [planlama, proses, kalite, mudur]) {
      assert.equal((await gonder(yazan, `/projeler/${p}/apqp/ogeler/5`, { durum: 'bekliyor', surum: await surum(p) })).statusCode, 200);
    }
    const onceKapi = await say('projeler_apqp_kapi');
    for (const kapisiz of [planlama, proses, satinAlma]) {
      assert.equal((await karar(kapisiz, p, 1, { karar: 'gec' })).statusCode, 403);
      assert.equal((await gonder(kapisiz, `/projeler/${p}/apqp/psw`, { durum: 'gonderildi', surum: await surum(p) })).statusCode, 403);
    }
    assert.equal(await say('projeler_apqp_kapi'), onceKapi);
    assert.equal((await apqp(p)).apqp?.pswDurumu, null);
    assert.equal((await karar(kalite, p, 1, { karar: 'gec' })).statusCode, 200);
    await hazir(p, 2);
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 200);
    for (const kapisiz of [planlama, proses, satinAlma]) {
      assert.equal((await gonder(kapisiz, `/projeler/${p}/apqp/kapilar/2/yeniden-ac`, { gerekce: 'ORN- deneme', surum: await surum(p) })).statusCode, 403);
    }
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/psw`, { durum: 'hazirlaniyor', surum: await surum(p) })).statusCode, 200);

    assert.equal((await oku(operator, `/projeler/${p}/apqp`)).statusCode, 403);
    assert.equal((await gonder(operator, `/projeler/${p}/apqp/ogeler/1`, { durum: 'tamam', surum: await surum(p) })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api/projeler/${p}/apqp` })).statusCode, 401);
  });

  test('PRJ-31 kapılar sırayla geçilir; fazda tek geçerli karar; şartlı geçiş açıklama ve şart maddesi ister; geçişte şart olmaz', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 400, 'faz 1 geçilmeden faz 2');
    assert.equal((await karar(mudur, p, 6, { karar: 'gec' })).statusCode, 400, 'faz 1-5');
    assert.equal((await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık madde var' })).statusCode, 400, 'şartsız şartlı');
    const sart = { metin: 'ORN- ölçü raporu eksik', sorumluKisiId: yoneticiId, sonGun: '2026-12-15' };
    assert.equal((await karar(mudur, p, 1, { karar: 'sartli', sartlar: [sart] })).statusCode, 400, 'açıklamasız şartlı');
    assert.equal((await karar(mudur, p, 1, { karar: 'gec', sartlar: [sart] })).statusCode, 400, 'şartlı geç');
    assert.equal(await say('projeler_apqp_kapi_sarti'), 0);

    const c = await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık madde var', sartlar: [sart] });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.gecilenFaz, 1);
    const k = a.kapilar[0];
    assert.equal(k?.karar, 'sartli');
    assert.deepEqual(k?.sartlar.map((s) => [s.sira, s.metin, s.sorumluKisiId, s.sonGun]), [[1, sart.metin, yoneticiId, sart.sonGun]]);
    assert.ok(k?.kararVerenAd);
    assert.equal((await karar(kalite, p, 1, { karar: 'gec' })).statusCode, 400, 'fazda tek geçerli karar');
    await hazir(p, 2);
    // 4025 A6: kapı 1'in şartı açık; geçiş onayla verilir.
    assert.equal((await karar(kalite, p, 2, { karar: 'gec', acikSartlaGec: true })).statusCode, 200);
    assert.equal((await apqp(p)).apqp?.gecilenFaz, 2);
  });

  test('PRJ-32 dur kararı açıklama ister, APQP\'yi durdurur; durmuş APQP\'de sonraki kapıya karar verilmez', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur' })).statusCode, 400);
    const c = await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- müşteri resmi değişti' });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<ApqpCevabi>().apqp?.durdu, true);
    assert.equal(c.json<ApqpCevabi>().apqp?.gecilenFaz, 1);
    assert.equal((await karar(mudur, p, 3, { karar: 'gec' })).statusCode, 400);
  });

  test('PRJ-33 kapı yeniden açılır: gerekçe zorunlu, karar silinmez iz kalır; sonraki faz kararı varken önceki açılmaz; dur açılınca APQP sürer', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- bekleme' })).statusCode, 200);
    const ac = async (cerez: string, faz: number, govde: Record<string, unknown>) =>
      gonder(cerez, `/projeler/${p}/apqp/kapilar/${faz}/yeniden-ac`, { surum: await surum(p), ...govde });
    assert.equal((await ac(mudur, 2, {})).statusCode, 400);
    assert.equal((await ac(mudur, 1, { gerekce: 'ORN- yanlış karar' })).statusCode, 400, 'faz 2 kararı geçerli');
    assert.equal((await ac(mudur, 3, { gerekce: 'ORN- yanlış karar' })).statusCode, 400, 'kararı olmayan faz');
    assert.equal((await ac(planlama, 2, { gerekce: 'ORN- yanlış karar' })).statusCode, 403);
    const c = await ac(kalite, 2, { gerekce: 'ORN- müşteri onayladı' });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>();
    assert.equal(a.apqp?.durdu, false);
    const eski = a.kapilar.find((k) => k.faz === 2);
    assert.equal(eski?.karar, 'dur');
    assert.equal(eski?.yenidenAcmaGerekcesi, 'ORN- müşteri onayladı');
    assert.ok(eski?.yenidenAcanAd);
    assert.ok(eski?.yenidenAcmaAn);
    await hazir(p, 2);
    assert.equal((await karar(mudur, p, 2, { karar: 'gec' })).statusCode, 200);
    assert.equal((await apqp(p)).kapilar.filter((k) => k.faz === 2).length, 2, 'eski karar silinmez');
    // Veritabanı da korur: fazda ikinci geçerli karar ve şart satırı değişikliği reddedilir.
    await assert.rejects(vt().tek(
      "INSERT INTO projeler_apqp_kapi (proje_id, faz, karar, karar_veren_id) VALUES ($1, 2, 'gec', $2)", [p, yoneticiId],
    ), /projeler_apqp_kapi_gecerli_tek/);
  });

  test('PRJ-33 şart satırı değişmez ve silinmez (yalnız ekleme)', async () => {
    const p = await apqpliProje();
    const c = await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık', sartlar: [{ metin: 'ORN- madde', sorumluKisiId: yoneticiId, sonGun: '2026-12-01' }] });
    assert.equal(c.statusCode, 200, c.body);
    const kapiId = c.json<ApqpCevabi>().kapilar[0]?.id ?? 0;
    await assert.rejects(vt().tek("UPDATE projeler_apqp_kapi_sarti SET metin = 'ORN- değişti' WHERE kapi_id = $1", [kapiId]));
    await assert.rejects(vt().tek('DELETE FROM projeler_apqp_kapi_sarti WHERE kapi_id = $1', [kapiId]));
  });

  test('PRJ-35 teslimatlar: kaynaklı olan sahibinden okunur, elle tamam kaynağı ezmez, gerekmez her öğede geçer; siparişsiz projede sipariş teslimatı bekliyor', async () => {
    const p = await apqpliProje();
    const t = async (anahtar: string) => (await apqp(p)).teslimatlar.find((x) => x.anahtar === anahtar);
    assert.equal((await t('siparis'))?.durum, 'tamam');
    assert.equal((await t('ppap-5'))?.durum, 'tamam');
    assert.equal((await t('ppap-5'))?.yolAdi, 'Rotayı aç');
    assert.equal((await t('ppap-6'))?.durum, null, 'elle işaretlenmemiş öğe bilinmez');
    assert.equal((await apqp(p)).parcalar[0]?.parcaRevizyonu, 'C');
    halkaDurumu = 'eksik';
    try {
      assert.equal((await t('ppap-5'))?.durum, 'eksik');
      assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/5`, { durum: 'tamam', surum: await surum(p) })).statusCode, 200);
      assert.equal((await t('ppap-5'))?.durum, 'eksik', 'elle tamam kaynağı ezmez');
      assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/5`, { durum: 'gerekmez', aciklama: 'ORN- seviye istemiyor', surum: await surum(p) })).statusCode, 200);
      assert.equal((await t('ppap-5'))?.durum, 'gerekmez');
    } finally {
      halkaDurumu = 'tamam';
    }
    const sp = await projeAc('aktif', false);
    assert.equal((await gonder(yonetici, `/projeler/${sp}/apqp/ac`, { seviye: 3 })).statusCode, 200);
    const a = await apqp(sp);
    assert.equal(a.teslimatlar.find((x) => x.anahtar === 'siparis')?.durum, 'bekliyor');
    assert.equal(a.teslimatlar.find((x) => x.anahtar === 'ppap-5')?.durum, null, 'parça yoksa bilinmez');
  });

  test('PRJ-36 "Geç" yalnız fazın teslimatları tamamken; açıkken şartlı geçilir; şart sorumlusu etkin kişi olmalı', async () => {
    const p = await apqpliProje();
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    const r = await karar(mudur, p, 2, { karar: 'gec' });
    assert.equal(r.statusCode, 400, 'faz 2 elle öğeleri açık');
    assert.match(r.body, /açık teslimat/);
    const pasifId = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN- ayrılan kişi', kullaniciAdi: `apqp-pasif-${(sayac += 1)}`, parola: PAROLA });
      await db.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [id]);
      return id;
    });
    const sart = (kisi: number) => [{ metin: 'ORN- MSA eksik', sorumluKisiId: kisi, sonGun: '2026-12-20' }];
    assert.equal((await karar(mudur, p, 2, { karar: 'sartli', aciklama: 'ORN- açık', sartlar: sart(pasifId) })).statusCode, 400);
    assert.equal((await karar(mudur, p, 2, { karar: 'sartli', aciklama: 'ORN- açık', sartlar: sart(yoneticiId) })).statusCode, 200);
    await hazir(p, 3);
    assert.equal((await karar(mudur, p, 3, { karar: 'gec', acikSartlaGec: true })).statusCode, 200, 'faz 3 hepsi tamam (kapı 2 şartı açık, onaylı)');
  });

  test('PRJ-35 proses okuması olmayan teslimat durumunu görür; proses özeti, bağlantısı ve parça revizyonları gizlenir', async () => {
    const p = await apqpliProje();
    const tam = await apqp(p);
    const c = await oku(satinAlma, `/projeler/${p}/apqp`);
    assert.equal(c.statusCode, 200, c.body);
    const kisitli = c.json<ApqpCevabi>();
    const proses = (a: ApqpCevabi) => a.teslimatlar.filter((t) => t.kaynak === 'proses');
    assert.ok(proses(tam).some((t) => t.ozet !== null && t.yol !== null));
    assert.deepEqual(proses(kisitli).map((t) => t.durum), proses(tam).map((t) => t.durum));
    assert.ok(proses(kisitli).every((t) => t.ozet === null && t.yol === null && t.yolAdi === null));
    assert.ok(kisitli.parcalar.length > 0 && kisitli.parcalar.every((x) => x.parcaRevizyonu === null && x.rotaRevizyonu === null));
    // 4205 D5: Proses'ten gelen otomatik kanıt (PFMEA yayını) da gizlenir; başka alan değişmez.
    // 4205 D5b: Kalite'den gelen MSA kanıtı Kalite okumasına bağlıdır (PRJ-50); burada karşılaştırma dışı.
    const kanitsiz = (a: ApqpCevabi) => a.teslimatlar.filter((t) => t.kaynak !== 'proses')
      .map((t) => ({ ...t, otomatikKanit: t.anahtar === 'ppap-6' || t.anahtar === 'ppap-8' ? null : t.otomatikKanit }));
    assert.equal(kisitli.teslimatlar.find((t) => t.anahtar === 'ppap-6')?.otomatikKanit, null);
    assert.deepEqual(kanitsiz(kisitli), kanitsiz(tam));
  });

  test('3975-2 parçanın PPAP dosyası Kalite Merkezi çözücüsünden okunur; bağ yoksa ve Kalite okuması yoksa bilinmez (null)', async () => {
    const p = await apqpliProje();
    // Modül koşusunda kablolama gerçek çözücüyü bağlamış olabilir: bağsız durum açıkça kurulur.
    apqpPpapCozucusuKaydet(null);
    assert.ok((await apqp(p)).parcalar.every((x) => x.ppap === null), 'bağ yokken bilinmez');
    const istenen: number[] = [];
    let ilk: number | null = null;
    // 4206 D6: son paket dosyayla aynı gizlemeden geçer (Risk 24). İlk parça dosyalı, ötekiler dosyasız.
    const DOSYA = { id: 77, revizyon: 'C', pswDurumu: 'gonderildi' as const, sonPaket: { no: 2, onayli: true, pdfVar: true, gonderme: '2026-12-06T10:05:00.000+03:00', musteriKarari: 'sartli' as const } };
    apqpPpapCozucusuKaydet(async (_db, no) => { istenen.push(no); ilk ??= no; return Promise.resolve(no === ilk ? DOSYA : null); });
    try {
      const tam = await apqp(p);
      assert.ok(tam.parcalar.length > 0);
      assert.deepEqual(tam.parcalar.map((x) => x.ppap), tam.parcalar.map((x) => ({ dosya: x.no === ilk ? DOSYA : null })));
      assert.deepEqual(istenen, tam.parcalar.map((x) => x.no));
      const k = await oku(kalite, `/projeler/${p}/apqp`);
      assert.equal(k.statusCode, 200, k.body);
      assert.deepEqual(k.json<ApqpCevabi>().parcalar.map((x) => x.ppap), tam.parcalar.map((x) => x.ppap), 'Kalite okuyan dosyayı görür');
      const s = await oku(satinAlma, `/projeler/${p}/apqp`);
      assert.equal(s.statusCode, 200, s.body);
      assert.ok(s.json<ApqpCevabi>().parcalar.every((x) => x.ppap === null), 'Kalite okuması olmayan görmez');
      assert.ok(tam.parcalar.some((x) => x.ppap?.dosya?.sonPaket?.no === 2), 'fikstür son paketi taşır');
      assert.ok(!s.body.includes('sonPaket'), 'Kalite okuması olmayana son paket gitmez');
      assert.deepEqual(s.json<ApqpCevabi>().teslimatlar.map((t) => t.durum), tam.teslimatlar.map((t) => t.durum), 'APQP teslimatı PPAP dosyasından etkilenmez');
      // Gizleme Kalite okumasına bağlıdır, Proses okumasına değil: iki işlemi ayıran rollerle ayrı ayrı denenir.
      const ayiranRol = async (var_: string, yok: string): Promise<string | null> => (await vt().tek<{ kod: string }>(
        `SELECT r.kod FROM rol r WHERE r.kod <> 'yonetici'
           AND EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem IN ('sayfa.projeler', 'projeler.oku'))
           AND EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem = $1)
           AND NOT EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem = $2)
         ORDER BY r.kod LIMIT 1`, [var_, yok],
      ))?.kod ?? null;
      const yalnizProses = await ayiranRol('proses.oku', 'kalite-merkezi.oku');
      const yalnizKalite = await ayiranRol('kalite-merkezi.oku', 'proses.oku');
      assert.ok(yalnizProses !== null || yalnizKalite !== null, 'Proses ve Kalite okumasını ayıran bir rol bulunmalı');
      if (yalnizProses !== null) {
        const c = await oku((await girisYap(yalnizProses, yoneticiId)).cerez, `/projeler/${p}/apqp`);
        assert.equal(c.statusCode, 200, c.body);
        assert.ok(c.json<ApqpCevabi>().parcalar.every((x) => x.ppap === null), `${yalnizProses}: Proses okuyup Kalite okumayan dosyayı görmez`);
      }
      if (yalnizKalite !== null) {
        const c = await oku((await girisYap(yalnizKalite, yoneticiId)).cerez, `/projeler/${p}/apqp`);
        assert.equal(c.statusCode, 200, c.body);
        assert.deepEqual(c.json<ApqpCevabi>().parcalar.map((x) => x.ppap), tam.parcalar.map((x) => x.ppap), `${yalnizKalite}: Kalite okuyup Proses okumayan dosyayı görür`);
      }
    } finally {
      apqpPpapCozucusuKaydet(null);
    }
  });

  test('PRJ-37 geçiş Kilometre taşlarındaki aynı kapının taşını kapatır; dur kapatmaz; başka ad eşleşmez', async () => {
    const p = await apqpliProje();
    const tas = async (ad: string): Promise<void> => {
      assert.equal((await gonder(yonetici, `/projeler/${p}/kilometre-taslari`, { ad, sira: 1, tabanTarih: '2026-12-01' })).statusCode, 200);
    };
    await tas('Kapı 1 · Planlama gözden geçirme');
    await tas('Kapı 2');
    await tas('Kapı 12 ORN');
    assert.deepEqual((await apqp(p)).acikKapiTaslari, [1, 2]);
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.deepEqual((await apqp(p)).acikKapiTaslari, [2]);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- dur' })).statusCode, 200);
    const satirlar = await vt().sorgu<{ ad: string; kapali: boolean }>(
      'SELECT ad, gercek_tarih IS NOT NULL AS kapali FROM projeler_kilometre_tasi WHERE proje_id = $1 ORDER BY id', [p],
    );
    // Ada göre sıralama veritabanının harmanlamasına bağlıdır; ekleme sırası (id) her ortamda aynıdır.
    assert.deepEqual(satirlar, [
      { ad: 'Kapı 1 · Planlama gözden geçirme', kapali: true }, { ad: 'Kapı 2', kapali: false }, { ad: 'Kapı 12 ORN', kapali: false },
    ]);
  });

  test('PRJ-34 PPAP öğesi ve PSW: durum yazılır ve üstüne yazılır; seviye değişir öğe kalır; eski sürüm 409; geçersiz değer 400', async () => {
    const p = await apqpliProje(3);
    const s1 = await surum(p);
    const c = await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'tamam', aciklama: 'ORN- ölçü raporu Ortak Dosyalar > PPAP', surum: s1 });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<ApqpCevabi>().ogeler[8]?.durum, 'tamam');
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'gerekmez', aciklama: 'ORN- gerekçe', surum: s1 })).statusCode, 409);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/19`, { durum: 'tamam', surum: await surum(p) })).statusCode, 400);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/1`, { durum: 'bitti', surum: await surum(p) })).statusCode, 400);
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'gerekmez', surum: await surum(p) })).statusCode, 400, 'gerekçesiz N/A');
    assert.equal((await gonder(kalite, `/projeler/${p}/apqp/ogeler/9`, { durum: 'gerekmez', aciklama: 'ORN- seviye istemiyor', surum: await surum(p) })).statusCode, 200);

    const sv = await gonder(planlama, `/projeler/${p}/apqp/seviye`, { seviye: 2, surum: await surum(p) });
    assert.equal(sv.statusCode, 200, sv.body);
    assert.equal(sv.json<ApqpCevabi>().apqp?.seviye, 2);
    assert.equal(sv.json<ApqpCevabi>().ogeler[8]?.durum, 'gerekmez', 'seviye değişince öğe silinmez');

    assert.equal((await gonder(mudur, `/projeler/${p}/apqp/psw`, { durum: 'kabul', surum: await surum(p) })).statusCode, 400);
    const psw = await gonder(mudur, `/projeler/${p}/apqp/psw`, { durum: 'onaylandi', surum: await surum(p) });
    assert.equal(psw.statusCode, 200, psw.body);
    assert.equal(psw.json<ApqpCevabi>().apqp?.pswDurumu, 'onaylandi');

    const acilmamis = await projeAc();
    assert.equal((await gonder(kalite, `/projeler/${acilmamis}/apqp/ogeler/1`, { durum: 'tamam', surum: 1 })).statusCode, 404);
  });

  // 4025: kapı şartı takip edilen iştir (kullanıcı kartı 30.11; A2 ve A6 kartın varsayımları).
  const sartYolu = (p: number, faz: number, sira: number, eylem: 'kapat' | 'geri-ac') => `/projeler/${p}/apqp/kapilar/${faz}/sartlar/${sira}/${eylem}`;
  async function sartliProje(): Promise<number> {
    const p = await apqpliProje();
    const c = await karar(mudur, p, 1, { karar: 'sartli', aciklama: 'ORN- açık madde', sartlar: [
      { metin: 'ORN- PSW gönder', sorumluKisiId: planlamaId, sonGun: '2026-01-05' },
      { metin: 'ORN- ölçü raporu', sorumluKisiId: yoneticiId, sonGun: '2099-12-31' },
    ] });
    assert.equal(c.statusCode, 200, c.body);
    return p;
  }

  test('PRJ-40 şartı sorumlusu kapatır, yetkisiz 403; kapanan tamam ve kapatanı okunur; geri açma gerekçesiz reddedilir, kapı yetkilisi açar', async () => {
    const p = await sartliProje();
    const ilk = (await apqp(p)).kapilar[0]?.sartlar ?? [];
    assert.deepEqual(ilk.map((x) => [x.durum, x.kapatanAd, x.kapanisAn]), [['acik', null, null], ['acik', null, null]]);
    assert.equal((await gonder(satinAlma, sartYolu(p, 1, 2, 'kapat'), {})).statusCode, 403, 'sorumlu değil, kapı yetkisi yok');
    assert.equal((await gonder(operator, sartYolu(p, 1, 1, 'kapat'), {})).statusCode, 403);
    assert.equal((await gonder(planlama, sartYolu(p, 1, 2, 'kapat'), {})).statusCode, 403, 'başkasının şartı');
    assert.equal((await gonder(planlama, sartYolu(p, 1, 9, 'kapat'), {})).statusCode, 404);
    const c = await gonder(planlama, sartYolu(p, 1, 1, 'kapat'), { aciklama: ' ORN- gönderildi ' });
    assert.equal(c.statusCode, 200, c.body);
    const s1 = (await apqp(p)).kapilar[0]?.sartlar[0];
    assert.equal(s1?.durum, 'tamam');
    assert.ok(s1?.kapatanAd);
    assert.ok(s1?.kapanisAn);
    assert.equal(s1?.kapanisAciklama, 'ORN- gönderildi');
    assert.equal((await gonder(planlama, sartYolu(p, 1, 1, 'kapat'), {})).statusCode, 409, 'zaten kapalı');
    assert.equal((await gonder(planlama, sartYolu(p, 1, 1, 'geri-ac'), {})).statusCode, 400, 'gerekçesiz');
    assert.equal((await gonder(planlama, sartYolu(p, 1, 1, 'geri-ac'), { gerekce: '  ' })).statusCode, 400);
    assert.equal((await gonder(satinAlma, sartYolu(p, 1, 1, 'geri-ac'), { gerekce: 'ORN- eksik' })).statusCode, 403);
    assert.equal((await gonder(kalite, sartYolu(p, 1, 1, 'geri-ac'), { gerekce: 'ORN- müşteri reddetti' })).statusCode, 200);
    const s1b = (await apqp(p)).kapilar[0]?.sartlar[0];
    assert.deepEqual([s1b?.durum, s1b?.kapatanAd, s1b?.kapanisAn, s1b?.kapanisAciklama], ['acik', null, null, null]);
    assert.equal((await gonder(kalite, sartYolu(p, 1, 2, 'kapat'), {})).statusCode, 200, 'kapı yetkilisi başkasının şartını kapatır');
    const hareket = await vt().sorgu<{ eylem: string; aciklama: string | null }>(
      `SELECT h.eylem, h.aciklama FROM projeler_apqp_kapi_sarti_hareketi h JOIN projeler_apqp_kapi_sarti s ON s.id = h.sart_id
         JOIN projeler_apqp_kapi k ON k.id = s.kapi_id WHERE k.proje_id = $1 ORDER BY h.id`, [p],
    );
    assert.deepEqual(hareket.map((h) => [h.eylem, h.aciklama]), [['kapat', 'ORN- gönderildi'], ['geri-ac', 'ORN- müşteri reddetti'], ['kapat', null]]);
    // Şartın kendisi değişmez, silinmez; hareket defteri yalnız eklenir.
    await assert.rejects(vt().tek("UPDATE projeler_apqp_kapi_sarti SET son_gun = '2099-01-01' WHERE sorumlu_id = $1", [planlamaId]));
    await assert.rejects(vt().tek('UPDATE projeler_apqp_kapi_sarti_hareketi SET aciklama = NULL'));
    await assert.rejects(vt().tek("UPDATE projeler_apqp_kapi_sarti SET durum = 'tamam' WHERE durum = 'acik'"), /projeler_apqp_kapi_sarti_kapanis_butun/);
  });

  test('PRJ-41 açık şart Görevlerim\'de sorumluya ve kademeli uyarıya düşer; kapanınca ya da kapı yeniden açılınca düşmez', async () => {
    const p = await sartliProje();
    const benim = async () => {
      const c = await oku(yonetici, '/projeler/gorevlerim/sartlar');
      assert.equal(c.statusCode, 200, c.body);
      return c.json<{ sartlar: { projeId: number; faz: number; sira: number; sonGun: string }[] }>().sartlar.filter((x) => x.projeId === p);
    };
    assert.deepEqual((await benim()).map((x) => [x.faz, x.sira, x.sonGun]), [[1, 2, '2099-12-31']], 'yalnız kendi şartı');
    assert.equal((await app.inject({ method: 'GET', url: '/api/projeler/gorevlerim/sartlar' })).statusCode, 401);
    const kod = (await vt().tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [p]))?.kod ?? '';
    const kademe = async () => (await projeGoreviKademeKayitlari(vt())).filter((k) => k.kayit.startsWith('s') && k.no.startsWith(`${kod} `));
    const kayit = (await kademe()).find((k) => k.sahip === planlamaId && k.sonGun === '2026-01-05');
    assert.ok(kayit, 'gecikmiş açık şart kademede');
    assert.deepEqual(kayit.yapanlar, [planlamaId]);
    assert.ok(!kayit.no.includes('ORN-'), 'şart metni e-postaya giden numaraya girmez');
    assert.equal((await gonder(planlama, sartYolu(p, 1, 1, 'kapat'), {})).statusCode, 200);
    assert.equal((await kademe()).some((k) => k.kayit === kayit.kayit), false, 'kapanan şart kademeden çıkar');
    assert.equal((await gonder(mudur, `/projeler/${p}/apqp/kapilar/1/yeniden-ac`, { gerekce: 'ORN- yanlış karar', surum: await surum(p) })).statusCode, 200);
    assert.deepEqual(await benim(), [], 'yeniden açılan kapının şartı listede yok');
    assert.equal((await gonder(yonetici, sartYolu(p, 1, 2, 'kapat'), {})).statusCode, 404, 'yeniden açılmış kapının şartı kapanmaz');
  });

  test('PRJ-42 önceki kapıda açık şart varken geç/şartlı karar onay ister (409); onayla kaydedilir ve işaretlenir; dur sormaz', async () => {
    const p = await sartliProje();
    await hazir(p, 2);
    const once = await say('projeler_apqp_kapi');
    const r = await karar(mudur, p, 2, { karar: 'gec' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json<{ kod: string; ayrinti: { acikSartlar: unknown[] } }>().kod, 'ONAY_GEREKLI');
    assert.equal(r.json<{ ayrinti: { acikSartlar: unknown[] } }>().ayrinti.acikSartlar.length, 2);
    assert.equal(await say('projeler_apqp_kapi'), once);
    const c = await karar(mudur, p, 2, { karar: 'gec', acikSartlaGec: true });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<ApqpCevabi>().kapilar.find((k) => k.faz === 2)?.acikSartlaGecildi, true);
    assert.equal(c.json<ApqpCevabi>().kapilar.find((k) => k.faz === 1)?.acikSartlaGecildi, false);
    // Şartlar kapanınca sonraki kapı sormaz ve işaret konmaz; "dur" hiç sormaz.
    const q = await sartliProje();
    for (const [cerez, sira] of [[planlama, 1], [yonetici, 2]] as const) assert.equal((await gonder(cerez, sartYolu(q, 1, sira, 'kapat'), {})).statusCode, 200);
    await hazir(q, 2);
    const d = await karar(mudur, q, 2, { karar: 'gec', acikSartlaGec: true });
    assert.equal(d.statusCode, 200, d.body);
    assert.equal(d.json<ApqpCevabi>().kapilar.find((k) => k.faz === 2)?.acikSartlaGecildi, false);
    const z = await sartliProje();
    assert.equal((await karar(mudur, z, 2, { karar: 'dur', aciklama: 'ORN- dur' })).statusCode, 200);
  });

  test('PRJ-43 kapanmış projenin açık şartı kapanmaz, Görevlerim\'e ve kademeye düşmez; veritabanı gerekçesiz geri açmayı ve dur kararında işareti reddeder', async () => {
    const p = await sartliProje();
    const kod = (await vt().tek<{ kod: string }>('SELECT kod FROM projeler_proje WHERE id = $1', [p]))?.kod ?? '';
    await vt().sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [p]);
    assert.equal((await gonder(planlama, sartYolu(p, 1, 1, 'kapat'), {})).statusCode, 400, 'kapanmış proje');
    assert.equal((await apqp(p)).kapilar[0]?.sartlar[0]?.durum, 'acik');
    const benim = (await oku(yonetici, '/projeler/gorevlerim/sartlar')).json<{ sartlar: { projeId: number }[] }>().sartlar;
    assert.equal(benim.some((x) => x.projeId === p), false, 'kapanmış projenin şartı Görevlerim\'de yok');
    assert.equal((await projeGoreviKademeKayitlari(vt())).some((k) => k.kayit.startsWith('s') && k.no.startsWith(`${kod} `)), false);
    const sart = await vt().tek<{ id: number }>(
      'SELECT s.id FROM projeler_apqp_kapi_sarti s JOIN projeler_apqp_kapi k ON k.id = s.kapi_id WHERE k.proje_id = $1 ORDER BY s.sira LIMIT 1', [p],
    );
    await assert.rejects(
      vt().tek("INSERT INTO projeler_apqp_kapi_sarti_hareketi (sart_id, eylem, kisi_id) VALUES ($1, 'geri-ac', $2)", [sart?.id, planlamaId]),
      /projeler_apqp_kapi_sarti_hareketi_gerekce/,
    );
    await assert.rejects(
      vt().tek(
        "INSERT INTO projeler_apqp_kapi (proje_id, faz, karar, aciklama, karar_veren_id, acik_sartla_gecildi) VALUES ($1, 2, 'dur', 'ORN- dur', $2, true)",
        [p, planlamaId],
      ),
      /projeler_apqp_kapi_acik_sart_gecis/,
    );
  });
  test('PRJ-44 künye (4205 D1): SOP, PPAP sunumu ve CFT ekibi baştan yazılır; tek lider, aynı alanda tekrar yok, yeni üye etkin; apqp-yaz ister; eski sürüm 409', async () => {
    const p = await apqpliProje();
    const bos = (await apqp(p)).apqp;
    assert.equal(bos?.sopTarihi, null, 'girilmemiş tarih null');
    assert.equal(bos?.ppapSunumTarihi, null);
    assert.deepEqual(bos?.ekip, []);
    const kunye = async (cerez: string, govde: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      gonder(cerez, `/projeler/${p}/apqp/kunye`, { sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: await surum(p), ...govde });

    const ekip = [
      { alan: 'kalite', kisiId: planlamaId, lider: false },
      { alan: 'planlama', kisiId: planlamaId, lider: true },
      { alan: 'uretim', kisiId: yoneticiId },
    ];
    const c = await kunye(planlama, { sopTarihi: '2027-03-30', ppapSunumTarihi: '2027-03-16', ekip });
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<ApqpCevabi>().apqp;
    assert.equal(a?.sopTarihi, '2027-03-30');
    assert.equal(a?.ppapSunumTarihi, '2027-03-16');
    // Lider önce, sonra alan sırası (tasarım, üretim, planlama, kalite, satın alma); ad kişi kaydından okunur.
    assert.deepEqual(a?.ekip.map((u) => [u.alan, u.kisiId, u.lider]), [['planlama', planlamaId, true], ['uretim', yoneticiId, false], ['kalite', planlamaId, false]]);
    assert.ok(a?.ekip.every((u) => u.kisiAd !== null && u.kisiAd.startsWith('Deneme ')));

    // Baştan yazılır: tek üyeli ekip öncekilerin yerine geçer, tarih silinebilir.
    const iki = await kunye(planlama, { sopTarihi: '2027-04-01', ekip: [{ alan: 'tasarim', kisiId: yoneticiId, lider: true }] });
    assert.equal(iki.statusCode, 200, iki.body);
    assert.deepEqual(iki.json<ApqpCevabi>().apqp?.ekip.map((u) => u.alan), ['tasarim']);
    assert.equal(iki.json<ApqpCevabi>().apqp?.ppapSunumTarihi, null);

    // Kurallar: aynı kişi aynı alanda iki kez yok; en çok bir lider; bilinmeyen alan ve geçersiz tarih şemada düşer. Reddedilen yazma künyeyi değiştirmez.
    const once = await apqp(p);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: yoneticiId }, { alan: 'kalite', kisiId: yoneticiId }] })).statusCode, 400);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: yoneticiId, lider: true }, { alan: 'uretim', kisiId: planlamaId, lider: true }] })).statusCode, 400);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'muhasebe', kisiId: yoneticiId }] })).statusCode, 400);
    assert.equal((await kunye(planlama, { sopTarihi: '2027-02-30' })).statusCode, 400);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: 999999 }] })).statusCode, 400, 'olmayan kişi etkin değil');
    assert.deepEqual((await apqp(p)).apqp, once.apqp);

    // Yeni eklenen üye etkin olmalı; ekipte kalan eski üye pasifleşse de künye yeniden kaydedilir.
    const pasif = await girisYap(null, null);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: pasif.id }] })).statusCode, 200);
    await ortam?.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasif.id]);
    assert.equal((await kunye(planlama, { sopTarihi: '2027-05-01', ekip: [{ alan: 'kalite', kisiId: pasif.id }] })).statusCode, 200);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: pasif.id }, { alan: 'uretim', kisiId: pasif.id }] })).statusCode, 200,
      'aynı kişi başka alanda: kişi zaten ekipte');
    const yeniPasif = await girisYap(null, null);
    await ortam?.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [yeniPasif.id]);
    assert.equal((await kunye(planlama, { ekip: [{ alan: 'kalite', kisiId: yeniPasif.id }] })).statusCode, 400);

    // Yetki: okuyan (satın alma) yazamaz; eski sürüm 409; veritabanı ikinci lideri reddeder.
    assert.equal((await kunye(satinAlma, { sopTarihi: '2027-06-01' })).statusCode, 403);
    assert.equal((await gonder(planlama, `/projeler/${p}/apqp/kunye`, { sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 1 })).statusCode, 409);
    await assert.rejects(vt().sorgu(
      'INSERT INTO projeler_apqp_ekip (proje_id, alan, kisi_id, lider) VALUES ($1, $2, $3, true), ($1, $4, $3, true)', [p, 'uretim', yoneticiId, 'planlama'],
    ), /projeler_apqp_ekip_tek_lider/);
    // Durmuş APQP künyeyi kilitlemez (200); kapanmış projede künye yazılmaz (400) ve değişmez.
    assert.equal((await karar(mudur, p, 1, { karar: 'gec' })).statusCode, 200);
    assert.equal((await karar(mudur, p, 2, { karar: 'dur', aciklama: 'ORN- müşteri resmi değişti' })).statusCode, 200);
    const durmus = await kunye(planlama, { sopTarihi: '2027-07-01' });
    assert.equal(durmus.statusCode, 200, durmus.body);
    assert.equal(durmus.json<ApqpCevabi>().apqp?.durdu, true);
    await vt().sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [p]);
    const kapaliOnce = await apqp(p);
    assert.equal((await kunye(planlama, { sopTarihi: '2027-08-01' })).statusCode, 400, 'kapanmış proje');
    assert.deepEqual((await apqp(p)).apqp, kapaliOnce.apqp);
    // APQP'siz projede künye 404.
    const apqpsiz = await projeAc();
    assert.equal((await gonder(planlama, `/projeler/${apqpsiz}/apqp/kunye`, { sopTarihi: null, ppapSunumTarihi: null, ekip: [], surum: 1 })).statusCode, 404);
  });

  test('PRJ-45 satır = görev (4205 D2): şablon kalemi APQP satırına bağlanır, dağıtılan görev satırı doldurur; elle satır görev bitince tamam, kaynaklı satır görevden dolmaz; belge no/rev ve risk notunu görevin yapanı yazar', async () => {
    const p = await apqpliProje();
    const sablon = async (ad: string, kalemler: Record<string, unknown>[]): Promise<LightMyRequestResponse> =>
      gonder(yonetici, '/projeler/sablonlar', { ad, varsayilan: false, etkin: true, kalemler: kalemler.map((k) => ({ dayanak: 'baslangic', gun: 0, sureGun: 2, ...k })) });
    // Bilinmeyen satır ve hazırlık + APQP birlikte reddedilir.
    assert.equal((await sablon('ORN- APQP yanlış', [{ ad: 'ORN- yok', apqpTeslimat: 'olmayan-satir' }])).statusCode, 400);
    assert.equal((await sablon('ORN- APQP iki bağ', [{ ad: 'ORN- iki', apqpTeslimat: 'ppap-6', hazirlikMaddesi: 'cnc' }])).statusCode, 400);
    const c = await sablon('ORN- APQP şablonu', [
      { ad: 'ORN- PFMEA hazırla', apqpTeslimat: 'ppap-6', yapanKisiId: planlamaId },
      { ad: 'ORN- rota onayı', apqpTeslimat: 'ppap-5', yapanKisiId: planlamaId },
      { ad: 'ORN- bağsız iş', yapanKisiId: planlamaId },
    ]);
    assert.equal(c.statusCode, 200, c.body);
    const sb = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'ORN- APQP şablonu');
    assert.deepEqual(sb?.kalemler.map((k) => k.apqpTeslimat), ['ppap-6', 'ppap-5', null]);

    // Kaynaklı satır (rota, proses) eksikken görev bitse de satır tamam olmaz.
    halkaDurumu = 'eksik';
    try {
      const d = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: sb?.id });
      assert.equal(d.statusCode, 200, d.body);
      const satir = async (anahtar: string) => (await apqp(p)).teslimatlar.find((t) => t.anahtar === anahtar);
      const pf = await satir('ppap-6');
      assert.equal(pf?.gorev?.ad, 'ORN- PFMEA hazırla');
      assert.ok(pf?.gorev?.yapanAd?.startsWith('Deneme '));
      assert.equal(pf?.durum, 'bekliyor', 'süren görev: bekliyor');
      const gorevId = pf?.gorev?.id ?? 0;
      const rotaGorevi = (await satir('ppap-5'))?.gorev?.id ?? 0;
      assert.equal((await satir('ppap-8'))?.gorev, null, 'görevsiz satır');

      // Belge no, revizyon, risk notu: görevin yapanı yazar; okuyan (satın alma) yazamaz.
      const kanit = { kanitNo: 'ORN-PF-001', kanitRev: 'B', riskNotu: 'ORN- kurtarma: ek toplantı' };
      // Görevi göremeyen (satın alma) 404, gören ama yapanı olmayan (kalite) reddedilir; ikisinde de alan yazılmaz.
      assert.equal((await gonder(satinAlma, `/projeler/gorevler/${gorevId}/apqp-kanit`, kanit)).statusCode, 404);
      const kaliteCevabi = await gonder(kalite, `/projeler/gorevler/${gorevId}/apqp-kanit`, kanit);
      assert.equal(kaliteCevabi.statusCode, 404, kaliteCevabi.body);
      assert.equal((await satir('ppap-6'))?.gorev?.kanitNo, null);
      const k = await gonder(planlama, `/projeler/gorevler/${gorevId}/apqp-kanit`, kanit);
      assert.equal(k.statusCode, 200, k.body);
      assert.equal(k.json<GorevAyrintisiCevabi>().gorev.kanitNo, 'ORN-PF-001');
      assert.deepEqual(
        [(await satir('ppap-6'))?.gorev?.kanitNo, (await satir('ppap-6'))?.gorev?.kanitRev, (await satir('ppap-6'))?.gorev?.riskNotu],
        ['ORN-PF-001', 'B', 'ORN- kurtarma: ek toplantı'],
      );
      const bagsiz = (await vt().tek<{ id: number }>("SELECT id FROM projeler_gorev WHERE proje_id = $1 AND ad = 'ORN- bağsız iş'", [p]))?.id ?? 0;
      assert.equal((await gonder(planlama, `/projeler/gorevler/${bagsiz}/apqp-kanit`, kanit)).statusCode, 400, 'bağsız görev');

      // Görev bitince elle satır tamam; kaynaklı satır kaynak eksikken bekler.
      const komut = async (id: number, ad: string): Promise<void> => {
        const a = await oku(planlama, `/projeler/gorevler/${id}/ayrinti`);
        const r = await gonder(planlama, `/projeler/gorevler/${id}/${ad}`, { surum: a.json<GorevAyrintisiCevabi>().gorev.surum });
        assert.equal(r.statusCode, 200, r.body);
      };
      // 4205 D3: APQP görevi belge no yazılmadan bitmez (PRJ-46); rota görevinin belgesi de yazılır.
      assert.equal((await gonder(planlama, `/projeler/gorevler/${rotaGorevi}/apqp-kanit`, { kanitNo: 'ORN-RT-001' })).statusCode, 200);
      for (const id of [gorevId, rotaGorevi]) { await komut(id, 'basla'); await komut(id, 'bitir'); }
      assert.equal((await satir('ppap-6'))?.durum, 'tamam');
      assert.equal((await satir('ppap-5'))?.durum, 'eksik', 'kaynak eksik: görev bitse de tamam değil');
      // Elle işaret görevi ezer (gerekmez her satırda geçer).
      assert.equal((await gonder(yonetici, `/projeler/${p}/apqp/ogeler/6`, { durum: 'bekliyor', surum: await surum(p) })).statusCode, 200);
      assert.equal((await satir('ppap-6'))?.durum, 'bekliyor');

      // Satırın tek açık görevi olur: aynı satıra ikinci şablon 409; veritabanı hazırlık + APQP birlikte reddeder.
      const ikinci = await sablon('ORN- APQP ikinci', [{ ad: 'ORN- PFMEA tekrar', apqpTeslimat: 'ppap-8', yapanKisiId: planlamaId }, { ad: 'ORN- PFMEA iki', apqpTeslimat: 'ppap-6', yapanKisiId: planlamaId }]);
      const sb2 = ikinci.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'ORN- APQP ikinci');
      const tekrar = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: sb2?.id });
      assert.equal(tekrar.statusCode, 409, tekrar.body);
      assert.equal((await satir('ppap-8'))?.gorev, null, 'reddedilen dağıtım hiçbir görev açmaz');
      await assert.rejects(vt().sorgu(
        "UPDATE projeler_gorev SET apqp_teslimat = 'ppap-9', hazirlik_maddesi = 'cnc' WHERE id = $1", [bagsiz],
      ), /projeler_gorev_apqp_hazirlik_degil|projeler_gorev_hazirlik_butun/);
    } finally {
      halkaDurumu = 'tamam';
    }
  });

  test('PRJ-46 satırdan görev (4205 D3): proje görevi ekleme yetkisiyle satıra bağlı görev açılır; bilinmeyen satır ve APQP\'siz proje 400, satırın ikinci görevi 409; belgesiz biten görev satırı kapatmaz', async () => {
    const p = await apqpliProje();
    const plan = { kilometreTasiId: null, aciklama: null, planBaslangic: '2027-01-04', planBitis: '2027-01-15', oncekiGorevId: null, asama: 'Faz 3 · Proses tasarımı',
      sorumluKisiId: planlamaId, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, yedekKontrolKisiId: null, yedekKontrolRolId: null, kanitZorunlu: false };
    const ver = (cerez: string, proje: number, ek: Record<string, unknown>): Promise<LightMyRequestResponse> =>
      gonder(cerez, `/projeler/${proje}/gorevler`, { ...plan, ad: 'ORN- PFMEA hazırla', ...ek });
    const satir = async (anahtar: string) => (await apqp(p)).teslimatlar.find((t) => t.anahtar === anahtar);

    assert.equal((await ver(satinAlma, p, { apqpTeslimat: 'ppap-6' })).statusCode, 403, 'görev ekleme yetkisi yok');
    assert.equal((await ver(yonetici, p, { apqpTeslimat: 'olmayan-satir' })).statusCode, 400);
    assert.equal((await ver(yonetici, p, { apqpTeslimat: 'Buyuk Harf' })).statusCode, 400, 'şema');
    const apqpsiz = await projeAc();
    assert.equal((await ver(yonetici, apqpsiz, { apqpTeslimat: 'ppap-6' })).statusCode, 400, 'APQP açılmamış proje');
    assert.equal((await satir('ppap-6'))?.gorev, null, 'reddedilen yazma görev açmaz');

    const c = await ver(yonetici, p, { apqpTeslimat: 'ppap-6' });
    assert.equal(c.statusCode, 200, c.body);
    const pf = await satir('ppap-6');
    assert.equal(pf?.gorev?.ad, 'ORN- PFMEA hazırla');
    assert.equal(pf?.gorev?.planBitis, '2027-01-15');
    assert.equal(pf?.durum, 'bekliyor');
    assert.equal((await ver(yonetici, p, { ad: 'ORN- ikinci', apqpTeslimat: 'ppap-6' })).statusCode, 409, 'satırın ikinci etkin görevi');
    // Bağsız görev eskisi gibi açılır (alan verilmez).
    assert.equal((await ver(yonetici, p, { ad: 'ORN- bağsız' })).statusCode, 200);

    // Risk D2-1: görev belgesiz biterse satır açık kalır; belge no yazılınca tamam.
    const gorevId = pf?.gorev?.id ?? 0;
    const komut = async (ad: string): Promise<void> => {
      const a = await oku(planlama, `/projeler/gorevler/${gorevId}/ayrinti`);
      const r = await gonder(planlama, `/projeler/gorevler/${gorevId}/${ad}`, { surum: a.json<GorevAyrintisiCevabi>().gorev.surum });
      assert.equal(r.statusCode, 200, r.body);
    };
    const komutKodu = async (ad: string): Promise<number> => {
      const a = await oku(planlama, `/projeler/gorevler/${gorevId}/ayrinti`);
      return (await gonder(planlama, `/projeler/gorevler/${gorevId}/${ad}`, { surum: a.json<GorevAyrintisiCevabi>().gorev.surum })).statusCode;
    };
    await komut('basla');
    assert.equal(await komutKodu('bitir'), 400, 'belge no yokken bitmez');
    assert.equal((await satir('ppap-6'))?.gorev?.durum, 'suruyor');
    // Düzenlemeyle bitirmek de aynı kapıdan geçer.
    const a = (await oku(yonetici, `/projeler/gorevler/${gorevId}/ayrinti`)).json<GorevAyrintisiCevabi>().gorev;
    const duzen = await gonder(yonetici, `/projeler/gorevler/${gorevId}/guncelle`, {
      ...plan, ad: a.ad, gercekBaslangic: '2027-01-04', gercekBitis: '2027-01-10', ilerleme: 100, durum: 'bitti', surum: a.surum,
    });
    assert.equal(duzen.statusCode, 400, duzen.body);
    assert.equal((await gonder(planlama, `/projeler/gorevler/${gorevId}/apqp-kanit`, { kanitNo: 'ORN-PF-002', kanitRev: null, riskNotu: null })).statusCode, 200);
    await komut('bitir');
    assert.equal((await satir('ppap-6'))?.durum, 'tamam');
  });

  test('PRJ-47 SOP/PPAP dayanağı (4205 D4): şablon kalemi APQP SOP ya da PPAP sunumundan geriye sayar; tarih yoksa termin; kısıt yalnız dört değeri alır', async () => {
    const p = await apqpliProje();
    const s = await surum(p);
    assert.equal((await gonder(planlama, `/projeler/${p}/apqp/kunye`, { sopTarihi: '2027-03-30', ppapSunumTarihi: '2027-03-16', ekip: [], surum: s })).statusCode, 200);
    const c = await gonder(yonetici, '/projeler/sablonlar', { ad: 'ORN- SOP şablonu', varsayilan: false, etkin: true, kalemler: [
      { ad: 'ORN- PPAP dosyası', dayanak: 'ppap', gun: -5, sureGun: 3, yapanKisiId: planlamaId },
      { ad: 'ORN- Seri üretim hazırlığı', dayanak: 'sop', gun: -10, sureGun: 2, yapanKisiId: planlamaId },
    ] });
    assert.equal(c.statusCode, 200, c.body);
    const sb = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'ORN- SOP şablonu');
    assert.deepEqual(sb?.kalemler.map((k) => k.dayanak), ['ppap', 'sop']);
    const on = await oku(planlama, `/projeler/${p}/dagitim?sablonId=${String(sb?.id)}`);
    assert.equal(on.statusCode, 200, on.body);
    assert.deepEqual(on.json<DagitimCevabi>().satirlar.map((x) => [x.ad, x.planBaslangic, x.planBitis]),
      [['ORN- PPAP dosyası', '2027-03-11', '2027-03-13'], ['ORN- Seri üretim hazırlığı', '2027-03-20', '2027-03-21']]);
    assert.equal((await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: sb?.id })).statusCode, 200);
    const g = await vt().sorgu<{ ad: string; plan_baslangic: string; plan_bitis: string }>(
      'SELECT ad, plan_baslangic::text, plan_bitis::text FROM projeler_gorev WHERE proje_id = $1 ORDER BY plan_baslangic', [p]);
    assert.deepEqual(g.map((x) => [x.ad, x.plan_baslangic, x.plan_bitis]), [['ORN- PPAP dosyası', '2027-03-11', '2027-03-13'], ['ORN- Seri üretim hazırlığı', '2027-03-20', '2027-03-21']]);
    // APQP'si olmayan projede SOP dayanağı termin gibi sayar (proje bitişi; yoksa başlangıç ya da bugün).
    const apqpsiz = await projeAc();
    await vt().sorgu("UPDATE projeler_proje SET baslangic = '2027-01-04', bitis = '2027-05-31' WHERE id = $1", [apqpsiz]);
    const on2 = await oku(planlama, `/projeler/${apqpsiz}/dagitim?sablonId=${String(sb?.id)}`);
    assert.equal(on2.statusCode, 200, on2.body);
    assert.deepEqual(on2.json<DagitimCevabi>().satirlar.map((x) => [x.planBaslangic, x.planBitis]), [['2027-05-26', '2027-05-28'], ['2027-05-21', '2027-05-22']]);
    // Bilinmeyen dayanak şemada ve veritabanında reddedilir.
    assert.equal((await gonder(yonetici, '/projeler/sablonlar', { ad: 'ORN- yanlış', varsayilan: false, etkin: true,
      kalemler: [{ ad: 'ORN- x', dayanak: 'teslim', gun: 0, sureGun: 1 }] })).statusCode, 400);
    await assert.rejects(vt().sorgu("UPDATE projeler_gorev_sablon_kalemi SET dayanak = 'teslim' WHERE sablon_id = $1", [sb?.id]),
      /projeler_gorev_sablon_kalemi_dayanak/);
  });

  test('PRJ-48 otomatik kanıt (4205 D5): PFMEA satırı parçanın son PFMEA yayınını gösterir; bağ yoksa bilinmez, yayın yoksa boş; proses.oku olmayan görmez; durum değişmez', async () => {
    const p = await apqpliProje();
    const pfmea = async (cerez: string) => {
      const c = await oku(cerez, `/projeler/${p}/apqp`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<ApqpCevabi>().teslimatlar.find((t) => t.anahtar === 'ppap-6');
    };
    // Modül koşusunda kablolama öteki kanıt bağlarını da kurmuş olabilir: "yalnız PFMEA satırı" onlarsız ölçülür (4205 D5b PRJ-50).
    for (const k of [apqpPfmeaCozucusuKaydet, apqpOnRotaCozucusuKaydet, apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet]) k(null);
    assert.equal((await pfmea(yonetici))?.otomatikKanit, null, 'bağ yokken bilinmez');
    const istenen: number[] = [];
    apqpPfmeaCozucusuKaydet(async (_db, no) => { istenen.push(no); return Promise.resolve(no % 2 === 0 ? { revizyon: '3', tarih: '2026-11-12' } : null); });
    try {
      const a = await apqp(p);
      assert.ok(a.parcalar.length > 0);
      const t = a.teslimatlar.find((x) => x.anahtar === 'ppap-6');
      assert.deepEqual(t?.otomatikKanit, a.parcalar.filter((x) => x.no % 2 === 0).map((x) => ({ parcaKodu: x.kod, revizyon: '3', tarih: '2026-11-12' })));
      assert.deepEqual(istenen, a.parcalar.map((x) => x.no));
      assert.equal(t?.durum, null, 'kanıt durumu değiştirmez');
      assert.ok(a.teslimatlar.filter((x) => x.anahtar !== 'ppap-6').every((x) => x.otomatikKanit === null), 'yalnız PFMEA satırı');
      // Proses okuması olmayan (satın alma) kanıtı görmez; Proses mühendisi görür.
      assert.equal((await pfmea(satinAlma))?.otomatikKanit, null);
      assert.deepEqual((await pfmea(proses))?.otomatikKanit, t?.otomatikKanit);
      apqpPfmeaCozucusuKaydet(async () => Promise.resolve(null));
      assert.deepEqual((await pfmea(yonetici))?.otomatikKanit, [], 'yayın yok');
    } finally {
      apqpPfmeaCozucusuKaydet(null);
    }
  });

  test('PRJ-50 otomatik kanıt (4205 D5b): ön rota proses akışı, kontrol planı ve MSA satırında; Proses kanıtı proses.oku, Kalite kanıtı kalite-merkezi.oku ister; durum değişmez', async () => {
    const p = await apqpliProje();
    const kanit = (a: ApqpCevabi, anahtar: string) => a.teslimatlar.find((t) => t.anahtar === anahtar)?.otomatikKanit;
    const cevap = async (cerez: string) => {
      const c = await oku(cerez, `/projeler/${p}/apqp`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json<ApqpCevabi>();
    };
    for (const k of [apqpOnRotaCozucusuKaydet, apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet]) k(null);
    const once = await apqp(p);
    assert.deepEqual(['ppap-5', 'ppap-7', 'ppap-8'].map((x) => kanit(once, x)), [null, null, null], 'bağ yokken bilinmez');
    const yayin = (revizyon: string, tarih: string) => async () => Promise.resolve({ revizyon, tarih });
    apqpOnRotaCozucusuKaydet(yayin('Sürüm 2 (onaylı)', '2026-11-03'));
    apqpKontrolPlaniCozucusuKaydet(yayin('4', '2026-11-05'));
    apqpMsaCozucusuKaydet(yayin('2 çalışma', '2026-11-07'));
    try {
      const a = await apqp(p);
      const kod = a.parcalar[0]?.kod ?? '';
      assert.deepEqual(['ppap-5', 'ppap-7', 'ppap-8'].map((x) => kanit(a, x)?.[0]), [
        { parcaKodu: kod, revizyon: 'Sürüm 2 (onaylı)', tarih: '2026-11-03' }, { parcaKodu: kod, revizyon: '4', tarih: '2026-11-05' },
        { parcaKodu: kod, revizyon: '2 çalışma', tarih: '2026-11-07' },
      ]);
      assert.deepEqual(a.teslimatlar.map((t) => t.durum), once.teslimatlar.map((t) => t.durum), 'kanıt durumu değiştirmez');
      const s = await cevap(satinAlma);
      assert.deepEqual(['ppap-5', 'ppap-7', 'ppap-8'].map((x) => kanit(s, x)), [null, null, null], 'iki okuması da olmayan görmez');
      const pr = await cevap(proses);
      assert.deepEqual(kanit(pr, 'ppap-5'), kanit(a, 'ppap-5'), 'Proses mühendisi ön rotayı görür');
      const ayiranRol = async (var_: string, yok: string): Promise<string | null> => (await vt().tek<{ kod: string }>(
        `SELECT r.kod FROM rol r WHERE r.kod <> 'yonetici'
           AND EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem IN ('sayfa.projeler', 'projeler.oku'))
           AND EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem = $1)
           AND NOT EXISTS (SELECT 1 FROM rol_islemi i WHERE i.rol_id = r.id AND i.islem = $2)
         ORDER BY r.kod LIMIT 1`, [var_, yok],
      ))?.kod ?? null;
      const yalnizProses = await ayiranRol('proses.oku', 'kalite-merkezi.oku');
      const yalnizKalite = await ayiranRol('kalite-merkezi.oku', 'proses.oku');
      assert.ok(yalnizProses !== null || yalnizKalite !== null, 'Proses ve Kalite okumasını ayıran bir rol bulunmalı');
      if (yalnizProses !== null) {
        const c = await cevap((await girisYap(yalnizProses, yoneticiId)).cerez);
        assert.deepEqual([kanit(c, 'ppap-5'), kanit(c, 'ppap-7'), kanit(c, 'ppap-8')], [kanit(a, 'ppap-5'), null, null], `${yalnizProses}: yalnız Proses kanıtı`);
      }
      if (yalnizKalite !== null) {
        const c = await cevap((await girisYap(yalnizKalite, yoneticiId)).cerez);
        assert.deepEqual([kanit(c, 'ppap-5'), kanit(c, 'ppap-7'), kanit(c, 'ppap-8')], [null, kanit(a, 'ppap-7'), kanit(a, 'ppap-8')], `${yalnizKalite}: yalnız Kalite kanıtı`);
      }
    } finally {
      for (const k of [apqpOnRotaCozucusuKaydet, apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet]) k(null);
    }
  });

  test('PRJ-50 gerçek bağ (4205 D5b): kontrol planında en yeni revizyon, MSA\'da etkin çalışma sayısı ve son gün, ön rotada en son güncellenen sürüm', async () => {
    if (!ortam) throw new Error('Test veritabanı yok');
    const p = await apqpliProje();
    const no = (await apqp(p)).parcalar[0]?.no;
    assert.ok(no !== undefined, 'proje parçası var');
    // Kaynak tablolar Kalite Merkezi'nin ve Proses'indir; satırlar sabit zamanla doğrudan yazılır (saat okunmaz).
    const db = ortam.sahip;
    const ozet = 'd5b'.padEnd(64, '0');
    await db.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2) ON CONFLICT DO NOTHING", [ozet, yoneticiId]);
    const belge = await db.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN- resim', 'teknik-resim', $1) RETURNING id", [yoneticiId]);
    const resim = await db.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id)
       VALUES ($1, 'resim', $2, $3, 'ORN- resim', $4, $4) RETURNING id`, [no, belge?.id, ozet, yoneticiId]);
    await db.sorgu(
      `INSERT INTO kalite_merkezi_kontrol_plani_yayin (malzeme_no, revizyon, resim_id, kontrol_tablosu_surum, yayinlayan_kisi_id, yayin, icerik)
       VALUES ($1, 1, $2, 1, $3, '2026-10-02T12:00:00Z', '{}'), ($1, 2, $2, 2, $3, '2026-11-20T12:00:00Z', '{}')`, [no, resim?.id, yoneticiId]);
    const msa = `INSERT INTO kalite_merkezi_msa_calismasi (resim_id, balon_no, parca_sayisi, tekrar_sayisi, operatorler, olcumler, aktif, ekleyen_id, guncelleyen_id, guncellendi)
       VALUES ($1, $2, 2, 2, '["A","B"]', '[[],[]]', $3, $4, $4, $5)`;
    await db.sorgu(msa, [resim?.id, 1, true, yoneticiId, '2026-11-08T12:00:00Z']);
    await db.sorgu(msa, [resim?.id, 2, true, yoneticiId, '2026-11-15T12:00:00Z']);
    await db.sorgu(msa, [resim?.id, 3, false, yoneticiId, '2026-11-30T12:00:00Z']);
    const rota = `INSERT INTO proses_on_rota (tanim, malzeme_no, durum, onaylayan_kisi_id, onay, surum, olusturan_kisi_id, guncelleyen_kisi_id, guncelleme)
       VALUES ('ORN- ön rota', $1, $2, $3, $4, $5, $6, $6, $7)`;
    await db.sorgu(rota, [no, 'onayli', yoneticiId, '2026-10-10T12:00:00Z', 3, yoneticiId, '2026-10-10T12:00:00Z']);
    await db.sorgu(rota, [no, 'taslak', null, null, 1, yoneticiId, '2026-11-12T12:00:00Z']);
    const baglar = projelerBaglari();
    const kur = (ad: string) => {
      const b = baglar.find((x) => x.ad === ad);
      assert.ok(b && !b.eksik, `kablolamada bağ var: ${ad}`);
      b.kur();
    };
    kur('kalite kontrol planı yayını -> projeler APQP kanıtı');
    kur('kalite MSA özeti -> projeler APQP kanıtı');
    kur('proses ön rota özeti -> projeler APQP kanıtı');
    try {
      const a = await apqp(p);
      const kanit = (x: string) => a.teslimatlar.find((t) => t.anahtar === x)?.otomatikKanit?.find((k) => k.parcaKodu === `ORN-P-${String(no)}`);
      assert.deepEqual(kanit('ppap-7'), { parcaKodu: `ORN-P-${String(no)}`, revizyon: '2', tarih: '2026-11-20' });
      assert.deepEqual(kanit('ppap-8'), { parcaKodu: `ORN-P-${String(no)}`, revizyon: '2 çalışma', tarih: '2026-11-15' });
      assert.deepEqual(kanit('ppap-5'), { parcaKodu: `ORN-P-${String(no)}`, revizyon: 'Sürüm 1 (taslak)', tarih: '2026-11-12' });
    } finally {
      for (const k of [apqpOnRotaCozucusuKaydet, apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet]) k(null);
    }
  });

  test('PRJ-49 bildirim (4205 D6): APQP satırına bağlı açık görev proje görevi kademesindedir (son gün geçince kırmızı satır bildirilir); biten görev çıkar', async () => {
    const p = await apqpliProje();
    const c = await gonder(yonetici, `/projeler/${p}/gorevler`, {
      kilometreTasiId: null, aciklama: null, planBaslangic: '2026-01-02', planBitis: '2026-01-05', oncekiGorevId: null, asama: null, ad: 'ORN- MSA çalışması',
      sorumluKisiId: planlamaId, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, yedekKontrolKisiId: null, yedekKontrolRolId: null, kanitZorunlu: false,
      apqpTeslimat: 'ppap-8',
    });
    assert.equal(c.statusCode, 200, c.body);
    const id = (await apqp(p)).teslimatlar.find((t) => t.anahtar === 'ppap-8')?.gorev?.id;
    assert.ok(id !== undefined, 'satıra bağlı görev');
    const kademe = async () => (await projeGoreviKademeKayitlari(vt())).find((k) => k.kayit === `${String(id)}:2026-01-05`);
    const k = await kademe();
    assert.ok(k, 'APQP görevi kademede');
    assert.deepEqual([k.sonGun, k.yapanlar], ['2026-01-05', [planlamaId]]);
    await vt().sorgu("UPDATE projeler_gorev SET durum = 'bitti', gercek_baslangic = '2026-01-02', gercek_bitis = '2026-01-05', ilerleme = 100 WHERE id = $1", [id]);
    assert.equal(await kademe(), undefined, 'biten görev kademeden çıkar');
  });

  test('PRJ-48 gerçek bağ (4205 D5): iki revizyonlu PFMEA yayınında kanıt en yeni revizyon ve onun yayın günüdür', async () => {
    if (!ortam) throw new Error('Test veritabanı yok');
    const p = await apqpliProje();
    const no = (await apqp(p)).parcalar[0]?.no;
    assert.ok(no !== undefined, 'proje parçası var');
    // Yayın defteri Proses'indir; iki revizyon sabit zamanla doğrudan yazılır (saat okunmaz).
    await ortam.sahip.sorgu('INSERT INTO proses_pfmea (malzeme_id, olusturan_kisi_id, guncelleyen_kisi_id, surum) VALUES ($1, $2, $2, 2)', [no, yoneticiId]);
    await ortam.sahip.sorgu(
      `INSERT INTO proses_pfmea_yayin (malzeme_id, revizyon, pfmea_surum, yayinlayan_kisi_id, yayin, icerik)
       VALUES ($1, 1, 1, $2, '2026-10-02T12:00:00Z', '{}'), ($1, 2, 2, $2, '2026-11-20T12:00:00Z', '{}')`,
      [no, yoneticiId],
    );
    const pfmeaBagi = projelerBaglari().find((b) => b.ad === 'proses PFMEA yayını -> projeler APQP kanıtı');
    assert.ok(pfmeaBagi && !pfmeaBagi.eksik, 'kablolamada PFMEA bağı var');
    pfmeaBagi.kur();
    try {
      const t = (await apqp(p)).teslimatlar.find((x) => x.anahtar === 'ppap-6');
      assert.deepEqual(t?.otomatikKanit?.find((k) => k.parcaKodu === `ORN-P-${String(no)}`), { parcaKodu: `ORN-P-${String(no)}`, revizyon: '2', tarih: '2026-11-20' });
    } finally {
      apqpPfmeaCozucusuKaydet(null);
    }
  });
});
