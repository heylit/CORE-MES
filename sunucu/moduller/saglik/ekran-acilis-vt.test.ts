import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uclariKaydet } from '#cekirdek/uc.ts';
import { hataYonetiminiKur, uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { ekranAcilisHiziniSifirla, ekranAcilisTemizligi } from './ekran-acilis.ts';
import { saglikUclari } from './uclar.ts';

const PAROLA = 'dogru-parola-1';
const olcu = (rota: string, sureMs: number, sonuc = 'tamam', onbellek = false) => ({ rota, sureMs, sonuc, onbellek });

describe('ekran açılış ölçüsü uçları (4625, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let uyg: FastifyInstance;
  let yonetici = '';
  let izleyen = '';
  const acik = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  const post = (cookie: string | null, govde: unknown) => uyg.inject({ method: 'POST', url: '/api/saglik/ekran-acilislari', ...(cookie === null ? {} : { headers: { cookie } }), payload: govde as object });
  const olculer = async (cookie: string) => uyg.inject({ method: 'GET', url: '/api/saglik/olculer', headers: { cookie } });

  before(async () => {
    ortam = await testVeritabaniKur('saglikacilis');
    const tam = await uygulamaKur({ vt: acik().vt, ayar: acik().ayar, kimlik: kimlikCozucu(acik().vt), denetle: denetimYaz });
    await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const izleyenId = await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi: 'izleyen', parola: PAROLA }));
    await acik().vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('izleyen', 'İzleyen')");
    await acik().vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'izleyen') WHERE kisi_id = $1", [izleyenId]);
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const c = await tam.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      return String(c.headers['set-cookie'] ?? '').split(';')[0] ?? '';
    };
    yonetici = await giris('yonetici');
    izleyen = await giris('izleyen');
    await tam.close();
    uyg = Fastify();
    hataYonetiminiKur(uyg);
    uclariKaydet(uyg, saglikUclari(30, { ayarOku: () => ({ commit: null, ortam: 'test' }), gitOku: async () => null }), { vt: acik().vt, kimlik: kimlikCozucu(acik().vt), denetle: denetimYaz });
  });
  after(async () => {
    await uyg.close();
    await ortam?.kaldir();
  });

  test('yazma: oturumsuz 401; her oturum yazar; kişi tutulmaz, sorgu dizgesi atılır; geçersiz gövde 400', async () => {
    ekranAcilisHiziniSifirla();
    assert.equal((await post(null, { olculer: [olcu('/stok', 100)] })).statusCode, 401);
    const c = await post(izleyen, { olculer: [olcu('/stok?ara=gizli', 100), olcu('/stok', 300), olcu('/stok', 500), olcu('/stok', 40, 'tamam', true), olcu('/stok', 12_000, 'terk')], kisiId: 999 });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { kaydedildi: 5 });
    const s = await acik().sahip.sorgu<{ rota: string }>('SELECT DISTINCT rota FROM saglik_ekran_acilis');
    assert.deepEqual(s.map((x) => x.rota), ['/stok']);
    const sutunlar = await acik().sahip.sorgu<{ ad: string }>("SELECT column_name AS ad FROM information_schema.columns WHERE table_name = 'saglik_ekran_acilis'");
    assert.ok(sutunlar.every((x) => !/kisi/.test(x.ad)));
    for (const kotu of [{ olculer: [] }, { olculer: [olcu('stok', 1)] }, { olculer: [olcu('/stok', 30_001)] }, { olculer: [olcu('/stok', 1, 'bilinmez')] }, { olculer: Array.from({ length: 21 }, () => olcu('/a', 1)) }]) {
      assert.equal((await post(izleyen, kotu)).statusCode, 400, JSON.stringify(kotu).slice(0, 80));
    }
  });

  test('okuma: izleyen 403; ortanca ve P75 yalnız ağdan gelen tamam açılıştan, terk ayrıca sayılır; veri yoksa null', async () => {
    assert.equal((await olculer(izleyen)).statusCode, 403);
    await post(yonetici, { olculer: [olcu('/kokpit', 200, 'hata')] });
    const c = await olculer(yonetici);
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json() as { ekranAcilis: { rota: string; tamam: number; terk: number; hata: number; ortancaMs: number | null; p75Ms: number | null }[] };
    assert.deepEqual(g.ekranAcilis.find((r) => r.rota === '/stok'), { rota: '/stok', tamam: 4, onbellek: 1, terk: 1, hata: 0, zamanAsimi: 0, ortancaMs: 300, p75Ms: 400 });
    assert.deepEqual(g.ekranAcilis.find((r) => r.rota === '/kokpit'), { rota: '/kokpit', tamam: 0, onbellek: 0, terk: 0, hata: 1, zamanAsimi: 0, ortancaMs: null, p75Ms: null });
  });

  test('tablo kısıtları: süre 0-30000 ms, sonuç dört değerden biri, rota 1-120 karakter', async () => {
    const yaz = (rota: string, sure: number, sonuc: string) =>
      acik().sahip.sorgu('INSERT INTO saglik_ekran_acilis (rota, sure_ms, sonuc) VALUES ($1, $2, $3)', [rota, sure, sonuc]);
    await assert.rejects(yaz('/ORN-kisit', -1, 'tamam'), /check/i);
    await assert.rejects(yaz('/ORN-kisit', 30001, 'tamam'), /check/i);
    await assert.rejects(yaz('/ORN-kisit', 10, 'bilinmeyen'), /check/i);
    await assert.rejects(yaz('', 10, 'tamam'), /check/i);
    await assert.rejects(yaz('/' + 'a'.repeat(120), 10, 'tamam'), /check/i);
    await yaz('/ORN-kisit', 30000, 'zaman-asimi');
    await acik().sahip.sorgu("DELETE FROM saglik_ekran_acilis WHERE rota = '/ORN-kisit'");
  });

  test('7 günden eski ölçü özete girmez; 90 gün temizliği', async () => {
    await acik().sahip.sorgu("UPDATE saglik_ekran_acilis SET an = now() - interval '8 days' WHERE rota = '/kokpit'");
    assert.equal(((await olculer(yonetici)).json() as { ekranAcilis: { rota: string }[] }).ekranAcilis.some((r) => r.rota === '/kokpit'), false);
    await acik().sahip.sorgu("UPDATE saglik_ekran_acilis SET an = now() - interval '91 days' WHERE rota = '/kokpit'");
    assert.equal(await acik().vt.tx((db) => ekranAcilisTemizligi(db, new Date())), 1); // saat-serbest: satır veritabanı saatine göre 91 gün geri çekildi
  });

  test('hız sınırı: kişi başına dakikada 20 istek, aşan 429; denetim defterine gövde girmez', async () => {
    ekranAcilisHiziniSifirla();
    const kodlar: number[] = [];
    for (let i = 0; i < 22; i++) kodlar.push((await post(izleyen, { olculer: [olcu('/sinir-denemesi', i)] })).statusCode);
    assert.equal(kodlar.filter((k) => k === 200).length, 20);
    assert.deepEqual(kodlar.slice(20), [429, 429]);
    const d = await acik().vt.sorgu<{ metin: string }>("SELECT row_to_json(x)::text AS metin FROM denetim_kaydi x WHERE yol LIKE '%/saglik/ekran-acilislari'");
    assert.ok(d.length >= 20);
    assert.ok(d.every((x) => !x.metin.includes('sinir-denemesi')));
    ekranAcilisHiziniSifirla();
  });
});
