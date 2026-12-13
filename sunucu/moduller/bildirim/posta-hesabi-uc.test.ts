import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { postaDenemeCevabi, postaHesabimCevabi, postaHesaplariCevabi } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hesapAcamayanlariTemizle } from './belge-eposta/servis.ts';

const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 7).toString('base64');
interface Cevap<T = unknown> { durum: number; govde: T }

// 4425 E2 kişi posta hesabı uçları (KURGU Testler T5, T6): gerçek PostgreSQL ve gerçek giriş akışı. Posta sunucusu 'yok' kipinde:
// kişi parolası şifresiz hatta gitmediği için deneme bağlanmadan reddedilir.
describe('kişi posta hesabı uçları (4425 E2; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sayac = 0;
  const eskiOrtam = { ...process.env };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): number => {
    const id = kisiler.get(ad);
    if (id === undefined) throw new Error(`kişi yok: ${ad}`);
    return id;
  };
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(ad, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerezler.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function personel(kisiId: number, eposta: string | null): Promise<void> {
    const im = await o().sahip.tek<{ id: number }>('SELECT id FROM is_merkezi ORDER BY id LIMIT 1');
    await o().sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, eposta, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_bph_${String(++sayac)}`, kisiId, im?.id, eposta, kim('yonetici')]);
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string, eposta: string | null): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, kim('yonetici'), yeni, rol?.id ?? 0);
      await rolAl(db, kim('yonetici'), yeni, yoneticiRolu?.id ?? 0);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    await personel(id, eposta);
    await giris(kullaniciAdi);
  }
  const ayar = (anahtar: string, deger: unknown): Promise<unknown> => tamam('yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger });

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:9', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    ortam = await testVeritabaniKur('posta_hesabi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TBPH', 'Deneme Merkezi')");
    await personel(kim('yonetici'), 'yonetici@ornek.local');
    await kisiEkle('satinalma', 'satin_alma', 'satinalma@ornek.local');
    await kisiEkle('satinalma2', 'satin_alma', 'satinalma2@ornek.local');
    await kisiEkle('adressiz', 'satin_alma', null);
    await kisiEkle('bakimci', 'bakim', 'bakimci@ornek.local');
    await ayar('bildirim.eposta-kipi', 'kurum-ici');
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  const satir = (kisiId: number) => o().sahip.tek<{ sifreli: Buffer; kaydeden: number; sonSonuc: string | null; sonHata: string | null }>(
    'SELECT sifreli, kaydeden_kisi_id AS kaydeden, son_sonuc AS "sonSonuc", son_hata AS "sonHata" FROM bildirim_posta_hesabi WHERE kisi_id = $1', [kisiId]);
  const PAROLA_1 = 'ORN-kisi-parolasi-1';
  const PAROLA_2 = 'ORN-yonetici-girdi-2';

  test('kişi kendi parolasını girer: cevapta, okumada, tabloda ve denetim kaydında parola yok', async () => {
    const c = await istek('satinalma', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: PAROLA_1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(postaHesabimCevabi.parse(c.govde).kayitli, true);
    assert.equal(JSON.stringify(c.govde).includes(PAROLA_1), false);
    const g = await istek('satinalma', 'GET', '/bildirimler/posta-hesabim');
    assert.equal(JSON.stringify(g.govde).includes(PAROLA_1), false);
    const r = await satir(kim('satinalma'));
    assert.equal(r?.kaydeden, kim('satinalma'));
    assert.equal(r.sifreli.includes(Buffer.from(PAROLA_1)), false);
    const d = await o().sahip.sorgu<{ govde: string }>("SELECT govde::text AS govde FROM denetim_kaydi WHERE yol LIKE '%/posta-hesabim/kaydet'");
    assert.ok(d.length > 0);
    assert.equal(d.some((x) => x.govde.includes(PAROLA_1)), false);
  });

  test('BEP-03: anahtar ortamda yoksa parola yazılmaz (409); İK adresi olmayan ve satın almada yazmayan kişiye hesap açılmaz', async () => {
    delete process.env['TMIV2_POSTA_HESAP_ANAHTARI'];
    try {
      const c = await istek('satinalma2', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: PAROLA_1 });
      assert.equal(c.durum, 409);
      assert.equal(await satir(kim('satinalma2')), null);
    } finally {
      process.env['TMIV2_POSTA_HESAP_ANAHTARI'] = ANAHTAR;
    }
    assert.equal((await istek('adressiz', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: PAROLA_1 })).durum, 409);
    assert.equal((await istek('bakimci', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: PAROLA_1 })).durum, 403);
    assert.equal((await istek('yonetici', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('bakimci'))}/parola`, { parola: PAROLA_1 })).durum, 409);
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/eposta/hesaplar/999999/parola', { parola: PAROLA_1 })).durum, 404);
    assert.equal(await satir(kim('bakimci')), null);
  });

  test('T5: yönetici kişi adına parola girer, göremez; o hesapla gönderemez, deneme hep oturum kişisinin hesabıyla', async () => {
    assert.equal((await istek('satinalma', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('satinalma2'))}/parola`, { parola: PAROLA_2 })).durum, 403);
    const c = await istek('yonetici', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('satinalma2'))}/parola`, { parola: PAROLA_2 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(JSON.stringify(c.govde).includes(PAROLA_2), false);
    const s2 = postaHesaplariCevabi.parse(c.govde).hesaplar.find((h) => h.kisiId === kim('satinalma2'));
    assert.equal(s2?.kayitli, true);
    assert.equal((await satir(kim('satinalma2')))?.kaydeden, kim('yonetici'));
    assert.equal(postaHesaplariCevabi.parse(await tamam('yonetici', 'GET', '/bildirimler/eposta/hesaplar')).hesaplar.some((h) => h.kisiId === kim('bakimci')), false);
    // Yöneticinin kendi hesabı yok: başkasının kayıtlı hesabı olsa da deneme gönderilmez.
    assert.equal((await istek('yonetici', 'POST', '/bildirimler/posta-hesabim/dene')).durum, 409);
  });

  test("BEP-04: deneme 'yok' güvenlik kipinde kişi parolası gönderilmez, sonuç hesaba yazılır; kopyalanan şifreli parola çözülmez", async () => {
    const d = postaDenemeCevabi.parse(await tamam('satinalma', 'POST', '/bildirimler/posta-hesabim/dene'));
    assert.deepEqual(d, { sonuc: 'gonderilemedi', neden: 'Posta sunucusu bağlantısı şifresiz; kişi parolası gönderilmez' });
    const h = postaHesabimCevabi.parse(await tamam('satinalma', 'GET', '/bildirimler/posta-hesabim'));
    assert.deepEqual([h.sonSonuc, h.sonDeneme === null, h.sonHata === null], ['gonderilemedi', false, false]);
    // Parola yeniden girilince eski denemenin sonucu yeni parolaya ait değildir: deneme alanları boşalır.
    const yeni = postaHesabimCevabi.parse(await tamam('satinalma', 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: PAROLA_1 }));
    assert.deepEqual([yeni.kayitli, yeni.sonDeneme, yeni.sonSonuc, yeni.sonHata], [true, null, null, null]);
    assert.deepEqual([(await satir(kim('satinalma')))?.sonSonuc, (await satir(kim('satinalma')))?.sonHata], [null, null]);
    await o().sahip.sorgu(
      `UPDATE bildirim_posta_hesabi h SET sifreli = k.sifreli, iv = k.iv, etiket = k.etiket FROM bildirim_posta_hesabi k
        WHERE h.kisi_id = $1 AND k.kisi_id = $2`, [kim('satinalma2'), kim('satinalma')]);
    const c = postaDenemeCevabi.parse(await tamam('satinalma2', 'POST', '/bildirimler/posta-hesabim/dene'));
    assert.deepEqual(c, { sonuc: 'gonderilemedi', neden: 'Hesap çözülemedi; parolayı yeniden girin.' });
    assert.equal(JSON.stringify(c).includes(PAROLA_1), false);
  });

  test('kişi kendi hesabını siler; yönetici kişi hesabını siler; olmayan hesap 404', async () => {
    assert.equal(postaHesabimCevabi.parse(await tamam('satinalma2', 'POST', '/bildirimler/posta-hesabim/sil')).kayitli, false);
    assert.equal((await istek('satinalma2', 'POST', '/bildirimler/posta-hesabim/sil')).durum, 404);
    await tamam('yonetici', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('satinalma2'))}/parola`, { parola: PAROLA_2 });
    const l = postaHesaplariCevabi.parse(await tamam('yonetici', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('satinalma2'))}/sil`));
    assert.equal(l.hesaplar.find((h) => h.kisiId === kim('satinalma2'))?.kayitli, false);
    assert.equal(await satir(kim('satinalma2')), null);
  });

  test('BEP-03: İK\'da pasife alınan ya da satın alma yazma işlemi kalkan kişinin hesabı silinir; listede görünmez', async () => {
    await tamam('yonetici', 'POST', `/bildirimler/eposta/hesaplar/${String(kim('satinalma2'))}/parola`, { parola: PAROLA_2 });
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kim('satinalma2')]);
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))?.id ?? 0;
    const bakim = await rol('bakim');
    const satinAlma = await rol('satin_alma');
    await o().vt.tx(async (db) => { await rolAta(db, kim('yonetici'), kim('satinalma'), bakim); await rolAl(db, kim('yonetici'), kim('satinalma'), satinAlma); });
    const silinen = await o().vt.tx((db) => hesapAcamayanlariTemizle(db));
    assert.deepEqual([...silinen].sort((a, b) => a - b), [kim('satinalma'), kim('satinalma2')].sort((a, b) => a - b));
    assert.equal(await satir(kim('satinalma2')), null);
    assert.equal(await satir(kim('satinalma')), null);
  });
});
