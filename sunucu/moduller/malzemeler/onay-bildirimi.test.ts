import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KatalogKartiKaydetCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { tamGovde, tamKart } from './test-kart.ts';
import { surumlu } from './test-surum.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { onayKarari } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';

interface Oturum { id: number; cerez: string }
interface Kart { kimlik: string; surum: number | null; stokKodu: string | null }

// MLZ-5 a: onaya gönderilen kart onaycılara, reddedilen kart gönderene bildirilir; işlemi yapan kendi eylemi için almaz.
describe('Malzeme kartı onay bildirimleri (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  async function girisYap(kullaniciAdi: string, rolKodu: string): Promise<Oturum> {
    const yoneticiRolu = await rolId('yonetici');
    const hedefRol = await rolId(rolKodu);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (hedefRol !== yoneticiRolu) {
        await rolAta(db, yoneticiId, yeni, hedefRol);
        await rolAl(db, yoneticiId, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function kaydet(o: Oturum, k: Kart, durum: string, neden?: string): Promise<void> {
    const kod = k.stokKodu ?? 'HM-BIL-00001';
    const url = `/malzeme-katalogu-kartlari/${k.kimlik}/kaydet`;
    const govde = {
      kayit: { id: k.kimlik, tur: 'hammadde', fam: 'metal', com: { kod, ad: `Bildirim kart ${k.kimlik}`, birim: 'adet' }, opts: { koruma: ['Koruyucu folyo'] }, onay: { durum, ...(neden === undefined ? {} : { red: { neden } }) } },
      ozet: { stok_kodu: kod, tur: 'hammadde', onay_durumu: durum, benzersiz_anahtar: `HM|metal|${k.kimlik}`, mukerrer_gerekcesi: null },
      surum: k.surum,
    };
    const c = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: o.cerez }, payload: (await surumlu(vt(), url, tamGovde(url, govde))) as object });
    assert.equal(c.statusCode, 200, c.body);
    const r = c.json() as KatalogKartiKaydetCevabi;
    k.surum = r.surum;
    k.stokKodu = r.stok_kodu;
  }
  const bildirimler = (kisiId: number, tur: string, k: Kart) => vt().sorgu<{ baslik: string; metin: string | null; yol: string | null }>(
    "SELECT baslik, metin, yol FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = $2 AND tekil_anahtar LIKE '%' || $3 ORDER BY id", [kisiId, tur, k.kimlik]);

  before(async () => {
    ortam = await testVeritabaniKur('malzemebildirim');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    yoneticiId = (await girisYap('b-yonetici', 'yonetici')).id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('onaya gönderilen kart onaycılara "onay bekliyor" olarak düşer; gönderen ve onay yetkisi olmayan almaz', async () => {
    const depo = await girisYap('b-depo', 'depo');
    const kalite = await girisYap('b-kalite', 'kalite');
    const satinAlma = await girisYap('b-satin-alma', 'satin_alma');
    const k: Kart = { kimlik: `bil${++sayac}`, surum: null, stokKodu: null };
    await kaydet(depo, k, 'onayda');
    const tur = 'malzemeler.kart-onay-bekliyor';
    assert.deepEqual(await bildirimler(kalite.id, tur, k), [
      { baslik: `Onay bekleyen malzeme kartı: ${k.stokKodu}`, metin: `${k.stokKodu} · Bildirim kart ${k.kimlik}`, yol: `/malzemeler?kart=${encodeURIComponent(k.kimlik)}` },
    ]);
    assert.deepEqual(await bildirimler(depo.id, tur, k), []);
    assert.deepEqual(await bildirimler(satinAlma.id, tur, k), []);
  });

  test('reddedilen kart gönderene "reddedildi" olarak düşer; reddeden almaz; taslak kayıt bildirim doğurmaz', async () => {
    const depo = await girisYap('b-depo-2', 'depo');
    const kalite = await girisYap('b-kalite-2', 'kalite');
    const k: Kart = { kimlik: `bil${++sayac}`, surum: null, stokKodu: null };
    await kaydet(depo, k, 'taslak');
    assert.deepEqual(await bildirimler(kalite.id, 'malzemeler.kart-onay-bekliyor', k), []);
    await kaydet(depo, k, 'onayda');
    await kaydet(kalite, k, 'taslak', 'Ölçü yanlış');
    const tur = 'malzemeler.kart-reddedildi';
    assert.deepEqual(await bildirimler(depo.id, tur, k), [
      { baslik: `Malzeme kartın reddedildi: ${k.stokKodu}`, metin: `${k.stokKodu} · Bildirim kart ${k.kimlik} · Neden: Ölçü yanlış`, yol: `/malzemeler?kart=${encodeURIComponent(k.kimlik)}` },
    ]);
    assert.deepEqual(await bildirimler(kalite.id, tur, k), []);
  });

  test('onaylanan kart ret bildirimi doğurmaz; gönderene "onaylandı" düşer, onaylayan almaz (3478)', async () => {
    const depo = await girisYap('b-depo-3', 'depo');
    const kalite = await girisYap('b-kalite-3', 'kalite');
    const k: Kart = { kimlik: `bil${++sayac}`, surum: null, stokKodu: null };
    await kaydet(depo, k, 'onayda');
    await kaydet(kalite, k, 'aktif');
    assert.deepEqual(await bildirimler(depo.id, 'malzemeler.kart-reddedildi', k), []);
    assert.deepEqual((await bildirimler(depo.id, 'malzemeler.kart-onaylandi', k)).map((b) => b.baslik), [`Malzeme kartın onaylandı: ${k.stokKodu}`]);
    assert.deepEqual(await bildirimler(kalite.id, 'malzemeler.kart-onaylandi', k), []);
  });

  test('karar verilince "onay bekliyor" bütün onaycılarda okundu olur; yeniden gönderilen kart yeni bildirim açar', async () => {
    const depo = await girisYap('b-depo-4', 'depo');
    const kalite = await girisYap('b-kalite-4', 'kalite');
    const mudur = await girisYap('b-mudur-4', 'mudur');
    const k: Kart = { kimlik: `bil${++sayac}`, surum: null, stokKodu: null };
    const acik = (kisiId: number) => vt().sorgu<{ id: number }>(
      "SELECT id FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'malzemeler.kart-onay-bekliyor' AND tekil_anahtar LIKE '%' || $2 AND okundu IS NULL", [kisiId, k.kimlik]);
    await kaydet(depo, k, 'onayda');
    assert.equal((await acik(kalite.id)).length, 1);
    assert.equal((await acik(mudur.id)).length, 1);
    await kaydet(kalite, k, 'taslak');
    assert.deepEqual(await onayKarari(vt(), 'malzemeler.kart-onay-bekliyor', k.kimlik), ['reddedildi', kalite.id, null]);
    assert.deepEqual([(await acik(kalite.id)).length, (await acik(mudur.id)).length], [0, 0]);
    await kaydet(depo, k, 'onayda');
    assert.equal((await acik(mudur.id)).length, 1);
    await kaydet(mudur, k, 'aktif');
    assert.deepEqual(await onayKarari(vt(), 'malzemeler.kart-onay-bekliyor', k.kimlik), ['onaylandi', mudur.id, null]);
    assert.deepEqual([(await acik(kalite.id)).length, (await acik(mudur.id)).length], [0, 0]);
  });

  test('MLZ-EP-1 (4686): onay isteği, onay ve ret e-postası kartı, kalitesini ve ölçüsünü taşır; teknik not gitmez', async () => {
    const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    const onceki = { ...process.env };
    const satinAlma = await girisYap('b-satin-alma-ep', 'satin_alma');
    const kalite = await girisYap('b-kalite-ep', 'kalite');
    const mailler = (kisiId: number, k: Kart) => ortam!.sahip.sorgu<{ tur: string; baslik: string; kayitNo: string | null; ayrinti: Record<string, unknown> | null }>(
      `SELECT b.tur, q.baslik, q.kayit_no AS "kayitNo", q.ayrinti FROM bildirim_kaydi b JOIN bildirim_eposta_kuyrugu q ON q.bildirim_id = b.id
        WHERE b.kisi_id = $1 AND b.tekil_anahtar LIKE '%' || $2 ORDER BY b.id`, [kisiId, k.kimlik]);
    Object.assign(process.env, POSTA);
    await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await ortam!.sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) SELECT t, true, 'hemen', $1 FROM unnest($2::text[]) t",
      [yoneticiId, ['malzemeler.kart-onay-bekliyor', 'malzemeler.kart-onaylandi', 'malzemeler.kart-reddedildi']]);
    try {
      const k: Kart = { kimlik: `bil${++sayac}`, surum: null, stokKodu: null };
      await kaydet(satinAlma, k, 'onayda');
      const boy = (tamKart({ id: k.kimlik, tur: 'hammadde' }, `HM|metal|${k.kimlik}`) as { dims?: { l: number } }).dims?.l;
      const olcu = `Ø20×${boy} mm`;
      const beklenen = (tur: string, baslik: string, yapan: string) => ({
        tur, baslik, kayitNo: k.stokKodu, ayrinti: { islemYapan: yapan, kalemler: { basliklar: ['Malzeme', 'Kalite', 'Ölçü'], toplam: 1, satirlar: [{ kod: k.stokKodu, ad: `Bildirim kart ${k.kimlik}`, hucreler: ['S235', olcu] }] } },
      });
      const istek = beklenen('malzemeler.kart-onay-bekliyor', 'Malzeme kartı açıldı, onay bekliyor', 'Deneme b-satin-alma-ep');
      assert.deepEqual(await mailler(kalite.id, k), [istek]);
      await kaydet(kalite, k, 'taslak');
      const ret = beklenen('malzemeler.kart-reddedildi', 'Malzeme kartı reddedildi', 'Deneme b-kalite-ep');
      assert.deepEqual(await mailler(satinAlma.id, k), [ret]);
      await kaydet(satinAlma, k, 'onayda');
      await kaydet(kalite, k, 'aktif');
      assert.deepEqual(await mailler(satinAlma.id, k), [ret, beklenen('malzemeler.kart-onaylandi', 'Malzeme kartı onaylandı', 'Deneme b-kalite-ep')]);
      assert.doesNotMatch(JSON.stringify(await mailler(kalite.id, k)), /folyo/);
    } finally {
      for (const d of Object.keys(POSTA)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
    }
  });
});
