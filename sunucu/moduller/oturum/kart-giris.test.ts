import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { ENGEL_ILETISI, cihazEngelleriniSifirla, kisiEngelleriniKur } from '#cekirdek/cihaz-engeli.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uclariKaydet } from '#cekirdek/uc.ts';
import { hataYonetiminiKur, uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kisininPersonelKarti, personelKartiniKaldir, personelKartiVer } from '../nizamiye/disari.ts';
import { kimlikCozucu } from './disari.ts';
import { CIHAZ_CEREZI, HESAP_KILIDI_ESIGI } from './kurallar.ts';
import { oturumUclari } from './uclar.ts';

// Kart #1326, 1897 b: istasyonda kart tek başına girer, PIN sorulmaz. Kişi, kart ve cihaz adları uydurmadır.
const PAROLA = 'dogru-parola-1';
const PIN = '730514';
const YOL = '/api/oturum/kart-giris';

describe('istasyonda PIN\'siz kart girişi (gerçek PostgreSQL, saat elde)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let saatli: FastifyInstance;
  let saat = new Date();
  const ilerle = (sn: number): void => { saat = new Date(saat.getTime() + sn * 1000); };
  let yoneticiId = 0;
  let yoneticiCerezi = '';
  let istasyon = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const cerezAl = (cevap: LightMyRequestResponse): string => String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  const yonetici = (yol: string, payload: object) =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload, headers: { cookie: yoneticiCerezi, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });

  // Her test kendi operatörünü ve kartını kullanır: bekleme ve kilit kullanıcı adına bağlıdır. belirle false ise kişi geçici PIN'de kalır.
  async function kartliOperator(belirle = true): Promise<{ id: number; ad: string; kart: string; gecici: string }> {
    const ad = `kartli-${++sayac}`;
    const kart = `00041234${String(sayac).padStart(2, '0')}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, await rolId('operator'));
      await rolAl(db, yoneticiId, yeni, await rolId('yonetici'));
      return yeni;
    });
    // Geçici PIN sunucuda üretilir (4245 a); kendi PIN'iyle aynı çıkarsa yeniden istenir, sonuç rastgeleliğe bağlı kalmaz.
    let gecici = PIN;
    while (gecici === PIN) {
      const surum = (await vt().tek<{ surum: number }>('SELECT surum FROM kisi WHERE id = $1', [id]))!.surum;
      const verildi = await yonetici(`/kisiler/${id}/pin-ver`, { surum });
      assert.equal(verildi.statusCode, 200, verildi.body);
      gecici = (verildi.json() as { pin: string }).pin;
    }
    if (belirle) {
      const c = await app.inject({ method: 'POST', url: '/api/oturum/pin-belirle', payload: { kullaniciAdi: ad, geciciPin: gecici, yeniPin: PIN } });
      assert.equal(c.statusCode, 200, c.body);
    }
    await vt().tx((db) => personelKartiVer(db, yoneticiId, id, kart));
    return { id, ad, kart, gecici };
  }
  const kartGiris = (kart: string, cihaz: string | null = istasyon, ip = '10.8.0.1', oturum = '') =>
    saatli.inject({
      method: 'POST', url: YOL, payload: { kart }, remoteAddress: ip,
      ...(cihaz === null ? {} : { headers: { cookie: [`${CIHAZ_CEREZI}=${cihaz}`, oturum].filter(Boolean).join('; ') } }),
    });

  before(async () => {
    ortam = await testVeritabaniKur('oturum_kart');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    saatli = Fastify();
    hataYonetiminiKur(saatli);
    uclariKaydet(saatli, oturumUclari(() => saat), { vt: ortam.vt, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    yoneticiCerezi = cerezAl(cevap);
    const cihaz = await yonetici('/oturum/ortak-cihazlar', { ad: 'Deneme istasyon' });
    assert.equal(cihaz.statusCode, 200, cihaz.body);
    istasyon = String(cihaz.headers['set-cookie']).split(';')[0]!.slice(CIHAZ_CEREZI.length + 1);
  });
  after(async () => {
    await app?.close();
    await saatli?.close();
    await ortam?.kaldir();
  });

  test('ortak cihazda kayıtlı kart PIN\'siz oturum açar; kişisel cihazda kart yolu kapalı ve hiçbir şey yazılmaz', async () => {
    const kisi = await kartliOperator();
    const once = (await vt().tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM giris_denemesi'))!.sayi;
    const kisisel = await kartGiris(kisi.kart, null);
    assert.equal(kisisel.statusCode, 403);
    assert.match(kisisel.json().mesaj, /istasyon olarak kayıtlı cihazda/);
    assert.equal((await kartGiris(kisi.kart, 'x'.repeat(43))).statusCode, 403);
    assert.equal((await vt().tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM giris_denemesi'))!.sayi, once);

    const cevap = await kartGiris(` ${kisi.kart} `);
    assert.equal(cevap.statusCode, 200, cevap.body);
    assert.equal(cevap.json().kullanici.id, kisi.id);
    const oturum = await saatli.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezAl(cevap) } });
    assert.equal(oturum.json().kullanici.id, kisi.id);
  });

  test('PIN gövdede kabul edilmez; kayıtsız kart reddedilir ve kart numarası denetim kaydına girmez', async () => {
    const kisi = await kartliOperator();
    const pinli = await saatli.inject({
      method: 'POST', url: YOL, payload: { kart: kisi.kart, pin: PIN }, remoteAddress: '10.8.0.9', headers: { cookie: `${CIHAZ_CEREZI}=${istasyon}` },
    });
    assert.equal(pinli.statusCode, 400);
    const kayitsiz = await kartGiris('99999999');
    assert.equal(kayitsiz.statusCode, 401);
    assert.match(kayitsiz.json().mesaj, /Kart tanınmadı/);
    const metin = (await vt().tek<{ metin: string | null }>(
      "SELECT string_agg(govde::text, ' ') AS metin FROM denetim_kaydi WHERE yol = '/oturum/kart-giris'"))!.metin ?? '';
    assert.doesNotMatch(metin, new RegExp(`${kisi.kart}|99999999`));
  });

  test('kart ve kullanıcı adı yolu tek sayaçtır: kilitli hesap kartla da giremez', async () => {
    const kisi = await kartliOperator();
    for (let i = 0; i < HESAP_KILIDI_ESIGI; i += 1) {
      const c = await saatli.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: kisi.ad, pin: '111111' }, remoteAddress: `10.8.1.${String(i + 1)}` });
      assert.equal(c.statusCode, 401);
      ilerle(120);
    }
    const kartla = await kartGiris(kisi.kart, istasyon, '10.8.2.1');
    assert.equal(kartla.statusCode, 401);
    assert.match(kartla.json().mesaj, /Çok sayıda hatalı deneme/);
  });

  test('ilk PIN\'ini belirlememiş kişi, parolayla giren yönetici ve kartı kaldırılan kişi kartla giremez', async () => {
    const gecici = await kartliOperator(false);
    const c = await kartGiris(gecici.kart);
    assert.equal(c.statusCode, 401);
    assert.match(c.json().mesaj, /İlk PIN/);

    ilerle(120);
    await vt().tx((db) => personelKartiVer(db, yoneticiId, yoneticiId, 'ABCDEF01'));
    const yoneticiKarti = await kartGiris('ABCDEF01', istasyon, '10.8.3.1');
    assert.equal(yoneticiKarti.statusCode, 401);
    assert.match(yoneticiKarti.json().mesaj, /Kart tanınmadı/);

    const kisi = await kartliOperator();
    await vt().tx(async (db) => { await personelKartiniKaldir(db, yoneticiId, kisi.id, (await kisininPersonelKarti(db, kisi.id))!.surum); });
    assert.equal((await kartGiris(kisi.kart, istasyon, '10.8.3.2')).statusCode, 401);
  });

  test('oturum açıkken başka kart kişiyi değiştirir: öncekinin oturumu kapanır (1898 a); tanınmayan kart açık oturumu kapatmaz', async () => {
    const a = await kartliOperator();
    const b = await kartliOperator();
    const ilk = await kartGiris(a.kart, istasyon, '10.8.4.1');
    assert.equal(ilk.statusCode, 200, ilk.body);
    const aCerezi = cerezAl(ilk);
    const oturumu = async (cerez: string) =>
      (await saatli.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: `${CIHAZ_CEREZI}=${istasyon}; ${cerez}` } })).json().kullanici?.id ?? null;

    assert.equal((await kartGiris('99999999', istasyon, '10.8.4.2', aCerezi)).statusCode, 401);
    assert.equal(await oturumu(aCerezi), a.id);

    const ikinci = await kartGiris(b.kart, istasyon, '10.8.4.3', aCerezi);
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    assert.equal(ikinci.json().kullanici.id, b.id);
    assert.equal(await oturumu(aCerezi), null);
    assert.equal(await oturumu(cerezAl(ikinci)), b.id);
  });

  // 4119 kural 3 (Test1 D1, D2): kişi engeli kartla girişte ve ilk PIN belirlemede de aynı cevabı verir; hata işlemi geri alır.
  test('engelli kişi istasyonda kartla giremez ve ilk PIN\'ini belirleyemez (tek tip 403, oturum ve PIN yazılmaz)', async () => {
    const kartli = await kartliOperator();
    const pinsiz = await kartliOperator(false);
    const kod = 'G-0042';
    const bekleyen = { statusCode: 403, govde: { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${kod}` } };
    const oturumSayisi = async (id: number): Promise<number> => (await vt().tek<{ sayi: number }>('SELECT count(*)::int AS sayi FROM oturum WHERE kisi_id = $1', [id]))!.sayi;
    const once = [await oturumSayisi(kartli.id), await oturumSayisi(pinsiz.id)];
    kisiEngelleriniKur([{ kisiId: kartli.id, bitisMs: Date.now() + 60_000, kod }, { kisiId: pinsiz.id, bitisMs: Date.now() + 60_000, kod }]);
    try {
      const kart = await kartGiris(kartli.kart, istasyon, '10.8.4.1');
      assert.deepEqual({ statusCode: kart.statusCode, govde: kart.json() }, bekleyen);
      const pin = await app.inject({ method: 'POST', url: '/api/oturum/pin-belirle', payload: { kullaniciAdi: pinsiz.ad, geciciPin: pinsiz.gecici, yeniPin: PIN }, remoteAddress: '10.8.4.2' });
      assert.deepEqual({ statusCode: pin.statusCode, govde: pin.json() }, bekleyen);
      assert.deepEqual([await oturumSayisi(kartli.id), await oturumSayisi(pinsiz.id)], once);
    } finally {
      cihazEngelleriniSifirla();
    }
    // Engel kalkınca geçici PIN hâlâ geçerlidir: reddedilen istek PIN'i değiştirmemişti.
    const sonra = await app.inject({ method: 'POST', url: '/api/oturum/pin-belirle', payload: { kullaniciAdi: pinsiz.ad, geciciPin: pinsiz.gecici, yeniPin: PIN }, remoteAddress: '10.8.4.2' });
    assert.equal(sonra.statusCode, 200, sonra.body);
    assert.equal((await kartGiris(kartli.kart, istasyon, '10.8.4.1')).statusCode, 200);
  });
});
