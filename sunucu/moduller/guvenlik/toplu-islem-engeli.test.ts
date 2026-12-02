import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { ENGEL_ILETISI, cihazEngelleriniSifirla } from '#cekirdek/cihaz-engeli.ts';
import { istekSiniriniSifirla } from '#cekirdek/istek-siniri.ts';
import { TOPLU_SILME, topluIslemiSifirla } from '#cekirdek/toplu-islem.ts';
import { okumaHacimleri, okumaHacminiSifirla, okumaSay } from '#cekirdek/okuma-hacmi.ts';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { alarmListeCevabi, engelListeCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import type { Alarm, Engel } from '#paylasilan/sozlesme/guvenlik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { olayYazicisiniKur, taramaYap } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const ESIK = TOPLU_SILME.kisa.esik;
interface Cevap { durum: number; govde: unknown }

// 4119 a kural 5a ve eki 4: kişi başına başarılı silme komutu sayılır; "engelle"de eşiği aşanın yalnız silme komutları durur.
// Silme komutu olarak kişinin kendi bildirim aboneliğini silen uç kullanılır (her kişide açık, başka veriye dokunmaz).
// Gerçek PostgreSQL, gerçek uç katmanı, gerçek tarama.
describe('guvenlik: toplu silme engeli (4119 kural 5a)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiCerezi = '';
  let silenCerezi = '';
  let yoneticiId = 0;
  let silenId = 0;
  let abonelik = 0;
  const olaylar: string[] = [];
  let olayGeriAl: () => void = () => undefined;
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
  const ayar = async (deger: string): Promise<void> => {
    const c = await istek(yoneticiCerezi, 'POST', '/ayarlar/guvenlik.engel-toplu-islem/degistir', { deger });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Kişiye silinecek abonelikler açılır; her biri ayrı silme komutudur.
  const aboneliklerAc = async (kisiId: number, adet: number): Promise<string[]> => {
    const ucNoktalar: string[] = [];
    for (let i = 0; i < adet; i += 1) {
      abonelik += 1;
      const ucNokta = `https://orn-push.invalid/abone/${String(abonelik)}`;
      await o().vt.sorgu('INSERT INTO bildirim_push_abonelik (kisi_id, uc_nokta) VALUES ($1, $2)', [kisiId, ucNokta]);
      ucNoktalar.push(ucNokta);
    }
    return ucNoktalar;
  };
  const sil = (cerez: string, ucNokta: string): Promise<Cevap> => istek(cerez, 'POST', '/bildirimler/push/abonelik-sil', { ucNokta });
  const aboneVarMi = async (ucNokta: string): Promise<boolean> =>
    (await o().vt.tek('SELECT 1 FROM bildirim_push_abonelik WHERE uc_nokta = $1', [ucNokta])) !== null;
  const engeller = async (kisiAdi: string): Promise<Engel[]> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik/engeller?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return engelListeCevabi.parse(c.govde).satirlar.filter((e) => e.kural === 'toplu-islem' && e.kisiAdi === kisiAdi);
  };
  const retSayisi = async (kisiId: number): Promise<number> =>
    (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM guvenlik_red_olayi WHERE kisi_id = $1', [kisiId]))?.n ?? 0;
  const alarmlar = async (sinyal: Alarm['sinyal']): Promise<Alarm[]> => {
    const c = await istek(yoneticiCerezi, 'GET', '/guvenlik-alarmlari?gorunum=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return alarmListeCevabi.parse(c.govde).satirlar.filter((a) => a.sinyal === sinyal);
  };
  const sureDk = (e: Engel): number => Math.round((Date.parse(e.bitis) - Date.parse(e.basladi)) / 60_000);

  before(async () => {
    ortam = await testVeritabaniKur('guvenliktoplu');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const rol = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(rol && yoneticiRolu);
    await ortam.vt.tx(async (db) => {
      yoneticiId = await yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA });
      silenId = await yoneticiOlustur(db, { ad: 'Deneme Silen', kullaniciAdi: 'silen', parola: PAROLA });
      await rolAta(db, yoneticiId, silenId, rol.id);
      await rolAl(db, yoneticiId, silenId, yoneticiRolu.id);
    });
    yoneticiCerezi = await gir('yonetici');
    silenCerezi = await gir('silen');
    olayGeriAl = olayYazicisiniKur((metin) => { olaylar.push(metin); });
  });
  beforeEach(() => { topluIslemiSifirla(); okumaHacminiSifirla(); });
  after(async () => {
    olayGeriAl();
    topluIslemiSifirla();
    okumaHacminiSifirla();
    istekSiniriniSifirla();
    cihazEngelleriniSifirla();
    await app?.close();
    await ortam?.kaldir();
  });

  test('varsayılan yalnız kaydet: eşiği aşan silme sürer, kişiye 15 dakikalık kayıt yazılır, duyuru yok', async () => {
    await tara();
    const ucNoktalar = await aboneliklerAc(silenId, ESIK + 2);
    for (const u of ucNoktalar) assert.equal((await sil(silenCerezi, u)).durum, 200, u);
    await tara();
    const satirlar = await engeller('Deneme Silen');
    assert.deepEqual(satirlar.map((e) => [e.kip, e.kapsam, e.sayi, sureDk(e)]), [['kaydet', 'islem', ESIK + 1, 15]]);
    // Dilim 4 C: aşım kişiye yüksek önemli "toplu işlem" alarmı açar.
    assert.deepEqual((await alarmlar('toplu-islem')).map((a) => [a.kisiId, a.onem, a.gozlenenSayi]), [[silenId, 'yuksek', ESIK + 1]]);
    assert.ok(!olaylar.some((m) => m.includes('Deneme Silen')), olaylar.join('\n'));
  });

  test('engelle: eşiği aşanın yalnız silmesi durur (kayıt silinmez), öbür işi sürer; engel 24 saat, kodlu; yönetici kaldırınca açılır', async () => {
    await ayar('engelle');
    await tara();
    const [ilk, ...kalan] = await aboneliklerAc(silenId, ESIK + 4);
    assert.ok(ilk);
    const retOnce = await retSayisi(silenId);
    for (const u of kalan.slice(0, ESIK + 1)) assert.equal((await sil(silenCerezi, u)).durum, 200, u);
    const [ucuncu, ikinci] = kalan.slice(ESIK + 1);
    assert.ok(ucuncu && ikinci);
    // Tarama engeli yazmadan önce de durur; ileti öbür engellerle aynıdır, neden ve eşik söylenmez.
    const once = await sil(silenCerezi, ucuncu);
    assert.deepEqual([once.durum, once.govde], [403, { kod: 'YETKI_YOK', mesaj: ENGEL_ILETISI }]);
    assert.equal(await aboneVarMi(ucuncu), true);
    assert.equal((await istek(silenCerezi, 'GET', '/bildirimler')).durum, 200);
    // Durdurulan silme yetki reddi defterine yazılmaz: kural 3 serisini doğurup kişinin oturumlarını kapatmaz.
    for (let i = 0; i < 6; i += 1) assert.equal((await sil(silenCerezi, ucuncu)).durum, 403);
    await tara();
    assert.equal(await retSayisi(silenId), retOnce);
    const [satir] = (await engeller('Deneme Silen')).filter((e) => e.kip === 'engelle');
    assert.ok(satir);
    assert.deepEqual([satir.kapsam, satir.sayi, sureDk(satir)], ['islem', ESIK + 1, 24 * 60]);
    assert.ok(olaylar.some((m) => m.includes('Deneme Silen') && m.includes('silme')), olaylar.join('\n'));
    const sonra = await sil(silenCerezi, ikinci);
    assert.deepEqual([sonra.durum, sonra.govde], [403, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${satir.basvuruKodu}` }]);
    assert.equal((await istek(yoneticiCerezi, 'POST', `/guvenlik/engeller/${String(satir.id)}/kaldir`, {})).durum, 200);
    assert.equal((await sil(silenCerezi, ikinci)).durum, 200);
    assert.equal((await sil(silenCerezi, ilk)).durum, 200);
  });

  test('engelle: son etkin yönetici durdurulmaz, aşımı yalnız kaydedilir', async () => {
    await ayar('engelle');
    await tara();
    const ucNoktalar = await aboneliklerAc(yoneticiId, ESIK + 2);
    for (const u of ucNoktalar) assert.equal((await sil(yoneticiCerezi, u)).durum, 200, u);
    await tara();
    assert.deepEqual((await engeller('Deneme Yönetici')).map((e) => [e.kip, sureDk(e)]), [['kaydet', 15]]);
  });

  test('tarama turu düşerse aşım kaybolmaz: sonraki tur engel satırını kodlu yazar, durdurma sürer (Test1 bilgi notu)', async () => {
    await ayar('engelle');
    await tara();
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(rol && yoneticiRolu);
    const ikinciId = await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Silen İki', kullaniciAdi: 'silen2', parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      return id;
    });
    const cerez = await gir('silen2');
    const [son, ...ucNoktalar] = await aboneliklerAc(ikinciId, ESIK + 2);
    assert.ok(son);
    for (const u of ucNoktalar) assert.equal((await sil(cerez, u)).durum, 200, u);
    // Engel defterine yazarken veritabanı hatası: transaction geri alınır, tur düşer.
    const bozuk = (db: Db): Db => ({
      sorgu: (sql, p) => (sql.includes('INSERT INTO guvenlik_engeli') ? Promise.reject(new Error('orn-vt-hatasi')) : db.sorgu(sql, p)),
      tek: (sql, p) => (sql.includes('INSERT INTO guvenlik_engeli') ? Promise.reject(new Error('orn-vt-hatasi')) : db.tek(sql, p)),
    });
    await assert.rejects(o().vt.tx((db) => taramaYap(bozuk(db))), /orn-vt-hatasi/);
    assert.equal((await engeller('Deneme Silen İki')).length, 0);
    await tara();
    const [satir] = await engeller('Deneme Silen İki');
    assert.ok(satir);
    assert.deepEqual([satir.kip, satir.sayi], ['engelle', ESIK + 1]);
    assert.deepEqual((await sil(cerez, son)).govde, { kod: 'YETKI_YOK', mesaj: `${ENGEL_ILETISI} Başvuru kodu: ${satir.basvuruKodu}` });
  });

  test('okuma hacmi: rolünün ortalamasının 5 katını ve 2000\'i geçen kişiye yalnız alarm; rol arkadaşına yok (eki 5)', async () => {
    await ayar('kaydet');
    await tara();
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'");
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    assert.ok(rol && yoneticiRolu);
    const arkadaslar = await o().vt.tx(async (db) => {
      const idler: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const id = await yoneticiOlustur(db, { ad: `Deneme Okuyan ${String(i)}`, kullaniciAdi: `okuyan${String(i)}`, parola: PAROLA });
        await rolAta(db, yoneticiId, id, rol.id);
        await rolAl(db, yoneticiId, id, yoneticiRolu.id);
        idler.push(id);
      }
      return idler;
    });
    for (let i = 0; i < 3000; i += 1) okumaSay(silenId);
    for (const id of arkadaslar) for (let i = 0; i < 100; i += 1) okumaSay(id);
    await tara();
    assert.deepEqual((await alarmlar('okuma-hacmi')).map((a) => [a.kisiId, a.onem, a.gozlenenSayi]), [[silenId, 'yuksek', 3000]]);
    assert.equal((await engeller('Deneme Silen')).filter((e) => e.kip === 'engelle').length, 1, 'okuma hacmi engel yazmaz');
  });

  test('kapalı kip saymaz ve yazmaz', async () => {
    await ayar('kapali');
    await tara();
    const once = (await engeller('Deneme Silen')).length;
    for (const u of await aboneliklerAc(silenId, ESIK + 2)) assert.equal((await sil(silenCerezi, u)).durum, 200, u);
    await tara();
    assert.equal((await engeller('Deneme Silen')).length, once);
    // Kural 5 kapalıyken okuma da sayılmaz (Test1 D2): sayaç boş kalır, okuma hacmi alarmı doğamaz.
    for (let i = 0; i < 3000; i += 1) okumaSay(silenId);
    assert.deepEqual(okumaHacimleri(), []);
  });
});
