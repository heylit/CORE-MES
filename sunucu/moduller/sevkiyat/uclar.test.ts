// Uç testi: gerçek giriş akışı (kişi, rol, rol_islemi, oturum çerezi) ve gerçek PostgreSQL; uydurma ızgara yol ağı.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { vtGeciciCakisma } from '#cekirdek/db.ts';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { rolluGiris, uclarinYetkisiniDene } from '#cekirdek/test-yetki.ts';
import type { BeklenenYetkiler } from '#cekirdek/test-yetki.ts';
import { uclariKaydet } from '#cekirdek/uc.ts';
import { hataYonetiminiKur, uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { SEVKIYAT_ISLEMLERI } from '#paylasilan/islemler/sevkiyat.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { dosyadanHaritaKaynagi } from './servis.ts';
import { DEPODAKI_PAKET } from './harita-kaynagi.ts';
import { sevkiyatUclari } from './uclar.ts';

const PAROLA = 'dogru-parola-1';
const TARIH = '2026-10-08';

// Uç başına istenen işlem; ON-PAKET 3. bölümdeki tablo bununla aynıdır.
const BEKLENEN: BeklenenYetkiler = {
  'GET /sevkiyat/noktalar': 'sevkiyat.oku',
  // Noktayı tanımlayan ve yeni iş açan arar (5276); yalnız okuyan aramaz.
  'GET /sevkiyat/firmalar': { biri: ['sevkiyat.tanim-yaz', 'sevkiyat.is-yaz'] },
  'GET /sevkiyat/noktalar/konum-onerisi': 'sevkiyat.tanim-yaz',
  'GET /sevkiyat/ozet': 'sevkiyat.oku',
  'POST /sevkiyat/noktalar/ekle': 'sevkiyat.tanim-yaz',
  'POST /sevkiyat/noktalar/:id/guncelle': 'sevkiyat.tanim-yaz',
  'POST /sevkiyat/noktalar/:id/pasiflestir': 'sevkiyat.tanim-yaz',
  'GET /sevkiyat/araclar': 'sevkiyat.oku',
  'POST /sevkiyat/araclar/ekle': 'sevkiyat.tanim-yaz',
  'POST /sevkiyat/araclar/:id/guncelle': 'sevkiyat.tanim-yaz',
  'POST /sevkiyat/araclar/:id/pasiflestir': 'sevkiyat.tanim-yaz',
  'GET /sevkiyat/bekleyenler': 'sevkiyat.oku',
  'GET /sevkiyat/urun-sevkleri': 'sevkiyat.oku',
  'POST /sevkiyat/bekleyenler/:id/ise-cevir': 'sevkiyat.is-yaz',
  'POST /sevkiyat/bekleyenler/:id/kaldir': 'sevkiyat.is-yaz',
  'POST /sevkiyat/bekleyenler/:id/bol': 'sevkiyat.is-yaz',
  // Tüm işler (941 c): kalemin sahibi modülün yazma işlemi de bırakır; kalem başına denetim serviste.
  'GET /sevkiyat/kontrol-listesi': 'sevkiyat.oku',
  'GET /sevkiyat/kontrol-listesi/eksikler': 'sevkiyat.oku',
  'POST /sevkiyat/kontrol-listesi': { biri: ['sevkiyat.is-yaz', 'stok.cikis'] },
  'GET /sevkiyat/kontrol-maddeleri': { biri: ['sevkiyat.oku', 'stok.cikis'] },
  'POST /sevkiyat/kontrol-maddeleri': 'sevkiyat.tanim-yaz',
  'GET /sevkiyat/tum-isler': { biri: ['sevkiyat.oku', 'sevkiyat.is-yaz', 'uretim-emirleri.duzenle', 'uretim-emirleri.fason', 'satin-alma.yaz'] },
  'GET /sevkiyat/isler-tablosu': { biri: ['sevkiyat.oku', 'sevkiyat.is-yaz', 'uretim-emirleri.duzenle', 'uretim-emirleri.fason', 'satin-alma.yaz'] },
  'GET /sevkiyat/sevk-formu': { biri: ['sevkiyat.oku', 'sevkiyat.is-yaz', 'uretim-emirleri.duzenle', 'uretim-emirleri.fason', 'satin-alma.yaz'] },
  // 4655 D4: depo (stok.transfer) yalnız emre bağlı hazır ürün ve fason kalemini bırakır; kalem başına denetim serviste.
  'POST /sevkiyat/tum-isler/serbest-birak': { biri: ['sevkiyat.is-yaz', 'uretim-emirleri.duzenle', 'uretim-emirleri.fason', 'satin-alma.yaz', 'stok.transfer'] },
  'GET /sevkiyat/hafta': 'sevkiyat.oku',
  'POST /sevkiyat/tum-isler/plana-al': 'sevkiyat.is-yaz',
  'POST /sevkiyat/tum-isler/elle': 'sevkiyat.is-yaz',
  'POST /sevkiyat/kalemler/:id/yer': 'sevkiyat.tanim-yaz',
  'GET /sevkiyat/fazla': { biri: ['sevkiyat.oku', 'siparisler.oku'] },
  'POST /sevkiyat/fazla/dogru': 'sevkiyat.is-yaz',
  'POST /sevkiyat/kalemler/:id/tasima': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/tetikle': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/tetigi-geri-al': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/ekle': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/guncelle': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/belge-no': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/belge-no': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/durak-paleti': 'sevkiyat.is-yaz',
  'GET /sevkiyat/isler/:id/sofor-kimligi': 'sevkiyat.oku',
  'POST /sevkiyat/isler/:id/sofor-kimligi': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/sofor-kimligi/sil': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/sofor-kimligi/oku': 'sevkiyat.sofor-kimlik-oku',
  'POST /sevkiyat/isler/:id/iptal-et': 'sevkiyat.is-yaz',
  'POST /sevkiyat/isler/:id/durum': 'sevkiyat.is-yaz',
  'GET /sevkiyat/planlar/:tarih': 'sevkiyat.oku',
  'POST /sevkiyat/planlar/:tarih/dagit': 'sevkiyat.plan-yaz',
  'POST /sevkiyat/planlar/:tarih/yerlestir': 'sevkiyat.plan-yaz',
  'POST /sevkiyat/planlar/:tarih/araca-ver': 'sevkiyat.plan-yaz',
  'POST /sevkiyat/planlar/:tarih/kaydet': 'sevkiyat.plan-yaz',
  'POST /sevkiyat/planlar/:tarih/onayla': 'sevkiyat.onayla',
  'POST /sevkiyat/planlar/:tarih/onayi-kaldir': 'sevkiyat.onayla',
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/onayla': 'sevkiyat.onayla',
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/onayi-kaldir': 'sevkiyat.onayla',
  'GET /sevkiyat/soforler': { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] },
  'GET /sevkiyat/planlar/:tarih/arac-secimi': { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] },
  // Taslakta plan-yaz, onaylı araçta onayla; hangisinin arandığı serviste.
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/sofor': { biri: ['sevkiyat.plan-yaz', 'sevkiyat.onayla'] },
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/yola-cikti': 'sevkiyat.onayla',
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/yola-cikisi-geri-al': 'sevkiyat.onayla',
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/yeni-sefer': 'sevkiyat.plan-yaz',
  'POST /sevkiyat/planlar/:tarih/araclar/:aracId/yeni-seferi-kaldir': 'sevkiyat.plan-yaz',
  'GET /sevkiyat/tek-rota': 'sevkiyat.oku',
  'GET /sevkiyat/harita': 'sevkiyat.oku',
  'GET /sevkiyat/trafik': 'sevkiyat.oku',
  'GET /sevkiyat/arama': 'sevkiyat.oku',
};

