import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { cakisma } from '#cekirdek/hata.ts';
import type { BelgeKapisiGirdisi } from '#paylasilan/yururluk-kapisi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { aramaSade, basDeseni, icindeDeseni, KAYIT_TURLERI } from '#paylasilan/kayit-aramasi.ts';
import { kayitYoluMu } from '#paylasilan/sayfa-tanimi.ts';
import { birimAyrintisiCevabi, birimSemasi, emirAraCevabi, emirOzetiCevabi, isTanimiCevabi, istasyonOperasyonlariCevabi, markalamaModelleriCevabi, operasyonlarCevabi, tanimSemasi } from '#paylasilan/sozlesme/markalama.ts';
import type { MarkalamaBirimi, MarkalamaModelleriCevabi, MarkalamaTanimi } from '#paylasilan/sozlesme/markalama.ts';
import type { BelgeAyrintisi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kayitAramaKaynaklari, markalamaEcoKapisiKaydet, markalamaOperasyonCozucusu, parcaninMarkalamaTanimlari } from './disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('markalama (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  let tipId = 0;
  let projeId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik?: string): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = kimlik ?? randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  // Yalnız verilen işlemleri taşıyan geçici rol; yerleşik rollerin markalama işlemi yoktur (Aşama 1: yalnız yönetici).
  async function islemliKisi(kullaniciAdi: string, islemler: readonly string[]): Promise<void> {
    const rol = await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]);
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, islem]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol?.id ?? 0);
      await rolAl(db, yoneticiId, id, yoneticiRolu?.id ?? 0);
    });
    await giris(kullaniciAdi);
  }

  // Göçlerin kurduğu yerleşik rol: rol matrisinin markalama satırları (2730-1 a+c) gerçek rolle ölçülür.
  async function yerlesikRolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    assert.ok(rol, rolKodu);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu?.id ?? 0);
    });
    await giris(kullaniciAdi);
  }

  async function malzemeAc(): Promise<number> {
    sayac += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'MK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`mk-dnm-${sayac}`, sayac, JSON.stringify({ id: `mk-dnm-${sayac}`, com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
  }

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`MKM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'markalama') RETURNING id", [`MKI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`MKK${sayac}`, 'Lazer', ist?.id]))!.id;
  }

  async function malzemeBelgesi(malzemeNo: number): Promise<number> {
    const b = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('Deneme model', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu(
      "INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [b, malzemeNo, yoneticiId]);
    return b;
  }

  async function emirAc(malzemeNo: number, harf = 'ZZ'): Promise<number> {
    const revizyonId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', $3, 'iptal', $2, $2, now()) RETURNING id",
      [malzemeNo, yoneticiId, harf]))!.id;
    const makineId = await makineKur();
    return o().vt.tx(async (db) => {
      const k = await kullaniciYukle(db, yoneticiId);
      if (k === null) throw new Error('yönetici yüklenemedi');
      const e = await uretimEmriAc(db, k, {
        malzemeNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, projeId,
        isEmirleri: [{
          sira: 1, opNo: 40, ad: 'Markalama', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '5',
          birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        }],
      });
      return e.uretimEmriId;
    });
  }

  // 3755: emre parçanın çizim revizyonu sabitlenir (kod Belge Merkezi'nin gösterdiği biçimde, "Rev B" gibi).
  async function emreRevizyonSabitle(emirId: number, malzemeNo: number, kod: string): Promise<void> {
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, yoneticiId]);
    const belge = await malzemeBelgesi(malzemeNo);
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, "not", antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', NULL, $3, $4) RETURNING id`,
      [belge, ozet, kod, yoneticiId]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_revizyon_kodu = $2, parca_cizim_belge_id = $3, parca_cizim_revizyon_id = $4 WHERE id = $1', [emirId, kod, belge, rev]);
  }

  const seriAlani = { ad: 'Seri no', icerik: 'seri', yontem: 'lazer', kodTuru: 'datamatrix', yaziYuksekligiMm: 3 };

  async function tanimAc(malzemeId: number, alanlar: Record<string, unknown> = {}, ek: Record<string, unknown> = {}): Promise<MarkalamaTanimi> {
    const c = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId, opNo: 40, seriSablonu: '{PARCA}-{SEQ:5}', alanlar: [{ ...seriAlani, ...alanlar }], ...ek,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return tanimSemasi.parse(c.govde);
  }

  async function markala(ad: string, tanimId: number, uretimEmriId: number, sonuc = 'iyi', kimlik?: string): Promise<Cevap<MarkalamaBirimi>> {
    // 2036 a: seri yalnız markalama istasyonunda verilir; testler son kurulan markalama istasyonunu kullanır.
    const ist = await o().sahip.tek<{ id: number }>("SELECT id FROM istasyon WHERE tip = 'markalama' AND aktif ORDER BY id DESC LIMIT 1");
    const neden = sonuc === 'hatali' ? await o().vt.tek<{ id: number }>('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1') : null;
    return istek<MarkalamaBirimi>(ad, 'POST', '/markalama/birimler/markala', { tanimId, uretimEmriId, istasyonId: ist?.id ?? null, sonuc, hurdaNedeniId: neden?.id ?? null }, kimlik);
  }

  // Hatalı markalama emrin hurdasına yazılır; operasyon terminalde başlatılmış olmalıdır.
  async function baslat(emirId: number): Promise<void> {
    await o().vt.tx(async (db) => { await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, emirId); });
  }

  before(async () => {
    ortam = await testVeritabaniKur('markalama');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await islemliKisi('operator', ['sayfa.markalama', 'markalama.seri-ver']);
    await islemliKisi('kalite', ['sayfa.markalama', 'markalama.durum-yaz']);
    await islemliKisi('yetkisiz', []);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('MK-T', 'Deneme markalama', 'MRK') RETURNING id"))!.id;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('MRK.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('MRK-U1: sayfası olmayan okuyamaz ve yazamaz; işlemi olmayan tanım yazamaz', async () => {
    const m = await malzemeAc();
    assert.equal((await istek('yetkisiz', 'GET', '/markalama/tanimlar')).durum, 403);
    const govde = { malzemeId: m, opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani] };
    assert.equal((await istek('yetkisiz', 'POST', '/markalama/tanimlar/ekle', govde)).durum, 403);
    assert.equal((await istek('operator', 'POST', '/markalama/tanimlar/ekle', govde)).durum, 403);
    assert.equal((await istek('operator', 'GET', '/markalama/tanimlar')).durum, 200);
    assert.equal((await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', govde)).durum, 200);
  });

  test('MRK-U16, 2730-1 a+c: yerleşik operatör markalamayı okuyamaz ve seri veremez; Markalama Görevlisi okur, tanım yazar, seri verir, durum yazamaz', async () => {
    await yerlesikRolluKisi('gercek-operator', 'operator');
    await yerlesikRolluKisi('gercek-gorevli', 'markalama_gorevlisi');
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    assert.equal((await istek('gercek-operator', 'GET', '/markalama/tanimlar')).durum, 403);
    assert.equal((await istek('gercek-operator', 'GET', `/markalama/tanimlar/${t.id}/onizleme?emirId=${emir}`)).durum, 403);
    assert.equal((await markala('gercek-operator', t.id, emir)).durum, 403);
    assert.equal((await istek('gercek-operator', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: 'YOK-1' })).durum, 403);
    assert.equal((await istek('gercek-gorevli', 'GET', '/markalama/tanimlar')).durum, 200);
    const yeni = await istek('gercek-gorevli', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: await malzemeAc(), opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani],
    });
    assert.equal(yeni.durum, 200, JSON.stringify(yeni.govde));
    const b = await markala('gercek-gorevli', t.id, emir);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await istek('gercek-gorevli', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: b.govde.seriNo })).durum, 200);
    const durum = await istek('gercek-gorevli', 'POST', `/markalama/birimler/${b.govde.id}/durum`, { komut: 'red', aciklama: 'deneme', surum: b.govde.surum });
    assert.equal(durum.durum, 403);
    assert.equal((await istek('kalite', 'POST', '/markalama/birimler/1/yeniden-yazildi', { neden: 'Silik', surum: 1 })).durum, 403, 'yeniden yazım numara verme yetkisidir');
  });

  test('MRK-U2: tanım şablonu, adım tekilliği ve sürüm denetlenir; 3B yer saklanır', async () => {
    const m = await malzemeAc();
    const kotu = await istek<{ hata?: { alan?: string } }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 40, seriSablonu: '{YY}-{SEQ}', alanlar: [seriAlani],
    });
    assert.equal(kotu.durum, 400, JSON.stringify(kotu.govde));
    assert.equal((await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: 2147483647, opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani],
    })).durum, 400, 'olmayan malzeme');
    const yer = { merkez: [-62, -31.5, 18], normal: [0, 0, 1], enMm: 42, boyMm: 8, aciDerece: 17 };
    const belge = await malzemeBelgesi(m);
    const t = await tanimAc(m, { yer, yuzey: 'Flanş üst yüzü' }, { model: { belgeId: belge, revizyon: 'C' } });
    assert.deepEqual(t.alanlar[0]?.yer, yer);
    assert.deepEqual(t.model, { belgeId: belge, revizyon: 'C' });
    assert.ok(t.malzemeKodu?.startsWith('MK-DNM-'), 'kod malzemeden okunur');
    const ikinci = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani] });
    assert.equal(ikinci.durum, 409);
    const kaydet = (surum: number) => istek('yonetici', 'POST', `/markalama/tanimlar/${t.id}/kaydet`, {
      seriSablonu: '{PARCA}-{YY}-{SEQ:4}', sayacKapsami: 'yil', alanlar: [seriAlani, { ad: 'Revizyon', icerik: 'sabit', sabitMetin: 'C', yontem: 'nokta_vurus' }], surum,
    });
    const k = await kaydet(t.surum);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const yeni = tanimSemasi.parse(k.govde);
    assert.equal(yeni.surum, t.surum + 1);
    assert.deepEqual(yeni.alanlar.map((a) => a.ad), ['Seri no', 'Revizyon']);
    assert.equal(yeni.alanlar[0]?.yer, null, 'kaydette verilmeyen yer boşalır');
    assert.equal((await kaydet(t.surum)).durum, 409, 'eski sürüm');
  });

  test('MRK-U8, 2036 a: model malzemeye bağlı belge, istasyon zorunlu, kayıtlı, aktif ve markalama tipinde olmalı; yüzey yönü sıfır olamaz', async () => {
    const m = await malzemeAc();
    const ekle = (govde: Record<string, unknown>) => istek<{ alan?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani], ...govde,
    });
    const baskaBelge = await malzemeBelgesi(await malzemeAc());
    const bagsiz = await ekle({ model: { belgeId: baskaBelge, revizyon: 'A' } });
    assert.equal(bagsiz.durum, 400, 'başka malzemenin belgesi');
    assert.equal(bagsiz.govde.alan, 'model');
    const sifir = await ekle({ alanlar: [{ ...seriAlani, yer: { merkez: [0, 0, 0], normal: [0, 0, 0], enMm: 5, boyMm: 2, aciDerece: 0 } }] });
    assert.equal(sifir.durum, 400);
    assert.equal(sifir.govde.alan, 'alanlar.0.yer.normal');
    const t = tanimSemasi.parse((await ekle({})).govde);
    const emir = await emirAc(m);
    const makine = await o().sahip.tek<{ istasyonId: number }>('SELECT istasyon_id AS "istasyonId" FROM makine ORDER BY id DESC LIMIT 1');
    const istasyonlu = (istasyonId: number) => istek<MarkalamaBirimi>('operator', 'POST', '/markalama/birimler/markala', { tanimId: t.id, uretimEmriId: emir, istasyonId, sonuc: 'iyi' });
    assert.equal((await istasyonlu(2147483647)).durum, 400, 'olmayan istasyon');
    const istasyonsuz = await istek<{ alan?: string }>('operator', 'POST', '/markalama/birimler/markala', { tanimId: t.id, uretimEmriId: emir, sonuc: 'iyi' });
    assert.equal(istasyonsuz.durum, 400, '2036 a: istasyonsuz seri verilmez');
    assert.equal(istasyonsuz.govde.alan, 'istasyonId');
    const im = await o().sahip.tek<{ id: number }>("SELECT is_merkezi_id AS id FROM istasyon WHERE id = $1", [makine!.istasyonId]);
    const torna = await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('MKTORNA', 'Deneme torna', $1, 'talasli') RETURNING id", [im!.id]);
    assert.equal((await istasyonlu(torna!.id)).durum, 400, '2036 a: markalama tipi olmayan istasyon');
    const iyi = await istasyonlu(makine!.istasyonId);
    assert.equal(iyi.durum, 200, JSON.stringify(iyi.govde));
    assert.equal(iyi.govde.istasyonId, makine!.istasyonId);
    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [makine!.istasyonId]);
    assert.equal((await istasyonlu(makine!.istasyonId)).durum, 400, 'pasif istasyon');
    // Bağı sonradan kalkan modelli tanımın başka alanı kaydedilebilir.
    const belge = await malzemeBelgesi(m);
    const modelli = tanimSemasi.parse((await ekle({ opNo: 41, seriSablonu: 'M{PARCA}-{SEQ}', model: { belgeId: belge, revizyon: 'A' } })).govde);
    await o().sahip.sorgu("DELETE FROM belge_merkezi_bag WHERE belge_id = $1", [belge]);
    const k = await istek('yonetici', 'POST', `/markalama/tanimlar/${modelli.id}/kaydet`, {
      seriSablonu: '{PARCA}-{SEQ:6}', alanlar: [seriAlani], model: modelli.model, surum: modelli.surum,
    });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  });

  test('MRK-U9: veritabanında sıfıra yuvarlanan ölçü ve 80 karakteri aşan seri no alan adıyla reddedilir', async () => {
    const m = await malzemeAc();
    const ekle = (govde: Record<string, unknown>) => istek<{ alan?: string; mesaj?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 60, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani], ...govde,
    });
    const kucuk = await ekle({ alanlar: [{ ...seriAlani, yaziYuksekligiMm: 0.001 }] });
    assert.equal(kucuk.durum, 400, JSON.stringify(kucuk.govde));
    assert.equal(kucuk.govde.alan, 'alanlar.0.yaziYuksekligiMm');
    const uzak = await ekle({ alanlar: [{ ...seriAlani, yer: { merkez: [1e9, 0, 0], normal: [0, 0, 1], enMm: 5, boyMm: 2, aciDerece: 0 } }] });
    assert.equal(uzak.durum, 400);
    assert.equal(uzak.govde.alan, 'alanlar.0.yer.merkez');
    const t0 = await tanimAc(m);
    const kod = t0.malzemeKodu ?? '';
    const kat = Math.floor(76 / kod.length);
    const sablon = '{PARCA}'.repeat(kat) + 'X'.repeat(76 - kat * kod.length) + '{SEQ:4}';
    assert.ok(sablon.length <= 60, sablon);
    assert.equal((await ekle({ opNo: 61, seriSablonu: `${sablon}X` })).durum, 400, 'kayıtta 81 karakter');
    const t = tanimSemasi.parse((await ekle({ opNo: 62, seriSablonu: sablon, baslangicSirasi: 9999 })).govde);
    const emir = await emirAc(m);
    const ilk = await markala('operator', t.id, emir);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal(ilk.govde.seriNo.length, 80);
    const ist = await o().sahip.tek<{ id: number }>("SELECT id FROM istasyon WHERE tip = 'markalama' AND aktif ORDER BY id DESC LIMIT 1");
    const tasan = await istek<{ mesaj?: string }>('operator', 'POST', '/markalama/birimler/markala', { tanimId: t.id, uretimEmriId: emir, istasyonId: ist!.id, sonuc: 'iyi' });
    assert.equal(tasan.durum, 422);
    assert.match(tasan.govde.mesaj ?? '', /80 karakteri aşıyor/);
  });

  test('MRK-U10: başlamış sayaçta başlangıç sırası ileri alınırsa sayaç taşınır, geri alınırsa reddedilir', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    for (let i = 0; i < 3; i += 1) await markala('operator', t.id, emir);
    const kaydet = (baslangicSirasi: number, surum: number, ek: Record<string, unknown> = {}) => istek<MarkalamaTanimi & { alan?: string }>(
      'yonetici', 'POST', `/markalama/tanimlar/${t.id}/kaydet`, { seriSablonu: t.seriSablonu, alanlar: [seriAlani], baslangicSirasi, surum, ...ek },
    );
    const geri = await kaydet(3, t.surum);
    assert.equal(geri.durum, 400, JSON.stringify(geri.govde));
    assert.equal(geri.govde.alan, 'baslangicSirasi');
    const ileri = await kaydet(1000, t.surum);
    assert.equal(ileri.durum, 200, JSON.stringify(ileri.govde));
    const kod = t.malzemeKodu ?? '';
    const on = await istek<{ numaralar: string[] }>('operator', 'GET', `/markalama/tanimlar/${t.id}/onizleme?emirId=${emir}`);
    assert.equal(on.govde.numaralar[0], `${kod}-01000`);
    assert.equal((await markala('operator', t.id, emir)).govde.seriNo, `${kod}-01000`);
    // Emir kapsamında sayaç emir başınadır: değişiklik reddedilmez, yeni emirde geçer.
    const emirli = await kaydet(500, ileri.govde.surum, { seriSablonu: '{PARCA}-{EMIR}-{SEQ}', sayacKapsami: 'emir' });
    assert.equal(emirli.durum, 200, JSON.stringify(emirli.govde));
  });

  test('MRK-U11: emirsiz önizlemede emir no yer tutucusuyla gösterilir, emirli önizleme emrin numarasını taşır', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m, {}, { seriSablonu: '{PARCA}-{EMIR}-{SEQ:3}', sayacKapsami: 'emir' });
    const kod = t.malzemeKodu ?? '';
    const emirsiz = await istek<{ numaralar: string[] }>('yonetici', 'GET', `/markalama/tanimlar/${t.id}/onizleme`);
    assert.equal(emirsiz.durum, 200, JSON.stringify(emirsiz.govde));
    assert.deepEqual(emirsiz.govde.numaralar, [`${kod}-{EMIR}-001`, `${kod}-{EMIR}-002`, `${kod}-{EMIR}-003`]);
    const emir = await emirAc(m);
    const ilk = (await markala('operator', t.id, emir)).govde;
    const emirNo = birimAyrintisiCevabi.parse((await istek('yonetici', 'GET', `/markalama/birimler/${ilk.id}`)).govde).emirNo;
    const emirli = await istek<{ numaralar: string[] }>('yonetici', 'GET', `/markalama/tanimlar/${t.id}/onizleme?emirId=${emir}`);
    assert.equal(emirli.govde.numaralar[0], `${kod}-${emirNo}-002`);
    assert.equal((await istek<{ numaralar: string[] }>('yonetici', 'GET', `/markalama/tanimlar/${t.id}/onizleme`)).govde.numaralar[0], `${kod}-{EMIR}-001`, 'yeni emir baştan başlar');
  });

  test('5047: tanım listesinde açan ilk sürümü, düzenleyen son sürümü yazandır; ilk sürümü kayıtlı olmayan eski tanımda açan boş', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    await islemliKisi('izduzenleyen', ['sayfa.markalama', 'markalama.tanim-yaz']);
    const izi = async (malzemeId = m) => {
      const iz = (await istek<{ tanimlar: MarkalamaTanimi[] }>('operator', 'GET', `/markalama/tanimlar?malzemeId=${malzemeId}`)).govde.tanimlar[0]?.iz;
      return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
    };
    assert.deepEqual(await izi(), ['Deneme Yönetici', null]);
    const pasif = await istek<MarkalamaTanimi>('izduzenleyen', 'POST', `/markalama/tanimlar/${t.id}/aktiflik`, { aktif: false, surum: t.surum });
    assert.equal(pasif.durum, 200, JSON.stringify(pasif.govde));
    assert.deepEqual(await izi(), ['Deneme Yönetici', 'Deneme izduzenleyen']);
    const eski = await malzemeAc();
    await o().sahip.sorgu(`INSERT INTO markalama_tanimi (malzeme_id, op_no, seri_sablonu, sayac_kapsami, baslangic_sirasi, dogrulama, surum, degistiren_kisi_id)
      VALUES ($1, 40, '{PARCA}-{SEQ:5}', 'malzeme', 1, true, 4, $2)`, [eski, yoneticiId]);
    assert.deepEqual(await izi(eski), [null, 'Deneme Yönetici']);
  });

  test('MRK-U12: pasif tanım seri vermez ve geri etkinleşir; sürüm ve yetki denetlenir', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    const aktiflik = (aktif: boolean, surum: number, ad = 'yonetici') => istek<MarkalamaTanimi>(ad, 'POST', `/markalama/tanimlar/${t.id}/aktiflik`, { aktif, surum });
    assert.equal((await aktiflik(false, t.surum, 'operator')).durum, 403);
    const pasif = await aktiflik(false, t.surum);
    assert.equal(pasif.durum, 200, JSON.stringify(pasif.govde));
    assert.equal(pasif.govde.aktif, false);
    assert.equal((await aktiflik(true, t.surum)).durum, 409, 'eski sürüm');
    const red = await istek<{ mesaj?: string }>('operator', 'POST', '/markalama/birimler/markala', { tanimId: t.id, uretimEmriId: emir, sonuc: 'iyi' });
    assert.equal(red.durum, 422);
    assert.match(red.govde.mesaj ?? '', /pasif/);
    const liste = (await istek<{ tanimlar: MarkalamaTanimi[] }>('operator', 'GET', `/markalama/tanimlar?malzemeId=${m}`)).govde.tanimlar;
    assert.deepEqual(liste.map((x) => [x.id, x.aktif]), [[t.id, false]], 'pasif tanım listede kalır');
    const etkin = await aktiflik(true, pasif.govde.surum);
    assert.equal(etkin.govde.aktif, true);
    assert.equal((await markala('operator', t.id, emir)).durum, 200);
  });

  test('MRK-U13: seri parçasıyla arama, tanım süzgeci, olay kişi adı ve hurda nedeni; olmayan emrin özeti 404', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const t2 = tanimSemasi.parse((await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 70, seriSablonu: 'B{PARCA}-{SEQ:5}', alanlar: [seriAlani],
    })).govde);
    const emir = await emirAc(m);
    const a = (await markala('operator', t.id, emir)).govde;
    await markala('operator', t.id, emir);
    await markala('operator', t2.id, emir);
    const ara = async (q: string) => (await istek<{ birimler: MarkalamaBirimi[] }>('kalite', 'GET', `/markalama/birimler?${q}`)).govde.birimler;
    const parca = a.seriNo.slice(2, 10).toLowerCase();
    assert.equal((await ara(`seriNo=${encodeURIComponent(parca)}&emirId=${emir}`)).length, 3, 'parça, harften bağımsız');
    assert.equal((await ara(`seriNo=${encodeURIComponent(a.seriNo)}`))[0]?.id, a.id, 'tam eşleşme önde');
    assert.deepEqual((await ara('seriNo=%25')).length, 0, 'joker karakter kaçırılır');
    assert.equal((await ara(`emirId=${emir}&tanimId=${t.id}`)).length, 2);
    const oz = emirOzetiCevabi.parse((await istek('kalite', 'GET', `/markalama/emirler/${emir}/ozet?tanimId=${t2.id}`)).govde);
    assert.deepEqual(oz.sayilar, { saglam: 1, red: 0, rework: 0, hurda: 0 });
    assert.equal((await istek('kalite', 'GET', '/markalama/emirler/2147483647/ozet')).durum, 404);
    const neden = await o().vt.tek<{ id: number; kod: string; ad: string }>('SELECT id, kod, ad FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1');
    const isEmriId = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [emir]))!.id;
    const h = await istek<MarkalamaBirimi>('yonetici', 'POST', `/markalama/birimler/${a.id}/hurda`, {
      hurdaNedeniId: neden!.id, surum: a.surum, hurda: { yol: 'sayilmadi', isEmriId, operatorId: yoneticiId, gorulen: { saglam: null, hurda: null }, lotlar: [], onaylanan: [] },
    });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const ayr = birimAyrintisiCevabi.parse((await istek('kalite', 'GET', `/markalama/birimler/${a.id}`)).govde);
    assert.deepEqual(ayr.olaylar.map((x) => x.kisiAd), ['Deneme operator', 'Deneme Yönetici']);
    assert.equal(ayr.olaylar[1]?.hurdaNedeni, `${neden!.kod} · ${neden!.ad}`);
  });

  test('MRK-U14: genel arama seri noyu parçasından bulur; tam eşleşme önde, yol Seri izleme', async () => {
    const [kaynak] = kayitAramaKaynaklari;
    assert.ok(kaynak);
    assert.equal(KAYIT_TURLERI[kaynak.tur].modul, 'markalama');
    assert.deepEqual(kaynak.yetki, ['sayfa.markalama']);
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    const a = (await markala('operator', t.id, emir)).govde;
    await markala('operator', t.id, emir);
    const ara = (q: string) => o().vt.tx((db) => kaynak.ara(db, {
      q, sade: aramaSade(q), icindeDeseni: icindeDeseni(q), basDeseni: basDeseni(q), sinir: 10, kullanici: { id: yoneticiId, islemler: [] },
    }));
    const tam = await ara(a.seriNo.toLowerCase());
    assert.equal(tam[0]?.baslik, a.seriNo);
    assert.ok(tam.every((x) => kayitYoluMu(x.yol)), JSON.stringify(tam));
    assert.equal(tam[0]?.yol, `/markalama/izleme?seri=${encodeURIComponent(a.seriNo)}`);
    assert.match(tam[0]?.aciklama ?? '', /Sağlam/);
    assert.ok((await ara(a.seriNo.slice(0, -2))).length >= 2, 'parça');
    assert.equal((await ara('%%')).length, 0, 'joker karakter kaçırılır');
  });

  test('MRK-U15: aynı malzemede aynı şablonlu ikinci tanım eklenemez ve kayıtta o şablona çevrilemez; pasif tanım da sayılır', async () => {
    const m = await malzemeAc();
    const ilk = await tanimAc(m);
    const ekle = (govde: Record<string, unknown>) => istek<{ alan?: string; mesaj?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 70, seriSablonu: '{PARCA}-{SEQ:5}', sayacKapsami: 'malzeme', alanlar: [seriAlani], ...govde,
    });
    const ayni = await ekle({});
    assert.equal(ayni.durum, 400, JSON.stringify(ayni.govde));
    assert.equal(ayni.govde.alan, 'seriSablonu');
    assert.match(ayni.govde.mesaj ?? JSON.stringify(ayni.govde), /op 40.*düzenleyin/);
    const ikinci = tanimSemasi.parse((await ekle({ seriSablonu: 'B{PARCA}-{SEQ:5}' })).govde);
    const kaydet = (seriSablonu: string, surum: number) => istek<{ alan?: string }>('yonetici', 'POST', `/markalama/tanimlar/${ikinci.id}/kaydet`, {
      seriSablonu, sayacKapsami: 'malzeme', alanlar: [seriAlani], surum,
    });
    const cevir = await kaydet('{PARCA}-{SEQ:5}', ikinci.surum);
    assert.equal(cevir.durum, 400);
    assert.equal(cevir.govde.alan, 'seriSablonu');
    const kendi = await kaydet('B{PARCA}-{SEQ:5}', ikinci.surum);
    assert.equal(kendi.durum, 200, 'kendi şablonunu yeniden kaydetmek engellenmez');
    const pasif = await istek('yonetici', 'POST', `/markalama/tanimlar/${ilk.id}/aktiflik`, { aktif: false, surum: ilk.surum });
    assert.equal(pasif.durum, 200);
    assert.equal((await ekle({ opNo: 71 })).durum, 400, 'pasif tanımın şablonu da dolu');
    assert.equal((await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: await malzemeAc(), opNo: 70, seriSablonu: '{PARCA}-{SEQ:5}', alanlar: [seriAlani],
    })).durum, 200, 'başka malzemede aynı şablon serbest');
  });

  test('MRK-U7: yazı yüksekliği, derinliği ve tipi ayrı saklanır; ikisi de boş olabilir; 0 ve boş op no alan adıyla reddedilir', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m, { yaziYuksekligiMm: 0.5, yaziDerinligiMm: 0.05, yaziTipi: 'gotik' });
    assert.deepEqual(
      [t.alanlar[0]?.yaziYuksekligiMm, t.alanlar[0]?.yaziDerinligiMm, t.alanlar[0]?.yaziTipi], [0.5, 0.05, 'gotik'],
    );
    const bos = await tanimAc(await malzemeAc(), { yaziYuksekligiMm: null });
    assert.deepEqual([bos.alanlar[0]?.yaziYuksekligiMm, bos.alanlar[0]?.yaziDerinligiMm, bos.alanlar[0]?.yaziTipi], [null, null, null]);
    const ekle = (govde: Record<string, unknown>) => istek<{ mesaj?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 50, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani], ...govde,
    });
    const sifir = await ekle({ alanlar: [{ ...seriAlani, yaziDerinligiMm: 0 }] });
    assert.equal(sifir.durum, 400);
    assert.match(JSON.stringify(sifir.govde), /Yazı derinliği 0'dan büyük olmalı/);
    assert.equal((await ekle({ alanlar: [{ ...seriAlani, yaziDerinligiMm: 10.5 }] })).durum, 400, 'derinlik sınırı');
    assert.equal((await ekle({ alanlar: [{ ...seriAlani, yaziTipi: 'bilinmeyen' }] })).durum, 400, 'listede olmayan yazı tipi');
    const op = await ekle({ opNo: 0 });
    assert.equal(op.durum, 400);
    assert.match(JSON.stringify(op.govde), /Rota operasyon no 0'dan büyük olmalı/);
  });

  test('MRK-U3: seri sunucuda sıralı verilir; önizleme sayacı tüketmez; yinelenen istek ikinci numara yakmaz', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    const on = await istek<{ numaralar: string[] }>('operator', 'GET', `/markalama/tanimlar/${t.id}/onizleme?emirId=${emir}`);
    assert.equal(on.durum, 200, JSON.stringify(on.govde));
    const kod = t.malzemeKodu ?? '';
    assert.deepEqual(on.govde.numaralar, [`${kod}-00001`, `${kod}-00002`, `${kod}-00003`]);
    const emirler = await istek<{ emirler: { id: number }[] }>('operator', 'GET', `/markalama/tanimlar/${t.id}/emirler`);
    assert.deepEqual(emirler.govde.emirler.map((e) => e.id), [emir], 'yalnız tanımın malzemesinin açık emri');
    const kimlik = randomUUID();
    const a = await markala('operator', t.id, emir, 'iyi', kimlik);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    const tekrar = await markala('operator', t.id, emir, 'iyi', kimlik);
    assert.equal(tekrar.govde.seriNo, a.govde.seriNo, 'aynı istek kimliği ilk cevabı döner');
    await baslat(emir);
    const b = await markala('operator', t.id, emir, 'hatali');
    const c = await markala('operator', t.id, emir);
    assert.deepEqual([a, b, c].map((x) => birimSemasi.parse(x.govde).seriNo), [`${kod}-00001`, `${kod}-00002`, `${kod}-00003`]);
    assert.deepEqual([a, b, c].map((x) => x.govde.durum), ['saglam', 'hurda', 'saglam'], 'hatalı markalanan numara yanar');
    assert.equal((await markala('kalite', t.id, emir)).durum, 403);
    // Başka malzemenin emrinde ve seri alanı olmayan tanımda seri verilmez.
    const baskaEmir = await emirAc(await malzemeAc());
    assert.equal((await markala('operator', t.id, baskaEmir)).durum, 422);
    const m2 = await malzemeAc();
    const sabit = await tanimAc(m2, { ad: 'Rev', icerik: 'sabit', sabitMetin: 'C' });
    assert.equal((await markala('operator', sabit.id, await emirAc(m2))).durum, 422);
  });

  test('MRK-U4: doğrulama yalnız bu tanımın sağlam birimini kabul eder, yinelenen okutma olay yazmaz', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    const iyi = (await markala('operator', t.id, emir)).govde;
    await baslat(emir);
    const hurda = (await markala('operator', t.id, emir, 'hatali')).govde;
    const d = await istek<MarkalamaBirimi>('operator', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: iyi.seriNo });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.ok(d.govde.dogrulamaZamani);
    assert.equal((await istek('operator', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: iyi.seriNo })).durum, 200);
    assert.equal((await istek('operator', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: hurda.seriNo })).durum, 422);
    assert.equal((await istek('operator', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: 'YOK-1' })).durum, 404);
    assert.equal((await istek('yetkisiz', 'POST', '/markalama/birimler/dogrula', { tanimId: t.id, seriNo: iyi.seriNo })).durum, 403);
    const ayr = birimAyrintisiCevabi.parse((await istek('operator', 'GET', `/markalama/birimler/${iyi.id}`)).govde);
    assert.deepEqual(ayr.olaylar.map((x) => x.olay), ['markalandi', 'dogrulandi']);
    assert.ok(ayr.emirNo, 'emir no okunur ad olarak gelir');
  });

  test('MRK-U5: red, rework ve kabul geçişi; geçersiz geçiş ve eski sürüm reddedilir, hurda bu uçtan girilmez', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    const emir = await emirAc(m);
    let b = (await markala('operator', t.id, emir)).govde;
    const durum = (komut: string, ek: Record<string, unknown> = {}, ad = 'kalite') =>
      istek<MarkalamaBirimi>(ad, 'POST', `/markalama/birimler/${b.id}/durum`, { komut, surum: b.surum, ...ek });
    assert.equal((await durum('rework')).durum, 409, 'sağlam birime rework verilmez');
    assert.equal((await durum('red', {}, 'operator')).durum, 403);
    let c = await durum('red', { aciklama: 'Ölçü dışı' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const eski = b;
    b = c.govde;
    assert.equal((await istek('kalite', 'POST', `/markalama/birimler/${b.id}/durum`, { komut: 'rework', surum: eski.surum })).durum, 409, 'eski sürüm');
    c = await durum('rework'); b = c.govde;
    assert.equal(b.durum, 'rework');
    c = await durum('kabul'); b = c.govde;
    assert.equal(b.durum, 'saglam');
    assert.equal((await durum('hurda', { hurdaNedeniId: 1 })).durum, 400, 'hurda kendi ucundan');
    const ayr = birimAyrintisiCevabi.parse((await istek('kalite', 'GET', `/markalama/birimler/${b.id}`)).govde);
    assert.deepEqual(ayr.olaylar.map((x) => x.olay), ['markalandi', 'red', 'rework', 'kabul']);
    await markala('operator', t.id, emir);
    const oz = emirOzetiCevabi.parse((await istek('kalite', 'GET', `/markalama/emirler/${emir}/ozet`)).govde);
    assert.deepEqual(oz.sayilar, { saglam: 2, red: 0, rework: 0, hurda: 0 });
    const liste = (await istek<{ birimler: MarkalamaBirimi[] }>('kalite', 'GET', `/markalama/birimler?seriNo=${encodeURIComponent(b.seriNo)}`)).govde;
    assert.deepEqual(liste.birimler.map((x) => x.id), [b.id]);
  });

  // Risk K3: aşama 2 OP numarasını rotada yeniden dizer; markalama tanımı numarayı değil operasyonu izlemeli.
  test('3250 1b-3: rotada OP numaraları yer değiştirse de tanım aynı operasyonda görünür ve ikinci tanım yalnız öteki operasyona açılır', async () => {
    const m = await malzemeAc();
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, onaylayan_kisi_id, onaylama, yururluge_alan_kisi_id, yururluge_alma)
       VALUES ($1, 'mamul', 'A', 'yururlukte', $2, $2, now(), $2, now()) RETURNING id`, [m, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2), ($1, 40, $2), ($1, 1010, $2), ($1, 1040, $2)', [m, rev]);
    await o().sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu(
        `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, operasyon_id, sira, operasyon_tipi_id, ad)
         SELECT $1, $2, n.op, (SELECT id FROM rota_op_numarasi WHERE malzeme_id = $2 AND op_no = n.op), n.sira, $3, 'Deneme'
           FROM (VALUES (10, 1), (40, 2)) AS n(op, sira)`, [rev, m, tipId]);
    } finally {
      await o().sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    }
    const t = await tanimAc(m);
    // Aşama 2 benzetimi: iki adımın numarası yer değiştirir, operasyon kimliği aynı kalır.
    await o().sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu('UPDATE rota_adimi SET op_no = op_no + 1000 WHERE revizyon_id = $1', [rev]);
      await o().sahip.sorgu('UPDATE rota_adimi SET op_no = CASE op_no WHEN 1040 THEN 10 ELSE 40 END WHERE revizyon_id = $1', [rev]);
    } finally {
      await o().sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    }
    const g = await istek<unknown>('yonetici', 'GET', `/markalama/tanimlar/${t.id}`);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(tanimSemasi.parse(g.govde).opNo, 10, 'tanım operasyonla OP 10 oldu');
    const ikinci = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 10, seriSablonu: 'B{PARCA}-{SEQ}', alanlar: [seriAlani] });
    assert.equal(ikinci.durum, 409, 'aynı operasyona ikinci tanım');
    const yeni = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 40, seriSablonu: 'C{PARCA}-{SEQ}', alanlar: [seriAlani] });
    assert.equal(yeni.durum, 200, JSON.stringify(yeni.govde));
    assert.equal(tanimSemasi.parse(yeni.govde).opNo, 40, 'öteki operasyonun tanımı bugünkü numarasıyla');
  });

  // Risk K2: çözücü bağlı değilse yazma yolu sessizce eski anahtarla yazmaz; okuma bağsız da çalışır.
  test('3250 1b-3: rota operasyon çözücüsü bağlı değilse tanım eklenmez, liste okunur', async () => {
    const m = await malzemeAc();
    const onceki = markalamaOperasyonCozucusu(null);
    try {
      const c = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 40, seriSablonu: '{PARCA}-{SEQ}', alanlar: [seriAlani] });
      assert.equal(c.durum, 500);
      assert.equal((await istek('yonetici', 'GET', `/markalama/tanimlar?malzemeId=${m}`)).durum, 200);
    } finally {
      markalamaOperasyonCozucusu(onceki);
    }
  });

  test('MRK-U17 (3788): emir araması ve emrin adımları; tanım emre özel, emrin revizyonu, revizyonsuz genel sırasıyla seçilir', async () => {
    const m = await malzemeAc();
    const e1 = await emirAc(m);
    const e2 = await emirAc(m, 'ZY');
    await emreRevizyonSabitle(e1, m, 'Rev B');
    await emreRevizyonSabitle(e2, m, 'C');
    const emirNo = (await o().sahip.tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [e1]))!.emir_no;

    const ara = await istek('operator', 'GET', `/markalama/emir-ara?metin=${encodeURIComponent(emirNo.toLowerCase())}`);
    assert.equal(ara.durum, 200, JSON.stringify(ara.govde));
    const bulunan = emirAraCevabi.parse(ara.govde).emirler;
    assert.equal(bulunan[0]?.id, e1, 'tam eşleşme önde, harften bağımsız');
    assert.equal(bulunan[0]?.cizimRevizyonKodu, 'B', 'revizyon gösterim kuralıyla');
    assert.equal(bulunan[0]?.malzemeId, m);
    assert.equal((await istek('yetkisiz', 'GET', `/markalama/emir-ara?metin=${emirNo}`)).durum, 403);
    const kod = async (metin: string) => emirAraCevabi.parse((await istek('operator', 'GET', `/markalama/emir-ara?metin=${encodeURIComponent(metin)}`)).govde).emirler.map((x) => x.id);
    assert.deepEqual(await kod(`UE:${e1}`), [e1], 'refakat kartı karekodu emir kimliğini taşır');
    assert.deepEqual(await kod(`${emirNo}-P1`), [e1], 'kart etiketi emir numarasına çevrilir');
    assert.deepEqual(await kod(`CM1/RP:4/UE:${e1}/LOT:UL-2600004`), [e1], 'malzeme kartı karekodundaki emre çözülür');
    assert.deepEqual(await kod(`CM1/TS:4/UE:${e1}`), [e1], 'malzeme etiketi de');
    assert.deepEqual(await kod('RP:4'), [], 'emri yazmayan kart bulunmaz');
    assert.deepEqual(await kod('UE:2147483647'), [], 'olmayan emir boş');

    const ops = await istek('operator', 'GET', `/markalama/emirler/${e1}/operasyonlar`);
    assert.equal(ops.durum, 200, JSON.stringify(ops.govde));
    assert.deepEqual(operasyonlarCevabi.parse(ops.govde).operasyonlar.map((x) => [x.opNo, x.markalama]), [[40, true]], 'markalama istasyonundaki adım işaretli');
    assert.equal((await istek('operator', 'GET', '/markalama/emirler/2147483647/operasyonlar')).durum, 404);
    const mops = await istek('operator', 'GET', `/markalama/malzemeler/${m}/operasyonlar`);
    assert.equal(mops.durum, 200, JSON.stringify(mops.govde));
    assert.deepEqual(operasyonlarCevabi.parse(mops.govde).operasyonlar, [], 'yürürlükte rotası olmayan malzemede liste boş');
    assert.equal((await istek('yetkisiz', 'GET', `/markalama/malzemeler/${m}/operasyonlar`)).durum, 403);

    const is = async (emirId: number) => {
      const c = await istek('operator', 'GET', `/markalama/emirler/${emirId}/tanim?opNo=40`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return isTanimiCevabi.parse(c.govde);
    };
    assert.equal((await is(e1)).durum, 'tanim-yok');

    const revC = await tanimAc(m, {}, { seriSablonu: 'C{PARCA}-{SEQ:5}', cizimRevizyonKodu: 'Rev C' });
    assert.equal(revC.cizimRevizyonKodu, 'C', 'revizyon gösterim kuralıyla saklanır');
    assert.equal(revC.uretimEmriId, null);
    const e1Rev = await is(e1);
    assert.deepEqual([e1Rev.durum, e1Rev.tanim], ['revizyon-tanimi-yok', null], 'başka revizyonun tanımı kullanılmaz');
    assert.equal((await markala('operator', revC.id, e1)).durum, 422, 'MRK-16: başka revizyonlu emirde seri verilmez');
    assert.equal((await is(e2)).tanim?.id, revC.id);

    const genel = await tanimAc(m, {}, { seriSablonu: 'G{PARCA}-{SEQ:5}' });
    assert.equal((await is(e1)).tanim?.id, genel.id, 'revizyonsuz genel geçer');
    assert.equal((await is(e2)).tanim?.id, revC.id, 'emrin revizyonu genelden önce');
    const ayniRev = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 40, seriSablonu: 'D{PARCA}-{SEQ}', cizimRevizyonKodu: ' c ', alanlar: [seriAlani] });
    assert.equal(ayniRev.durum, 409, 'aynı revizyona ikinci tanım, büyük-küçük harf ayırmadan');

    const ozel = await tanimAc(m, {}, { seriSablonu: 'O{PARCA}-{SEQ:5}', uretimEmriId: e1 });
    assert.deepEqual([ozel.uretimEmriId, ozel.emirNo, ozel.cizimRevizyonKodu], [e1, emirNo, 'B'], 'emre özel tanımın revizyonu emirden');
    const e1Ozel = await is(e1);
    assert.deepEqual([e1Ozel.durum, e1Ozel.tanim?.id], ['bulundu', ozel.id]);
    assert.equal((await is(e2)).tanim?.id, revC.id, 'başka emrin özel tanımı geçmez');
    assert.equal((await markala('operator', ozel.id, e2)).durum, 422, 'MRK-16: emre özel tanım başka emirde seri vermez');
    const genelle = await markala('operator', genel.id, e1);
    assert.equal(genelle.durum, 422, 'MRK-16: emre özel tanım varken aynı emirde genel tanımla seri verilmez');
    assert.equal((await markala('operator', genel.id, e2)).durum, 422, 'MRK-16: emrin revizyonuna tanım varken genel tanımla seri verilmez');
    assert.equal((await markala('operator', revC.id, e2)).durum, 200, 'seçilen tanımla seri verilir');
    const b = await markala('operator', ozel.id, e1);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.match(b.govde.seriNo, /^OMK-DNM-/);

    const baskaRev = await istek<{ alan?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 40, seriSablonu: 'E{PARCA}-{SEQ}', uretimEmriId: e2, cizimRevizyonKodu: 'B', alanlar: [seriAlani],
    });
    assert.equal(baskaRev.durum, 400, 'MRK-15: emre özel tanım emrin revizyonundan başkasıyla yazılmaz');
    assert.equal(baskaRev.govde.alan, 'cizimRevizyonKodu');
    const baskaMalzeme = await istek<{ alan?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: await malzemeAc(), opNo: 40, seriSablonu: '{PARCA}-{SEQ}', uretimEmriId: e1, alanlar: [seriAlani],
    });
    assert.equal(baskaMalzeme.durum, 400);
    assert.equal(baskaMalzeme.govde.alan, 'uretimEmriId');
    const ikinciOzel = await istek('yonetici', 'POST', '/markalama/tanimlar/ekle', { malzemeId: m, opNo: 40, seriSablonu: 'F{PARCA}-{SEQ}', uretimEmriId: e1, alanlar: [seriAlani] });
    assert.equal(ikinciOzel.durum, 409, 'aynı emre aynı operasyonda ikinci tanım');

    // Göç: tekillik veritabanında da revizyonu boşluk ve harften bağımsız karşılaştırır.
    await assert.rejects(
      o().sahip.sorgu("UPDATE markalama_tanimi SET cizim_revizyon_kodu = ' c ' WHERE id = $1", [genel.id]),
      (h: Error & { constraint?: string }) => h.constraint === 'markalama_tanimi_anahtar_tekil',
    );
    await assert.rejects(o().sahip.sorgu("UPDATE markalama_tanimi SET cizim_revizyon_kodu = '  ' WHERE id = $1", [genel.id]), /markalama_tanimi_cizim_revizyon_bicimi/);
  });

  test('MRK-U19 (3788 Daralt): aynı operasyonun revizyon ve emir varyantı aynı şablonu aynı sayaçla kullanır; numara kesintisiz', async () => {
    const m = await malzemeAc();
    const e1 = await emirAc(m);
    await emreRevizyonSabitle(e1, m, 'C');
    const sablon = '{PARCA}-{YY}-{SEQ:5}';
    const genel = await tanimAc(m, {}, { seriSablonu: sablon });
    const revC = await tanimAc(m, {}, { seriSablonu: sablon, cizimRevizyonKodu: 'C' });
    assert.equal(revC.seriSablonu, genel.seriSablonu);
    const ozel = await tanimAc(m, {}, { seriSablonu: sablon, uretimEmriId: e1 });
    assert.equal(ozel.seriSablonu, genel.seriSablonu);
    const yil = await istek<{ alan?: string; mesaj?: string }>('yonetici', 'POST', '/markalama/tanimlar/ekle', {
      malzemeId: m, opNo: 40, seriSablonu: sablon, sayacKapsami: 'yil', cizimRevizyonKodu: 'D', alanlar: [seriAlani],
    });
    assert.equal(yil.durum, 400, 'aynı şablon başka sayaçla');
    assert.equal(yil.govde.alan, 'seriSablonu');
    assert.match(yil.govde.mesaj ?? '', /aynı sayacı/);
    const kapsamCevir = await istek('yonetici', 'POST', `/markalama/tanimlar/${revC.id}/kaydet`, {
      seriSablonu: revC.seriSablonu, sayacKapsami: 'yil', alanlar: [seriAlani], surum: revC.surum,
    });
    assert.equal(kapsamCevir.durum, 400, 'kayıtta sayacı ayırmak da reddedilir');
    const ilk = await markala('operator', ozel.id, e1);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const pasif = await istek('yonetici', 'POST', `/markalama/tanimlar/${ozel.id}/aktiflik`, { aktif: false, surum: ozel.surum });
    assert.equal(pasif.durum, 200);
    const ikinci = await markala('operator', revC.id, e1);
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.notEqual(ikinci.govde.seriNo, ilk.govde.seriNo, 'paylaşılan sayaç numarayı tekrar etmez');
    assert.ok(ikinci.govde.seriNo.endsWith('00002'), ikinci.govde.seriNo);
  });

  test('MRK-U18 (3788): pasif emre özel tanım genele düşer; tanımsız operasyon tanim-yok, olmayan emir 404', async () => {
    const m = await malzemeAc();
    const e = await emirAc(m);
    const genel = await tanimAc(m);
    const ozel = await tanimAc(m, {}, { seriSablonu: 'O{PARCA}-{SEQ:5}', uretimEmriId: e });
    const pasif = await istek('yonetici', 'POST', `/markalama/tanimlar/${ozel.id}/aktiflik`, { aktif: false, surum: ozel.surum });
    assert.equal(pasif.durum, 200);
    const c = await istek('operator', 'GET', `/markalama/emirler/${e}/tanim?opNo=40`);
    assert.equal(isTanimiCevabi.parse(c.govde).tanim?.id, genel.id);
    assert.equal((await istek('operator', 'GET', `/markalama/emirler/${e}/tanim?opNo=50`)).durum, 200, 'tanımsız operasyon hata değil');
    assert.equal(isTanimiCevabi.parse((await istek('operator', 'GET', `/markalama/emirler/${e}/tanim?opNo=50`)).govde).durum, 'tanim-yok');
    assert.equal((await istek('operator', 'GET', '/markalama/emirler/2147483647/tanim?opNo=40')).durum, 404);
  });

  test('MRK-U21 (4072): markalama istasyonuna giden yürürlükteki operasyonlar tanımı olmasa da listelenir; başka istasyon, kişi, pasif makine ve taslak rota gelmez', async () => {
    const m = await malzemeAc();
    const makineId = await makineKur();
    const ist = (await o().sahip.tek<{ istasyon_id: number; kod: string }>('SELECT m.istasyon_id, i.kod FROM makine m JOIN istasyon i ON i.id = m.istasyon_id WHERE m.id = $1', [makineId]))!;
    const pasifMakine = await makineKur();
    await o().sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [pasifMakine]);
    const talasli = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT $1, 'Deneme torna', is_merkezi_id, 'talasli' FROM istasyon WHERE id = $2 RETURNING id", [`MKT${sayac}`, ist.istasyon_id]))!.id;
    const varsayilanli = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_istasyon_id) VALUES ($1, 'Deneme damga', 'MRK', $2) RETURNING id", [`MK-V${sayac}`, ist.istasyon_id]))!.id;
    // [bugünkü op, kayıtlı op (numara defteri), ad, tip, istasyon, makine, kişi]
    type Adim = [number, number, string, 'tip' | 'varsayilanli', number | null, number | null, number | null];
    const rotaKur = async (durum: string, harf: string, adimlar: Adim[]) => {
      const rev = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, onaylayan_kisi_id, onaylama, yururluge_alan_kisi_id, yururluge_alma)
         VALUES ($1, 'mamul', $3, $4, $2, $2, now(), $2, now()) RETURNING id`, [m, yoneticiId, harf, durum]))!.id;
      await o().sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
      try {
        for (const [sira, [op, kayitli, ad, tip, istasyonId, makine, kisi]] of adimlar.map((a, i) => [i + 1, a] as const)) {
          await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3), ($1, $4, $3) ON CONFLICT DO NOTHING', [m, op, rev, kayitli]);
          await o().sahip.sorgu(
            `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, operasyon_id, sira, operasyon_tipi_id, ad, istasyon_id, makine_id, kisi_id)
             VALUES ($1, $2, $3, (SELECT id FROM rota_op_numarasi WHERE malzeme_id = $2 AND op_no = $10), $4, $5, $6, $7, $8, $9)`,
            [rev, m, op, sira, tip === 'varsayilanli' ? varsayilanli : tipId, ad, istasyonId, makine, kisi, kayitli]);
        }
      } finally {
        await o().sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
      }
    };
    await rotaKur('yururlukte', 'A', [
      [10, 10, 'Tornalama', 'tip', talasli, null, null],
      [20, 20, 'Lazer markalama', 'tip', null, makineId, null],
      [30, 30, 'Seri no damga', 'varsayilanli', null, null, null],
      [40, 40, 'Markalama', 'tip', ist.istasyon_id, null, null],
      // Kişi adımı varsayılan istasyonu markalama olan tiple: kaynağı dolu olduğu için tipten sayılmaz.
      [50, 50, 'Elle markalama', 'varsayilanli', null, null, yoneticiId],
      [60, 60, 'Paketleme', 'tip', null, null, null],
      // Aşama 2'de numarası değişmiş operasyon: bugün OP85, numara defterinde OP80.
      [85, 80, 'Yeniden numaralı markalama', 'tip', ist.istasyon_id, null, null],
      [90, 90, 'Pasif lazer', 'tip', null, pasifMakine, null],
    ]);
    await rotaKur('taslak', 'B', [[70, 70, 'Taslak markalama', 'tip', ist.istasyon_id, null, null]]);
    const pasif = await tanimAc(m);
    const etkin = await tanimAc(m, {}, { cizimRevizyonKodu: 'Z', seriSablonu: '{PARCA}-Z-{SEQ:5}' });
    await o().sahip.sorgu('UPDATE markalama_tanimi SET aktif = false WHERE id = $1', [pasif.id]);
    const numarali = await tanimAc(m, {}, { opNo: 85, seriSablonu: '{PARCA}-N-{SEQ:5}' });

    const c = await istek('operator', 'GET', '/markalama/istasyon-operasyonlari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const bu = istasyonOperasyonlariCevabi.parse(c.govde).operasyonlar.filter((x) => x.malzemeId === m);
    assert.deepEqual(bu.map((x) => [x.opNo, x.ad, x.istasyonKodu, x.tanimSayisi, x.tanimId]), [
      [20, 'Lazer markalama', ist.kod, 0, null],
      [30, 'Seri no damga', ist.kod, 0, null],
      [40, 'Markalama', ist.kod, 2, etkin.id],
      [85, 'Yeniden numaralı markalama', ist.kod, 1, numarali.id],
    ], 'makine, operasyon tipi ve istasyon kaynağı sayılır; talaşlı istasyon, kişi, pasif makine, kaynaksız tip ve taslak rota gelmez; etkin tanım önce, numarası değişen operasyon tanımını bulur');
    assert.ok(bu.every((x) => x.malzemeKodu !== null));
    assert.equal((await istek('yetkisiz', 'GET', '/markalama/istasyon-operasyonlari')).durum, 403);

    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [ist.istasyon_id]);
    try {
      const kapali = istasyonOperasyonlariCevabi.parse((await istek('operator', 'GET', '/markalama/istasyon-operasyonlari')).govde).operasyonlar;
      assert.deepEqual(kapali.filter((x) => x.malzemeId === m), [], 'pasif istasyonun operasyonu gelmez');
    } finally {
      await o().sahip.sorgu('UPDATE istasyon SET aktif = true WHERE id = $1', [ist.istasyon_id]);
    }
  });

  test('MRK-U6: birim olay defteri yalnız eklenir', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m);
    await markala('operator', t.id, await emirAc(m));
    await assert.rejects(o().vt.sorgu("UPDATE markalama_birim_olayi SET olay = 'kabul'"));
    await assert.rejects(o().vt.sorgu('DELETE FROM markalama_birim_olayi'));
  });
  test('MRK-U20 (3998-6): her tanım yazımı değişmez sürüm kaydı bırakır; DY listesi yeni önce; ECO kapısı var olan tanımın yeni sürümünü sorar', async () => {
    const m = await malzemeAc();
    const t = await tanimAc(m, { yer: { merkez: [1.5, 2, 3], normal: [0, 0, 1], enMm: 10, boyMm: 4, aciDerece: 0 } });
    const kayit = (alanlar: unknown[], surum: number) => istek<MarkalamaTanimi>('yonetici', 'POST', `/markalama/tanimlar/${t.id}/kaydet`, {
      seriSablonu: t.seriSablonu, sayacKapsami: t.sayacKapsami, baslangicSirasi: t.baslangicSirasi, dogrulama: t.dogrulama, model: null, alanlar, surum,
    });
    const k1 = await kayit([{ ...seriAlani, yaziYuksekligiMm: 4 }], t.surum);
    assert.equal(k1.durum, 200, JSON.stringify(k1.govde));

    // Kapı: var olan tanımın sonraki sürümünü sorar; ilk değildir (sürüm kaydı var). Reddedince yazım olmaz, sürüm artmaz.
    const sorulan: BelgeKapisiGirdisi[] = [];
    const geriAl = markalamaEcoKapisiKaydet((_db, g) => { sorulan.push(g); return Promise.reject(cakisma('ORN durduran kapı')); });
    try {
      const red = await kayit([seriAlani], k1.govde.surum);
      assert.equal(red.durum, 409, JSON.stringify(red.govde));
      const pasif = await istek('yonetici', 'POST', `/markalama/tanimlar/${t.id}/aktiflik`, { aktif: false, surum: k1.govde.surum });
      assert.equal(pasif.durum, 409);
      // Eski sürümle gelen yazım kapıya sorulmaz (409 sürüm çakışması kalır).
      assert.equal((await kayit([seriAlani], t.surum)).durum, 409);
      // Yeni tanım kapıya sorulmaz: konfigürasyona sonra ECO ile girer.
      await tanimAc(await malzemeAc());
    } finally { geriAl(); }
    assert.deepEqual(sorulan.map((g) => [g.tur, g.malzemeId, g.revizyonId, g.surum, g.inenIdler, g.eskiEtiket, g.etiket]), Array.from({ length: 2 }, () =>
      ['markalama-tanimi', m, t.id, k1.govde.surum + 1, [t.id], `OP 40 sürüm ${String(k1.govde.surum)}`, `OP 40 sürüm ${String(k1.govde.surum + 1)}`]));
    const geriAl2 = markalamaEcoKapisiKaydet(() => Promise.resolve());
    let son: MarkalamaTanimi;
    try {
      const pasif = await istek<MarkalamaTanimi>('yonetici', 'POST', `/markalama/tanimlar/${t.id}/aktiflik`, { aktif: false, surum: k1.govde.surum });
      assert.equal(pasif.durum, 200, JSON.stringify(pasif.govde));
      son = pasif.govde;
    } finally { geriAl2(); }

    const surumler = await o().vt.tx((db) => parcaninMarkalamaTanimlari(db, m));
    assert.deepEqual(surumler.map((x) => [x.tanimId, x.surum, x.aktif, x.guncel, x.opNo, x.alanSayisi]), [
      [t.id, son.surum, false, true, 40, 1], [t.id, k1.govde.surum, true, false, 40, 1], [t.id, t.surum, true, false, 40, 1],
    ]);
    assert.equal(surumler[0]?.yazanKisiId, yoneticiId);
    // Donan içerik: ilk sürümün yazı yüksekliği ve 3B yeri sonraki yazımla değişmez; ölçüler metin olarak saklanır.
    const ilk = await o().sahip.tek<{ icerik: { tanim: { seriSablonu: string }; alanlar: { yaziYuksekligiMm: string; yer: { merkez: string[] } | null }[] } }>(
      'SELECT icerik FROM markalama_tanimi_surumu WHERE tanim_id = $1 AND surum = $2', [t.id, t.surum]);
    assert.equal(ilk?.icerik.tanim.seriSablonu, '{PARCA}-{SEQ:5}');
    assert.equal(ilk?.icerik.alanlar[0]?.yaziYuksekligiMm, '3.00');
    assert.deepEqual(ilk?.icerik.alanlar[0]?.yer?.merkez, ['1.500', '2.000', '3.000']);
    const ikinci = await o().sahip.tek<{ icerik: { alanlar: { yaziYuksekligiMm: string; yer: unknown }[] } }>(
      'SELECT icerik FROM markalama_tanimi_surumu WHERE tanim_id = $1 AND surum = $2', [t.id, k1.govde.surum]);
    assert.equal(ikinci?.icerik.alanlar[0]?.yaziYuksekligiMm, '4.00');
    assert.equal(ikinci?.icerik.alanlar[0]?.yer, null);
    // Defter yalnız eklenir.
    await assert.rejects(o().vt.sorgu('UPDATE markalama_tanimi_surumu SET surum = surum + 100'));
    await assert.rejects(o().vt.sorgu('DELETE FROM markalama_tanimi_surumu'));
    const bos = await malzemeAc();
    assert.deepEqual(await o().vt.tx((db) => parcaninMarkalamaTanimlari(db, bos)), []);
  });

  // 5316: görevli yerleri işaretlediği modeli görür; çizim uçları ona kapalı kalır.
  describe('MRK-24 markalama ekranının 3B modeli', () => {
    const adim = (ek = ''): Buffer => Buffer.from(`ISO-10303-21;\nHEADER;\n${randomUUID()}${ek}\nENDSEC;\nEND-ISO-10303-21;\n`);
    const pdf = (): Buffer => Buffer.from(`%PDF-1.4\n${randomUUID()}\n`);
    async function yukle(icerik: Buffer): Promise<string> {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      const c = await istek('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return ozet;
    }
    const tamam = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde; };
    const belgeAc = async (malzemeNo: number, tur: string, icerik: Buffer, ad: string, yayinda = true): Promise<BelgeAyrintisi> => {
      const b = await tamam(istek<BelgeAyrintisi>('yonetici', 'POST', '/cizimler', { ad, tur, ozet: await yukle(icerik), dosyaAdi: 'orn.dosya', malzemeNo }));
      return yayinda ? tamam(istek<BelgeAyrintisi>('yonetici', 'POST', `/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]!.id}/yayinla`, { surum: b.surum })) : b;
    };
    const dosya = (kim: string, malzemeNo: number, belgeId: number, revizyonId: number) =>
      app.inject({ method: 'GET', url: `/api/markalama/malzemeler/${malzemeNo}/modeller/${belgeId}/revizyonlar/${revizyonId}/dosya`, headers: { cookie: cerezler.get(kim) ?? '' } });
    const modeller = (kim: string, malzemeNo: number) => istek<MarkalamaModelleriCevabi>(kim, 'GET', `/markalama/malzemeler/${malzemeNo}/modeller`);

    before(async () => {
      await yerlesikRolluKisi('model-gorevli', 'markalama_gorevlisi');
      await yerlesikRolluKisi('model-kalite', 'kalite');
    });

    test('görevli bağlı modeli listede ve dosyada görür; resim, başka malzemenin modeli ve çizim uçları kapalı kalır', async () => {
      const [m, baska] = [await malzemeAc(), await malzemeAc()];
      const icerik = adim();
      const model = await belgeAc(m, '3b-model', icerik, 'ORN model');
      const resim = await belgeAc(m, 'teknik-resim', pdf(), 'ORN resim');
      const oteki = await belgeAc(baska, '3b-model', adim(), 'ORN öteki');
      const [r, rr, or] = [model, resim, oteki].map((b) => b.revizyonlar[0]!.id) as [number, number, number];

      const l = markalamaModelleriCevabi.parse(await tamam(modeller('model-gorevli', m)));
      assert.deepEqual([l.taslakGorur, l.modeller.map((x) => [x.belgeId, x.revizyonId, x.harf, x.durum, x.bicim])], [false, [[model.id, r, 'A', 'yayinda', 'step']]]);
      await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET antet_rev = '03' WHERE id = $1", [r]);
      assert.equal((await tamam(modeller('model-gorevli', m))).modeller[0]!.revKodu, '03');
      const d = await dosya('model-gorevli', m, model.id, r);
      assert.equal(d.statusCode, 200, d.body);
      assert.deepEqual(d.rawPayload, icerik);

      assert.equal((await dosya('model-gorevli', m, resim.id, rr)).statusCode, 404, 'teknik resim');
      assert.equal((await dosya('model-gorevli', m, oteki.id, or)).statusCode, 404, 'başka malzemenin modeli');
      assert.equal((await dosya('model-gorevli', m, model.id, or)).statusCode, 404, 'belge ile revizyon uyuşmuyor');
      for (const yol of ['/cizimler', `/cizimler/${model.id}`, `/cizimler/malzemeler/${m}/belgeler`, `/cizimler/${model.id}/revizyonlar/${r}/dosya`]) {
        assert.equal((await istek('model-gorevli', 'GET', yol)).durum, 403, yol);
      }
      // Yeni tanım yazan, modeli seçmek için tanımı olmayan malzemede de görür.
      assert.deepEqual((await tamam(modeller('model-gorevli', baska))).modeller.map((x) => x.belgeId), [oteki.id]);
      assert.deepEqual((await tamam(modeller('model-gorevli', await malzemeAc()))).modeller, [], 'modeli olmayan malzeme');
      assert.equal((await modeller('model-gorevli', 2147483000)).durum, 404);
    });

    test('taslak model görevliye listede de dosyada da kapalı, yayınlayan kaliteye açık; eskiyen revizyon kimsede çıkmaz', async () => {
      const m = await malzemeAc();
      const ilk = await belgeAc(m, '3b-model', adim(), 'ORN model');
      const eski = ilk.revizyonlar[0]!.id;
      const iki = await tamam(istek<BelgeAyrintisi>('yonetici', 'POST', `/cizimler/${ilk.id}/revizyon-ekle`, { ozet: await yukle(adim()), dosyaAdi: 'orn-b.step', surum: ilk.surum }));
      const taslak = iki.revizyonlar.find((x) => x.durum === 'taslak')!.id;
      const goren = async (kim: string) => (await tamam(modeller(kim, m))).modeller.map((x) => [x.revizyonId, x.durum]);
      assert.deepEqual(await goren('model-gorevli'), [[eski, 'yayinda']]);
      assert.equal((await dosya('model-gorevli', m, ilk.id, taslak)).statusCode, 404);
      await tanimAc(m);
      assert.deepEqual(await goren('model-kalite'), [[taslak, 'taslak'], [eski, 'yayinda']]);
      assert.equal((await tamam(modeller('model-kalite', m))).taslakGorur, true);
      assert.equal((await dosya('model-kalite', m, ilk.id, taslak)).statusCode, 200);

      await tamam(istek('yonetici', 'POST', `/cizimler/${ilk.id}/revizyonlar/${taslak}/yayinla`, { surum: iki.surum }));
      for (const kim of ['model-gorevli', 'model-kalite', 'yonetici']) {
        assert.deepEqual(await goren(kim), [[taslak, 'yayinda']], kim);
        assert.equal((await dosya(kim, m, ilk.id, eski)).statusCode, 404, `${kim}: listede dururken eskiyen`);
      }
    });

    test('arşivlenen ya da bağı kaldırılan modelin dosyası görevliye 404 verir', async () => {
      const m = await malzemeAc();
      for (const kapat of ['arsiv', 'bag'] as const) {
        const b = await belgeAc(m, '3b-model', adim(), 'ORN ' + kapat);
        const r = b.revizyonlar[0]!.id;
        assert.equal((await dosya('model-gorevli', m, b.id, r)).statusCode, 200);
        if (kapat === 'arsiv') await tamam(istek('yonetici', 'POST', `/cizimler/${b.id}/arsivle`, { surum: b.surum }));
        else await o().sahip.sorgu("DELETE FROM belge_merkezi_bag WHERE hedef_modul = 'malzemeler' AND hedef_id = $1 AND belge_id = $2", [m, b.id]);
        assert.equal((await dosya('model-gorevli', m, b.id, r)).statusCode, 404, kapat);
        assert.deepEqual((await tamam(modeller('model-gorevli', m))).modeller, []);
      }
    });

    test('model "3B model" dışındaki belgede de olsa çıkar, kapak belgesi öndedir', async () => {
      const m = await malzemeAc();
      await belgeAc(m, '3b-model', adim(), 'ORN a model');
      const diger = await belgeAc(m, 'diger', adim(), 'ORN z diğer');
      await o().sahip.sorgu("UPDATE belge_merkezi_bag SET kapak = (belge_id = $1) WHERE hedef_modul = 'malzemeler' AND hedef_id = $2", [diger.id, m]);
      assert.deepEqual((await tamam(modeller('model-gorevli', m))).modeller.map((x) => x.belgeAdi), ['ORN z diğer', 'ORN a model']);
    });

    test('tanım yazamayan yalnız tanımı olan malzemenin modelini açar; sayfası olmayan hiçbirini', async () => {
      const m = await malzemeAc();
      const b = await belgeAc(m, '3b-model', adim(), 'ORN model');
      const r = b.revizyonlar[0]!.id;
      assert.deepEqual([(await modeller('operator', m)).durum, (await dosya('operator', m, b.id, r)).statusCode], [403, 403]);
      await tanimAc(m);
      assert.deepEqual([(await modeller('operator', m)).durum, (await dosya('operator', m, b.id, r)).statusCode], [200, 200]);
      assert.deepEqual([(await modeller('yetkisiz', m)).durum, (await dosya('yetkisiz', m, b.id, r)).statusCode], [403, 403]);
    });
  });
});
