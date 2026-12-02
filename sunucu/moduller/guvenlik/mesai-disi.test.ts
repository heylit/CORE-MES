import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { ENGEL_ILETISI, cihazEngelleriniSifirla } from '#cekirdek/cihaz-engeli.ts';
import { mesaiDisiniSifirla } from '#cekirdek/mesai-disi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { saatCoz, saatYaz } from '#paylasilan/mesai-penceresi.ts';
import { engelListeCevabi, mesaiDisiCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Engel, MesaiDisiAyari } from '#paylasilan/sozlesme/guvenlik.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap { durum: number; govde: unknown }

// 4119 dilim 4c (karar B): mesai penceresi dışında giriş kaydedilir; Engelle'de reddedilir; muaf roldeki kişi geçer; açık oturum
// kesilmez. Pencere testin koştuğu andan bir saat sonra başlar: "şimdi" her zaman pencere dışıdır. Gerçek PostgreSQL, gerçek giriş.
describe('guvenlik: mesai dışı giriş (4119 dilim 4c)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let okuyanCerezi = '';
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> {
    const basliklar: Record<string, string> = { cookie: cerez };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: '10.0.0.90', ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const girisDene = async (kullaniciAdi: string) =>
    app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA }, remoteAddress: '10.0.0.90' });
  const gir = async (kullaniciAdi: string): Promise<string> => {
    const c = await girisDene(kullaniciAdi);
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  const tara = () => o().vt.tx((db) => taramaYap(db));
  const oku = async (): Promise<MesaiDisiAyari> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik/mesai-disi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const { kip, pencere, muafRoller } = mesaiDisiCevabi.parse(c.govde);
    return { kip, pencere, muafRoller };
  };
  const kaydet = async (yeni: Partial<MesaiDisiAyari>, cerez = yoneticiCerezi): Promise<Cevap> => {
    const beklenen = await oku();
    return istek(cerez, 'POST', '/guvenlik/mesai-disi/degistir', { ...beklenen, ...yeni, beklenen });
  };
  const engeller = async (kisiAdi: string): Promise<Engel[]> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik/engeller?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return engelListeCevabi.parse(c.govde).satirlar.filter((e) => e.kural === 'mesai-disi' && e.kisiAdi === kisiAdi);
  };
  const disPencere = (): string => {
    const simdi = saatCoz(tesisSaati(Date.now()).slice(-5)) ?? 0;
    return `${saatYaz((simdi + 60) % 1440)}-${saatYaz((simdi + 120) % 1440)}`;
  };

  before(async () => {
    mesaiDisiniSifirla();
    cihazEngelleriniSifirla();
    ortam = await testVeritabaniKur('guvenlikmesai');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const rol = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(rol && yoneticiRolu);
    await ortam.vt.tx(async (db) => {
      const yoneticiId = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA });
      for (const [ad, kullaniciAdi] of [['Deneme Çalışan', 'calisan'], ['Deneme Okuyan', 'okuyan']]) {
        const id = await yoneticiOlustur(db, { ad: ad ?? '', kullaniciAdi: kullaniciAdi ?? '', parola: PAROLA });
        await rolAta(db, yoneticiId, id, rol.id);
        await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      }
    });
    yoneticiCerezi = await gir('yonetici');
    okuyanCerezi = await gir('okuyan');
  });
  after(async () => {
    mesaiDisiniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('varsayılan: yalnız kaydet, 07:00-19:00, muaf rol yok; roller kartın seçenekleridir; yalnız güvenlik yöneticisi kaydeder', async () => {
    const c = mesaiDisiCevabi.parse((await istek(yoneticiCerezi, 'GET', '/guvenlik/mesai-disi')).govde);
    assert.deepEqual([c.kip, c.pencere, c.muafRoller], ['kaydet', '07:00-19:00', []]);
    assert.ok(c.roller.some((r) => r.kod === 'mudur'));
    assert.equal((await kaydet({ kip: 'engelle' }, okuyanCerezi)).durum, 403);
    assert.equal((await oku()).kip, 'kaydet');
    const yanlis = await kaydet({ pencere: '07:00-07:00' });
    assert.equal(yanlis.durum, 400, JSON.stringify(yanlis.govde));
    assert.equal((await kaydet({ muafRoller: ['orn-olmayan-rol'] })).durum, 400);
  });

  test('üç ayar genel ayar ucundan tek tek yazılamaz (422, değer değişmez); yalnız kartın komutu yazar (Risk N3)', async () => {
    const once = await oku();
    for (const [anahtar, deger] of [['guvenlik.engel-mesai-disi', 'engelle'], ['guvenlik.mesai-penceresi', '08:00-17:00'], ['guvenlik.mesai-muaf-roller', 'mudur']] as const) {
      const c = await istek(yoneticiCerezi, 'POST', `/ayarlar/${anahtar}/degistir`, { deger });
      assert.equal(c.durum, 422, `${anahtar}: ${JSON.stringify(c.govde)}`);
    }
    assert.deepEqual(await oku(), once);
  });

  test('üç ayar birlikte yazılır: biri eskiyse (409) hiçbiri yazılmaz', async () => {
    const beklenen = await oku();
    const c = await istek(yoneticiCerezi, 'POST', '/guvenlik/mesai-disi/degistir', {
      kip: 'engelle', pencere: '08:00-17:00', muafRoller: [], beklenen: { ...beklenen, pencere: '09:00-18:00' },
    });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.deepEqual(await oku(), beklenen);
  });

  test('yalnız kaydet: pencere dışı giriş açılır, kişiye adressiz "giriş" kaydı yazılır', async () => {
    assert.equal((await kaydet({ kip: 'kaydet', pencere: disPencere() })).durum, 200);
    await gir('calisan');
    await tara();
    assert.deepEqual((await engeller('Deneme Çalışan')).map((e) => [e.kip, e.kapsam, e.ip, e.sayi]), [['kaydet', 'giris', null, 1]]);
  });

  test('engelle: pencere dışı giriş genel iletiyle reddedilir, açık oturum sürer, cihaz engellenmez; muaf roldeki kişi girer', async () => {
    assert.equal((await kaydet({ kip: 'engelle', pencere: disPencere() })).durum, 200);
    const ret = await girisDene('calisan');
    assert.equal(ret.statusCode, 403, ret.body);
    assert.equal((ret.json() as { mesaj: string }).mesaj, ENGEL_ILETISI);
    // Yönetici de muaf değildir (karar B, ekrandaki uyarı); açık oturumu sürer.
    assert.equal((await girisDene('yonetici')).statusCode, 403);
    assert.equal((await istek(yoneticiCerezi, 'GET', '/guvenlik/mesai-disi')).durum, 200);
    assert.equal((await istek(okuyanCerezi, 'GET', '/oturum')).durum, 200);
    await tara();
    assert.deepEqual((await engeller('Deneme Çalışan')).map((e) => e.kip), ['engelle', 'kaydet']);
    // Kayıt adressizdir: aynı cihazdan başka giriş engellenmez (muaf rol açılınca çalışan girer).
    assert.equal((await kaydet({ muafRoller: ['mudur'] })).durum, 200);
    await gir('calisan');
    await tara();
    assert.equal((await engeller('Deneme Çalışan')).length, 2);
  });

  test('tarama turu düşerse boşaltılan girişler kaybolmaz, sonraki tur yazar', async () => {
    assert.equal((await kaydet({ kip: 'kaydet', muafRoller: [] })).durum, 200);
    await gir('okuyan');
    const bozuk = (db: Db): Db => ({
      sorgu: (sql, p) => (sql.includes('INSERT INTO guvenlik_engeli') ? Promise.reject(new Error('orn-vt-hatasi')) : db.sorgu(sql, p)),
      tek: (sql, p) => (sql.includes('INSERT INTO guvenlik_engeli') ? Promise.reject(new Error('orn-vt-hatasi')) : db.tek(sql, p)),
    });
    await assert.rejects(o().vt.tx((db) => taramaYap(bozuk(db))), /orn-vt-hatasi/);
    assert.equal((await engeller('Deneme Okuyan')).length, 0);
    await tara();
    assert.deepEqual((await engeller('Deneme Okuyan')).map((e) => [e.kip, e.sayi]), [['kaydet', 1]]);
  });
});