describe('sevkiyat uçları (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let hedef: FastifyInstance;
  let yonetici = '';

  const girisYap = async (kullaniciAdi: string): Promise<string> => {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie'] ?? '').split(';')[0] ?? '';
  };
  // Kişi yönetici olarak açılır, sonra tek işlemli role geçirilir.
  const rolluKisi = async (kullaniciAdi: string, islemler: readonly string[]): Promise<string> => {
    const vt = ortam.vt;
    const id = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi, parola: PAROLA }));
    await vt.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [`rol_${kullaniciAdi}`]);
    for (const islem of islemler) {
      await vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [`rol_${kullaniciAdi}`, islem]);
    }
    await vt.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, `rol_${kullaniciAdi}`]);
    return girisYap(kullaniciAdi);
  };
  // Her yazma yeni bir istek kimliği taşır: tekrar korumalı uçlar başlıksız isteği reddeder; aynı kimlikle yineleme ayrı testte.
  const iste = (uygulama: FastifyInstance, method: 'GET' | 'POST', url: string, cerez?: string, payload?: unknown, istekKimligi: string = randomUUID()) =>
    uygulama.inject({
      method, url: `/api${url}`, ...(payload === undefined ? {} : { payload: payload as object }),
      headers: { ...(cerez ? { cookie: cerez } : {}), ...(method === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: istekKimligi } : {}) },
    });

  before(async () => {
    ortam = await testVeritabaniKur('sevkuc');
    const kimlik = kimlikCozucu(ortam.vt);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik, tekrar: tekrarDeposu });
    // Aynı veritabanı ve aynı kimlik çözücü; yalnız harita kaynağı dosya yerine ızgara yol ağıdır.
    hedef = Fastify();
    hataYonetiminiKur(hedef);
    uclariKaydet(hedef, sevkiyatUclari(izgaraKaynagi()), { vt: ortam.vt, kimlik, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await girisYap('yonetici');
  });

  after(async () => {
    await hedef.close();
    await app.close();
    await ortam.kaldir();
  });

  test('uygulama modülü klasörden bulur: yönetici gerçek girişle noktaları okur', async () => {
    const cevap = await iste(app, 'GET', '/sevkiyat/noktalar', yonetici);
    assert.equal(cevap.statusCode, 200, cevap.body);
    assert.deepEqual(cevap.json(), { noktalar: [], fabrikaAyardan: false, konumsuzFirmalar: [] });
  });

  test('her uç beklenen işlemi ister; kimliksiz 401, sayfa işlemi ya da başka işlem 403, doğru işlem geçer', async () => {
    // Sayfa işlemi menü görünürlüğüdür; tabloda hiçbir uca yazılmadığı için her veri ucunda 403 beklenir.
    const sapmalar = await uclarinYetkisiniDene({
      uygulama: hedef, uclar: sevkiyatUclari(izgaraKaynagi()), beklenen: BEKLENEN, parametre: { tarih: TARIH },
      cerezAl: rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur }), islemler: ['sayfa.sevkiyat', ...SEVKIYAT_ISLEMLERI],
    });
    assert.deepEqual(sapmalar, []);
  });

  test('uçtan uca: tanım, iş, dağıtma, onay, onaylı planda kayıt reddi ve tek rota; cevaplar sözleşmeden geçer', async () => {
    const y = (method: 'GET' | 'POST', url: string, payload?: unknown) => iste(hedef, method, url, yonetici, payload);
    // 930 a: fabrikanın konumu Sistem Ayarları'ndadır; ayar girilmeden fabrika açılmaz, gönderilen konum yok sayılır.
    const fabrikaGovdesi = { ad: 'Deneme Fabrika', tur: 'fabrika', enlem: 1, boylam: 1, adres: '', durakSuresiDakika: 0 };
    const ayarsiz = await y('POST', '/sevkiyat/noktalar/ekle', fabrikaGovdesi);
    assert.equal(ayarsiz.json().kod, 'GECERSIZ', ayarsiz.body);
    const kisi = (await ortam.vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('Konum Ayari') RETURNING id"))!.id;
    await ortam.vt.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('sevkiyat.fabrika-enlem', '39.9', $1), ('sevkiyat.fabrika-boylam', '32.7', $1)", [kisi]);
    const fabrika = await y('POST', '/sevkiyat/noktalar/ekle', fabrikaGovdesi);
    assert.equal(fabrika.statusCode, 200, fabrika.body);
    assert.equal(fabrika.json().nokta.adres, null);
    assert.deepEqual([fabrika.json().nokta.enlem, fabrika.json().nokta.boylam], [39.9, 32.7]);
    const a = (await y('POST', '/sevkiyat/noktalar/ekle', { ad: 'Nokta A', tur: 'diger', enlem: 39.95, boylam: 32.8, adres: null, durakSuresiDakika: 10 })).json().nokta;
    const b = (await y('POST', '/sevkiyat/noktalar/ekle', { ad: 'Nokta B', tur: 'diger', enlem: 39.99, boylam: 32.73, adres: null, durakSuresiDakika: 10 })).json().nokta;
    const arac = await y('POST', '/sevkiyat/araclar/ekle', {
      ad: 'Araç 1', tur: 'kamyonet', plaka: null, kapasiteKilogram: 1500, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00',
      kilometreMaliyeti: 12.5, saatMaliyeti: null, gunlukMaliyet: null,
    });
    assert.equal(arac.statusCode, 200, arac.body);
    assert.equal(arac.json().arac.kilometreMaliyeti, '12.50');
    const isGovdesi = {
      tarih: TARIH, tur: 'aktarma', alisNoktasiId: a.id, birakisNoktasiId: b.id, agirlikKilogram: 10, paletSayisi: 0, durakSuresiDakika: null,
      alisEnErken: '09:00', alisEnGec: '12:00', birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    };
    assert.equal((await y('POST', '/sevkiyat/isler/ekle', isGovdesi)).statusCode, 200);
    assert.equal((await y('POST', '/sevkiyat/isler/ekle', { ...isGovdesi, tarih: '2026-02-30' })).statusCode, 400);

    const soforsuz = await y('POST', `/sevkiyat/planlar/${TARIH}/dagit`, { amac: 'maliyet', kilitliAraclar: [], surum: null });
    assert.match(soforsuz.json().mesaj, /şoför seçilmemiş/);
    const soforler = (await y('GET', `/sevkiyat/soforler?tarih=${TARIH}`)).json().soforler as Record<string, unknown>[];
    assert.ok(soforler.length > 0 && soforler.every((k) => Object.keys(k).sort().join() === 'ad,id,yok'), 'şoför listesi yalnız kimlik, ad ve o gün yok bilgisini taşır');
    const sofor = await y('POST', `/sevkiyat/planlar/${TARIH}/araclar/${arac.json().arac.id}/sofor`, { surum: null, soforKisiId: kisi, cikisSaati: null });
    assert.equal(sofor.statusCode, 200, sofor.body.slice(0, 400));
    const dagit = await y('POST', `/sevkiyat/planlar/${TARIH}/dagit`, { amac: 'maliyet', kilitliAraclar: [], surum: sofor.json().surum });
    assert.equal(dagit.statusCode, 200, dagit.body.slice(0, 400));
    assert.equal(dagit.json().rotalar[0].hesap.seferler[0].google.startsWith('https://www.google.com/maps/dir/'), true);
    const okunan = (await y('GET', `/sevkiyat/planlar/${TARIH}`)).json();
    const onay = await y('POST', `/sevkiyat/planlar/${TARIH}/onayla`, { surum: okunan.surum });
    assert.equal(onay.statusCode, 200, onay.body.slice(0, 400));
    assert.equal((await y('POST', `/sevkiyat/planlar/${TARIH}/kaydet`, { amac: 'sure', rotalar: [{ aracId: arac.json().arac.id, kilitli: false, ogeler: [] }], surum: onay.json().surum })).statusCode, 422);
    // Eski sürümle gelen komut çakışmadır.
    assert.equal((await y('POST', `/sevkiyat/planlar/${TARIH}/onayi-kaldir`, { surum: okunan.surum })).statusCode, 409);
    const aracYolu = `/sevkiyat/planlar/${TARIH}/araclar/${arac.json().arac.id}`;
    const taslak = await y('POST', `${aracYolu}/onayi-kaldir`, { surum: onay.json().surum });
    assert.deepEqual([taslak.statusCode, taslak.json().rotalar[0].onaylandi], [200, null], taslak.body.slice(0, 400));
    const yeniden = await y('POST', `${aracYolu}/onayla`, { surum: taslak.json().surum });
    assert.deepEqual([yeniden.statusCode, typeof yeniden.json().rotalar[0].onaylandi], [200, 'string'], yeniden.body.slice(0, 400));

    const tek = await y('GET', `/sevkiyat/tek-rota?tarih=${TARIH}&cikis=08:30&arac=kamyon&amac=maliyet&fabrikayaDon=1&siraKorunur=0&duraklar=${a.id}s20b1,${b.id}a1`);
    assert.equal(tek.statusCode, 200, tek.body.slice(0, 400));
    assert.deepEqual(tek.json().plan.duraklar.map((d: { noktaId: number }) => d.noktaId), [b.id, a.id]);
    assert.equal(tek.json().plan.duraklar[1].durakSuresiDakika, 20);
    assert.equal((await y('GET', `/sevkiyat/tek-rota?tarih=${TARIH}&duraklar=x`)).statusCode, 400);
    assert.ok((await y('GET', '/sevkiyat/harita')).json().harita.geometri.length > 0);
    assert.equal((await y('GET', `/sevkiyat/trafik?tarih=${TARIH}&dakika=480`)).statusCode, 200);
    assert.equal((await y('GET', '/sevkiyat/arama?metin=nokta')).json().sonuclar.length > 0, true);
  });

  // Kurban her zaman istektir, hız fark etmez. Veritabanı her bekleyeni bir kez, deadlock_timeout dolunca denetler; döngüyü ilk bulan düşer.
  // İşi iki işlem tutar (önceki ve rakip); istek sırayla bekler, önce öncekini. Rakip planı o sırada ister, denetimi döngü yokken geçer.
  // Önceki ancak bundan sonra bırakır: istek rakibi beklemeye başlar, döngü kapanır ve onu yalnız isteğin denetimi bulur.
  // Beklemeler saatle kesilmez: yol hesabı yüklü makinede uzun sürer; istek beklemeden biterse durum kurulamamıştır, test düşer.
  test('5169: plan ve araç onayı ile onayı kaldırma, başka işlemle kilitlenince kendiliğinden yeniden denenir', async () => {
    const y = (method: 'GET' | 'POST', url: string, payload?: unknown) => iste(hedef, method, url, yonetici, payload);
    const gun = '2026-11-05';
    const nokta = async (ad: string, enlem: number): Promise<number> => (await y('POST', '/sevkiyat/noktalar/ekle', { ad, tur: 'diger', enlem, boylam: 32.76, adres: null, durakSuresiDakika: 10 })).json().nokta.id;
    const is = await y('POST', '/sevkiyat/isler/ekle', {
      tarih: gun, tur: 'aktarma', alisNoktasiId: await nokta('ORN Kilit A', 39.93), birakisNoktasiId: await nokta('ORN Kilit B', 39.96), agirlikKilogram: 10, paletSayisi: 0, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(is.statusCode, 200, is.body);
    const aracId = (await y('GET', '/sevkiyat/araclar')).json().araclar[0].id as number, soforKisiId = (await y('GET', `/sevkiyat/soforler?tarih=${gun}`)).json().soforler[0].id as number;
    const sofor = await y('POST', `/sevkiyat/planlar/${gun}/araclar/${String(aracId)}/sofor`, { surum: null, soforKisiId, cikisSaati: null });
    const dagit = await y('POST', `/sevkiyat/planlar/${gun}/dagit`, { amac: 'maliyet', kilitliAraclar: [], surum: sofor.json().surum });
    assert.equal(dagit.statusCode, 200, dagit.body.slice(0, 400));
    const isDurumu = async () => (await ortam.vt.tek<{ durum: string }>('SELECT durum FROM sevkiyat_isi WHERE tarih = $1', [gun]))!.durum;
    let surum: number = (await y('GET', `/sevkiyat/planlar/${gun}`)).json().surum;
    for (const [komut, durum] of [['onayla', 'yolda'], ['onayi-kaldir', 'planlandi'], [`araclar/${String(aracId)}/onayla`, 'yolda'], [`araclar/${String(aracId)}/onayi-kaldir`, 'planlandi']] as const) {
      const isiTut = async (db: Db): Promise<number> => {
        await db.sorgu('SET LOCAL idle_in_transaction_session_timeout = 0');
        await db.sorgu('SELECT id FROM sevkiyat_isi WHERE tarih = $1 FOR SHARE', [gun]);
        return (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      };
      let istekBitti = false;
      const olunca = async (kosul: string, pid: number, ileti: string): Promise<void> => {
        while (!(await ortam.vt.tek<{ oldu: boolean }>(`SELECT EXISTS (${kosul}) AS oldu`, [pid]))!.oldu) assert.equal(istekBitti, false, `${komut}: ${ileti}`);
      };
      const { cevap, rakip } = await ortam.vt.tx(async (onceki) => {
        const oncekiPid = await isiTut(onceki);
        let rakipTuttu: (pid: number) => void = () => undefined;
        const rakipPid = new Promise<number>((coz) => { rakipTuttu = coz; });
        let planiIste: () => void = () => undefined;
        const istekBekliyor = new Promise<void>((coz) => { planiIste = coz; });
        // Kesilen isteğin yeni denemesi planı rakipten önce kaparsa ikinci bir kilitlenme çıkar; onda rakibin düşmesi sonucu değiştirmez.
        const rakip = ortam.vt.tx(async (db) => {
          rakipTuttu(await isiTut(db));
          await istekBekliyor;
          await db.sorgu('SELECT id FROM sevkiyat_plani WHERE tarih = $1 FOR UPDATE', [gun]);
        }).catch((hata: unknown) => { if (!vtGeciciCakisma(hata)) throw hata; });
        const pid = await rakipPid;
        const cevap = y('POST', `/sevkiyat/planlar/${gun}/${komut}`, { surum }).finally(() => { istekBitti = true; });
        await olunca('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', oncekiPid, 'istek işin satırını beklemedi').finally(planiIste);
        await olunca("SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted AND waitstart < clock_timestamp() - 2 * current_setting('deadlock_timeout')::interval", pid, 'rakip planı beklemedi');
        return { cevap, rakip };
      });
      await rakip;
      const c = await cevap;
      assert.equal(c.statusCode, 200, `${komut}: ${c.body.slice(0, 300)}`);
      assert.equal(await isDurumu(), durum, komut);
      surum = c.json().surum;
    }
  });

  test('5276: iş açan, firma aramasında nokta tanımlayanla aynı cevabı alır; alanlar kimlik ve adrestir, finans ve iletişim bilgisi yoktur', async () => {
    const olusturan = (await ortam.vt.tek<{ id: number }>("INSERT INTO kisi (ad) VALUES ('ORN Firma Açan') RETURNING id"))!.id;
    const firma = (ad: string, aktif: boolean) => ortam.vt.sorgu("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, aktif, telefon, e_posta) VALUES ($1, 'musteri', $2, $3, '0000', 'orn@ornek.invalid')", [ad, olusturan, aktif]);
    await firma('ORN Aranan Firma', true); await firma('ORN Aranan Pasif', false);
    const ara = async (ad: string, islem: string) => { const c = await iste(hedef, 'GET', '/sevkiyat/firmalar?metin=ORN%20Aranan', await rolluKisi(ad, ['sevkiyat.oku', islem])); assert.equal(c.statusCode, 200, c.body); return c.json().firmalar as Record<string, unknown>[]; };
    const planlama = await ara('firma_is', 'sevkiyat.is-yaz');
    assert.deepEqual(planlama.map((f) => f.ad), ['ORN Aranan Firma']);
    assert.deepEqual(Object.keys(planlama[0]!).sort(), ['ad', 'adres', 'fason', 'id', 'il', 'ilce', 'kod', 'konumlar', 'noktaId', 'tur']);
    assert.deepEqual(planlama, await ara('firma_tanim', 'sevkiyat.tanim-yaz'));
  });

  test('5104 D6: İdari İşler araç listesi yalnız araç tanımlayabilene gelir; İdari İşler yetkisi gerekmez', async () => {
    const liste = async (kim: string) => (await iste(hedef, 'GET', '/sevkiyat/araclar', kim)).json().idariAraclar as unknown;
    assert.equal(await liste(await rolluKisi('aracgorur', ['sevkiyat.oku', 'sevkiyat.plan-yaz'])), null);
    assert.deepEqual(await liste(await rolluKisi('aractanimlar', ['sevkiyat.oku', 'sevkiyat.tanim-yaz'])), []);
  });

  test('180, 200 a: araç oranı ve rota maliyeti yalnız finans.maliyet-oku olana döner; öteki oranı silemez, göndermesi yazılmaz', async () => {
    const yetkiler = ['sevkiyat.oku', 'sevkiyat.tanim-yaz', 'sevkiyat.is-yaz', 'sevkiyat.plan-yaz'];
    const planci = await rolluKisi('maliyetsiz', yetkiler);
    const mudur = await rolluKisi('maliyetli', [...yetkiler, 'finans.maliyet-oku']);
    const gun = '2026-03-04';
    const p = (method: 'GET' | 'POST', url: string, payload?: unknown) => iste(hedef, method, url, planci, payload);
    const m = (method: 'GET' | 'POST', url: string, payload?: unknown) => iste(hedef, method, url, mudur, payload);
    const govde = {
      ad: 'Maliyet Aracı', tur: 'kamyonet', plaka: null, kapasiteKilogram: 1500, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00',
      kilometreMaliyeti: 12.5, saatMaliyeti: 300, gunlukMaliyet: null,
    };
    const eklenen = (await m('POST', '/sevkiyat/araclar/ekle', govde)).json().arac;
    assert.deepEqual([eklenen.kilometreMaliyeti, eklenen.saatMaliyeti], ['12.50', '300.00']);
    const aracOf = async (istek: typeof p, id: number) => {
      const c = await istek('GET', '/sevkiyat/araclar');
      assert.equal(c.statusCode, 200, c.body);
      return { arac: c.json().araclar.find((a: { id: number }) => a.id === id), ornek: c.json().ornekMaliyetler };
    };
    const gizli = await aracOf(p, eklenen.id);
    assert.deepEqual([gizli.arac.kilometreMaliyeti, gizli.arac.saatMaliyeti, gizli.arac.gunlukMaliyet, gizli.arac.varsayilanMaliyet, gizli.ornek], [null, null, null, null, null]);
    assert.equal(gizli.arac.ad, 'Maliyet Aracı');
    const acik = await aracOf(m, eklenen.id);
    assert.equal(acik.arac.kilometreMaliyeti, '12.50');
    assert.ok(acik.arac.varsayilanMaliyet && acik.ornek);

    // Maliyeti görmeyen düzenlerken oranları boş gönderir: kayıttaki oran korunur, cevapta yine gizlidir.
    const guncel = await p('POST', `/sevkiyat/araclar/${eklenen.id}/guncelle`, { ...govde, ad: 'Maliyet Aracı 2', kilometreMaliyeti: null, saatMaliyeti: 1, surum: eklenen.surum });
    assert.equal(guncel.statusCode, 200, guncel.body);
    assert.equal(guncel.json().arac.kilometreMaliyeti, null);
    const sonra = await aracOf(m, eklenen.id);
    assert.deepEqual([sonra.arac.ad, sonra.arac.kilometreMaliyeti, sonra.arac.saatMaliyeti], ['Maliyet Aracı 2', '12.50', '300.00']);
    const plancininki = (await p('POST', '/sevkiyat/araclar/ekle', { ...govde, ad: 'Plancı Aracı', kilometreMaliyeti: 99 })).json().arac;
    assert.equal((await aracOf(m, plancininki.id)).arac.kilometreMaliyeti, null);

    const y = (method: 'GET' | 'POST', url: string, payload?: unknown) => iste(hedef, method, url, yonetici, payload);
    const a = (await y('POST', '/sevkiyat/noktalar/ekle', { ad: 'Maliyet A', tur: 'diger', enlem: 39.94, boylam: 32.78, adres: null, durakSuresiDakika: 10 })).json().nokta;
    const b = (await y('POST', '/sevkiyat/noktalar/ekle', { ad: 'Maliyet B', tur: 'diger', enlem: 39.97, boylam: 32.74, adres: null, durakSuresiDakika: 10 })).json().nokta;
    const is = await p('POST', '/sevkiyat/isler/ekle', {
      tarih: gun, tur: 'aktarma', alisNoktasiId: a.id, birakisNoktasiId: b.id, agirlikKilogram: 10, paletSayisi: 0, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(is.statusCode, 200, is.body);
    const surucu = (await p('GET', `/sevkiyat/soforler?tarih=${gun}`)).json().soforler[0].id as number;
    const soforlu = await p('POST', `/sevkiyat/planlar/${gun}/araclar/${eklenen.id}/sofor`, { surum: null, soforKisiId: surucu, cikisSaati: null });
    assert.equal(soforlu.statusCode, 200, soforlu.body.slice(0, 400));
    const dagit = await p('POST', `/sevkiyat/planlar/${gun}/dagit`, { amac: 'maliyet', kilitliAraclar: [], surum: soforlu.json().surum });
    assert.equal(dagit.statusCode, 200, dagit.body.slice(0, 400));
    const gizliPlan = dagit.json();
    const hesaplar = gizliPlan.rotalar.filter((r: { hesap: unknown }) => r.hesap !== null);
    assert.ok(hesaplar.length > 0 && gizliPlan.toplam && gizliPlan.karsilastirma.length > 0);
    assert.ok(hesaplar.every((r: { hesap: { maliyet: unknown; kilometre: number } }) => r.hesap.maliyet === null && r.hesap.kilometre > 0));
    assert.equal(gizliPlan.toplam.maliyet, null);
    assert.ok(gizliPlan.karsilastirma.every((k: { maliyet: unknown }) => k.maliyet === null));
    assert.ok(gizliPlan.araclar.every((x: { varsayilanMaliyet: unknown }) => x.varsayilanMaliyet === null));
    const acikPlan = (await m('GET', `/sevkiyat/planlar/${gun}`)).json();
    assert.equal(typeof acikPlan.toplam.maliyet, 'number');
    assert.deepEqual(acikPlan.rotalar.map((r: { aracId: number }) => r.aracId), gizliPlan.rotalar.map((r: { aracId: number }) => r.aracId));

    const tekUrl = `/sevkiyat/tek-rota?tarih=${gun}&cikis=08:30&arac=kamyon&amac=maliyet&fabrikayaDon=1&siraKorunur=0&duraklar=${a.id},${b.id}`;
    const gizliTek = (await p('GET', tekUrl)).json().plan;
    assert.deepEqual([gizliTek.maliyet, gizliTek.oranlar], [null, null]);
    assert.ok(gizliTek.karsilastirma.every((k: { maliyet: unknown }) => k.maliyet === null));
    const acikTek = (await m('GET', tekUrl)).json().plan;
    assert.equal(typeof acikTek.maliyet, 'number');
    assert.deepEqual(gizliTek.duraklar, acikTek.duraklar);
  });

  test('borç 7: harita ucu etiketle döner; aynı etiketle soru 304 ve gövdesiz, önbellek özel', async () => {
    const ilk = await iste(hedef, 'GET', '/sevkiyat/harita', yonetici);
    assert.equal(ilk.statusCode, 200, ilk.body.slice(0, 200));
    const etiket = String(ilk.headers.etag ?? '');
    assert.ok(etiket.length > 0);
    assert.match(String(ilk.headers['cache-control']), /private/);
    const ikinci = await hedef.inject({ method: 'GET', url: '/api/sevkiyat/harita', headers: { cookie: yonetici, 'if-none-match': etiket } });
    assert.equal(ikinci.statusCode, 304);
    assert.equal(ikinci.body, '');
    const kimliksiz = await hedef.inject({ method: 'GET', url: '/api/sevkiyat/harita', headers: { 'if-none-match': etiket } });
    assert.equal(kimliksiz.statusCode, 401);
  });

  test('kayıt açan uç aynı istek kimliğiyle yinelenince ikinci kayıt açmaz, ilk cevabı döner; kimliksiz yazma reddedilir', async () => {
    const govde = { ad: 'Tekrar Noktası', tur: 'kargo', enlem: 39.93, boylam: 32.85, adres: null, durakSuresiDakika: 5 };
    const kimlik = randomUUID();
    const ilk = await iste(hedef, 'POST', '/sevkiyat/noktalar/ekle', yonetici, govde, kimlik);
    const ikinci = await iste(hedef, 'POST', '/sevkiyat/noktalar/ekle', yonetici, govde, kimlik);
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    assert.equal(ikinci.json().nokta.id, ilk.json().nokta.id);
    const sayi = await ortam.vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_noktasi WHERE ad = 'Tekrar Noktası'");
    assert.equal(sayi?.n, 1);
    const kimliksiz = await hedef.inject({ method: 'POST', url: '/api/sevkiyat/noktalar/ekle', headers: { cookie: yonetici }, payload: { ...govde, ad: 'Kimliksiz' } });
    assert.equal(kimliksiz.statusCode, 400, kimliksiz.body);
  });

  test('5721: 100.000 kg\'dan ağır elle iş alanında durur; sınırdaki ağırlık yeri kayıtlı işe yazılır', async () => {
    const nokta = await iste(hedef, 'POST', '/sevkiyat/noktalar/ekle', yonetici, { ad: 'ORN Ağır Yük', tur: 'diger', enlem: 39.9, boylam: 32.8, adres: null, durakSuresiDakika: 20, firmaId: null });
    assert.equal(nokta.statusCode, 200, nokta.body);
    const govde = { tur: 'malzeme', yon: 'gelis', firmaId: null, yerMetni: 'ORN Ağır Yük', malzemeNo: null, adet: null, aciklama: 'ORN blok', istenenTarih: '2026-12-10', tasima: 'biz', donusTarihi: null };
    const fazla = await iste(hedef, 'POST', '/sevkiyat/tum-isler/elle', yonetici, { ...govde, kilogram: 100_001 });
    assert.deepEqual([fazla.statusCode, fazla.json().alan], [400, 'kilogram'], fazla.body);
    const sinirda = await iste(hedef, 'POST', '/sevkiyat/tum-isler/elle', yonetici, { ...govde, kilogram: 100_000 });
    assert.equal(sinirda.statusCode, 200, sinirda.body);
    const is = await ortam.vt.tek<{ kg: number }>("SELECT i.agirlik_kilogram::float8 AS kg FROM sevkiyat_bekleyen b JOIN sevkiyat_isi i ON i.id = b.is_id WHERE b.yer_metni = 'ORN Ağır Yük'");
    assert.equal(is?.kg, 100_000, 'iş açılmış, ağırlığı işte');
  });

  test('K14, K15: yeni iş formuna çift basış tek iş açar; adres ucu konumu sözleşmeyle denetler ve satırı döner', async () => {
    const govde = { tur: 'evrak', yon: 'gidis', firmaId: null, yerMetni: 'ORN Çift Basış', malzemeNo: null, adet: null, aciklama: 'ORN evrak', istenenTarih: '2026-12-10', tasima: 'biz', donusTarihi: null };
    const kimlik = randomUUID();
    const [ilk, ikinci] = await Promise.all([1, 2].map(() => iste(hedef, 'POST', '/sevkiyat/tum-isler/elle', yonetici, govde, kimlik)));
    const idler = (await ortam.vt.sorgu<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE yer_metni = 'ORN Çift Basış'")).map((x) => x.id);
    assert.equal(idler.length, 1);
    assert.ok([ilk!, ikinci!].some((c) => c.statusCode === 200 && c.json().kalemIdleri[0] === idler[0]));
    const yer = (g: object) => iste(hedef, 'POST', `/sevkiyat/kalemler/${String(idler[0])}/yer`, yonetici, g);
    assert.equal((await yer({ enlem: 95, boylam: 32.7 })).statusCode, 400);
    const c = await yer({ enlem: 39.95, boylam: 32.75 });
    assert.deepEqual([c.statusCode, typeof c.json().satir.noktaId], [200, 'number'], c.body);
    assert.equal((await iste(hedef, 'POST', '/sevkiyat/tum-isler/elle', yonetici, { ...govde, yerMetni: '  ' })).json().alan, 'firmaId');
    // Firmanın aldığı elle iş Depo işleri'ne düşer; firması yoksa adresi yazar.
    const numune = await iste(hedef, 'POST', '/sevkiyat/tum-isler/elle', yonetici, { ...govde, tur: 'numune', tasima: 'firma', yerMetni: 'ORN Depo Adresi' });
    const depo = (await iste(app, 'GET', '/stok/depo-sevk', yonetici)).json().satirlar as { kalemId: number; firmaId: number | null; firmaAd: string | null }[];
    assert.deepEqual(depo.filter((d) => d.kalemId === numune.json().kalemIdleri[0]).map((d) => [d.firmaId, d.firmaAd]), [[null, 'ORN Depo Adresi']]);
  });
});

test('depodaki harita paketi ayarsız okunur: harita, yol ağı ve arama dizini dolu', async () => {
  const paket = await dosyadanHaritaKaynagi(DEPODAKI_PAKET)();
  assert.ok(paket);
  assert.ok(paket.arama);
  assert.ok(paket.harita);
});
