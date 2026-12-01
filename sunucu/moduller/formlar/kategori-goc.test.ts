import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4102 madde 2 a (Soru Merkezi, 01.12): göç dolu tabloda var olan kategori yazılarından bölüm üretir ve şablonları bağlar;
// kategori yazısı ve doküman numarası değişmez (madde 3 a). Veriler uydurmadır.
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '_formlar_kategori_ve_numara.sql';

describe('formlar bölüm göçü dolu tabloda (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => {
    ortam = await testSemasiAc('frmkat');
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-frmkat-'));
  });
  after(async () => {
    if (klasor) await rm(klasor, { recursive: true, force: true });
    await ortam?.kaldir();
  });

  test('her farklı kategori yazısı tek bölüm olur, kodlar çakışmaz, şablonlar bağlanır, numaralar korunur', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    const goc = hepsi.find((ad) => ad.endsWith(GOC));
    assert.ok(goc, 'bölüm göçü bulunamadı');
    for (const ad of hepsi.filter((a) => a < goc)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });

    // CI ve canlı sunucu "C" dışı harmanlamayla çalışabilir: kategori sütunu ICU harmanlamasına alınır, göç sonucu yine aynı olmalı.
    await sahip.sorgu('ALTER TABLE formlar_sablon ALTER COLUMN kategori TYPE text COLLATE "en-x-icu"');
    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'frmkat', parola: 'dogru-parola-1' }));
    const ekle = (kod: string, kategori: string) => sahip.sorgu(
      'INSERT INTO formlar_sablon (kod, ad, kategori, olusturan_id) VALUES ($1, $2, $3, $4)', [kod, `ORN-${kod}`, kategori, kisi],
    );
    await ekle('ORN-A-1', 'Kalite');
    await ekle('ORN-A-2', ' Kalite ');
    await ekle('ORN-A-3', 'Kalibrasyon');
    await ekle('ORN-A-4', 'İK');
    await ekle('ORN-A-5', '5');
    await ekle('ORN-A-6', 'KALİTE');
    await ekle('ORN-A-7', 'ışık');
    await ekle('ORN-A-8', 'Kal2');
    await ekle('ORN-A-9', 'Q');

    await copyFile(join(GOC_KLASORU, goc), join(klasor, goc));
    assert.deepEqual(await gocleriUygula(ayar, klasor, { sema }), [goc]);

    const bolumler = await sahip.sorgu<{ kod: string; ad: string }>('SELECT kod, ad FROM formlar_kategori ORDER BY ad');
    assert.equal(bolumler.length, 7, 'boşluklu ya da harf farklı "Kalite" ayrı bölüm olmaz');
    const kodu = (ad: string) => bolumler.find((b) => b.ad === ad)?.kod;
    assert.deepEqual([kodu('5'), kodu('ışık'), kodu('İK'), kodu('Q')], ['KT', 'IŞI', 'İK', 'QX'], 'kod ilk 3 harftir; tek harfe X eklenir');
    // Ad ve sıra "C" harmanlamasıyla: büyük harf önce gelir, sonuç sunucunun yerel ayarına bağlı değildir.
    assert.deepEqual(['KALİTE', 'Kal2', 'Kalibrasyon'].map(kodu), ['KAL', 'KAL2', 'KAL3'], 'aynı köke sıra no eklenir');
    const kodlar = bolumler.map((b) => b.kod);
    assert.equal(new Set(kodlar).size, kodlar.length, 'kodlar tek');
    for (const k of kodlar) assert.match(k, /^[A-ZÇĞİÖŞÜ0-9]{2,6}$/);
    const sablonlar = await sahip.sorgu<{ kod: string; kategori: string; bolum: string }>(
      'SELECT s.kod, s.kategori, k.ad AS bolum FROM formlar_sablon s JOIN formlar_kategori k ON k.id = s.kategori_id ORDER BY s.kod',
    );
    assert.equal(sablonlar.length, 9, 'bütün şablonlar bağlı');
    assert.deepEqual(sablonlar.map((s) => s.kod), ['ORN-A-1', 'ORN-A-2', 'ORN-A-3', 'ORN-A-4', 'ORN-A-5', 'ORN-A-6', 'ORN-A-7', 'ORN-A-8', 'ORN-A-9'], 'numara değişmez');
    assert.equal(sablonlar[0]?.bolum, sablonlar[5]?.bolum, '"Kalite" ile "KALİTE" aynı bölüme bağlanır');
    assert.equal(sablonlar[5]?.kategori, 'KALİTE', 'kategori yazısı değişmez');
    assert.equal(sablonlar[1]?.kategori, ' Kalite ', 'kategori yazısı değişmez');
    assert.equal(sablonlar[1]?.bolum, sablonlar[0]?.bolum, 'boşluklu yazı aynı bölüme bağlanır');
    const ayarSatiri = await sahip.tek<{ numara_oneki: string | null }>('SELECT numara_oneki FROM formlar_ayar');
    assert.equal(ayarSatiri?.numara_oneki, null, 'önek depoda değil, boş başlar');
  });
});
