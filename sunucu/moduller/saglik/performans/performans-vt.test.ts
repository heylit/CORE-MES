import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { SURE_KOVALARI_MS } from '#cekirdek/istek-olcumu.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uclariKaydet } from '#cekirdek/uc.ts';
import { hataYonetiminiKur, uygulamaKur } from '#cekirdek/uygulama.ts';
import { MENU_SAYFALARI } from '#paylasilan/ekran-yollari.ts';
import type { AcilmayanSayfalarCevabi, PerformansAyrintisi, PerformansCevabi } from '#paylasilan/sozlesme/performans.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { ekranAcilisHiziniSifirla } from '../ekran-acilis.ts';
import { surumAc } from '../sorun/sorgular.ts';
import { saglikUclari } from '../uclar.ts';
import type { UcOlcusu } from './kurallar.ts';
import { UcOlcusuYazici, kullanimSayisi } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const [S1, S2, S3] = ['a', 'b', 'c'].map((k) => k.repeat(40)) as [string, string, string];
const SAAT = 3_600_000;
const GUN = 24 * SAAT;

describe('performans ölçüsü (5110 D5, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let uyg: FastifyInstance;
  let yonetici = '';
  let izleyen = '';
  let calisan: string | null = S2;
  let an = new Date('2026-06-15T09:10:00Z');
  let sayaclar: UcOlcusu[] = [];
  const acik = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  const oku = (yol: string, cookie = yonetici) => uyg.inject({ method: 'GET', url: `/api/saglik/performans${yol}`, headers: { cookie } });
  const performans = async (tur: 'uc' | 'ekran'): Promise<PerformansCevabi> => (await oku(`?tur=${tur}`)).json();
  const yazici = (commit: string | null, hazir = true) => new UcOlcusuYazici(() => ({ hazir, commit }), () => structuredClone(sayaclar), () => an);
  // Süreç sayacı gibi yalnız artar; bütün istekler aynı süre dilimindedir.
  const istek = (yol: string, sayi: number, sureMs: number): void => {
    let u = sayaclar.find((x) => x.yol === yol);
    if (u === undefined) { u = { yontem: 'GET', yol, istek: 0, toplamMs: 0, dilimler: [...SURE_KOVALARI_MS, 0].map(() => 0), hata: 0, sorgu: 0 }; sayaclar.push(u); }
    u.istek += sayi;
    u.toplamMs += sayi * sureMs;
    u.sorgu += sayi * 3;
    const kova = SURE_KOVALARI_MS.findIndex((k) => sureMs <= k);
    u.dilimler[kova] = (u.dilimler[kova] ?? 0) + sayi;
  };
  const satirlar = () => acik().sahip.sorgu<{ saat: string; commit: string | null; yol: string; istek: number; toplam: number; dilim: number }>(
    "SELECT to_char(saat AT TIME ZONE 'UTC', 'DD HH24:MI') AS saat, commit, yol, istek, toplam_ms::int AS toplam, sure_dilimleri[4] AS dilim FROM saglik_uc_saat s ORDER BY s.saat, commit, yol");
  const acilis = (rota: string, sayi: number, sureMs: number, commit: string | null, zaman = an, sonuc = 'tamam') => acik().sahip.sorgu(
    'INSERT INTO saglik_ekran_acilis (rota, sure_ms, sonuc, onbellek, commit, an) SELECT $1, $2, $3, false, $4, $5 FROM generate_series(1, $6)', [rota, sureMs, sonuc, commit, zaman, sayi]);

  before(async () => {
    ortam = await testVeritabaniKur('performans');
    const tam = await uygulamaKur({ vt: acik().vt, ayar: acik().ayar, kimlik: kimlikCozucu(acik().vt), denetle: denetimYaz });
    await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const izleyenId = await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi: 'izleyen', parola: PAROLA }));
    await acik().vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('izleyen', 'İzleyen')");
    await acik().vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'izleyen') WHERE kisi_id = $1", [izleyenId]);
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const c = await tam.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      return String(c.headers['set-cookie'] ?? '').split(';')[0] ?? '';
    };
    [yonetici, izleyen] = [await giris('yonetici'), await giris('izleyen')];
    await tam.close();
    uyg = Fastify();
    hataYonetiminiKur(uyg);
    uclariKaydet(uyg, saglikUclari(30, {
      ayarOku: () => ({ commit: null, ortam: 'test' }), gitOku: async () => null, simdi: () => an, calisanSurum: () => ({ commit: calisan, yayin: null, commitler: null, ilkAcilis: null }),
    }), { vt: acik().vt, kimlik: kimlikCozucu(acik().vt), denetle: denetimYaz });
    await acik().vt.tx((db) => surumAc(db, S1, '2026.06.14-1', an));
  });
  after(async () => { await uyg.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await acik().sahip.sorgu('TRUNCATE saglik_uc_saat, saglik_ekran_acilis');
    [sayaclar, calisan, an] = [[], S2, new Date('2026-06-15T09:10:00Z')];
  });

  test('K14: aynı saatte satır büyür, sonraki saatte yenisi açılır; sunucu yeniden açılınca önceki saatler durur', async () => {
    const y = yazici(S1);
    istek('/a', 2, 200);
    await y.tur(acik().vt);
    istek('/a', 3, 200);
    istek('/b', 1, 10);
    await y.tur(acik().vt);
    an = new Date(an.getTime() + SAAT);
    istek('/a', 1, 200);
    await y.tur(acik().vt);
    await y.tur(acik().vt);
    // Yeni süreç: sayaçlar sıfırdan.
    sayaclar = [];
    istek('/a', 4, 200);
    await yazici(S1).tur(acik().vt);
    assert.deepEqual((await satirlar()).map((s) => [s.saat, s.yol, s.istek, s.toplam, s.dilim]), [
      ['15 09:00', '/a', 5, 1000, 5], ['15 09:00', '/b', 1, 10, 0], ['15 10:00', '/a', 5, 1000, 5],
    ]);
  });

  test('T18: saat ortasında kurulumda iki sürümün sayısı karışmaz; sürümü bilinmeyen ölçü de tek satırda toplanır', async () => {
    istek('/a', 2, 200);
    await yazici(S1).tur(acik().vt);
    for (const commit of [S2, null, null]) { sayaclar = []; istek('/a', 3, 200); await yazici(commit).tur(acik().vt); }
    assert.deepEqual((await satirlar()).map((s) => [s.saat, s.commit, s.istek]), [['15 09:00', S1, 2], ['15 09:00', S2, 3], ['15 09:00', null, 6]]);
  });

  test('yazılamayan ya da sürümü okunmamış tur kaybolmaz, sonraki turda yazılır', async () => {
    let hazir = false;
    const y = new UcOlcusuYazici(() => ({ hazir, commit: S1 }), () => structuredClone(sayaclar), () => an);
    istek('/a', 2, 200);
    await y.tur(acik().vt);
    assert.deepEqual(await satirlar(), []);
    hazir = true;
    await assert.rejects(y.tur({ tx: async () => { throw new Error('bağlantı yok'); } }), /bağlantı yok/);
    istek('/a', 1, 200);
    await y.tur(acik().vt);
    assert.deepEqual((await satirlar()).map((s) => s.istek), [3]);
  });

  test('90 günden eski saat silinir', async () => {
    istek('/a', 1, 200);
    await yazici(S1).tur(acik().vt);
    an = new Date(an.getTime() + 91 * GUN);
    istek('/a', 1, 200);
    await yazici(S1).tur(acik().vt);
    assert.equal((await satirlar()).length, 1);
  });

  test('K15: uçlar önceki sürümle yan yana; 12 istekli uç yavaşlasa da yalnız sayısı görünür; kısa süren kurulum karşılaştırmaya girmez', async () => {
    const eski = yazici(S1);
    for (let i = 0; i < 8; i++) { istek('/yavaslayan', 13, 200); istek('/az', 13, 200); await eski.tur(acik().vt); an = new Date(an.getTime() + SAAT); }
    sayaclar = [];
    istek('/yavaslayan', 40, 90);
    await yazici(S3).tur(acik().vt);
    an = new Date(an.getTime() + SAAT);
    sayaclar = [];
    istek('/yavaslayan', 110, 900);
    istek('/az', 12, 900);
    istek('/yeni', 40, 20);
    await yazici(S2).tur(acik().vt);
    const c = await performans('uc');
    assert.deepEqual([c.calisan?.commit, c.onceki?.commit, c.onceki?.yayin], [S2, S1, '2026.06.14-1']);
    assert.deepEqual(c.satirlar.map((s) => [s.yontem, s.yol, s.fark, s.bu.sayi, s.onceki?.sayi ?? null]), [
      ['GET', '/yavaslayan', 'yavas', 110, 104], ['GET', '/az', 'az', 12, 104], ['GET', '/yeni', 'yeni', 40, null],
    ]);
    assert.deepEqual([c.satirlar[0]?.bu.ortalamaMs, c.satirlar[0]?.onceki?.ortalamaMs, c.satirlar[0]?.bu.sorguIstekBasina], [900, 200, 3]);
    // Uzun kullanılmış sürüm yoksa en son kullanılan alınır.
    await acik().sahip.sorgu('DELETE FROM saglik_uc_saat WHERE commit = $1', [S1]);
    assert.equal((await performans('uc')).onceki?.commit, S3);
  });

  test('ekranlar: ortanca yalnız ağdan açılandan; eski sekmenin ölçüsü kendi sürümüne yazılır; sürümsüz eski satır karışmaz', async () => {
    ekranAcilisHiziniSifirla();
    await acilis('/siparisler', 40, 400, S1, new Date(an.getTime() - GUN));
    await acilis('/siparisler', 50, 9000, null, new Date(an.getTime() - 2 * GUN));
    await acilis('/siparisler', 39, 900, S2);
    await acilis('/siparisler', 2, 30_000, S2, an, 'zaman-asimi');
    await acilis('/siparisler', 1, 5000, S2, an, 'terk');
    await acik().sahip.sorgu("INSERT INTO saglik_ekran_acilis (rota, sure_ms, sonuc, onbellek, commit, an) SELECT '/siparisler', 20, 'tamam', true, $1, $2 FROM generate_series(1, 90)", [S2, an]);
    const yolla = (commit: string | null) => uyg.inject({
      method: 'POST', url: '/api/saglik/ekran-acilislari', headers: { cookie: izleyen }, payload: { commit, olculer: [{ rota: '/siparisler', sureMs: 900, sonuc: 'tamam', onbellek: false }] },
    });
    assert.deepEqual([(await yolla(S2)).statusCode, (await yolla(S1)).statusCode, (await yolla('bozuk')).statusCode], [200, 200, 400]);
    const [s] = (await performans('ekran')).satirlar;
    assert.deepEqual([s?.yol, s?.yontem, s?.fark, s?.bu, s?.onceki?.sayi, s?.onceki?.sureMs], [
      '/siparisler', null, 'yavas', { sayi: 40, sureMs: 900, ortalamaMs: null, sorguIstekBasina: null, hata: 2, terk: 1 }, 41, 400,
    ]);
  });

  test('bu sürümde ölçü yoksa satır uydurulmaz; çalışan sürüm bilinmiyorsa sürümsüz ölçü gösterilir', async () => {
    istek('/a', 3, 200);
    await yazici(S1).tur(acik().vt);
    assert.deepEqual([(await performans('uc')).calisan, (await performans('uc')).satirlar], [null, []]);
    calisan = null;
    sayaclar = [];
    istek('/a', 2, 200);
    await yazici(null).tur(acik().vt);
    const c = await performans('uc');
    assert.deepEqual([c.calisan?.commit, c.onceki?.commit, c.satirlar.map((s) => s.bu.sayi)], [null, S1, [2]]);
  });

  test('ayrıntı: 14 gün, ölçü olmayan gün boş; gün tesisin günüdür; sürümler yeniden eskiye', async () => {
    // 21:30Z, tesiste ertesi günün 00:30'u.
    an = new Date('2026-06-14T21:30:00Z');
    istek('/a', 2, 200);
    await yazici(S1).tur(acik().vt);
    await acilis('/siparisler', 3, 300, S1);
    an = new Date('2026-06-15T09:10:00Z');
    sayaclar = [];
    istek('/a', 1, 400);
    await yazici(S2).tur(acik().vt);
    const uc = (await oku('/ayrinti?tur=uc&yontem=GET&yol=/a')).json<PerformansAyrintisi>();
    assert.equal(uc.gunler.length, 14);
    assert.deepEqual([uc.gunler[0]?.gun, uc.gunler.at(-1)?.gun, uc.gunler.at(-1)?.olcu.sayi, uc.gunler.at(-2)?.olcu.sayi, uc.gunler.at(-2)?.olcu.sureMs], ['2026-06-02', '2026-06-15', 3, 0, null]);
    assert.deepEqual(uc.surumler.map((s) => [s.commit, s.olcu.sayi]), [[S2, 1], [S1, 2]]);
    const ekran = (await oku('/ayrinti?tur=ekran&yol=/siparisler')).json<PerformansAyrintisi>();
    assert.deepEqual([ekran.gunler.at(-1)?.olcu.sayi, ekran.gunler.at(-1)?.olcu.sureMs, ekran.surumler[0]?.yayin], [3, 300, '2026.06.14-1']);
    assert.equal((await oku('/ayrinti?tur=uc&yol=/a')).statusCode, 400);
  });

  test('K17: ölçüyü yalnız sistem durumunu okuyan görür', async () => {
    assert.deepEqual([(await oku('?tur=uc', izleyen)).statusCode, (await oku('/ayrinti?tur=ekran&yol=/a', izleyen)).statusCode, (await oku('?tur=uc')).statusCode], [403, 403, 200]);
  });

  test('T2: izlenen sorunun ekranı açıldı mı, uca istek geldi mi; ölçme sonra başladıysa bilinmez', async () => {
    const say = (s: Parameters<typeof kullanimSayisi>[1], beri: Date) => acik().vt.tx((db) => kullanimSayisi(db, s, beri.toISOString()));
    const uc = { tur: 'sunucu', sayfa: null, uc: 'GET /a' };
    const beri = new Date(an.getTime() - 2 * SAAT);
    istek('/a', 2, 200);
    await yazici(S1).tur(acik().vt);
    assert.equal(await say(uc, beri), null, 'o tarihte ölçü yoktu');
    await acik().sahip.sorgu("UPDATE saglik_uc_saat SET saat = saat - interval '1 day'");
    assert.equal(await say(uc, beri), 0);
    await yazici(S1).tur(acik().vt);
    assert.equal(await say(uc, beri), 2);
    await acilis('/siparisler/:id', 3, 100, S1, new Date(an.getTime() - 3 * SAAT));
    await acilis('/siparisler/:id', 2, 100, S1);
    await acilis('/siparisler', 5, 100, S1);
    assert.equal(await say({ tur: 'ekran', sayfa: '/siparisler/:id', uc: null }, beri), 2);
    assert.equal(await say({ tur: 'ekran', sayfa: 'bilinmeyen ekran', uc: null }, beri), null);
    assert.equal(await say({ tur: 'kapanma', sayfa: null, uc: null }, beri), null);
  });

  test('5203: hiç açılmayan sayfalar; yarıda bırakılan açılış da açılıştır; kayıt yoksa liste uydurulmaz, süre dolmadan tamam denmez', async () => {
    const liste = async () => (await oku('/acilmayan')).json<AcilmayanSayfalarCevabi>();
    const goc = '20261219160324_saglik_ekran_acilis.sql';
    const [eski] = await acik().sahip.sorgu<{ an: Date }>('SELECT uygulandi AS an FROM goc_kaydi WHERE ad = $1', [goc]);
    assert.ok(eski, 'açılış kaydının göçü bu adla uygulanmış olmalı');
    const tabloGunu = (gun: number) => acik().sahip.sorgu('UPDATE goc_kaydi SET uygulandi = $1 WHERE ad = $2', [new Date(an.getTime() - gun * GUN), goc]);
    try {
      assert.deepEqual(await liste(), { kayit: null, sayfaSayisi: MENU_SAYFALARI.length, satirlar: [] });
      await tabloGunu(12);
      await acilis('/siparisler/:id', 1, 300, S1, new Date(an.getTime() - 12 * GUN));
      await acilis('/plan', 1, 300, null, an, 'terk');
      const c = await liste();
      assert.deepEqual(c.kayit, { gun: 12, hedefGun: 90, tamam: false });
      assert.equal(c.satirlar.length, MENU_SAYFALARI.length - 2);
      assert.deepEqual(c.satirlar.filter((s) => ['/siparisler', '/plan'].includes(s.yol)), []);
      assert.equal(c.satirlar.find((s) => s.yol === '/stok')?.altAcik, false);
      await tabloGunu(120);
      await acilis('/stok', 1, 300, S1, new Date(an.getTime() - 89.5 * GUN));
      assert.deepEqual((await liste()).kayit, { gun: 90, hedefGun: 90, tamam: true });
      assert.equal((await oku('/acilmayan', izleyen)).statusCode, 403);
    } finally {
      await acik().sahip.sorgu('UPDATE goc_kaydi SET uygulandi = $1 WHERE ad = $2', [eski.an, goc]);
    }
  });
});
