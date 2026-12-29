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

// Kategoriyi taşıyan yollar: merkez kaydı, güncelleme, birleştirme, ayrılan talep. Kategori kuralları kategori/kategori.test.ts'tedir.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('kategoriyi taşıyan yollar 4543, 5450 (gerçek PostgreSQL)', () => {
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
    await rolluKisi('talep', 'takimhane_operatoru');
  });
  after(async () => { await ortam?.kaldir(); });

  const merkezde = async (id: string): Promise<Talep> => tamam<AcilisCevabi>(await istek(c.satinalma!, 'GET', '/satin-alma-acilis')).talepler.find((t) => t.id === id)!;
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, kategori: _c, ...g } = t;
    return g;
  };
  const degerlendirmede = async (kategori: string | null): Promise<Talep> => {
    const t = tamam<Talebim>(await ac(kategori ?? 'Sarf'));
    // Kategorisiz talep yalnız eskilerden ve kategori istemeyen yollardan (Logo, birleştirme) gelir.
    if (kategori === null) await ortam!.sahip.sorgu('UPDATE satin_alma_talep SET kategori = NULL WHERE id = $1', [t.id]);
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
    const u = await degerlendirmede('Sarf');
    const s = await benimki(u.id);
    const guncelleU = (kategori: string | null) => istek(c.talep!, 'POST', `/satin-alma-talepleri/${u.id}/guncelleme-ac`, {
      id: randomUUID(), surum: s.surum, aciklama: '', kategori: kategori ?? '', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })),
    });
    // Değişen kategori yeni talepteki kuralla denetlenir; ret güncelleme talebi açmaz.
    assert.equal((await guncelleU('Hizmet')).statusCode, 403);
    assert.equal((await guncelleU(null)).statusCode, 400);
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_talep WHERE guncellenen_talep_id = $1', [u.id]))?.n, 0);
    const yeni = tamam<Talebim>(await guncelleU('Takımhane'));
    assert.deepEqual([yeni.kategori, yeni.no.split('-')[0]], ['Takımhane', 'TKM']);
  });

  test('kuralı kalmamış kategorili eski talep, kategorisi değişmeden güncellenir ve ST numarası alır', async () => {
    const t = await degerlendirmede('Sarf');
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET kategori = 'ORN Eski' WHERE id = $1", [t.id]);
    const s = await benimki(t.id);
    const yeni = tamam<Talebim>(await istek(c.talep!, 'POST', `/satin-alma-talepleri/${t.id}/guncelleme-ac`, {
      id: randomUUID(), surum: s.surum, aciklama: '', kategori: 'ORN Eski', kalemler: s.kalemler.map((x) => ({ id: x.id, miktar: x.miktar })),
    }));
    assert.deepEqual([yeni.kategori, yeni.no.split('-')[0]], ['ORN Eski', 'ST']);
  });

  test('birleşik talep kaynakların ortak kategorisini alır; farklı kategoride boş kalır; ayrılan talep kaynağın kategorisini taşır', async () => {
    const birlesen = async (a: Talep, b: Talep) =>
      tamam<Talep>(await istek(c.satinalma!, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] }));
    const birlestir = async (a: Talep, b: Talep) => { const t = await birlesen(a, b); return [t.kategori ?? null, t.no.split('-')[0]]; };
    assert.deepEqual(await birlestir(await degerlendirmede('Takımhane'), await degerlendirmede('Takımhane')), ['Takımhane', 'TKM']);
    assert.deepEqual(await birlestir(await degerlendirmede('Takımhane'), await degerlendirmede('Sarf')), [null, 'ST']);
    assert.deepEqual(await birlestir(await degerlendirmede('Sarf'), await degerlendirmede(null)), [null, 'ST']);
    const k = await degerlendirmede('Takımhane');
    const yeniId = randomUUID();
    await ortam!.vt.tx((db) => ayrilanTalepEkle(db, k.id, yeniId, 'ORN-ST-4543'));
    assert.equal((await ortam!.sahip.tek<{ kategori: string | null }>('SELECT kategori FROM satin_alma_talep WHERE id = $1', [yeniId]))?.kategori, 'Takımhane');
  });

  test('kısıt: kırpılmamış ya da boş kategori veritabanında reddedilir', async () => {
    const t = tamam<Talebim>(await ac('Sarf'));
    for (const k of [' ORN', '']) {
      await assert.rejects(ortam!.sahip.sorgu('UPDATE satin_alma_talep SET kategori = $2 WHERE id = $1', [t.id, k]), /satin_alma_talep_kategori/);
    }
  });
});
