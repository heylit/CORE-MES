import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, Talep, Talebim, TaleplerimCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { ayrilanTalepEkle } from './sorgular.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';

// 4543 a: talebin kategorisi (ayardaki liste ya da serbest ad) ve satın alma ayarlarındaki talep kategorileri listesi.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma talep kategorisi 4543 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const c: Record<string, string> = {};
  let yoneticiId = 0;

  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const vt = ortam!.vt;
    const rol = (await vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    await vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    c[kullaniciAdi] = await giris(kullaniciAdi);
  }
  const ac = (kategori?: unknown) => istek(c.talep!, 'POST', '/satin-alma-talepleri/hizli-ac', {
    id: randomUUID(), ...(kategori === undefined ? {} : { kategori }), kalemler: [{ ad: 'ORN eldiven', birim: 'çift', miktar: '2' }],
  });
  const benimki = async (id: string): Promise<Talebim> =>
    tamam<TaleplerimCevabi>(await istek(c.talep!, 'GET', '/satin-alma-taleplerim?sinir=50')).talepler.find((t) => t.id === id)!;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_talep_kategorisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin sahibince düzenlendiği taslak akışını sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    await rolluKisi('satinalma', 'satin_alma');
    await rolluKisi('talep', 'kalite');
    await rolluKisi('operator', 'operator');
  });
  after(async () => { await ortam?.kaldir(); });

  test('göç: varsayılan beş kategori; talep açan öneri listesini okur, talep açamayan 403', async () => {
    const beklenen = ['Malzeme', 'Hizmet', 'Dış üretim', 'İdari işler', 'Takımhane'];
    assert.deepEqual(tamam<{ kategoriler: string[] }>(await istek(c.talep!, 'GET', '/satin-alma-talepleri/kategori-secenekleri')).kategoriler, beklenen);
    assert.deepEqual(tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).ayarlar.talepKategorileri, beklenen);
    assert.equal((await istek(c.operator!, 'GET', '/satin-alma-talepleri/kategori-secenekleri')).statusCode, 403);
  });

  test('talep listeden ya da serbest adla açılır, kırpılır; boş ve gelmeyen kategorisizdir; 60 harften uzun 400', async () => {
    const liste = tamam<Talebim>(await ac('Takımhane'));
    assert.equal((await benimki(liste.id)).kategori, 'Takımhane');
    const serbest = tamam<Talebim>(await ac('  ORN Kalıphane  '));
    assert.equal((await benimki(serbest.id)).kategori, 'ORN Kalıphane');
    for (const k of ['', '   ', undefined]) assert.equal((await benimki(tamam<Talebim>(await ac(k)).id)).kategori, null);
    assert.equal((await ac('x'.repeat(61))).statusCode, 400);
    // Serbest ad ayar listesine eklenmez.
    assert.equal(tamam<{ kategoriler: string[] }>(await istek(c.talep!, 'GET', '/satin-alma-talepleri/kategori-secenekleri')).kategoriler.includes('ORN Kalıphane'), false);
  });

  test('sahibi düzenlerken kategori değişir; gelmeyen alan korunur, boş metin kaldırır', async () => {
    const t = tamam<Talebim>(await ac('Malzeme'));
    const duzenle = async (ek: Record<string, unknown>) => {
      const s = await benimki(t.id);
      return tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
        surum: s.surum, aciklama: '', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })), ...ek,
      }));
    };
    assert.equal((await duzenle({ kategori: 'Hizmet' })).kategori, 'Hizmet');
    assert.equal((await duzenle({})).kategori, 'Hizmet');
    assert.equal((await duzenle({ kategori: '' })).kategori, null);
  });

  // Test tur 1: kategoriyi taşıyan öteki yollar (merkez kaydı, güncelleme talebi, birleştirme, ayrılan talep).
  const merkezde = async (id: string): Promise<Talep> => tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).talepler.find((t) => t.id === id)!;
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, kategori: _c, ...g } = t;
    return g;
  };
  const degerlendirmede = async (kategori: string | null): Promise<Talep> => {
    const t = tamam<Talebim>(await ac(kategori ?? undefined));
    return tamam<Talep>(await istek(c.satinalma!, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...govde(await merkezde(t.id)), durum: 'teklif_isteniyor' }));
  };

  test('merkez kaydı kategori göndermezse kategori kalır; güncelleme talebi gelmeyen kategoriyi eskiden alır, gelen kategoriyi yazar', async () => {
    const t = await degerlendirmede('Takımhane');
    assert.equal(t.kategori, 'Takımhane', 'kategori alanı gönderilmeyen merkez kaydı kategoriyi silmez');
    const guncelle = async (ek: Record<string, unknown>) => {
      const s = await benimki(t.id);
      return tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${t.id}/guncelleme-ac`, {
        id: randomUUID(), surum: s.surum, aciklama: '', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })), ...ek,
      }));
    };
    assert.equal((await guncelle({})).kategori, 'Takımhane');
    const u = await degerlendirmede('Malzeme');
    const s = await benimki(u.id);
    const yeni = tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${u.id}/guncelleme-ac`, {
      id: randomUUID(), surum: s.surum, aciklama: '', kategori: 'Hizmet', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })),
    }));
    assert.equal(yeni.kategori, 'Hizmet');
  });

  test('birleşik talep kaynakların ortak kategorisini alır; farklı kategoride boş kalır; ayrılan talep kaynağın kategorisini taşır', async () => {
    const birlestir = async (a: Talep, b: Talep) =>
      tamam<Talep>(await istek(c.satinalma!, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] })).kategori;
    assert.equal(await birlestir(await degerlendirmede('Takımhane'), await degerlendirmede('Takımhane')), 'Takımhane');
    assert.equal(await birlestir(await degerlendirmede('Takımhane'), await degerlendirmede('Hizmet')), null);
    assert.equal(await birlestir(await degerlendirmede('Hizmet'), await degerlendirmede(null)), null);
    const k = await degerlendirmede('Dış üretim');
    const yeniId = randomUUID();
    await ortam!.vt.tx((db) => ayrilanTalepEkle(db, k.id, yeniId, 'ORN-ST-4543'));
    assert.equal((await ortam!.sahip.tek<{ kategori: string | null }>('SELECT kategori FROM satin_alma_talep WHERE id = $1', [yeniId]))?.kategori, 'Dış üretim');
  });

  test('ayar listesi kaydedilir (sıra, tekrar tek); listeyi göndermeyen kayıt korur', async () => {
    const a = tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).ayarlar;
    const govde = {
      agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi,
      kurlar: a.kurlar.map((k) => ({ paraBirimi: k.paraBirimi })), kategoriler: a.kategoriler, birimler: [], onayLimitleri: [],
    };
    tamam(await istek(c.satinalma!, 'POST', '/satin-alma-ayarlari/kaydet', { ...govde, talepKategorileri: ['Takımhane', 'ORN Bakım', 'Takımhane'], surum: a.surum }));
    const b = tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).ayarlar;
    assert.deepEqual(b.talepKategorileri, ['Takımhane', 'ORN Bakım']);
    tamam(await istek(c.satinalma!, 'POST', '/satin-alma-ayarlari/kaydet', { ...govde, surum: b.surum }));
    assert.deepEqual(tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).ayarlar.talepKategorileri, ['Takımhane', 'ORN Bakım']);
  });

  test('kısıt: kırpılmamış ya da boş kategori veritabanında reddedilir', async () => {
    const t = tamam<Talebim>(await ac());
    for (const k of [' ORN', '']) {
      await assert.rejects(ortam!.sahip.sorgu('UPDATE satin_alma_talep SET kategori = $2 WHERE id = $1', [t.id, k]), /satin_alma_talep_kategori/);
    }
  });
});
