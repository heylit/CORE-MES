import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Proje } from '#paylasilan/sozlesme/projeler.ts';
import type { AcilisCevabi, Talebim, Talep, TalepKategorileriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { kablola } from '../../kablolama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { genelProjeHazirla } from '../projeler/disari.ts';
import { ILETILER } from './kurallar.ts';

// Talepte proje zorunludur; projesi olmayan alım (sarf, takım, kalite, idari) yılın genel projesine yazılır ve bedeli genel giderde kalır.
// Maliyet yolu satin-alma.test.ts'tedir (2611 a).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

describe('talepte zorunlu proje ve yılın genel projesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let gen = '';
  const cerez: Record<string, string> = {};

  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: object): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${url}`, payload, headers: yontem === 'POST' ? { cookie: cerez[kim]!, 'istek-kimligi': randomUUID() } : { cookie: cerez[kim]! },
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const girisYap = async (kim: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: kim, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez[kim] = String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const ac = (kim: string, kategori: string, ek: object = {}) =>
    istek(kim, 'POST', '/satin-alma-talepleri/hizli-ac', { id: randomUUID(), kategori, tur: 'malzeme', kalemler: [{ ad: 'ORN eldiven', birim: 'çift', miktar: '2' }], ...ek });
  const isaret = async (id: string) => (await ortam.sahip.tek<{ x: boolean }>('SELECT genel_proje AS x FROM satin_alma_talep WHERE id = $1', [id]))!.x;
  const merkez = async (id: string): Promise<Talep> => tamam<AcilisCevabi>(await istek('satinalma', 'GET', '/satin-alma-acilis')).talepler.find((t) => t.id === id)!;
  const kaydet = async (id: string, ek: Partial<Talep>) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = await merkez(id);
    return tamam<Talep>(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...g, ...ek }));
  };
  const projeler = () => ortam.sahip.sorgu<{ id: number; kod: string; durum: string }>("SELECT id, kod, durum FROM projeler_proje WHERE kod LIKE '%GEN' ORDER BY id");
  const projeAc = async (g: object) => tamam<Proje>(await istek('yonetici', 'POST', '/projeler', g));
  const yazisiYok = async (is: () => Promise<Cevap>, kod: number, ileti: string) => {
    const say = () => ortam.sahip.tek<{ n: number; s: number }>("SELECT (SELECT count(*)::int FROM satin_alma_talep) AS n, (SELECT coalesce(sum(son_sira), 0)::int FROM ayar_numara_sayaci WHERE anahtar = 'satin-alma.talep-no') AS s");
    const once = await say();
    const r = await is();
    assert.deepEqual([r.statusCode, (r.json() as { mesaj: string }).mesaj], [kod, ileti], r.body);
    assert.deepEqual(await say(), once, 'ret talep açmaz, numara harcamaz');
  };

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('genel_proje');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisYap('yonetici');
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    for (const [kim, kod] of [['depo', 'depo'], ['planlama', 'planlama_muduru'], ['satinalma', 'satin_alma'], ['idari', 'idari_isler']] as const) {
      await ortam.vt.tx(async (db) => {
        const rol = (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!;
        const id = await yoneticiOlustur(db, { ad: `Deneme ${kim}`, kullaniciAdi: kim, parola: PAROLA });
        const k = await rolAta(db, yoneticiId, id, rol.id);
        for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      });
      await girisYap(kim);
    }
    const yy = (await ortam.sahip.tek<{ yy: string }>("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YY') AS yy"))!.yy;
    gen = `${yy}-URT-GEN`;
  });
  after(async () => { await ortam?.kaldir(); });

  test('genel proje yokken: form onu hazır gösterir ama okuma açmaz; talep geri alınırsa proje de geri alınır', async () => {
    const { kategoriler } = tamam<TalepKategorileriCevabi>(await istek('depo', 'GET', '/satin-alma-talepleri/kategori-secenekleri'));
    assert.deepEqual(kategoriler.map((k) => [k.onKod, k.genelProje]), [['SRF', { id: null, kod: gen, ad: 'Üretim ve fabrika genel' }]]);
    assert.deepEqual(await projeler(), []);
    await assert.rejects(ortam.vt.tx(async (db) => { await genelProjeHazirla(db, yoneticiId, 'URT'); throw new Error('ORN geri al'); }), /ORN geri al/);
    assert.deepEqual(await projeler(), []);
  });

  test('aynı anda açılan iki sarf talebi tek genel proje açar; ikisi de ona yazılır ve proje geçmişi kendiliğinden açıldığını söyler', async () => {
    const [a, b] = (await Promise.all([ac('depo', 'Sarf'), ac('depo', 'Sarf')])).map((r) => tamam<Talebim>(r)) as [Talebim, Talebim];
    const l = await projeler();
    assert.deepEqual(l.map((p) => [p.kod, p.durum]), [[gen, 'aktif']]);
    assert.deepEqual([a.proje?.kod, b.proje?.kod], [gen, gen]);
    assert.deepEqual([await isaret(a.id), await isaret(b.id)], [true, true]);
    const gecmis = await ortam.sahip.sorgu<{ metin: string }>('SELECT serbest_metin AS metin FROM projeler_statu_kaydi WHERE proje_id = $1', [l[0]!.id]);
    assert.deepEqual(gecmis, [{ metin: 'Satın alma talebi için kendiliğinden açıldı' }]);
  });

  test('idari talep idari genel projeye yazılır; üretim talebinde proje seçilmezse 400, seçilen projeye yazılır', async () => {
    assert.equal(tamam<Talebim>(await ac('idari', 'İdari işler')).proje?.kod, gen.replace('URT', 'IDR'));
    await yazisiYok(() => ac('planlama', 'Üretim'), 400, ILETILER.projeZorunlu);
    const p = await projeAc({ ad: 'ORN yatırım', kategori: 'YAT' });
    const t = tamam<Talebim>(await ac('planlama', 'Üretim', { projeId: p.id }));
    assert.deepEqual([t.proje?.kod, await isaret(t.id)], [p.kod, false]);
    // Sarfta da başka proje seçilebilir; elle seçilen genel proje de genel giderdedir.
    assert.equal(tamam<Talebim>(await ac('depo', 'Sarf', { projeId: p.id })).proje?.kod, p.kod);
    const elle = tamam<Talebim>(await ac('planlama', 'Üretim', { projeId: (await projeler())[0]!.id }));
    assert.equal(await isaret(elle.id), true);
  });

  test('işaret yalnız proje değişince yeniden yazılır: genel projedeki eski talep kaydedilince de projenin maliyetinde kalır', async () => {
    const t = tamam<Talebim>(await ac('depo', 'Sarf'));
    await ortam.sahip.sorgu('UPDATE satin_alma_talep SET genel_proje = false WHERE id = $1', [t.id]);
    await kaydet(t.id, { notlar: 'ORN not' });
    assert.equal(await isaret(t.id), false);
    const genelId = (await merkez(t.id)).projeId!;
    const baska = await projeAc({ ad: 'ORN garanti', kategori: 'GAR' });
    await kaydet(t.id, { projeId: baska.id });
    assert.equal(await isaret(t.id), false);
    await kaydet(t.id, { projeId: genelId });
    assert.equal(await isaret(t.id), true);
    await kaydet(t.id, { projeId: null });
    assert.equal(await isaret(t.id), false);
  });

  test('işareti farklı iki talep birleştirilmez, nedeni söylenir; aynıysa birleşik talep işareti taşır', async () => {
    const [eski, a, b] = [tamam<Talebim>(await ac('depo', 'Sarf')), tamam<Talebim>(await ac('depo', 'Sarf')), tamam<Talebim>(await ac('depo', 'Sarf'))];
    await ortam.sahip.sorgu('UPDATE satin_alma_talep SET genel_proje = false WHERE id = $1', [eski.id]);
    const birlestir = (...idler: string[]) => istek('satinalma', 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: idler });
    await yazisiYok(() => birlestir(eski.id, a.id), 422, ILETILER.birlesmeGenelProje);
    assert.equal(await isaret(tamam<Talep>(await birlestir(a.id, b.id)).id), true);
  });

  test('yılın genel projesi kapatılamaz, geçen yılınki kapatılır; kapalı kalmışsa ilk talep yeniden açar', async () => {
    const [p] = await projeler();
    const kapat = async (id: number, durum = 'tamamlandi') => {
      const g = tamam<Proje>(await istek('yonetici', 'GET', `/projeler/${String(id)}`));
      return istek('yonetici', 'POST', `/projeler/${String(id)}/guncelle`, { ad: g.ad, firmaId: null, baslangic: null, bitis: null, aciklama: null, durum, surum: g.surum });
    };
    for (const durum of ['tamamlandi', 'iptal']) {
      const r = await kapat(p!.id, durum);
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.body, /bu yılın genel projesi/);
    }
    const gecen = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, kategori, olusturan_id) VALUES ('20-URT-GEN', 'ORN geçen yıl', 'URT', $1) RETURNING id", [yoneticiId]))!.id;
    assert.equal(tamam<Proje>(await kapat(gecen)).durum, 'tamamlandi');

    await ortam.sahip.sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [p!.id]);
    const { kategoriler } = tamam<TalepKategorileriCevabi>(await istek('depo', 'GET', '/satin-alma-talepleri/kategori-secenekleri'));
    assert.equal(kategoriler[0]!.genelProje?.id, null);
    assert.equal(tamam<Talebim>(await ac('depo', 'Sarf')).proje?.id, p!.id);
    assert.equal((await projeler()).find((x) => x.id === p!.id)?.durum, 'aktif');
    const son = await ortam.sahip.tek<{ metin: string; notu: string }>('SELECT serbest_metin AS metin, notu FROM projeler_statu_kaydi WHERE proje_id = $1 ORDER BY id DESC LIMIT 1', [p!.id]);
    assert.deepEqual(son, { metin: 'Yeniden açıldı', notu: 'Satın alma talebi için kendiliğinden yeniden açıldı.' });
  });
});
