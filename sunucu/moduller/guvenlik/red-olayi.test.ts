import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { RET_NEDENLERI as CEKIRDEK_RET_NEDENLERI, retKaydet, retOlaylariniBosalt } from '#cekirdek/red-kaydi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { RET_NEDENLERI, alarmListeCevabi, retListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Alarm } from '#paylasilan/sozlesme/guvenlik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ADRES_TARAMASI, RED_SAKLAMA_GUN, YETKI_REDDI_SERISI } from './kurallar.ts';
import { olayYazicisiniKur, taramaYap } from './servis.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('guvenlik: reddedilen istekler, yeni sinyaller ve kritik alarm duyurusu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let mudurId = 0;
  const cerezler = new Map<string, string>();
  const olaylar: string[] = [];
  let olayGeriAl: () => void = () => undefined;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function istek<T = unknown>(ad: string | null, yontem: 'GET' | 'POST', yol: string, ip = '10.0.0.20'): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = ad === null ? {} : { cookie: cerezler.get(ad) ?? '' };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, remoteAddress: ip });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  const tara = () => o().vt.tx((db) => taramaYap(db));
  const alarmlar = async (): Promise<Alarm[]> => {
    const c = await istek<unknown>('yonetici', 'GET', '/guvenlik-alarmlari?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return alarmListeCevabi.parse(c.govde).satirlar;
  };

  before(async () => {
    ortam = await testVeritabaniKur('guvenlikret');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rol = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    mudurId = await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Müdür', kullaniciAdi: 'mudur', parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    await giris('yonetici');
    await giris('mudur');
    olayGeriAl = olayYazicisiniKur((metin) => { olaylar.push(metin); });
  });
  after(async () => {
    olayGeriAl();
    await app?.close();
    await ortam?.kaldir();
  });

  test('ret nedeni listesi çekirdek, sözleşme ve tablo kısıtında aynıdır', async () => {
    assert.deepEqual([...RET_NEDENLERI], [...CEKIRDEK_RET_NEDENLERI]);
    const kisit = await o().vt.tek<{ tanim: string }>(
      "SELECT pg_get_constraintdef(oid) AS tanim FROM pg_constraint WHERE conname = 'guvenlik_red_olayi_neden_gecerli' AND conrelid = 'guvenlik_red_olayi'::regclass",
    );
    assert.deepEqual([...(kisit?.tanim ?? '').matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort(), [...RET_NEDENLERI].sort());
  });

  test('reddedilen istek tarama turunda tabloya geçer; liste yalnız guvenlik.oku ile okunur, süzgeç ve arama sunucuda', async () => {
    retOlaylariniBosalt();
    assert.equal((await istek('mudur', 'GET', '/guvenlik/ozet')).durum, 403);
    assert.equal((await istek(null, 'GET', '/guvenlik/ozet', '10.0.0.30')).durum, 401);
    assert.equal((await istek('mudur', 'GET', '/yok-boyle-bir-adres?x=1', '10.0.0.31')).durum, 404);
    assert.equal((await istek('yonetici', 'GET', '/guvenlik/ozet')).durum, 200);
    await tara();
    assert.deepEqual(retOlaylariniBosalt().olaylar, []);

    assert.equal((await istek('mudur', 'GET', '/guvenlik/reddedilen-istekler')).durum, 403);
    const liste = await istek<unknown>('yonetici', 'GET', '/guvenlik/reddedilen-istekler?sayfaBoyu=200');
    assert.equal(liste.durum, 200);
    const satirlar = retListeCevabi.parse(liste.govde).satirlar;
    const ozet = satirlar.map((r) => [r.neden, r.kisiAdi, r.yontem, r.yol, r.ip]);
    assert.deepEqual(ozet.find((r) => r[0] === 'yetki'), ['yetki', 'Deneme Müdür', 'GET', '/guvenlik/ozet', '10.0.0.20']);
    assert.deepEqual(ozet.find((r) => r[0] === 'oturum-yok'), ['oturum-yok', null, 'GET', '/guvenlik/ozet', '10.0.0.30']);
    // Oturumlu istek var olmayan adreste de kişisiyle yazılır (4119 N2 a).
    assert.deepEqual(ozet.find((r) => r[0] === 'adres-yok'), ['adres-yok', 'Deneme Müdür', 'GET', '/yok-boyle-bir-adres', '10.0.0.31']);

    const suzulmus = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?neden=adres-yok')).govde);
    assert.equal(suzulmus.satirlar.every((r) => r.neden === 'adres-yok'), true);
    // Yetki reddi ve var olmayan adres aynı biçimde (/api öneksiz) yazılır; aynı arama ikisini de bulur.
    const yolAramasi = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?ara=/guvenlik/ozet')).govde);
    assert.equal(yolAramasi.satirlar.some((r) => r.neden === 'yetki'), true);
    const adresAramasi = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?ara=/yok-boyle')).govde);
    assert.deepEqual(adresAramasi.satirlar.map((r) => r.yol), ['/yok-boyle-bir-adres']);
    // GUV-4: arama kişi adında da geçer; Türkçe büyük harf aynı sayılır.
    const kisiAramasi = retListeCevabi.parse((await istek('yonetici', 'GET', `/guvenlik/reddedilen-istekler?ara=${encodeURIComponent('MÜDÜR')}`)).govde);
    assert.ok(kisiAramasi.satirlar.length > 0);
    assert.equal(kisiAramasi.satirlar.every((r) => r.kisiAdi === 'Deneme Müdür'), true);
    const aranan = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?ara=10.0.0.30')).govde);
    assert.deepEqual(aranan.satirlar.map((r) => r.ip), ['10.0.0.30']);
    assert.equal((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?neden=uydurma')).durum, 400);
  });

  test('yetki reddi serisi: bir kişi farklı uçlarda eşik kadar red alınca yüksek alarm; aynı ucu yoklamak ve telefon reddi sayılmaz', async () => {
    const yaz = (kisiId: number, neden: 'yetki' | 'cihaz', yol: string) =>
      retKaydet({ zaman: new Date(), neden, kisiId, yontem: 'GET', yol, ip: '10.0.0.40' });
    for (let i = 0; i < 20; i += 1) yaz(yoneticiId, 'yetki', '/ayni-uc');
    for (let i = 0; i < YETKI_REDDI_SERISI.farkliUc; i += 1) yaz(yoneticiId, 'cihaz', `/telefon-${i}`);
    await tara();
    assert.equal((await alarmlar()).some((a) => a.sinyal === 'yetki-reddi-serisi' && a.kisiId === yoneticiId), false);

    for (let i = 0; i < YETKI_REDDI_SERISI.farkliUc; i += 1) yaz(mudurId, 'yetki', `/uc-${i}`);
    await tara();
    const alarm = (await alarmlar()).find((a) => a.sinyal === 'yetki-reddi-serisi' && a.kisiId === mudurId);
    assert.equal(alarm?.onem, 'yuksek');
    assert.equal(alarm?.kisiAdi, 'Deneme Müdür');
    assert.equal(olaylar.some((m) => m.includes('Yetkisiz')), false, 'yüksek alarm olay günlüğüne yazılmaz');
    // 4119 kural 7: yüksek alarm güvenliği okuyana ayrı türle bildirilir; okumayana gitmez.
    const bildirimler = await istek<{ satirlar: { tur: string; baslik: string; yol: string | null }[] }>('yonetici', 'GET', '/bildirimler');
    assert.deepEqual(bildirimler.govde.satirlar.filter((b) => b.tur === 'guvenlik.yuksek-alarm' && b.baslik === 'Yetkisiz işlem denemesi').map((b) => b.yol), ['/sistem/guvenlik/alarmlar']);
    const mudurun = await istek<{ satirlar: { tur: string }[] }>('mudur', 'GET', '/bildirimler');
    assert.equal(mudurun.govde.satirlar.some((b) => b.tur === 'guvenlik.yuksek-alarm'), false);
  });

  test('adres taraması: bir cihazdan eşik kadar farklı var olmayan adres kritik alarm açar; yöneticiye bildirim ve olay günlüğü', async () => {
    // Varsayılan yalnız kaydet (02.12); engelin bildirimi de denetlendiği için kural burada Engelle'ye alınır.
    const ayarCevabi = await app.inject({ method: 'POST', url: '/api/ayarlar/guvenlik.engel-adres-taramasi/degistir', headers: { cookie: cerezler.get('yonetici') ?? '' }, payload: { deger: 'engelle' } });
    assert.equal(ayarCevabi.statusCode, 200, ayarCevabi.body);
    for (let i = 0; i < ADRES_TARAMASI.farkliYol - 1; i += 1) await istek(null, 'GET', `/tarama-${i}`, '10.0.0.66');
    await tara();
    assert.equal((await alarmlar()).some((a) => a.sinyal === 'adres-taramasi' && a.ip === '10.0.0.66'), false);

    await istek(null, 'GET', '/tarama-son', '10.0.0.66');
    await tara();
    const alarm = (await alarmlar()).find((a) => a.sinyal === 'adres-taramasi' && a.ip === '10.0.0.66');
    assert.equal(alarm?.onem, 'kritik');
    assert.equal(alarm?.gozlenenSayi, ADRES_TARAMASI.farkliYol);
    // 4119 a: alarmla birlikte cihaz engeli de açılır (Engelle kipinde); engelin kendi duyurusu ve bildirimi vardır (engel.test.ts).
    const alarmOlaylari = () => olaylar.filter((m) => m.includes('10.0.0.66') && m.startsWith('CORE guvenlik alarmi'));
    assert.deepEqual(alarmOlaylari(), [`CORE guvenlik alarmi: Adres taraması: 10.0.0.66 (${String(ADRES_TARAMASI.farkliYol)})`]);

    const bildirimler = await istek<{ satirlar: { tur: string; yol: string | null }[] }>('yonetici', 'GET', '/bildirimler');
    assert.deepEqual(bildirimler.govde.satirlar.filter((b) => b.tur === 'guvenlik.kritik-alarm').map((b) => b.yol).sort(), ['/sistem/guvenlik/alarmlar', '/sistem/guvenlik/oturumlar']);
    const mudurun = await istek<{ satirlar: { tur: string }[] }>('mudur', 'GET', '/bildirimler');
    assert.equal(mudurun.govde.satirlar.some((b) => b.tur === 'guvenlik.kritik-alarm'), false);

    // Koşul sürdükçe aynı alarm güncellenir; yeni duyuru gitmez.
    await istek(null, 'GET', '/tarama-yeni', '10.0.0.66');
    await tara();
    assert.equal(alarmOlaylari().length, 1);
  });

  test('oturumlu kişinin var olmayan adresleri adres taraması ve yetki reddi serisi sayılmaz, kişisiyle yazılır; aynı cihazdan oturumsuz istek sayılır (4119 N2)', async () => {
    const calisanId = await o().vt.tx(async (db) => {
      const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
      const yoneticiRolu = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      if (!rol || !yoneticiRolu) throw new Error('rol yok');
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Çalışan', kullaniciAdi: 'calisan', parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    await giris('calisan');
    for (let i = 0; i < ADRES_TARAMASI.farkliYol + 2; i += 1) assert.equal((await istek('calisan', 'GET', `/eski-baglanti-${String(i)}`, '10.0.0.67')).durum, 404);
    // Bozuk çerez oturumsuz sayılır.
    assert.equal((await app.inject({ method: 'GET', url: '/api/bozuk-cerez', headers: { cookie: 'tmiv2_oturum=bozuk' }, remoteAddress: '10.0.0.68' })).statusCode, 404);
    await tara();
    assert.equal((await alarmlar()).some((a) => a.sinyal === 'adres-taramasi' && a.ip === '10.0.0.67'), false);
    // Kişili adres-yok satırı yetki reddi serisine girmez: çalışana alarm ve kişi engeli (kayıt kipinde de satır) yok.
    assert.equal((await alarmlar()).some((a) => a.sinyal === 'yetki-reddi-serisi' && a.kisiId === calisanId), false);
    // Yalnız yetki reddi kuralı sayılır: mesai dışı kuralı (varsayılan yalnız kaydet, 07:00-19:00) akşam koşan testte girişi
    // kişiye yazar; o satır saate bağlıdır ve bu testin konusu değildir.
    assert.equal((await o().vt.sorgu("SELECT 1 FROM guvenlik_engeli WHERE kisi_id = $1 AND kural = 'yetki-reddi'", [calisanId])).length, 0);
    const satirlar = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?ara=/eski-baglanti&sayfaBoyu=200')).govde).satirlar;
    assert.equal(satirlar.length, ADRES_TARAMASI.farkliYol + 2);
    assert.ok(satirlar.every((r) => r.neden === 'adres-yok' && r.kisiAdi === 'Deneme Çalışan'), JSON.stringify(satirlar));
    const bozuk = retListeCevabi.parse((await istek('yonetici', 'GET', '/guvenlik/reddedilen-istekler?ara=/bozuk-cerez')).govde).satirlar;
    assert.deepEqual(bozuk.map((r) => [r.neden, r.kisiAdi]), [['adres-yok', null]]);
    for (let i = 0; i < ADRES_TARAMASI.farkliYol; i += 1) await istek(null, 'GET', `/eski-baglanti-${String(i)}`, '10.0.0.67');
    await tara();
    assert.equal((await alarmlar()).some((a) => a.sinyal === 'adres-taramasi' && a.ip === '10.0.0.67'), true);
  });

  test('saklama: satır değişmez, genç satır silinmez, boşaltılamaz; süresi geçeni tarama siler; sınır kod sabitiyle aynıdır', async () => {
    const kisitli = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
    const ekle = async (gunOnce: number): Promise<number> => {
      const r = await o().vt.tek<{ id: number }>(
        `INSERT INTO guvenlik_red_olayi (zaman, neden, yontem, yol, ip) VALUES (now() - make_interval(days => $1), 'adres-yok', 'GET', '/eski', '10.0.0.90')
         RETURNING id::int AS id`, [gunOnce],
      );
      if (!r) throw new Error('satır yazılamadı');
      return r.id;
    };
    const genc = await ekle(RED_SAKLAMA_GUN - 1);
    const eski = await ekle(RED_SAKLAMA_GUN + 1);
    await assert.rejects(o().vt.sorgu("UPDATE guvenlik_red_olayi SET yol = '/x' WHERE id = $1", [genc]));
    await assert.rejects(o().vt.sorgu('DELETE FROM guvenlik_red_olayi WHERE id = $1', [genc]), kisitli('guvenlik_red_olayi_silinmez'));
    await assert.rejects(o().vt.sorgu('TRUNCATE guvenlik_red_olayi'));
    await assert.rejects(
      o().vt.sorgu("INSERT INTO guvenlik_red_olayi (zaman, neden, yontem, yol) VALUES (now(), 'yetki', 'GET', '/x')"),
      kisitli('guvenlik_red_olayi_kisi_nedene_uygun'),
    );
    await assert.rejects(
      o().vt.sorgu("INSERT INTO guvenlik_red_olayi (zaman, neden, kisi_id, yontem, yol) VALUES (now(), 'oturum-yok', $1, 'GET', '/x')", [mudurId]),
      kisitli('guvenlik_red_olayi_kisi_nedene_uygun'),
    );
    await o().vt.sorgu("INSERT INTO guvenlik_red_olayi (zaman, neden, kisi_id, yontem, yol) VALUES (now(), 'adres-yok', $1, 'GET', '/x')", [mudurId]);
    await o().vt.sorgu("INSERT INTO guvenlik_red_olayi (zaman, neden, yontem, yol) VALUES (now(), 'adres-yok', 'GET', '/x')");
    await tara();
    const kalan = await o().vt.sorgu<{ id: number }>('SELECT id::int AS id FROM guvenlik_red_olayi WHERE id = ANY($1::int[])', [[genc, eski]]);
    assert.deepEqual(kalan.map((r) => r.id), [genc]);
  });
});
