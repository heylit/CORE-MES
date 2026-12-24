import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { DevreyeFisi, EmirFisleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { devreyeStokGeriAl, devreyeStokGeriAlmaHesabi, devreyeStokYaz, emirlerinMalzemeFisleri, logoIcinMalzemeFisleri, malzemeFisiDegisiklikleri } from '../stok/disari.ts';
import { emirlerinProjeleri } from '../uretim-emirleri/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { devreyeFisiIstegindenVazgec, fisDegisiklikleriniAl, gidenIzleme, malzemeFisiTuru, stokMalzemeFisiKaynagi, yeniSurecBellegi } from './servis.ts';
import type { StokFisKaynaklari } from './servis.ts';
import { istekliNiyetYaz } from './sorgular.ts';

// 4760 D4: devreye alma fişleri gerçek stok akışı ve sahte köprüyle. Fiş kişi göndermeden Logo'ya gitmez. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const KAYNAKLAR: StokFisKaynaklari = { degisiklikler: malzemeFisiDegisiklikleri, fisler: logoIcinMalzemeFisleri, emirFisleri: emirlerinMalzemeFisleri, emirProjeleri: emirlerinProjeleri };

describe('devreye alma fişi ve Logo (4760, gerçek PostgreSQL, sahte köprü)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let bellek = yeniSurecBellegi();
  // saat-serbest: gönderim sırası ve bekleme veritabanının gerçek saatiyle kurulur; test turları o andan ileriye yürütür.
  let simdi = Date.now() + 3600_000;
  const an = (): Date => new Date(simdi); // saat-serbest: yukarıdaki an
  const c = { yonetici: '', okuyan: '' };
  let kisi = 0;
  let istasyon = 0;
  let konum = 0;
  let tip = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) } });
  async function tamam<T>(yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const r = await istek(c.yonetici, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  }
  const ayar = (anahtar: string, deger: boolean | string) => tamam('POST', `/ayarlar/${anahtar}/degistir`, { deger });
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  }
  // Logo'dan okunmuş kart listesinde olan kart Logo'da sayılır.
  const kartAc = async (tur: string): Promise<{ no: number; kod: string }> => {
    sayac += 1;
    const k = (await o().sahip.tek<{ no: number; kod: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'ORL-', $3, 'aktif', $4, $5, $5, false) RETURNING no, stok_kodu AS kod`,
      [`orl-${String(sayac)}`, tur, sayac, JSON.stringify({ id: `orl-${String(sayac)}`, com: { ad: `ORN kart ${String(sayac)}`, birim: 'adet' } }), kisi]))!;
    await logoyaKoy(k.kod);
    return k;
  };
  const logoyaKoy = (kod: string) => o().sahip.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, ad, aktif, son_okuma) VALUES ($2, $1, 'ORN', true, now())", [kod, (sayac += 1)]);

  interface Alma { emir: number; id: number; hm: { no: number; kod: string }; urun: { no: number; kod: string } }
  // Bir emir ve devreye alması: 50 hammadde düşülür, 20 bitmiş parça girer, 4 ara parça girer.
  async function devreyeAl(): Promise<Alma> {
    const hm = await kartAc('hammadde');
    const urun = await kartAc('mamul');
    const emir = (await o().sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, malzeme_no, acan_id) VALUES ('ORN-P', 'ORN parça', 500, $1, $2) RETURNING id", [urun.no, kisi]))!.id;
    const isEmri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, 1, 10, $2, 'ORN adım', $3) RETURNING id", [emir, tip, istasyon]))!.id;
    await tamam('POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm.no, miktar: '100', konumId: konum }] });
    const statu = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'ORN beklemeli', $2, '#112233', 'YM') RETURNING id", [String(urun.no), `orn-${String(isEmri)}`]))!.id;
    const id = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, hammadde, kalan, gecmis_adet, bitmis_karari, bitmis_soruldu) VALUES ($1, $2, 'ORN', 'dus', false, 100, 'gir', true) RETURNING id", [emir, kisi]))!.id;
    const kaynak = (await o().sahip.tek<{ parti: number | null }>('SELECT parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1', [hm.no]))!;
    const ortak = { kod: null, ad: null, birim: null };
    await o().vt.tx((db) => devreyeStokYaz(db, {
      uretimEmriId: emir, devreyeAlmaId: id, kisiId: kisi,
      girdiler: [{
        ...ortak, isEmriId: isEmri, malzemeId: hm.no, onerilen: 100, adet: 100, ihtiyac: '50', verilen: '0', miktar: '50', adaylar: [], eksik: null, sonSayim: null, acilisGirisi: null, engel: null,
        kaynaklar: [{ konumId: konum, konum: 'ORN', partiId: kaynak.parti, lotNo: null, eldeki: '100', malzemeId: hm.no, statuId: null, miktar: '50' }],
      }],
      onler: [{ ...ortak, isEmriId: isEmri, oncekiOpNo: 10, fason: false, malzemeId: urun.no, statuId: statu, istasyonId: istasyon, statuAd: null, yon: 'eksik', onerilen: 4, adet: 4, miktar: '4', olmali: 4, var: 0, konum: null, kaynaklar: [], yetmeyen: null, uyarilar: [], engel: null }],
      bitmis: { isEmriId: isEmri, malzemeId: urun.no, istasyonId: istasyon, onerilen: 20, adet: 20, girilmis: 0, miktar: '20', konumId: konum, konum: null, engel: null },
    }));
    return { emir, id, hm, urun };
  }
  const fisler = (a: Alma) => tamam<EmirFisleriCevabi>('GET', `/stok/uretim-emirleri/${String(a.emir)}/fisler`);
  const fis = async (a: Alma, tur: DevreyeFisi['tur'] = 'devreye_sarf'): Promise<DevreyeFisi> => (await fisler(a)).devreyeFisleri.find((f) => f.tur === tur)!;
  const komut = (f: DevreyeFisi, islem: 'gonder' | 'vazgec', cerez = c.yonetici) => istek(cerez, 'POST', `/stok/devreye-fisleri/${String(f.id)}/${islem}`, { surum: f.surum });
  const gonder = async (a: Alma, tur: DevreyeFisi['tur'] = 'devreye_sarf'): Promise<DevreyeFisi> => {
    const r = await komut(await fis(a, tur), 'gonder');
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  const hareketi = async (a: Alma, tur: DevreyeFisi['tur'] = 'devreye_sarf'): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `SELECT h.id::int AS id FROM stok_hareketi h JOIN stok_malzeme_fisi_hareketi b ON b.hareket_id = h.id JOIN stok_malzeme_fisi f ON f.id = b.fis_id
      WHERE f.devreye_alma_id = $1 AND f.tur = $2 AND h.tur <> 'geri_alma' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [a.id, tur]))!.id;
  const duzelt = async (a: Alma, miktar: string, tur: DevreyeFisi['tur'] = 'devreye_sarf') => istek(c.yonetici, 'POST', `/stok/devreye-hareketleri/${String(await hareketi(a, tur))}/duzelt`, { miktar, kaynak: null, gerekce: 'ORN düzeltme' });
  // Logo işinin turları, iş bitene kadar. Yalnız malzeme fişi istekleri döner.
  const turla = async (kac = 8): Promise<string[]> => {
    const once = kopru.istekler.length;
    const kaynak = stokMalzemeFisiKaynagi(KAYNAKLAR);
    for (let i = 0; i < kac; i += 1) {
      simdi += 1000;
      await malzemeFisiTuru(o().vt, { kopru: kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 400 }), bellek, saat: an, kaynak });
    }
    return kopru.istekler.slice(once).map((i) => `${i.yontem} ${i.yol.replace('/api/MaterialSlip/', '')}`);
  };
  const giden = (f: DevreyeFisi) => o().sahip.tek<{ istek: boolean; niyet: boolean; kayit: string | null }>(
    "SELECT istek_bekliyor AS istek, niyet_zamani IS NOT NULL AS niyet, logo_kayit_no AS kayit FROM logo_malzeme_fisi_giden WHERE belge_no = $1 AND belge_turu LIKE 'devreye-%'", [f.id]);
  const miktarlar = (i: number) => (kopru.malzemeFisleri[i]!.govde as { TRANSACTIONS: { QUANTITY: unknown }[] }).TRANSACTIONS.map((t) => Number(t.QUANTITY));

  before(async () => {
    ortam = await testVeritabaniKur('logo_devreye_fisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'ldf-yonetici', parola: PAROLA }));
    const okuyan = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN okuyan', kullaniciAdi: 'ldf-okuyan', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_okuyan', 'ORN okuyan')");
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.stok' FROM rol WHERE kod = 'orn_okuyan'");
    await ortam.sahip.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'orn_okuyan') WHERE kisi_id = $1", [okuyan]);
    c.yonetici = await giris('ldf-yonetici');
    c.okuyan = await giris('ldf-okuyan');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORL-', 0)");
    const merkez = await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORN-LM', ad: 'ORN merkez', aciklama: null });
    istasyon = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: 'ORN-LI', ad: 'ORN istasyon', isMerkeziId: merkez.id })).id;
    konum = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [istasyon]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNLT', 'ORN tip', 'TAL') RETURNING id"))!.id;
    await malKabulAlaniCiz(ortam.vt);
    await ayar('logo.baglanti', true);
    await ayar('logo.malzeme-fisi-gonderimi', true);
    // Sarf ve üretimden giriş kendiliğinden gider; devreye alma fişi buna rağmen gitmemelidir.
    await ayar('logo.malzeme-fisi-sarf', 'otomatik');
    await ayar('logo.malzeme-fisi-uretim-girisi', 'otomatik');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });
  // Önceki testin gönderimleri bu testin turlarına karışmaz.
  beforeEach(async () => {
    kopru = await sahteKopruAc();
    bellek = yeniSurecBellegi();
    await o().sahip.sorgu('DELETE FROM logo_malzeme_fisi_giden');
    await o().sahip.sorgu('UPDATE stok_malzeme_fisi SET gonderim_istegi = NULL, gonderim_isteyen_kisi_id = NULL');
  });
  afterEach(async () => { await kopru.kapat(); });

  test('T41, kabul 12: Logo işi koşar, sarf ayarı otomatikken bile hammadde, bitmiş parça ve ara parça fişi gitmez; fişler nedenini yazar', async () => {
    const a = await devreyeAl();
    assert.deepEqual(await turla(), []);
    const l = (await fisler(a)).devreyeFisleri;
    assert.deepEqual(l.map((f) => [f.tur, f.logo.durum, f.gonderilebilir, f.vazgecilebilir]).sort(), [
      ['devreye_ara', 'gonderilmez', false, false], ['devreye_giris', 'gonderilmez', true, false], ['devreye_sarf', 'gonderilmez', true, false],
    ]);
    assert.match(l.find((f) => f.tur === 'devreye_ara')!.logo.neden ?? '', /karşılığı yok/);
    // Ara parça fişi uçtan da gönderilemez.
    assert.equal((await komut(l.find((f) => f.tur === 'devreye_ara')!, 'gonder')).statusCode, 409);
    assert.deepEqual((await gidenIzleme(o().vt, an())).belgeler, []);
  });

  test('T42, kabul 13: gönderilen fiş doğru uçtan, kendi satırıyla bir kez gider; ikinci basış ve sonraki turlar ikinci fiş açmaz; bitmiş parça da gider', async () => {
    const a = await devreyeAl();
    const f = await fis(a);
    const [ilk, ikinci] = await Promise.all([komut(f, 'gonder'), komut(f, 'gonder')]);
    assert.deepEqual([ilk.statusCode, ikinci.statusCode].sort(), [200, 409]);
    assert.deepEqual([(await fis(a)).logo.durum, (await fis(a)).gonderilebilir, (await fis(a)).vazgecilebilir, (await fis(a)).istekBekliyor], ['bekliyor', false, true, true]);
    assert.equal((await komut(await fis(a), 'gonder')).statusCode, 409, 'sıradaki fiş');
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    assert.deepEqual([kopru.malzemeFisleri[0]!.no, miktarlar(0)], [f.no, [50]]);
    const g = await fis(a);
    assert.deepEqual([g.logo.durum, g.logo.kayitNo !== null, g.gonderilebilir, g.vazgecilebilir, g.logodaEski, g.istekBekliyor], ['gonderildi', true, false, false, false, false]);
    assert.equal((await komut(g, 'gonder')).statusCode, 409, 'değişmemiş fiş yeniden gönderilmez');
    await gonder(a, 'devreye_giris');
    assert.deepEqual(await turla(), ['POST AddProductionEntry']);
    assert.deepEqual(miktarlar(1), [20]);
  });

  test('T42: sonucu bilinmeyen gönderimde ikinci istek kendiliğinden gitmez; fiş hatayı yazar', async () => {
    const a = await devreyeAl();
    await gonder(a);
    kopru.senaryo = 'zaman-asimi';
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    kopru.senaryo = 'basari';
    simdi += 48 * 3600_000;
    assert.deepEqual(await turla(), []);
    const f = await fis(a);
    assert.deepEqual([f.logo.durum, f.vazgecilebilir], ['hata', false]);
    assert.match(f.logo.neden ?? '', /bilinmiyor\. Yeniden göndermeden önce Logo'da bu numarayla fiş var mı bakın\.$/);
    // Gitmiş olabilir: düzeltme ve vazgeçme durur, geri alma uyarır ama durmaz.
    const d = await duzelt(a, '40');
    assert.equal(d.statusCode, 409, d.body);
    assert.match(d.body, /gidip gitmediği belli değil/);
    const h = await o().vt.tx((db) => devreyeStokGeriAlmaHesabi(db, { devreyeAlmaId: a.id, almaZamani: new Date(0).toISOString() }));
    assert.deepEqual(h.engeller, []);
    assert.ok(h.uyarilar.some((x) => x.includes(f.no) && x.includes('kontrol edin')), h.uyarilar.join());
    await o().vt.tx((db) => devreyeStokGeriAl(db, { devreyeAlmaId: a.id, uretimEmriId: a.emir, almaZamani: new Date(0).toISOString(), kisiId: kisi, aciklama: 'ORN geri alma' }));
    assert.deepEqual((await fis(a)).satirlar.map((x) => x.miktar).filter((m) => m !== '0'), []);
  });

  test('Logo\'daki fiş düzeltilince Logo işi koşmadan da eski görünür ve yeniden gönderilebilir', async () => {
    const a = await devreyeAl();
    await gonder(a);
    await turla();
    assert.equal((await duzelt(a, '40')).statusCode, 200);
    const f = await fis(a);
    assert.deepEqual([f.logodaEski, f.gonderilebilir, f.istekBekliyor], [true, true, false]);
  });

  test('T43: vazgeçilen fişin kutudaki isteği de kapanır ve tur istek atmaz; yeniden gönderilebilir; niyet yazılmışsa 409', async () => {
    const a = await devreyeAl();
    // Kutuya girmeden vazgeçme.
    await gonder(a);
    assert.equal((await komut(await fis(a), 'vazgec')).statusCode, 200);
    assert.deepEqual(await turla(), []);
    // Kutuya girdikten sonra vazgeçme.
    await gonder(a);
    await o().vt.tx((db) => fisDegisiklikleriniAl(db, KAYNAKLAR));
    assert.deepEqual(await giden(await fis(a)), { istek: true, niyet: false, kayit: null });
    const v = await komut(await fis(a), 'vazgec');
    assert.equal(v.statusCode, 200, v.body);
    assert.equal((v.json() as DevreyeFisi).logo.durum, 'gonderilmez');
    assert.deepEqual(await giden(await fis(a)), { istek: false, niyet: false, kayit: null });
    assert.deepEqual((await gidenIzleme(o().vt, an())).belgeler, [], 'vazgeçilen fiş bekleyen belge değildir');
    assert.deepEqual(await turla(), []);
    // Niyet yazılmış: artık vazgeçilmez, fiş gider.
    await gonder(a);
    await turla(1);
    assert.deepEqual([(await giden(await fis(a)))?.niyet, (await fis(a)).vazgecilebilir], [true, false]);
    const pencere = await o().vt.tx((db) => devreyeStokGeriAlmaHesabi(db, { devreyeAlmaId: a.id, almaZamani: new Date(0).toISOString() }));
    assert.deepEqual(pencere.engeller, [`${(await fis(a)).no} fişi şu an Logo'ya gidiyor; sonucu belli olunca geri alın.`]);
    const gec = await komut(await fis(a), 'vazgec');
    assert.equal(gec.statusCode, 409);
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    assert.equal(kopru.malzemeFisleri.length, 1);
  });

  test('T68: vazgeçme ile niyet yazımı aynı anda: hangisi önce olursa olsun yalnız biri geçer, sahipsiz niyet kalmaz', async () => {
    const a = await devreyeAl();
    const f = await gonder(a);
    const { istek: zaman } = (await o().sahip.tek<{ istek: string }>("SELECT to_json(gonderim_istegi)#>>'{}' AS istek FROM stok_malzeme_fisi WHERE id = $1", [f.id]))!;
    const vazgec = (db: Parameters<typeof devreyeFisiIstegindenVazgec>[0]) => devreyeFisiIstegindenVazgec(db, { tur: 'devreye_sarf', id: f.id, istek: zaman, logodakiDurur: true });
    const niyet = (db: Parameters<typeof istekliNiyetYaz>[0]) => istekliNiyetYaz(db, 'devreye-sarf', f.id, an());
    for (const [ad, once, sonra, beklenen] of [['önce vazgeçme', vazgec, niyet, { istek: false, niyet: false, kayit: null }], ['önce niyet', niyet, vazgec, { istek: true, niyet: true, kayit: null }]] as const) {
      await o().sahip.sorgu('DELETE FROM logo_malzeme_fisi_giden');
      await o().sahip.sorgu("INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no, bekleyen_degisiklik, son_istek, istek_bekliyor) VALUES ('devreye-sarf', $1, 1, $2, true)", [f.id, zaman]);
      const { ikinci } = await o().sahip.tx(async (db) => {
        assert.equal(await once(db), true, ad);
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        const bekleyen = o().vt.tx(sonra);
        await kilitteBekleyenler(o().sahip, pid, 1);
        return { ikinci: () => bekleyen };
      });
      assert.equal(await ikinci(), false, ad);
      assert.deepEqual(await giden(f), beklenen, ad);
    }
  });

  test('T44, kabul 14: Logo’daki fiş düzeltilince kişi basmadan istek gitmez; basınca silinir, aynı numarayla yeni miktarla açılır', async () => {
    const a = await devreyeAl();
    await gonder(a);
    await turla();
    assert.equal((await duzelt(a, '45')).statusCode, 200);
    assert.deepEqual(await turla(), []);
    const f = await fis(a);
    assert.deepEqual([f.logo.durum, f.logodaEski, f.gonderilebilir, f.satirlar.map((s) => Number(s.miktar))], ['bekliyor', true, true, [45]]);
    assert.match(f.logo.neden ?? '', /eski hâli var/);
    await gonder(a);
    assert.deepEqual(await turla(), [`DELETE Consumption/${f.no}`, 'POST AddConsumption']);
    assert.deepEqual([kopru.malzemeFisleri.length, kopru.malzemeFisleri[0]!.no, miktarlar(0)], [1, f.no, [45]]);
    assert.deepEqual([(await fis(a)).logo.durum, (await fis(a)).logodaEski], ['gonderildi', false]);
  });

  test('T45: Logo’ya gitmiş devreye alma geri alınınca pencere uyarır, Logo değişmez; basınca Logo’daki fiş silinir ve yenisi açılmaz', async () => {
    const a = await devreyeAl();
    await gonder(a);
    await turla();
    const no = (await fis(a)).no;
    const h = await o().vt.tx((db) => devreyeStokGeriAlmaHesabi(db, { devreyeAlmaId: a.id, almaZamani: new Date(0).toISOString() }));
    assert.deepEqual([h.engeller, h.uyarilar], [[], [`${no}: Logo'daki fiş durur; geri aldıktan sonra fişten güncelleyin.`]]);
    await o().vt.tx((db) => devreyeStokGeriAl(db, { devreyeAlmaId: a.id, uretimEmriId: a.emir, almaZamani: new Date(0).toISOString(), kisiId: kisi, aciklama: 'ORN geri alma' }));
    assert.deepEqual(await turla(), []);
    const f = await fis(a);
    assert.deepEqual([f.satirlar, f.logodaEski, f.gonderilebilir], [[], true, true]);
    await gonder(a);
    assert.deepEqual(await turla(), [`DELETE Consumption/${no}`]);
    assert.equal(kopru.malzemeFisleri.length, 0);
    assert.deepEqual([(await fis(a)).logo.durum, (await fis(a)).gonderilebilir], ['gonderilmez', false]);
    assert.deepEqual(await turla(), []);
  });

  test('T55: gönder denmiş ama gitmemiş fiş düzeltilirse istek kapanır, eski miktar gitmez; yeniden basınca yenisi gider; niyet yazılmışsa düzeltme 409', async () => {
    const a = await devreyeAl();
    await gonder(a);
    await o().vt.tx((db) => fisDegisiklikleriniAl(db, KAYNAKLAR));
    assert.equal((await duzelt(a, '45')).statusCode, 200);
    assert.deepEqual(await turla(), []);
    assert.equal((await fis(a)).logo.durum, 'gonderilmez');
    await gonder(a);
    await turla(1);
    const r = await duzelt(a, '44');
    assert.equal(r.statusCode, 409, r.body);
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    assert.deepEqual(miktarlar(0), [45]);
  });

  test('T57: Logo’ya hiç gitmemiş, sonra geri alınmış almanın fişi gönderilemez; bekleyen istek geri almada kapanır', async () => {
    const a = await devreyeAl();
    await gonder(a);
    await o().vt.tx((db) => devreyeStokGeriAl(db, { devreyeAlmaId: a.id, uretimEmriId: a.emir, almaZamani: new Date(0).toISOString(), kisiId: kisi, aciklama: 'ORN geri alma' }));
    const f = await fis(a);
    assert.deepEqual([f.satirlar, f.gonderilebilir, f.vazgecilebilir, f.logo.durum], [[], false, false, 'gonderilmez']);
    assert.equal((await komut(f, 'gonder')).statusCode, 409);
    assert.deepEqual(await turla(), []);
  });

  test('T58: gönderme yetkisi olmayan 403; malzemenin Logo kartı yoksa neden fişte yazar ve istek yazılmaz; olağan fiş türü kapalıysa bu da kapalıdır', async () => {
    const a = await devreyeAl();
    for (const islem of ['gonder', 'vazgec'] as const) assert.equal((await komut(await fis(a), islem, c.okuyan)).statusCode, 403, islem);
    await o().sahip.sorgu('DELETE FROM logo_malzeme_karti WHERE kod = $1', [a.hm.kod]);
    const f = await fis(a);
    assert.deepEqual([f.gonderilebilir, f.logo.neden?.includes(a.hm.kod)], [false, true]);
    assert.equal((await komut(f, 'gonder')).statusCode, 409);
    assert.equal((await o().sahip.tek<{ g: Date | null }>('SELECT gonderim_istegi AS g FROM stok_malzeme_fisi WHERE id = $1', [f.id]))?.g, null);
    await logoyaKoy(a.hm.kod);
    await ayar('logo.malzeme-fisi-sarf', 'kapali');
    assert.equal((await fis(a)).gonderilebilir, false);
    await ayar('logo.malzeme-fisi-sarf', 'otomatik');
    assert.equal((await fis(a)).gonderilebilir, true);
  });

  test('T42: Logo’nun reddettiği fiş yalnız kendi ekranından yeniden gönderilir; Logo giden listesinde düğmesi yoktur, ucu da almaz', async () => {
    const a = await devreyeAl();
    await gonder(a);
    kopru.senaryo = 'dogrulama';
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    const f = await fis(a);
    assert.deepEqual([f.logo.durum, f.gonderilebilir], ['hata', true]);
    assert.doesNotMatch(f.logo.neden ?? '', /var mı bakın/, 'reddedilen fiş Logo\'da yoktur');
    const [b] = (await gidenIzleme(o().vt, an(), ['sayfa.uretim-emirleri'])).belgeler;
    assert.deepEqual([b?.kayit?.no, b?.kayit?.yol], [f.no, `/uretim-emirleri/${String(a.emir)}?sekme=fisler`], '4947: fiş emrin Fişler sekmesinde açılır');
    assert.deepEqual([b?.belge, b?.no, b?.yenidenGonderilebilir, b?.kontrolEdilebilir], ['devreye-sarf', f.id, false, false]);
    assert.match(b?.neYapmali ?? '', /Fişler sekmesinde/);
    const r = await istek(c.yonetici, 'POST', '/logo/giden/yeniden-gonder', { belgeler: [{ belge: 'devreye-sarf', no: f.id, islem: 'gonder' }] });
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /Fişler sekmesinde/);
    kopru.senaryo = 'basari';
    simdi += 48 * 3600_000;
    assert.deepEqual(await turla(), []);
    await gonder(a);
    assert.deepEqual(await turla(), ['POST AddConsumption']);
    assert.equal((await fis(a)).logo.durum, 'gonderildi');
  });

  test('T41: gönderilen devreye alma fişi, kendinden önce açılmış olağan fişleri izlemeye alınmış göstermez', async () => {
    const a = await devreyeAl();
    const enBuyuk = async () => (await o().sahip.tek<{ id: number }>('SELECT en_buyuk_fis_id AS id FROM logo_malzeme_fisi_imleci'))!.id;
    await turla(1);
    const once = await enBuyuk();
    const f = await gonder(a, 'devreye_giris');
    assert.ok(f.id > once);
    await turla(1);
    assert.equal(await enBuyuk(), once);
  });

  test('T46: giden kutusu iki yeni belge türünü alır, bilinmeyeni almaz', async () => {
    const yaz = (tur: string) => o().sahip.sorgu('INSERT INTO logo_malzeme_fisi_giden (belge_turu, belge_no) VALUES ($1, 1)', [tur]);
    for (const tur of ['devreye-sarf', 'devreye-giris', 'sarf-fisi']) await yaz(tur);
    await assert.rejects(yaz('devreye-ara'), /logo_malzeme_fisi_giden_belge_turu/);
  });
});
