import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { BEKLEYEN_ELLE_NE_YAPMALI, KONTROL_NE_YAPMALI, SONUCU_BILINMIYOR } from './kurallar.ts';
import { fisIsaretle, malzemeFisiKuyrugu } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

// 3313 T3, T4: "Yeniden gönder" ucu. Giden kutusu satırları doğrudan yazılır; turun kendisi ötekiler testlerinde (LGB-3, LGS-14, LOGO-O18).
describe('Logo giden kutusu: yeniden gönder ucu (3313, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let malzemeci = '';
  let gormeyen = '';
  let yoneticiId = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const giris = async (kullaniciAdi: string): Promise<string> => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const gonder = (cerez: string, belgeler: unknown[], kimlik = randomUUID()) =>
    app.inject({ method: 'POST', url: '/api/logo/giden/yeniden-gonder', headers: { cookie: cerez, 'istek-kimligi': kimlik }, payload: { belgeler } });
  const satir = (tablo: 'logo_giden' | 'logo_malzeme_fisi_giden', tur: string, no: number) =>
    vt().tek<{ sonuc: string | null; sonraki: Date | null; deneme: number }>(
      `SELECT son_sonuc AS sonuc, sonraki_deneme AS sonraki, deneme_sayisi AS deneme FROM ${tablo} WHERE belge_turu = $1 AND belge_no = $2`, [tur, no]);

  before(async () => {
    ortam = await testVeritabaniKur('logoyeniden');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'ly-yonetici', parola: PAROLA }));
    const kisiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Malzemeci', kullaniciAdi: 'ly-malzemeci', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('ly_malzemeci', 'Malzemeci') ON CONFLICT DO NOTHING");
    await vt().sorgu(
      "INSERT INTO rol_islemi (rol_id, islem) SELECT id, i FROM rol, unnest(ARRAY['saglik.ayrinti-oku', 'malzemeler.yaz']) AS i WHERE kod = 'ly_malzemeci' ON CONFLICT DO NOTHING",
    );
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'ly_malzemeci') WHERE kisi_id = $1", [kisiId]);
    const gormeyenId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Gormeyen', kullaniciAdi: 'ly-gormeyen', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('ly_gormeyen', 'Gormeyen') ON CONFLICT DO NOTHING");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'malzemeler.yaz' FROM rol WHERE kod = 'ly_gormeyen' ON CONFLICT DO NOTHING");
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'ly_gormeyen') WHERE kisi_id = $1", [gormeyenId]);
    yonetici = await giris('ly-yonetici');
    gormeyen = await giris('ly-gormeyen');
    malzemeci = await giris('ly-malzemeci');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await vt().sorgu('DELETE FROM logo_giden');
    await vt().sorgu('DELETE FROM logo_malzeme_fisi_giden');
    // Duran (kalıcı ret, sonraki deneme boş), kendiliğinden yinelenecek (ulaşılamadı) ve gönderilmiş belgeler; duran bir fiş.
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme) VALUES
      ('siparis', 1, 3, 3, now(), 'reddedildi', 'Logo reddetti: Deneme', NULL),
      ('siparis', 2, 2, 2, now(), 'ulasilamadi', 'Köprüye ulaşılamadı', now() + interval '10 minutes')`);
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, logo_kayit_no) VALUES
      ('talep', 3, 1, 0, now(), 'gonderildi', '903')`);
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, islem, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme)
      VALUES ('malzeme', 4, 'pasif', 1, 1, now(), 'reddedildi', 'Logo reddetti', NULL)`);
    await vt().sorgu(`INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no, bekleyen_degisiklik, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme)
      VALUES ('sarf-fisi', 5, 1, 1, 1, now(), 'reddedildi', 'Logo reddetti', NULL)`);
  });

  test('T3 duran ve bağlantı nedeniyle bekleyen belge sıraya girer, deneme geçmişi kalır; gönderilmiş belge değişmez; iz denetim kaydında', async () => {
    const r = await gonder(yonetici, [
      { belge: 'siparis', no: 1 }, { belge: 'siparis', no: 2 }, { belge: 'talep', no: 3 }, { belge: 'malzeme', no: 4, islem: 'pasif' }, { belge: 'sarf-fisi', no: 5 },
    ]);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { sirada: 4, durmayan: 1 });
    const bir = await satir('logo_giden', 'siparis', 1);
    assert.equal(bir?.sonuc, 'reddedildi', 'son sonuç geçmiş olarak kalır');
    assert.notEqual(bir?.sonraki, null, 'sıradadır');
    assert.equal(bir?.deneme, 3, 'deneme sayısı sıfırlanmaz');
    const iki = await satir('logo_giden', 'siparis', 2);
    assert.equal(iki?.sonuc, 'ulasilamadi');
    assert.ok((iki?.sonraki?.getTime() ?? Infinity) <= Date.now(), 'bağlantı nedeniyle bekleyen belge elle öne alınır');
    assert.equal(iki?.deneme, 2, 'deneme sayısı sıfırlanmaz');
    assert.equal((await satir('logo_giden', 'talep', 3))?.sonraki, null, 'gönderilmiş belgeye dokunulmaz');
    assert.notEqual((await satir('logo_malzeme_fisi_giden', 'sarf-fisi', 5))?.sonraki, null, 'fiş giden kutusu da aynı kuralla');
    const iz = await vt().tek<{ sayi: number }>(
      "SELECT count(*)::int AS sayi FROM denetim_kaydi WHERE yol = '/logo/giden/yeniden-gonder' AND kisi_id = $1", [yoneticiId]);
    assert.equal(iz?.sayi, 1, 'kim ve ne zaman denetim kaydında');
  });

  test('T4 yarış: ikinci istek etkisizdir ve bunu söyler; aynı istek kimliğiyle yineleme ikinci kez işlemez', async () => {
    assert.deepEqual((await gonder(yonetici, [{ belge: 'siparis', no: 1 }])).json(), { sirada: 1, durmayan: 0 });
    assert.deepEqual((await gonder(yonetici, [{ belge: 'siparis', no: 1 }])).json(), { sirada: 0, durmayan: 1 }, 'artık durmuyor');
    await vt().sorgu("UPDATE logo_giden SET sonraki_deneme = NULL WHERE belge_turu = 'siparis' AND belge_no = 1");
    const kimlik = randomUUID();
    assert.deepEqual((await gonder(yonetici, [{ belge: 'siparis', no: 1 }], kimlik)).json(), { sirada: 1, durmayan: 0 });
    await vt().sorgu("UPDATE logo_giden SET sonraki_deneme = NULL WHERE belge_turu = 'siparis' AND belge_no = 1");
    const tekrar = await gonder(yonetici, [{ belge: 'siparis', no: 1 }], kimlik);
    assert.deepEqual(tekrar.json(), { sirada: 1, durmayan: 0 }, 'aynı cevap döner');
    assert.equal((await satir('logo_giden', 'siparis', 1))?.sonraki, null, 'yineleme yeniden işlenmedi');
  });

  // 3704: yalnız bağlantı ya da oturum hatasıyla bekleyen belge öne alınır; sonucu bilinmeyen belge çift kayıt riski nedeniyle öne alınmaz.
  test('T10 bekleyen belge: yalnız ulaşılamadı öne alınır; yetkisiz (anahtar reddi), belirsiz ve yazılamadı alınmaz; vakti gelmiş belge etkisizdir; kontrol ile yeniden gönder birbirini dışlar', async () => {
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme) VALUES
      ('siparis', 6, 1, 1, now(), 'yetkisiz', 'Logo oturumu yetkisiz', now() + interval '20 minutes'),
      ('talep', 7, 1, 1, now(), 'belirsiz', 'Logo yanıt vermedi', now() + interval '20 minutes'),
      ('siparis', 8, 1, 1, now(), 'yazilamadi', 'Kayıt yazılamadı', now() + interval '20 minutes'),
      ('siparis', 9, 1, 1, now(), 'ulasilamadi', 'Köprüye ulaşılamadı', now() - interval '1 minute'),
      ('siparis', 10, 1, 1, now(), 'ulasilamadi', 'Köprüye ulaşılamadı', now() + interval '20 minutes')`);
    const sonraki6 = (await satir('logo_giden', 'siparis', 6))?.sonraki?.getTime();
    const sonraki7 = (await satir('logo_giden', 'talep', 7))?.sonraki?.getTime();
    const sonraki9 = (await satir('logo_giden', 'siparis', 9))?.sonraki?.getTime();
    const r = await gonder(yonetici, [{ belge: 'siparis', no: 6 }, { belge: 'talep', no: 7 }, { belge: 'siparis', no: 8 }, { belge: 'siparis', no: 9 }, { belge: 'siparis', no: 10 }]);
    assert.deepEqual(r.json(), { sirada: 1, durmayan: 4 });
    assert.ok(((await satir('logo_giden', 'siparis', 10))?.sonraki?.getTime() ?? Infinity) <= Date.now(), 'ulaşılamadı ile bekleyen öne alınır');
    assert.equal((await satir('logo_giden', 'siparis', 6))?.sonraki?.getTime(), sonraki6, 'anahtarı reddedilen (yetkisiz) belge öne alınmaz');
    assert.equal((await satir('logo_giden', 'talep', 7))?.sonraki?.getTime(), sonraki7, 'belirsiz belge kendi beklemesinde kalır');
    assert.ok(((await satir('logo_giden', 'siparis', 8))?.sonraki?.getTime() ?? 0) > Date.now() + 5 * 60_000, 'yazılamadı belgesi kendi beklemesinde kalır');
    assert.equal((await satir('logo_giden', 'siparis', 9))?.sonraki?.getTime(), sonraki9, 'vakti gelmiş belge zaten sırada; etkisiz');
    const c = (await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: yonetici } })).json() as { belgeler: Record<string, unknown>[] };
    for (const b of c.belgeler) assert.ok(!(b.yenidenGonderilebilir === true && b.kontrolEdilebilir === true), `${String(b.belge)}:${String(b.no)} hem yeniden gönderilebilir hem kontrol edilebilir`);
    const yedi = c.belgeler.find((b) => b.belge === 'talep' && b.no === 7)!;
    assert.equal(yedi.yenidenGonderilebilir, false, 'sonucu belirsiz belgede Yeniden gönder yok');
    assert.equal(yedi.kontrolEdilebilir, true, 'onun yerine Logo\'da kontrol var');
    assert.equal(c.belgeler.find((b) => b.belge === 'siparis' && b.no === 8)?.yenidenGonderilebilir, false);
    const alti = c.belgeler.find((b) => b.belge === 'siparis' && b.no === 6)!;
    assert.equal(alti.yenidenGonderilebilir, false, 'yetkisiz sonuçta Yeniden gönder yok');
    assert.equal(alti.neYapmali, 'Köprü anahtarı reddedildi; Logo bağlantı ayarındaki anahtarı kontrol edin.');
    assert.equal(c.belgeler.find((b) => b.belge === 'siparis' && b.no === 10)?.yenidenGonderilebilir, true);
  });

  test('T11 kontrol dışlaması: hem durdu hem sonucu bilinmeyen belgede yalnız Logo\'da kontrol var, Yeniden gönder yok', async () => {
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme)
      VALUES ('talep', 11, 2, 2, now(), 'reddedildi', $1, NULL)`, [`${SONUCU_BILINMIYOR} (ORN)`]);
    const c = (await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: yonetici } })).json() as { belgeler: Record<string, unknown>[] };
    const b = c.belgeler.find((x) => x.belge === 'talep' && x.no === 11)!;
    assert.equal(b.durum, 'durdu');
    assert.equal(b.kontrolEdilebilir, true);
    assert.equal(b.yenidenGonderilebilir, false);
    assert.equal(b.neYapmali, KONTROL_NE_YAPMALI);
    for (const x of c.belgeler) assert.ok(!(x.yenidenGonderilebilir === true && x.kontrolEdilebilir === true), `${String(x.belge)}:${String(x.no)}`);
  });

  test('T12 bekleyen belgede Ne yapmalı: ulaşılamadı Yeniden gönder\'i söyler; belirsiz ve yazılamadı bunu söylemez', async () => {
    await vt().sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, deneme_sayisi, ardisik_hata, son_deneme, son_sonuc, son_hata, sonraki_deneme) VALUES
      ('siparis', 8, 1, 1, now(), 'yazilamadi', 'Kayıt yazılamadı', now() + interval '20 minutes'),
      ('siparis', 9, 1, 1, now(), 'belirsiz', 'Logo yanıt vermedi', now() + interval '20 minutes')`);
    const c = (await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: yonetici } })).json() as { belgeler: Record<string, unknown>[] };
    const ne = (belge: string, no: number) => String(c.belgeler.find((x) => x.belge === belge && x.no === no)?.neYapmali);
    assert.equal(ne('siparis', 2), BEKLEYEN_ELLE_NE_YAPMALI);
    assert.match(ne('siparis', 2), /Yeniden gönder/);
    assert.doesNotMatch(ne('siparis', 8), /Yeniden gönder/);
    assert.doesNotMatch(ne('siparis', 9), /Yeniden gönder/);
  });

  test('4947 izleme ucu okuyanın işlemlerini geçirir: yönetici proje satırında firma ve yeri görür, yetkisi olmayan yalnız numarayı', async () => {
    const firma = (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri', 'ikisi', $1) RETURNING id", [yoneticiId]))!.id;
    const proje = (await vt().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ('ORN.YG1', 'ORN proje', $1, $2) RETURNING id", [firma, yoneticiId]))!.id;
    await vt().sorgu("INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, son_hata) VALUES ('proje', $1, now(), 'reddedildi', 'Deneme ret')", [proje]);
    const kayit = async (cerez: string) => {
      const c = (await app.inject({ method: 'GET', url: '/api/logo/giden', headers: { cookie: cerez } })).json() as { belgeler: { belge: string; no: number; kayit: unknown }[] };
      return c.belgeler.find((b) => b.belge === 'proje' && b.no === proje)?.kayit;
    };
    assert.deepEqual(await kayit(yonetici), { no: 'ORN.YG1', tarih: null, firma: 'ORN Musteri', yol: `/projeler/${String(proje)}` });
    assert.deepEqual(await kayit(malzemeci), { no: 'ORN.YG1', tarih: null, firma: null, yol: null });
  });

  test('T9 izleme: Sistem durumu ayrıntısı olmayan 403; gitmeyen belge durum, neden ve ne yapmalı ile; gönderilmiş belge yok; tutar, fiyat ve firma yok', async () => {
    const oku = (cerez: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie: cerez } });
    assert.equal((await oku(gormeyen, '/api/logo/giden')).statusCode, 403);
    assert.equal((await oku(malzemeci, '/api/logo/giden')).statusCode, 200, 'görme yetkisi olan görür; yeniden göndermesi yine 403');
    assert.equal((await oku(gormeyen, '/api/smartes/giden/sorunlar')).statusCode, 403);
    const r = await oku(yonetici, '/api/logo/giden');
    assert.equal(r.statusCode, 200, r.body);
    const c = r.json() as { sayac: Record<string, number>; belgeler: Record<string, unknown>[]; kesildi: boolean };
    const ozet = c.belgeler.map((b) => `${String(b.belge)}:${String(b.no)}:${String(b.islem)}:${String(b.durum)}:${String(b.yenidenGonderilebilir)}`).sort();
    assert.deepEqual(ozet, ['malzeme:4:pasif:durdu:true', 'sarf-fisi:5:gonder:durdu:true', 'siparis:1:gonder:durdu:true', 'siparis:2:gonder:yeniden-denenecek:true']);
    assert.deepEqual(c.sayac, { durdu: 3, yenidenDenenecek: 1, kartBekliyor: 0, projeBekliyor: 0, sirada: 0 });
    assert.equal(c.kesildi, false);
    const bir = c.belgeler.find((b) => b.belge === 'siparis' && b.no === 1)!;
    assert.equal(bir.neden, 'Logo reddetti: Deneme');
    assert.equal(bir.sonrakiDeneme, null);
    assert.match(String(bir.neYapmali), /Yeniden gönder/);
    for (const b of c.belgeler) for (const k of Object.keys(b)) assert.doesNotMatch(k, /tutar|fiyat|firma|cari/i, `izleme alanı ${k}`);
    await gonder(yonetici, [{ belge: 'siparis', no: 1 }]);
    const sonra = (await oku(yonetici, '/api/logo/giden')).json() as typeof c;
    assert.equal(sonra.belgeler.find((b) => b.belge === 'siparis' && b.no === 1)?.durum, 'sirada', 'yeniden gönderilen sıradadır');
    const sm = await oku(yonetici, '/api/smartes/giden/sorunlar');
    assert.equal(sm.statusCode, 200, sm.body);
    assert.deepEqual(sm.json(), { belgeler: [], kesildi: false }, 'hata yoksa boş; sıfır uydurulmaz');
  });

  test('(ret) ayar yazma yetkisi olmayan 403; bilinmeyen belge türü ve malzeme dışı pasif 422; boş liste reddedilir', async () => {
    assert.equal((await gonder(malzemeci, [{ belge: 'siparis', no: 1 }])).statusCode, 403);
    assert.equal((await satir('logo_giden', 'siparis', 1))?.sonraki, null);
    assert.equal((await gonder(yonetici, [{ belge: 'yok', no: 1 }])).statusCode, 422);
    assert.equal((await gonder(yonetici, [{ belge: 'siparis', no: 1, islem: 'pasif' }])).statusCode, 422);
    assert.notEqual((await gonder(yonetici, [])).statusCode, 200);
    assert.equal((await satir('logo_giden', 'siparis', 1))?.sonraki, null, 'reddedilen istek hiçbir satırı değiştirmez');
  });

  test('3313 Test T1: fiş kuyruğunda duran fiş sırayı tutmaz; sınır 1 iken arkadaki bekleyen fiş seçilir', async () => {
    await vt().sorgu(`INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no, bekleyen_degisiklik) VALUES ('sarf-fisi', 6, 1)`);
    const kuyruk = await vt().tx((db) => malzemeFisiKuyrugu(db, { otomatik: ['sarf-fisi'], elle: [], sinir: 1 }));
    assert.deepEqual(kuyruk, [{ tur: 'sarf-fisi', id: 6 }], 'duran 5 numara değil, bekleyen 6 numara');
  });

  test('3313 Test T3: duran fiş değişince (fisIsaretle) yeniden sıraya girer ve kuyruğa gelir; deneme geçmişi kalır', async () => {
    const once = await vt().tx((db) => malzemeFisiKuyrugu(db, { otomatik: ['sarf-fisi'], elle: [], sinir: 10 }));
    assert.deepEqual(once, [], 'duran fiş kuyrukta değil');
    await vt().tx((db) => fisIsaretle(db, 'sarf-fisi', 5));
    const sonra = await satir('logo_malzeme_fisi_giden', 'sarf-fisi', 5);
    assert.notEqual(sonra?.sonraki, null, 'sıraya girdi');
    assert.equal(sonra?.sonuc, 'reddedildi', 'son sonuç geçmiş olarak kalır');
    assert.equal(sonra?.deneme, 1);
    assert.deepEqual(await vt().tx((db) => malzemeFisiKuyrugu(db, { otomatik: ['sarf-fisi'], elle: [], sinir: 10 })), [{ tur: 'sarf-fisi', id: 5 }]);
  });
});
