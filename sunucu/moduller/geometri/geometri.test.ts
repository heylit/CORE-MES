import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir } from '#cekirdek/zamanlayici.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { geometriAnalizCevabi, geometriHamCevabi, geometriModelListeCevabi, geometriOzellikCevabi } from '#paylasilan/sozlesme/geometri.ts';
import type { GeometriAnalizCevabi, GeometriModelSatiri } from '#paylasilan/sozlesme/geometri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { isler } from './isler.ts';
import { EN_COK_DENEME, ILETILER, YUZ_MOTORU } from './kurallar.ts';
import { geometriTuru } from './servis.ts';
import { geometriSureci, geometriSureciKur } from './surec.ts';
import { delikliKutuStep, kutuStep, ozellikliParcaStep } from './test-ortak.ts';
import type { GeometriSureci } from './surec.ts';

const PAROLA = 'dogru-parola-1';
const KUTU = Buffer.from(kutuStep(40, 20, 10));
const BOZUK = Buffer.from('ISO-10303-21;\nHEADER;\nbozuk icerik\n');
const sessiz = { uyar: () => undefined, hata: () => undefined };

describe('geometri: model listesi, analiz kuyruğu ve ayrı hesap süreci (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let surec: GeometriSureci;
  const cerez = new Map<string, string>();
  let mil = 0;
  let flans = 0;
  let burc = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  const istek = (ad: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<LightMyRequestResponse> => {
    const basliklar: Record<string, string> = ad === null ? {} : { cookie: cerez.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    return app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
  };
  const tamam = (r: LightMyRequestResponse): unknown => { assert.equal(r.statusCode, 200, r.body); return r.json(); };

  async function giris(kullaniciAdi: string): Promise<void> {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez.set(kullaniciAdi, String(r.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function islemliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = (await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!.id;
    for (const islem of islemler) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
    const yonRolu = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, rol);
      await rolAl(db, yonId, yeni, yonRolu);
    });
    await giris(kullaniciAdi);
  }

  // Model, malzeme kartından Çizim Merkezi'nin kendi ucuyla eklenir (bu test merkezin tablolarına yazmaz).
  async function modelEkle(malzemeNo: number, icerik: Buffer, dosyaAdi: string): Promise<void> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    tamam(await istek('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    const ad = `Model ${dosyaAdi}`;
    const c = tamam(await istek('yonetici', 'POST', `/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi })) as
      { belgeler: { id: number; ad: string; surum: number; revizyonlar: { id: number }[] }[] };
    // Karttan eklenen model taslaktır; yayına merkez alır.
    const b = c.belgeler.find((x) => x.ad === ad);
    assert.ok(b);
    tamam(await istek('yonetici', 'POST', `/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]?.id)}/yayinla`, { surum: b.surum }));
  }

  const liste = async (ad = 'yonetici'): Promise<GeometriModelSatiri[]> =>
    geometriModelListeCevabi.parse(tamam(await istek(ad, 'GET', '/geometri/modeller'))).satirlar;
  const satir = async (malzemeNo: number): Promise<GeometriModelSatiri> => {
    const s = (await liste()).find((x) => x.malzemeNo === malzemeNo);
    assert.ok(s, `listede yok: ${String(malzemeNo)}`);
    return s;
  };
  const analiz = async (revizyonId: number, ad = 'yonetici'): Promise<GeometriAnalizCevabi> =>
    geometriAnalizCevabi.parse(tamam(await istek(ad, 'GET', `/geometri/analizler/${String(revizyonId)}`)));
  const tur = (s: GeometriSureci = surec): Promise<number> => geometriTuru(o().vt, s, sessiz);

  before(async () => {
    ortam = await testVeritabaniKur('geometri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const hepsi = await modulOrnekVerileriniKesfet();
    const secilen = hepsi.filter((t) => t.modul === 'malzemeler' || t.modul === 'kisiler');
    assert.equal((await ornekVeriYukle(ortam.vt, secilen, { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    await giris('yonetici');
    await islemliKisi('okur', ['sayfa.geometri', 'geometri.oku']);
    await islemliKisi('hesaplar', ['geometri.oku', 'geometri.hesapla']);
    await islemliKisi('yetkisiz', ['sayfa.geometri']);
    await o().vt.tx(async (db) => {
      mil = (await ornekMalzemeNo(db, 'mil'))!;
      flans = (await ornekMalzemeNo(db, 'flans'))!;
      burc = (await ornekMalzemeNo(db, 'burc'))!;
    });
    surec = geometriSureciKur();
  });

  after(async () => {
    surec?.kapat();
    geometriSureci().kapat();
    await ortam?.kaldir();
  });

  test('G-A1 yayına giren STEP önce "yok", tur kuyruğa alır ve ayrı süreçte hesaplar: 40x20x10 mm kutu, hacim 8000 mm3; ham önerisi pay ekler', async () => {
    assert.deepEqual(await liste(), []);
    await modelEkle(mil, KUTU, 'kup.step');
    const once = await satir(mil);
    assert.equal(once.durum, 'yok');
    assert.equal(once.dosyaTuru, 'step');
    assert.equal((await analiz(once.revizyonId)).analiz, null, 'veri yoksa analiz null');
    assert.equal(await tur(), 1);
    const a = await analiz(once.revizyonId);
    assert.equal(a.durum, 'bitti');
    assert.ok(a.analiz);
    assert.deepEqual(a.analiz.kutu, { x: 40, y: 20, z: 10 });
    assert.deepEqual([a.analiz.obb.a, a.analiz.obb.b, a.analiz.obb.c], [40, 20, 10]);
    assert.equal(a.analiz.hacimMm3, 8000);
    assert.ok(Math.abs(a.analiz.obb.cap - 22.3607) < 1e-3, 'uzun eksen çevresinde kesit köşegeni');
    assert.equal(a.analiz.alanMm2, 2800);
    assert.equal(a.analiz.kapali, true);
    assert.deepEqual(a.analiz.yuzler, { motor: YUZ_MOTORU, toplam: 6, sayilar: { duzlem: 6 } }, 'kesin yüz türü B-rep\'ten (1984)');
    assert.equal(a.is?.denemeSayisi, 1);
    const ham = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=2`)));
    assert.equal(ham.payKaynagi, 'istek');
    assert.deepEqual(ham.enAz, { a: 44, b: 24, c: 14 });
    assert.equal(ham.neden, null);
    // Örnek veride hammadde kartları çubuk ve levha; 10 mm levha 14 mm kalınlığa sığmaz, çubuk çapı kesit köşegeni + 2 pay'ı kapsar.
    assert.ok(ham.oneriler.length > 0 && ham.oneriler.every((x) => x.form === 'cubuk'), JSON.stringify(ham.oneriler));
    assert.ok(ham.oneriler[0]!.olcu['d']! >= Math.hypot(20, 10) + 4 - 1e-6);
    // 3321-1: kesim boyu = boy + iki pay + kesme payı (varsayılan 3 mm); kesmeMm istekle değişir.
    assert.equal(ham.oneriler[0]!.kesimBoyuMm, 47);
    assert.equal(ham.kesmeMm, 3);
    assert.deepEqual(ham.donel, null, 'kutu dönel değil');
    assert.deepEqual(ham.formlar.filter((f) => f.neden !== null).map((f) => [f.form, f.neden]), [['levha', 'plaka-degil'], ['boru', 'donel-degil'], ['disk', 'donel-degil']]);
    const kesmesiz = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=2&kesmeMm=0`)));
    assert.equal(kesmesiz.oneriler[0]!.kesimBoyuMm, 44);
    assert.ok(ham.kaliteler.includes('C45') && ham.kaliteler.includes('S235'));
    const c45 = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=2&kalite=C45`)));
    assert.deepEqual(c45.oneriler.map((x) => [x.kalite, x.form, x.olcu]), [['C45', 'cubuk', { d: 50, l: 3000 }]]);
    // 1480: yerleşik kalitenin yoğunluğu sunucuda yok (ekran Malzemeler tablosundan bulur); özel kalitede kartta yazılı olan döner.
    assert.deepEqual([c45.oneriler[0]!.aile, c45.oneriler[0]!.kaliteKodu, c45.oneriler[0]!.yogunluk], ['metal', 'C45', null]);
    await o().vt.sorgu(`UPDATE malzeme_katalog_karti SET kayit = kayit || '{"grade":"__ozel","custom":{"ad":"Ozel","kod":"OZ1","p":{"ro":2.7}}}'::jsonb
                         WHERE no = $1`, [c45.oneriler[0]!.malzemeNo]);
    const ozel = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=2&kalite=OZ1`)));
    assert.deepEqual(ozel.oneriler.map((x) => [x.kalite, x.kaliteKodu, x.yogunluk]), [['OZ1', '__ozel', 2.7]]);
    const yok = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=2&kalite=YOK`)));
    assert.deepEqual([yok.oneriler, yok.neden], [[], 'stok-listesi-yok']);
    const genis = geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}?payMm=100&kalite=OZ1`)));
    assert.deepEqual([genis.oneriler, genis.neden], [[], 'sigan-yok']);
    // Pay verilmezse ayar; ayar boşsa 0 ve kaynak 'yok'.
    const paysiz = async () => geometriHamCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ham-onerisi/${String(once.revizyonId)}`)));
    assert.deepEqual([(await paysiz()).payMm, (await paysiz()).payKaynagi, (await paysiz()).enAz], [0, 'yok', { a: 40, b: 20, c: 10 }]);
    tamam(await istek('yonetici', 'POST', '/ayarlar/geometri.ham-payi-mm/degistir', { deger: 3 }));
    const ayarli = await paysiz();
    assert.deepEqual([ayarli.payMm, ayarli.payKaynagi, ayarli.enAz], [3, 'ayar', { a: 46, b: 26, c: 16 }]);
    assert.equal(await tur(), 0, 'bitmiş iş yeniden hesaplanmaz');
  });

  test('G-A2 bozuk STEP kalıcı hatadır: bir denemede "hata" olur, metniyle listede görünür; biçimi tutmayan dosya sürece gitmez', async () => {
    await modelEkle(flans, BOZUK, 'bozuk.step');
    await tur();
    const s = await satir(flans);
    assert.equal(s.durum, 'hata');
    assert.equal(s.hataMetni, ILETILER.okunamadi);
    assert.equal((await analiz(s.revizyonId)).is?.denemeSayisi, 1);
    assert.deepEqual((await liste()).filter((x) => x.durum === 'hata').map((x) => x.malzemeNo), [flans]);
    assert.deepEqual(geometriModelListeCevabi.parse(tamam(await istek('yonetici', 'GET', '/geometri/modeller?durum=hata'))).satirlar.map((x) => x.malzemeNo), [flans]);
    assert.equal(geometriHamCevabi.parse(tamam(await istek('yonetici', 'GET', `/geometri/ham-onerisi/${String(s.revizyonId)}?payMm=2`))).neden, 'analiz-yok');
  });

  test('G-A3 yetki: okur görür ama hesaplatamaz; hesaplar hesaplatır; işlemsiz 403, oturumsuz 401', async () => {
    const s = await satir(mil);
    assert.equal((await analiz(s.revizyonId, 'okur')).durum, 'bitti');
    const d = await istek('okur', 'GET', `/geometri/modeller/${String(s.revizyonId)}/dosya`);
    assert.equal(d.statusCode, 200);
    assert.deepEqual(d.rawPayload, KUTU, 'görüntüleyici yayındaki dosyayı alır');
    assert.equal((await istek('yetkisiz', 'GET', `/geometri/modeller/${String(s.revizyonId)}/dosya`)).statusCode, 403);
    assert.equal((await istek('yetkisiz', 'GET', '/geometri/modeller')).statusCode, 403);
    assert.equal((await istek('yetkisiz', 'GET', `/geometri/analizler/${String(s.revizyonId)}`)).statusCode, 403);
    assert.equal((await istek(null, 'GET', '/geometri/modeller')).statusCode, 401);
    const a = await analiz(s.revizyonId);
    const govde = { surum: a.is!.surum };
    assert.equal((await istek('okur', 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, govde)).statusCode, 403);
    assert.equal((await istek(null, 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, govde)).statusCode, 401);
    const r = geometriAnalizCevabi.parse(tamam(await istek('hesaplar', 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, govde)));
    assert.equal(r.durum, 'bekliyor');
    assert.equal(r.is?.denemeSayisi, 0);
    assert.ok(r.analiz, 'eski analiz yeni hesap gelene kadar görünür');
    await tur();
    assert.equal((await analiz(s.revizyonId)).durum, 'bitti');
  });

  test('G-A4 yeniden hesaplatma sürümlüdür: eski sürüm 409, iş yokken null ile açılır, bağsız revizyon 404', async () => {
    const s = await satir(mil);
    const a = await analiz(s.revizyonId);
    const yol = `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`;
    assert.equal((await istek('yonetici', 'POST', yol, { surum: a.is!.surum + 5 })).statusCode, 409);
    assert.equal((await istek('yonetici', 'POST', yol, { surum: null })).statusCode, 409, 'iş varken null eski bilgidir');
    assert.equal((await istek('yonetici', 'POST', '/geometri/analizler/999999/yeniden-hesapla', { surum: null })).statusCode, 404);
    assert.equal((await istek('yonetici', 'GET', '/geometri/analizler/999999')).statusCode, 404);
    assert.equal((await istek('yonetici', 'GET', `/geometri/ham-onerisi/${String(s.revizyonId)}?payMm=-1`)).statusCode, 400);

    await modelEkle(burc, KUTU, 'kup-burc.step');
    const b = await satir(burc);
    assert.equal(b.durum, 'yok');
    const r = geometriAnalizCevabi.parse(tamam(await istek('yonetici', 'POST', `/geometri/analizler/${String(b.revizyonId)}/yeniden-hesapla`, { surum: null })));
    assert.equal(r.durum, 'bekliyor');
    assert.equal((await istek('yonetici', 'POST', `/geometri/analizler/${String(b.revizyonId)}/yeniden-hesapla`, { surum: null })).statusCode, 409);
    await tur();
    assert.equal((await analiz(b.revizyonId)).analiz?.hacimMm3, 8000);
  });

  test('G-A5 süre aşımında süreç öldürülür, iş geçici hatayla yinelenir ve sınırda "hata" kalır; yeni süreç açılır', async () => {
    const s = await satir(burc);
    const yavas = geometriSureciKur({ sureMs: 1 });
    try {
      let a = await analiz(s.revizyonId);
      for (let i = 1; i <= EN_COK_DENEME; i++) {
        if (i === 1) tamam(await istek('yonetici', 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, { surum: a.is!.surum }));
        await tur(yavas);
        a = await analiz(s.revizyonId);
        assert.equal(a.is?.denemeSayisi, i);
        assert.equal(a.durum, i < EN_COK_DENEME ? 'bekliyor' : 'hata');
        assert.equal(a.is?.hataMetni, ILETILER.sureAsimi);
      }
      assert.equal(yavas.durum().acilis, EN_COK_DENEME, 'her öldürmeden sonra yeniden açılır');
    } finally {
      yavas.kapat();
    }
  });

  test('G-A6 iş ortasında kapanan sunucunun öksüz işi sonraki turda geçici hata sayılır; zamanlayıcı işi tanımlıdır', async () => {
    const s = await satir(mil);
    await o().sahip.sorgu("UPDATE geometri_is SET durum = 'calisiyor', deneme_sayisi = 1 WHERE revizyon_id = $1", [s.revizyonId]);
    await tur();
    const a = await analiz(s.revizyonId);
    assert.equal(a.durum, 'bitti', 'öksüz iş kuyruğa döner ve aynı turda yeniden hesaplanır');
    assert.equal(a.is?.denemeSayisi, 2);
    assert.deepEqual(isler.map((i) => i.ad), ['geometri-hesap', 'geometri-imza']);
    assert.equal(await isiBirKezCalistir(o().vt, isler[0]!), 'tamam');
    assert.equal(await isiBirKezCalistir(o().vt, isler[1]!), 'tamam');
  });

  test('G-A7 eski bağlantı: yeni revizyon yayınlanınca eski revizyon aynı belgenin yayındaki revizyonunu verir; arşivde null; işlemsiz 403', async () => {
    const eski = await satir(mil);
    await tur();
    const guncel = async (rev: number, ad: string | null = 'yonetici'): Promise<LightMyRequestResponse> => istek(ad, 'GET', `/geometri/modeller/${String(rev)}/guncel`);
    assert.deepEqual(tamam(await guncel(eski.revizyonId)), { revizyonId: eski.revizyonId });
    const yeniIcerik = Buffer.from(kutuStep(45, 20, 10));
    const ozet = createHash('sha256').update(yeniIcerik).digest('hex');
    tamam(await istek('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: yeniIcerik.toString('base64') }));
    const belge = tamam(await istek('yonetici', 'GET', `/cizimler/${String(eski.belgeId)}`)) as { surum: number };
    const eklendi = tamam(await istek('yonetici', 'POST', `/cizimler/${String(eski.belgeId)}/revizyon-ekle`, { ozet, dosyaAdi: 'kup-b.step', surum: belge.surum })) as
      { surum: number; revizyonlar: { id: number; durum: string }[] };
    const taslak = eklendi.revizyonlar.find((r) => r.durum === 'taslak');
    assert.ok(taslak);
    tamam(await istek('yonetici', 'POST', `/cizimler/${String(eski.belgeId)}/revizyonlar/${String(taslak.id)}/yayinla`, { surum: eklendi.surum }));
    assert.equal((await istek('yonetici', 'GET', `/geometri/analizler/${String(eski.revizyonId)}`)).statusCode, 404);
    assert.deepEqual(tamam(await guncel(eski.revizyonId)), { revizyonId: taslak.id });
    assert.deepEqual(tamam(await guncel(eski.revizyonId, 'okur')), { revizyonId: taslak.id });
    assert.equal((await guncel(eski.revizyonId, 'yetkisiz')).statusCode, 403);
    assert.equal((await guncel(eski.revizyonId, null)).statusCode, 401);
    assert.deepEqual(tamam(await guncel(999999)), { revizyonId: null }, 'kuyrukta kaydı olmayan revizyon');
    const son = tamam(await istek('yonetici', 'GET', `/cizimler/${String(eski.belgeId)}`)) as { surum: number };
    tamam(await istek('yonetici', 'POST', `/cizimler/${String(eski.belgeId)}/arsivle`, { surum: son.surum }));
    assert.deepEqual(tamam(await guncel(eski.revizyonId)), { revizyonId: null }, 'belge arşivde');
  });

  test('G-A8 kesin yüz türü (1984): delikli kutuda 6 düzlem ve 1 silindir; silindir yarıçapı 5, ekseni z, yüz ters; yeniden hesapta satırlar yinelenmez', async () => {
    const delikli = Buffer.from(await delikliKutuStep());
    await modelEkle(flans, delikli, 'delikli.step');
    await tur();
    const s = (await liste()).find((x) => x.malzemeNo === flans && x.belgeAdi === 'Model delikli.step');
    assert.ok(s);
    const a = await analiz(s.revizyonId);
    assert.equal(a.durum, 'bitti');
    assert.deepEqual(a.analiz?.yuzler, { motor: YUZ_MOTORU, toplam: 7, sayilar: { duzlem: 6, silindir: 1 } });
    const satirlar = await o().vt.sorgu<{ tur: string; ters: boolean; yaricap: number | null; eksen: number[] | null; konum: number[] | null; alan: number }>(
      `SELECT tur, ters, yaricap_mm::float8 AS yaricap, eksen::float8[] AS eksen, konum::float8[] AS konum, alan_mm2::float8 AS alan
         FROM geometri_yuz WHERE revizyon_id = $1 ORDER BY sira`, [s.revizyonId]);
    const sil = satirlar.filter((x) => x.tur === 'silindir');
    assert.equal(sil.length, 1);
    assert.equal(sil[0]!.yaricap, 5);
    assert.equal(sil[0]!.ters, true, 'delik: yüz yönü yüzey normalinin tersi');
    assert.deepEqual(sil[0]!.eksen?.map(Math.abs), [0, 0, 1]);
    assert.deepEqual(sil[0]!.konum?.slice(0, 2), [20, 10]);
    assert.ok(Math.abs(sil[0]!.alan - 2 * Math.PI * 5 * 10) < 1e-3, 'delik cidarı alanı');
    assert.ok(satirlar.filter((x) => x.tur === 'duzlem').every((x) => x.yaricap === null && x.eksen?.length === 3), 'düzlemde yarıçap yok');
    const yeniden = tamam(await istek('hesaplar', 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, { surum: a.is?.surum ?? null }));
    assert.ok(yeniden);
    await tur();
    const say = await o().vt.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM geometri_yuz WHERE revizyon_id = $1', [s.revizyonId]);
    assert.equal(say[0]!.n, 7);
  });
  test('G-A9 özellik tanıma (2044): sentetik parçada delik, kademe, havşa, matkap ucu, düz dip, pah ve radyüs; okur görür, işlemsiz 403, oturumsuz 401', async () => {
    await modelEkle(burc, Buffer.from(await ozellikliParcaStep()), 'ozellikli.step');
    const s = (await liste()).find((x) => x.malzemeNo === burc && x.belgeAdi === 'Model ozellikli.step');
    assert.ok(s);
    const yol = `/geometri/ozellikler/${String(s.revizyonId)}`;
    assert.deepEqual(geometriOzellikCevabi.parse(tamam(await istek('okur', 'GET', yol))), { revizyonId: s.revizyonId, motor: null, tanima: null, ozellikler: null, gruplar: null }, 'analiz yoksa null');
    await tur();
    const c = geometriOzellikCevabi.parse(tamam(await istek('okur', 'GET', yol)));
    assert.equal(c.motor, YUZ_MOTORU);
    const oz = c.ozellikler ?? [];
    const delik = (x: number, y: number) => oz.find((o) => o.tur === 'delik' && o.konum?.[0] === x && o.konum[1] === y);
    const a = delik(15, 15), b = delik(40, 24), k = delik(52, 8), e = delik(25, 24), d = delik(0, 15);
    assert.ok(a && b && k && e && d, JSON.stringify(oz));
    assert.deepEqual([a.capMm, a.derinlikMm, a.gecis, a.dip, a.konum?.[2], a.eksen], [10, 20, true, null, 20, [0, 0, -1]], 'havşalı geçiş: giriş üstte');
    assert.deepEqual([b.capMm, b.derinlikMm, b.gecis, b.dip, b.aciDerece], [6, 8, false, 'matkap', 118], 'kör delik, matkap ucu derinliğe girmez');
    assert.deepEqual([e.capMm, e.derinlikMm, e.gecis, e.dip], [5, 6, false, 'duz']);
    assert.deepEqual([d.capMm, d.derinlikMm, d.gecis], [8, 60, true], 'çapraz delikle kesilen delik tek deliktir');
    const bagli = (u: typeof a) => oz.filter((o) => o.ust === u.sira);
    assert.deepEqual(bagli(a).map((o) => [o.tur, o.capMm, o.aciDerece, o.derinlikMm]), [['havsa', 16, 90, 3]]);
    assert.deepEqual(bagli(k).map((o) => [o.tur, o.capMm, o.derinlikMm]), [['kademe', 11, 4]]);
    assert.deepEqual(bagli(b), [], 'matkap ucu havşa sayılmaz');
    const pah = oz.filter((o) => o.tur === 'pah');
    assert.equal(pah.length, 1);
    assert.ok(Math.abs(pah[0]!.genislikMm! - 1.5 * Math.SQRT2) < 1e-3 && pah[0]!.aciDerece === 45 && pah[0]!.boyMm === 20);
    assert.deepEqual(oz.filter((o) => o.tur === 'radyus').map((o) => [o.yaricapMm, o.ic, o.boyMm]), [[2, false, 20]]);
    assert.equal(oz.filter((o) => o.tur === 'delik').length, 5);
    // 3281-1: beş delik farklı ölçüde, beş tek delikli grup; pah ve radyüs birer grup. Ø5 M6 adayı, Ø8 x 60 L/D 7,5.
    const gr = c.gruplar ?? [];
    assert.deepEqual(gr.map((g) => g.tur).sort(), ['delik', 'delik', 'delik', 'delik', 'delik', 'pah', 'radyus']);
    const grubu = (u: typeof a) => gr.find((g) => g.siralar.includes(u.sira));
    assert.deepEqual([grubu(e)?.adet, grubu(e)?.disAdayi, grubu(e)?.desen?.tur], [1, 'M6', 'daginik']);
    assert.deepEqual([grubu(d)?.ldOrani, grubu(d)?.disAdayi], [7.5, null]);
    tamam(await istek('yonetici', 'POST', '/ayarlar/geometri.dis-matkap-tablosu/degistir', { deger: 'ORN-8=8' }));
    const ayarli = geometriOzellikCevabi.parse(tamam(await istek('okur', 'GET', yol))).gruplar ?? [];
    assert.deepEqual([ayarli.find((g) => g.siralar.includes(d.sira))?.disAdayi, ayarli.find((g) => g.siralar.includes(e.sira))?.disAdayi], ['ORN-8', null], 'ayardaki tablo yerleşiğin yerine geçer');
    tamam(await istek('yonetici', 'POST', '/ayarlar/geometri.dis-matkap-tablosu/degistir', { deger: '' }));
    assert.equal((await istek('yetkisiz', 'GET', yol)).statusCode, 403);
    assert.equal((await istek(null, 'GET', yol)).statusCode, 401);
    assert.equal((await istek('okur', 'GET', '/geometri/ozellikler/999999')).statusCode, 404, 'bağsız revizyon');
    const delikli = (await liste()).find((x) => x.malzemeNo === flans && x.belgeAdi === 'Model delikli.step');
    assert.ok(delikli);
    const dk = geometriOzellikCevabi.parse(tamam(await istek('okur', 'GET', `/geometri/ozellikler/${String(delikli.revizyonId)}`))).ozellikler;
    assert.deepEqual(dk?.map((o) => [o.tur, o.capMm, o.derinlikMm, o.gecis]), [['delik', 10, 10, true]], 'delikli kutuda yalnız geçiş deliği');
    const an = await analiz(s.revizyonId);
    assert.equal(an.analiz?.kapali, true, 'matkap uçlu kör delikli katı kapalıdır');
    assert.ok(an.analiz?.hacimMm3 !== null && an.analiz!.hacimMm3 > 0, 'hacim hesaplanır (ağırlık bundan çıkar)');
    tamam(await istek('hesaplar', 'POST', `/geometri/analizler/${String(s.revizyonId)}/yeniden-hesapla`, { surum: an.is?.surum ?? null }));
    await tur();
    const say = await o().vt.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM geometri_ozellik WHERE revizyon_id = $1', [s.revizyonId]);
    assert.equal(say[0]!.n, oz.length, 'yeniden hesapta satırlar yinelenmez');
  });
});
