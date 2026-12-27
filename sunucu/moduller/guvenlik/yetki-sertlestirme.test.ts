import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { istekSiniriniSifirla } from '#cekirdek/istek-siniri.ts';
import { cihazEngelleriniSifirla } from '#cekirdek/cihaz-engeli.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { alarmListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Alarm } from '#paylasilan/sozlesme/guvenlik.ts';
import { ayarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: unknown }

// 4119 yetki sertleştirmesi (kullanıcı kararı 01.12 18:55): güvenlik ayarı yalnız güvenlik yöneticisine; rol, yetki ve güvenlik
// ayarı değişikliği alarm açar. Gerçek PostgreSQL, gerçek uçlar, gerçek tarama.
describe('guvenlik: yetki sertleştirmesi (4119)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let ayarciCerezi = '';
  let yoneticiId = 0;
  let ayarciId = 0;
  let rolId = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> {
    const basliklar: Record<string, string> = { cookie: cerez };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: '127.0.0.1', ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const gir = async (kullaniciAdi: string): Promise<string> => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA }, remoteAddress: '127.0.0.1' });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const tara = () => o().vt.tx((db) => taramaYap(db));
  const degisimAlarmlari = async (): Promise<Alarm[]> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik-alarmlari?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return alarmListeCevabi.parse(c.govde).satirlar.filter((a) => a.sinyal === 'yetki-degisimi');
  };
  const ayarDegeri = async (anahtar: string): Promise<unknown> =>
    (await o().vt.tek<{ deger: unknown }>('SELECT deger FROM ayar WHERE anahtar = $1', [anahtar]))?.deger ?? null;

  before(async () => {
    ortam = await testVeritabaniKur('guvenlikyetki');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    ayarciId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Ayarcı', kullaniciAdi: 'ayarci', parola: PAROLA }));
    yoneticiCerezi = await gir('yonetici');
    // Ayar yazma yetkisi olan, güvenlik yöneticisi olmayan rol; kişi yönetici rolüyle doğar, rolü uçtan değişir.
    const rol = await ortam.vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_ayar_yazici', 'ORN Ayar Yazıcı') RETURNING id");
    assert.ok(rol);
    rolId = rol.id;
    await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'ayarlar.yaz')", [rol.id]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(yoneticiRolu);
    const surum = async (): Promise<number> => (await o().vt.tek<{ surum: number }>('SELECT surum FROM kisi WHERE id = $1', [ayarciId]))?.surum ?? 0;
    for (const [yol, rolId] of [['rol-ata', rol.id], ['rol-al', yoneticiRolu.id]] as const) {
      const c = await istek(yoneticiCerezi, 'POST', `/kisiler/${String(ayarciId)}/${yol}`, { rolId, surum: await surum() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    ayarciCerezi = await gir('ayarci');
  });
  after(async () => {
    istekSiniriniSifirla();
    cihazEngelleriniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('güvenlik ayarını ayar yazma yetkisi değiştiremez (403, değer aynı); güvenlik yöneticisi değiştirir; öbür ayar yazılır', async () => {
    for (const [anahtar, deger] of [['guvenlik.vpn-adres-araligi', '0.0.0.0/0'], ['guvenlik.engel-adres-taramasi', 'kapali'], ['guvenlik.cok-oturum-esigi', 50]] as const) {
      const c = await istek(ayarciCerezi, 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
      assert.equal(c.durum, 403, `${anahtar}: ${JSON.stringify(c.govde)}`);
      assert.equal(await ayarDegeri(anahtar), null);
    }
    // Liste yetkisi olmayana güvenlik ayarını salt okunur verir (ekran düzenleme denetimi göstermez); yöneticiye düzenlenebilir.
    const salt = async (cerez: string): Promise<Array<[string, unknown]>> => {
      const c = await istek(cerez, 'GET', '/ayarlar');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return ayarlarCevabi.parse(c.govde).ayarlar.filter((a) => a.anahtar.startsWith('guvenlik.')).map((a) => [a.anahtar, a.degistirenEkran]);
    };
    // Mesai dışı üç ayarı yalnız kendi kartından yazılır (4119-15, Risk N3): ikisine de o ekran gösterilir.
    const mesai = (a: [string, unknown]): boolean => a[0] === 'guvenlik.engel-mesai-disi' || a[0].startsWith('guvenlik.mesai-');
    const ayarciGorur = await salt(ayarciCerezi);
    assert.ok(ayarciGorur.length >= 3);
    assert.ok(ayarciGorur.filter((a) => !mesai(a)).every(([, e]) => e === 'güvenlik yöneticisi yetkisi gerekir'), JSON.stringify(ayarciGorur));
    const yoneticiGorur = await salt(yoneticiCerezi);
    assert.ok(yoneticiGorur.filter((a) => !mesai(a)).every(([, e]) => e === undefined));
    for (const gorulen of [ayarciGorur, yoneticiGorur]) {
      assert.deepEqual(gorulen.filter(mesai).map(([, e]) => e), Array<string>(3).fill('Sistem Ayarları > Yetki ve güvenlik > Mesai dışı kullanım'));
    }
    assert.equal((await istek(ayarciCerezi, 'POST', '/ayarlar/arkon.yalniz-canli-plan/degistir', { deger: true })).durum, 200);
    assert.equal((await istek(yoneticiCerezi, 'POST', '/ayarlar/guvenlik.engel-adres-taramasi/degistir', { deger: 'engelle' })).durum, 200);
    assert.equal(await ayarDegeri('guvenlik.engel-adres-taramasi'), 'engelle');
  });

  test('rol, rol yetkisi, ek yetki ve güvenlik ayarı değişikliği yapan kişiye yüksek önemli alarm açar; güvenlik dışı ayar açmaz', async () => {
    // Rol yetki matrisi ve kişiye ek yetki (Test1 D2): ikisi de alarm sayısına girer.
    assert.equal((await istek(yoneticiCerezi, 'POST', `/roller/${String(rolId)}/islem-degistir`, { islem: 'kisiler.oku', verildi: true })).durum, 200);
    assert.equal((await istek(yoneticiCerezi, 'POST', `/kisiler/${String(ayarciId)}/ek-islem-degistir`, { islem: 'kisiler.oku', verildi: true })).durum, 200);
    await tara();
    const alarmlar = await degisimAlarmlari();
    const yonetici = alarmlar.find((a) => a.kisiId === yoneticiId);
    assert.ok(yonetici, JSON.stringify(alarmlar));
    assert.equal(yonetici.onem, 'yuksek');
    // Kurulumdaki rol atama ve alma, önceki testteki güvenlik ayarı, rol yetkisi ve ek yetki: beş değişiklik.
    assert.equal(yonetici.gozlenenSayi, 5);
    // Ayarcı yalnız güvenlik dışı ayarı yazdı (güvenlik ayarı denemeleri reddedildi): alarm yok.
    assert.equal(alarmlar.filter((a) => a.kisiId === ayarciId).length, 0);
  });
});
