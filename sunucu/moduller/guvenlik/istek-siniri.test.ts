import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { ISTEK_SINIRI, ISTEK_SINIRI_ILETISI, istekSiniriniSifirla } from '#cekirdek/istek-siniri.ts';
import { cihazEngelleriniSifirla } from '#cekirdek/cihaz-engeli.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { engelListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Engel } from '#paylasilan/sozlesme/guvenlik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { olayYazicisiniKur, taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: unknown }

// 4119 a kural 4: genel istek hızı sınırı. Gerçek PostgreSQL, gerçek kapı ve uç katmanı, gerçek tarama.
describe('guvenlik: genel istek hızı sınırı (4119 kural 4)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let ikinciCerez = '';
  const olaylar: string[] = [];
  let olayGeriAl: () => void = () => undefined;
  let ipSayaci = 0;
  const yeniIp = (): string => { ipSayaci += 1; return `10.68.${ipSayaci >> 8}.${ipSayaci & 255}`; };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek(yontem: 'GET' | 'POST', yol: string, ip: string, secenek: { cerez?: string; govde?: unknown } = {}): Promise<Cevap> {
    const basliklar: Record<string, string> = secenek.cerez === undefined ? {} : { cookie: secenek.cerez };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: ip, ...(secenek.govde === undefined ? {} : { payload: secenek.govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const yonetici = (yontem: 'GET' | 'POST', yol: string, govde?: unknown) => istek(yontem, yol, '127.0.0.1', { cerez: yoneticiCerezi, govde });
  const tara = () => o().vt.tx((db) => taramaYap(db));
  const ayar = async (deger: string): Promise<void> => {
    const c = await yonetici('POST', '/ayarlar/guvenlik.engel-istek-siniri/degistir', { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // Kip çekirdeğe taramayla geçer.
    await tara();
  };
  const engeller = async (): Promise<Engel[]> => {
    const c = await yonetici('GET', '/guvenlik/engeller?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return engelListeCevabi.parse(c.govde).satirlar.filter((e) => e.kural === 'istek-siniri');
  };
  // Eşiğe kadar istek; hepsi geçmeli.
  const doldur = async (adres: () => string, cerez?: string): Promise<void> => {
    for (let i = 0; i < ISTEK_SINIRI.esik; i += 1) {
      const c = await istek('GET', '/oturum', adres(), cerez === undefined ? {} : { cerez });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
  };

  before(async () => {
    ortam = await testVeritabaniKur('guvenliksinir');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx(async (db) => {
      await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA });
      await yoneticiOlustur(db, { ad: 'Deneme Yönetici 2', kullaniciAdi: 'yonetici2', parola: PAROLA });
    });
    const gir = async (kullaniciAdi: string, ip: string): Promise<string> => {
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA }, remoteAddress: ip });
      assert.equal(c.statusCode, 200, c.body);
      return String(c.headers['set-cookie']).split(';')[0] ?? '';
    };
    yoneticiCerezi = await gir('yonetici', '127.0.0.1');
    ikinciCerez = await gir('yonetici2', '10.68.255.1');
    olayGeriAl = olayYazicisiniKur((metin) => { olaylar.push(metin); });
  });
  after(async () => {
    olayGeriAl();
    istekSiniriniSifirla();
    cihazEngelleriniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('varsayılan yalnız kaydet: aşan istek reddedilmez, aşım cihaz adresiyle listeye yazılır, bildirim yok', async () => {
    await tara();
    const ip = yeniIp();
    await doldur(() => ip);
    assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
    await tara();
    const satirlar = (await engeller()).filter((e) => e.ip === ip);
    assert.deepEqual(satirlar.map((e) => [e.kip, e.kapsam, e.durum, e.sayi]), [['kaydet', 'tum', 'kayit', ISTEK_SINIRI.esik + 1]]);
    assert.ok(!olaylar.some((m) => m.includes(ip)), olaylar.join('\n'));
  });

  test('engelle: oturumsuz cihaz eşiği aşınca standart 429 alır; başka cihaz geçer; kaldırma hemen açar', async () => {
    await ayar('engelle');
    try {
      const ip = yeniIp();
      await doldur(() => ip);
      // Sayım cevaptan sonradır: eşiği aşan istek geçer, ondan sonrakiler durur.
      assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
      const c = await istek('GET', '/oturum', ip);
      assert.deepEqual([c.durum, c.govde], [429, { kod: 'COK_ISTEK', mesaj: ISTEK_SINIRI_ILETISI }]);
      assert.equal((await istek('GET', '/oturum', yeniIp())).durum, 200);
      await tara();
      const [satir] = (await engeller()).filter((e) => e.ip === ip);
      assert.ok(satir);
      assert.deepEqual([satir.kip, satir.kapsam, satir.durum], ['engelle', 'tum', 'etkin']);
      assert.ok(olaylar.some((m) => m.includes(ip) && m.includes('engeli')), olaylar.join('\n'));
      assert.equal((await yonetici('POST', `/guvenlik/engeller/${String(satir.id)}/kaldir`, {})).durum, 200);
      assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
    } finally {
      await ayar('kaydet');
    }
  });

  test('engelle: anahtar kişidir; adres değiştirse de aynı kişi durur, kayıt kişiye yazılır (4119 eki 3)', async () => {
    await ayar('engelle');
    try {
      // Sayım oturumlu uçta kişiye düşer; her istek başka adresten gelir.
      for (let i = 0; i <= ISTEK_SINIRI.esik; i += 1) {
        const c = await istek('GET', '/bildirimler', yeniIp(), { cerez: ikinciCerez });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      const c = await istek('GET', '/bildirimler', yeniIp(), { cerez: ikinciCerez });
      assert.deepEqual([c.durum, c.govde], [429, { kod: 'COK_ISTEK', mesaj: ISTEK_SINIRI_ILETISI }]);
      await tara();
      const [satir] = (await engeller()).filter((e) => e.kisiAdi === 'Deneme Yönetici 2');
      assert.ok(satir);
      assert.deepEqual([satir.kapsam, satir.ip, satir.durum], ['kisi', null, 'etkin']);
      assert.equal((await yonetici('POST', `/guvenlik/engeller/${String(satir.id)}/kaldir`, {})).durum, 200);
      assert.equal((await istek('GET', '/bildirimler', yeniIp(), { cerez: ikinciCerez })).durum, 200);
    } finally {
      await ayar('kaydet');
    }
  });

  test('engelle: vekil ve sunucu adresinden gelen oturumsuz istek sayılmaz (vekil tanımsızken bütün cihazlar o adresle gelir)', async () => {
    const vekil = '10.69.0.5';
    const onceki = process.env.TMIV2_VEKIL_ADRESI;
    process.env.TMIV2_VEKIL_ADRESI = vekil;
    try {
      await ayar('engelle');
      for (const ip of [vekil, '::1']) {
        await doldur(() => ip);
        assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
        assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
      }
    } finally {
      if (onceki === undefined) delete process.env.TMIV2_VEKIL_ADRESI;
      else process.env.TMIV2_VEKIL_ADRESI = onceki;
      await ayar('kaydet');
    }
  });

  test('kapalı kip hiçbir şey yazmaz', async () => {
    await ayar('kapali');
    try {
      const ip = yeniIp();
      await doldur(() => ip);
      assert.equal((await istek('GET', '/oturum', ip)).durum, 200);
      await tara();
      assert.equal((await engeller()).filter((e) => e.ip === ip).length, 0);
    } finally {
      await ayar('kaydet');
    }
  });
});
