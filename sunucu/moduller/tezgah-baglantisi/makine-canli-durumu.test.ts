import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { MakineCanliDurumlariCevabi, PanoOzetiCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirDevam, emirDuraklat, emirDurdur, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { aralikSaniye } from './servis.ts';

// Kart 4970: ana sayfadaki makine kartları. Gerçek PostgreSQL ve gerçek kablolama; makine, emir ve kişi adları uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('makinelerin canlı durumu (kart 4970, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let ids = { tip: 0, urun: 0, rev: 0, proje: 0, istasyon: 0, neden: 0 };
  let sira = 0;
  const cerez = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const giris = async (ad: string) => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
  };
  const oku = (yol: string, kim = 'yonetici') => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez.get(kim) ?? '' } });
  const liste = async () => (await oku('/makine-canli-durumlari')).json<MakineCanliDurumlariCevabi>().durumlar;
  const durum = async (makineId: number) => (await liste()).find((d) => d.makineId === makineId)?.durum;
  const makineAc = () => { sira += 1; return tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ORN-CD-${String(sira)}`, 'ORN tezgah', ids.istasyon]); };
  const elle = (makineId: number, d: string, aciklama: string | null = null) => o().sahip.sorgu(
    `INSERT INTO istasyonlar_makine_durumu (makine_id, durum, aciklama, degistiren_kisi_id) VALUES ($1, $2, $3, $4)`, [makineId, d, aciklama, yonetici.id]);
  async function emirAc(makineId: number): Promise<{ emir: number; is: number }> {
    const e = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: ids.urun, adet: 10, teslim: null, kaynakRotaRevizyonId: ids.rev, projeId: ids.proje, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: ids.tip, kaynak: { tur: 'makine', id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    return { emir: e.uretimEmriId, is: e.isEmriIdleri[0]! };
  }
  const baslat = async (makineId: number) => {
    const e = await emirAc(makineId);
    await o().vt.tx((db) => emirBaslat(db, yonetici, e.emir, [makineId], undefined, e.is));
    return e;
  };

  before(async () => {
    ortam = await testVeritabaniKur('makine_canli');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, kisi)))!;
    await giris('yonetici');
    const rol = await tek("INSERT INTO rol (kod, ad) VALUES ('gecici_finans', 'Deneme finans') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'finans.oku')", [rol]);
    const yoneticiRolu = await tek("SELECT id FROM rol WHERE kod = 'yonetici'");
    await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Finans', kullaniciAdi: 'finansci', parola: PAROLA });
      await rolAta(db, kisi, yeni, rol);
      await rolAl(db, kisi, yeni, yoneticiRolu);
    });
    await giris('finansci');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-P-', 0) ON CONFLICT (onek) DO NOTHING");
    const urun = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-p-1', 'mamul', 'ORN-P-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-p-1', com: { ad: 'Deneme mamul' } }), kisi]))!.no;
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('CDM', 'Deneme Merkezi') RETURNING id");
    ids = {
      urun,
      proje: await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.CD', 'Deneme proje', $1) RETURNING id", [kisi]),
      tip: await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('CD-T', 'Deneme tipi', 'TAL') RETURNING id"),
      rev: await tek("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urun, kisi]),
      istasyon: await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('CDI', 'Deneme İstasyonu', $1) RETURNING id", [merkez]),
      neden: await tek("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('CD-D', 'Deneme duruşu', 'plansiz', 990) RETURNING id"),
    };
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('iş başlayınca çalışıyor, duraklatılınca ve durdurulunca duruyor, sürünce yine çalışıyor, bitince boş', async () => {
    const m = await makineAc();
    assert.equal(await durum(m), 'bos');
    const e = await baslat(m);
    assert.equal(await durum(m), 'calisiyor');
    await o().vt.tx((db) => emirDuraklat(db, yonetici, e.emir, undefined, e.is));
    assert.equal(await durum(m), 'duruyor');
    await o().vt.tx((db) => emirDevam(db, yonetici, e.emir, undefined, undefined, e.is));
    assert.equal(await durum(m), 'calisiyor');
    await o().vt.tx((db) => emirDurdur(db, yonetici, e.emir, ids.neden, undefined, e.is));
    assert.equal(await durum(m), 'duruyor');
    await o().vt.tx((db) => emirDevam(db, yonetici, e.emir, undefined, undefined, e.is));
    await o().vt.tx((db) => emirBitir(db, yonetici, e.emir, undefined, undefined, e.is));
    assert.equal(await durum(m), 'bos');
  });

  test('durdurulan iş sürdürülmeden bitirilir ya da emri başka yoldan kapanırsa makine boş', async () => {
    const m = await makineAc();
    const e = await baslat(m);
    await o().vt.tx((db) => emirDurdur(db, yonetici, e.emir, ids.neden, undefined, e.is));
    assert.equal(await durum(m), 'duruyor');
    await o().vt.tx((db) => emirBitir(db, yonetici, e.emir, undefined, undefined, e.is));
    assert.equal(await durum(m), 'bos');
    // Başlamış emir ekrandan iptal edilmez; adımı ya da emri olaysız kapanan (birleşen kol, elle düzeltme) kayıtta son olay "durdur" kalır.
    for (const [kapat, kim] of [
      ["UPDATE uretim_emirleri_is_emri SET durum = 'iptal', bitis = now() WHERE id = $1", 'is'], ["UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", 'emir'],
    ] as const) {
      const b = await makineAc();
      const x = await baslat(b);
      await o().vt.tx((db) => emirDurdur(db, yonetici, x.emir, ids.neden, undefined, x.is));
      assert.equal(await durum(b), 'duruyor');
      await o().sahip.sorgu(kapat, [x[kim]]);
      assert.equal(await durum(b), 'bos', kapat);
    }
  });

  test('işi duran makinede yeni iş başlarsa çalışıyor; o iş bitince makinede duran iş görünür: duruyor', async () => {
    const m = await makineAc();
    const ilk = await baslat(m);
    await o().vt.tx((db) => emirDurdur(db, yonetici, ilk.emir, ids.neden, undefined, ilk.is));
    const ikinci = await baslat(m);
    assert.equal(await durum(m), 'calisiyor');
    await o().vt.tx((db) => emirBitir(db, yonetici, ikinci.emir, undefined, undefined, ikinci.is));
    assert.equal(await durum(m), 'duruyor');
  });

  test('duran iş başka makinede sürerse ilk makine boş kalır, orada yeniden dururken de', async () => {
    const [a, b] = [await makineAc(), await makineAc()];
    const e = await baslat(a);
    await o().vt.tx((db) => emirDurdur(db, yonetici, e.emir, ids.neden, undefined, e.is));
    await o().vt.tx((db) => emirDevam(db, yonetici, e.emir, [b], undefined, e.is));
    assert.deepEqual([await durum(a), await durum(b)], ['bos', 'calisiyor']);
    await o().vt.tx((db) => emirDuraklat(db, yonetici, e.emir, undefined, e.is));
    assert.deepEqual([await durum(a), await durum(b)], ['bos', 'duruyor']);
  });

  test('işi olmayan tezgâh taze "çalışıyor" okumasıyla çalışır; eski okuma, bekleyen ve eşlenmemiş tezgâh saymaz', async () => {
    const m = await makineAc();
    const okuma = (cihaz: string, d: string, saniyeOnce: number) => o().sahip.sorgu(
      `INSERT INTO tezgah_okuma (cihaz_adi, durum, ogeler, okundu) VALUES ($1, $2, '[]', now() - make_interval(secs => $3))
       ON CONFLICT (cihaz_adi) DO UPDATE SET durum = EXCLUDED.durum, okundu = EXCLUDED.okundu`, [cihaz, d, saniyeOnce]);
    await okuma('ORN-CD-CIHAZ', 'calisiyor', 0);
    assert.equal(await durum(m), 'bos', 'eşleme yok');
    await o().sahip.sorgu("INSERT INTO tezgah_makine_esleme (cihaz_adi, makine_id, degistiren_kisi_id) VALUES ('ORN-CD-CIHAZ', $1, $2)", [m, yonetici.id]);
    assert.equal(await durum(m), 'calisiyor');
    await okuma('ORN-CD-CIHAZ', 'calisiyor', 3 * await o().vt.tx(aralikSaniye));
    assert.equal(await durum(m), 'bos', 'eski okuma');
    await okuma('ORN-CD-CIHAZ', 'bekliyor', 0);
    assert.equal(await durum(m), 'bos');
    const e = await baslat(m);
    await o().vt.tx((db) => emirDurdur(db, yonetici, e.emir, ids.neden, undefined, e.is));
    assert.equal(await durum(m), 'duruyor');
    await okuma('ORN-CD-CIHAZ', 'calisiyor', 0);
    assert.equal(await durum(m), 'calisiyor', 'terminalde duran işte de tezgâh dönüyor');
  });

  test('SmartES okuması: eşlenmiş kod ve taze "çalışıyor" sayılır, 5 dakikadan eski okuma sayılmaz', async () => {
    const m = await makineAc();
    await o().sahip.sorgu("INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('makine', $1, 'ORN-S1', $2)", [m, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO smartes_makine_durumu (makine_kodu, smartes_makine_id, durum, durum_baslangic, okundu) VALUES ('ORN-S1', 1, 'calisiyor', now(), now()), ('ORN-S2', 2, 'calisiyor', now(), now())");
    assert.equal(await durum(m), 'calisiyor');
    await o().sahip.sorgu("UPDATE smartes_makine_durumu SET durum = 'bekliyor'");
    assert.equal(await durum(m), 'bos', 'taze ama duran makine');
    await o().sahip.sorgu("UPDATE smartes_makine_durumu SET durum = 'calisiyor', okundu = now() - interval '6 minutes'");
    assert.equal(await durum(m), 'bos');
  });

  test('elle girilen arıza ve bakım süren işin üstündedir, açıklaması gelir; elle "çalışır" boş makineyi çalıştırmaz; pasif makine listede yoktur; sayılar listeyle aynı', async () => {
    const [arizali, bakimda, calisir, pasif] = [await makineAc(), await makineAc(), await makineAc(), await makineAc()];
    await baslat(arizali);
    await elle(arizali, 'ariza', 'ORN mil');
    await elle(bakimda, 'bakim');
    await elle(calisir, 'calisir', 'ORN not');
    await o().sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [pasif]);
    const l = await liste();
    const satir = (id: number) => l.find((d) => d.makineId === id);
    assert.deepEqual([satir(arizali), satir(bakimda), satir(calisir), satir(pasif)], [
      { makineId: arizali, durum: 'ariza', aciklama: 'ORN mil' }, { makineId: bakimda, durum: 'bakim', aciklama: null }, { makineId: calisir, durum: 'bos', aciklama: null }, undefined,
    ]);
    const ozet = (await oku('/istasyonlar/pano-ozeti')).json<PanoOzetiCevabi>().makine;
    const say = (d: string) => l.filter((x) => x.durum === d).length;
    assert.deepEqual(ozet, { toplam: l.length, calisiyor: say('calisiyor'), duruyor: say('duruyor'), bos: say('bos'), ariza: say('ariza'), bakim: say('bakim') });
  });

  test('yetki: makine durumunu okuyamayan canlı durumu da okuyamaz', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/makine-canli-durumlari' })).statusCode, 401);
    assert.equal((await oku('/makine-canli-durumlari', 'finansci')).statusCode, 403);
  });
});
