import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { EN_COK_DENEME, TANIMA_SURUMU } from './kurallar.ts';
import { geometriTuru, hesapTuru, imzaTuru, malzemeOzellikOzeti, ozellikOku, sureTahminiOku, tanimaTuru } from './servis.ts';
import { geometriSureci, geometriSureciKur } from './surec.ts';
import type { GeometriSureci, HesapYaniti } from './surec.ts';
import { parcaUreticiKur } from './test-parca.ts';
import { kutuStep } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';

// Eski modelin cep ve kanal için yeniden okunması (4408): sürüm 1 analiz, göçten önceki kayıt gibi kurulur (yeni satırlar silinir).
describe('geometri: eski modelin yeniden okunması (4408; gerçek PostgreSQL, gerçek hesap süreci)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let surec: GeometriSureci;
  let cerez = '';
  let cepli = 0, malzemeNo = 0, digerNo = 0;
  const uyarilar: string[] = [];
  const gunluk = { uyar: (m: string) => { uyarilar.push(m); }, hata: () => undefined };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde as object });
  const tamam = (r: LightMyRequestResponse): unknown => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
  async function modelEkle(no: number, icerik: string, dosyaAdi: string): Promise<number> {
    const veri = Buffer.from(icerik);
    const ozet = createHash('sha256').update(veri).digest('hex');
    const boy = 700_000, toplam = Math.ceil(veri.length / boy);
    for (let sira = 0; sira < toplam; sira++) {
      tamam(await istek(`/dosyalar/${ozet}/parca`, { sira, toplam, veri: veri.subarray(sira * boy, (sira + 1) * boy).toString('base64') }));
    }
    const ad = `Model ${dosyaAdi}`;
    const c = tamam(await istek(`/cizimler/malzemeler/${String(no)}/belge-ekle`, { ad, tur: '3b-model', ozet, dosyaAdi })) as
      { belgeler: { id: number; ad: string; surum: number; revizyonlar: { id: number }[] }[] };
    const b = c.belgeler.find((x) => x.ad === ad);
    assert.ok(b);
    const revizyonId = b.revizyonlar[0]!.id;
    tamam(await istek(`/cizimler/${String(b.id)}/revizyonlar/${String(revizyonId)}/yayinla`, { surum: b.surum }));
    return revizyonId;
  }
  const oku = <T>(is: (db: Parameters<typeof ozellikOku>[0]) => Promise<T>): Promise<T> => o().vt.tx(is);
  const turler = async (rev: number): Promise<string[]> => (await oku((db) => ozellikOku(db, rev))).ozellikler!.map((x) => x.tur);
  const satirlar = (tablo: string, rev: number) => o().sahip.sorgu(`SELECT * FROM ${tablo} WHERE revizyon_id = $1 ORDER BY 1, 2`, [rev]);
  const analiz = async (rev: number) => (await o().sahip.sorgu<{ surum: number; denenen: number | null; deneme: number }>(
    'SELECT tanima_surumu AS surum, tanima_denenen AS denenen, tanima_deneme AS deneme FROM geometri_analiz WHERE revizyon_id = $1', [rev]))[0]!;
  const eskiyeCevir = async (rev: number): Promise<void> => {
    await o().sahip.sorgu("DELETE FROM geometri_ozellik WHERE revizyon_id = $1 AND tur IN ('cep', 'acik-cep', 'kanal', 'cevresel-kanal', 'basamak')", [rev]);
    await o().sahip.sorgu('UPDATE geometri_analiz SET tanima_surumu = 1, tanima_denenen = NULL, tanima_deneme = 0 WHERE revizyon_id = $1', [rev]);
  };
  const sahte = (yanit: HesapYaniti | (() => Promise<HesapYaniti>)): GeometriSureci & { cagri: number } => {
    const s = { cagri: 0, hesapla: () => { s.cagri += 1; return typeof yanit === 'function' ? yanit() : Promise.resolve(yanit); }, kapat: () => undefined, durum: () => ({ acik: true, acilis: 1 }) };
    return s;
  };

  before(async () => {
    ortam = await testVeritabaniKur('geometri_cep_yeniden');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const secilen = (await modulOrnekVerileriniKesfet()).filter((t) => t.modul === 'malzemeler' || t.modul === 'kisiler');
    assert.equal((await ornekVeriYukle(ortam.vt, secilen, { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez = String(r.headers['set-cookie']).split(';')[0] ?? '';
    await o().vt.tx(async (db) => { malzemeNo = (await ornekMalzemeNo(db, 'mil'))!; digerNo = (await ornekMalzemeNo(db, 'burc'))!; });
    surec = geometriSureciKur();
    // Prizmatik parça: üstten cep ve delik, iki yandan kanal. Kanal yönleri bağlama sayısına girseydi süre değişirdi.
    const u = await parcaUreticiKur();
    const parca = u.kes(
      u.kutu([0, 0, 0], [80, 60, 50]), u.yuvarlakKutu([20, 10, 42], [40, 30, 20], 4), u.silindir([70, 50, 30], 3, 40),
      u.kutu([-1, -1, 20], [6, 80, 8]), u.kutu([-1, -1, 5], [90, 6, 8]),
    );
    cepli = await modelEkle(malzemeNo, u.step(parca), 'cepli.step');
    await geometriTuru(o().vt, surec, gunluk);
  });
  beforeEach(() => { uyarilar.length = 0; });
  after(async () => {
    surec?.kapat();
    geometriSureci().kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('yeni model güncel sürümle yazılır; cep ve kanal ölçüsüyle okunur, tanıma güncel', async () => {
    const c = await oku((db) => ozellikOku(db, cepli));
    assert.equal(c.tanima, 'guncel');
    const yeni = c.ozellikler!.filter((x) => x.tur === 'cep' || x.tur === 'kanal');
    assert.deepEqual(yeni.map((x) => x.tur).sort(), ['cep', 'kanal', 'kanal']);
    const cep = yeni.find((x) => x.tur === 'cep')!;
    assert.deepEqual([cep.derinlikMm, cep.yaricapMm, cep.keskin, cep.ust], [8, 4, false, null]);
    assert.deepEqual(await analiz(cepli), { surum: TANIMA_SURUMU, denenen: null, deneme: 0 });
  });

  test('T14 süre tahmini, bağlama sayısı ve şekil imzası cep satırları varken ve yokken bire bir aynı', async () => {
    const olc = async () => {
      await o().sahip.sorgu('DELETE FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [cepli]);
      assert.ok((await imzaTuru(o().vt, gunluk)) >= 1);
      const imza = await o().sahip.sorgu('SELECT donel, kaba, vektor FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [cepli]);
      return { sure: await oku((db) => sureTahminiOku(db, cepli, {})), imza };
    };
    const cepliyken = await olc();
    assert.equal(cepliyken.sure.onsel?.tip, 'prizmatik');
    await eskiyeCevir(cepli);
    assert.deepEqual(await olc(), cepliyken);
  });

  test('T21, T22 eski model "bekliyor" der ve eski özellikleri sürer; yeniden okuma yalnız özellik satırlarını ve sürümü yazar', async () => {
    await eskiyeCevir(cepli);
    const eski = await oku((db) => malzemeOzellikOzeti(db, malzemeNo));
    assert.deepEqual([(await oku((db) => ozellikOku(db, cepli))).tanima, eski.durum, eski.ozellik?.delikler.length], ['bekliyor', 'tamam', 1]);
    const once = {
      yuz: await satirlar('geometri_yuz', cepli), saglik: await satirlar('geometri_saglik', cepli), montaj: await satirlar('geometri_montaj', cepli),
      is: await satirlar('geometri_is', cepli), ozellik: await satirlar('geometri_ozellik', cepli),
      zaman: await o().sahip.sorgu('SELECT hesap_zamani, motor FROM geometri_analiz WHERE revizyon_id = $1', [cepli]),
    };
    assert.equal(await tanimaTuru(o().vt, surec, gunluk, 5), 1);
    assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'guncel');
    const ozellik = await satirlar('geometri_ozellik', cepli);
    assert.deepEqual(ozellik.slice(0, once.ozellik.length), once.ozellik, 'eski satırlar ve sıraları aynı');
    assert.deepEqual((await turler(cepli)).slice(once.ozellik.length).sort(), ['cep', 'kanal', 'kanal']);
    assert.deepEqual({
      yuz: await satirlar('geometri_yuz', cepli), saglik: await satirlar('geometri_saglik', cepli), montaj: await satirlar('geometri_montaj', cepli),
      is: await satirlar('geometri_is', cepli), ozellik: once.ozellik,
      zaman: await o().sahip.sorgu('SELECT hesap_zamani, motor FROM geometri_analiz WHERE revizyon_id = $1', [cepli]),
    }, once);
    assert.equal(await tanimaTuru(o().vt, surec, gunluk, 5), 0, 'güncel model yeniden okunmaz');
    assert.deepEqual(uyarilar, []);
  });

  test('4914 öncesinden kalan yanlış delik satırı yeniden okumada düzelir; sayı değiştiyse imza yenilenir, değişmediyse durur', async () => {
    const imzaVar = async () => (await o().sahip.sorgu('SELECT 1 FROM geometri_sekil_imzasi WHERE revizyon_id = $1', [cepli])).length;
    await eskiyeCevir(cepli);
    await imzaTuru(o().vt, gunluk);
    assert.equal(await tanimaTuru(o().vt, surec, gunluk, 5), 1);
    assert.equal(await imzaVar(), 1, 'delik sayısı aynı: imza durur');
    const dogru = await satirlar('geometri_ozellik', cepli);
    await eskiyeCevir(cepli);
    await o().sahip.sorgu("UPDATE geometri_ozellik SET gecis = true, dip = NULL, derinlik_mm = 50 WHERE revizyon_id = $1 AND tur = 'delik'", [cepli]);
    await o().sahip.sorgu("DELETE FROM geometri_ozellik WHERE revizyon_id = $1 AND tur = 'radyus'", [cepli]);
    assert.equal(await tanimaTuru(o().vt, surec, gunluk, 5), 1);
    assert.deepEqual(await satirlar('geometri_ozellik', cepli), dogru);
    assert.equal(await imzaVar(), 0, 'imza sonraki turda yeniden hesaplanır');
  });

  test('Risk 2: yeniden hesap işi hatayla biten eski model "okunamadı" der, sonsuza dek "yeniden okunuyor" demez', async () => {
    await eskiyeCevir(cepli);
    await o().sahip.sorgu("UPDATE geometri_is SET durum = 'hata', hata_metni = 'ORN düştü' WHERE revizyon_id = $1", [cepli]);
    assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'okunamadi');
    assert.equal(await tanimaTuru(o().vt, sahte({ tamam: false, kalici: false, hata: 'olmamalı' }), gunluk, 5), 0);
    await o().sahip.sorgu("UPDATE geometri_is SET durum = 'bitti', hata_metni = NULL WHERE revizyon_id = $1", [cepli]);
    assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'bekliyor');
  });

  test('T22 süreç üç kez düşerse "okunamadı" olur ve bir daha denenmez; satırlar durur', async () => {
    await eskiyeCevir(cepli);
    const once = await satirlar('geometri_ozellik', cepli);
    const dusen = sahte({ tamam: false, kalici: false, hata: 'düştü' });
    assert.equal(await tanimaTuru(o().vt, dusen, gunluk, 1), 1);
    assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'bekliyor');
    assert.equal(await tanimaTuru(o().vt, dusen, gunluk, 9), EN_COK_DENEME - 1);
    assert.equal(await tanimaTuru(o().vt, dusen, gunluk, 9), 0);
    assert.equal(dusen.cagri, EN_COK_DENEME);
    assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'okunamadi');
    assert.deepEqual(await analiz(cepli), { surum: 1, denenen: TANIMA_SURUMU, deneme: EN_COK_DENEME });
    assert.deepEqual(await satirlar('geometri_ozellik', cepli), once);
  });

  test('T22 yüz listesi boş dönen ya da kayıttakinden ayrılan "başarılı" okuma yazılmaz: yüz ve özellik satırı silinmez', async () => {
    const dosya = Buffer.from(kutuStep(10, 10, 10));
    const baska = await surec.hesapla('step', new Uint8Array(dosya));
    assert.ok(baska.tamam);
    for (const yanit of [{ ...baska, yuzler: null, ozellikler: null }, baska]) {
      await eskiyeCevir(cepli);
      const once = [await satirlar('geometri_yuz', cepli), await satirlar('geometri_ozellik', cepli)];
      const s = sahte(yanit);
      assert.equal(await tanimaTuru(o().vt, s, gunluk, 9), 1);
      assert.equal(s.cagri, 1, 'aynı dosya aynı sonucu verir: yeniden denenmez');
      assert.deepEqual([await satirlar('geometri_yuz', cepli), await satirlar('geometri_ozellik', cepli)], once);
      assert.equal((await oku((db) => ozellikOku(db, cepli))).tanima, 'okunamadi');
    }
    assert.equal(uyarilar.length, 2);
  });

  test('K4 okuma sürerken model yeniden hesaplatılırsa eski okuma üstüne yazmaz', async () => {
    await eskiyeCevir(cepli);
    const araya = sahte(async () => {
      await o().sahip.sorgu("UPDATE geometri_is SET durum = 'bekliyor', surum = surum + 1 WHERE revizyon_id = $1", [cepli]);
      return { tamam: false, kalici: true, hata: 'geç kaldı' };
    });
    assert.equal(await tanimaTuru(o().vt, araya, gunluk, 9), 1, 'ikinci adımda kuyruk dolu: durur');
    assert.deepEqual(await analiz(cepli), { surum: 1, denenen: null, deneme: 0 });
    await hesapTuru(o().vt, surec, gunluk);
    assert.deepEqual(await analiz(cepli), { surum: TANIMA_SURUMU, denenen: null, deneme: 0 }, 'kullanıcının yeniden hesaplatması güncel sürümle yazar');
  });

  test('T23 yeni yayına giren model eski modellerden önce okunur', async () => {
    await eskiyeCevir(cepli);
    const yeni = await modelEkle(digerNo, kutuStep(30, 20, 10), 'yeni.step');
    const s = sahte({ tamam: false, kalici: false, hata: 'olmamalı' });
    assert.equal(await tanimaTuru(o().vt, s, gunluk, 9), 0);
    assert.equal(s.cagri, 0);
    await hesapTuru(o().vt, surec, gunluk);
    assert.deepEqual([(await analiz(yeni)).surum, (await analiz(cepli)).surum], [TANIMA_SURUMU, TANIMA_SURUMU], 'aynı turda önce yeni, sonra eski');
  });

  test('göç kısıtları: bilinmeyen tür, cep dışında keskin ve ölçülü keskin köşe reddedilir', async () => {
    const ekle = (tur: string, keskin: boolean | null, r: number | null) => o().sahip.sorgu(
      "INSERT INTO geometri_ozellik (revizyon_id, sira, tur, keskin, yaricap_mm, yuzler, motor) VALUES (999999, 1, $1, $2, $3, '{1}', 'deneme')", [tur, keskin, r]);
    await assert.rejects(ekle('t-kanal', null, null), /geometri_ozellik_tur/);
    await assert.rejects(ekle('delik', true, null), /geometri_ozellik_keskin/);
    await assert.rejects(ekle('cep', true, 4), /geometri_ozellik_keskin/);
    await ekle('cep', true, null);
  });
});
