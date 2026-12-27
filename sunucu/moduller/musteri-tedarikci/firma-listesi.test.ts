import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { aramaEslesir, aramaMetni } from '#paylasilan/kayit-aramasi.ts';
import { firmaKaydi, firmaKayitlariCevabi, type FirmaKayitlariCevabi, type FirmaListesiCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kategoriAgaciCozucusuKaydet } from './disari.ts';
import * as servis from './servis.ts';

const PAROLA = 'dogru-parola-1';

// 5360: Firmalar sayfasının bütün listesi. Firmalar uydurmadır.
describe('firma listesi, tek okuma (5360) (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };
  const oku = (kim: string | null, yol = '/firma-listesi') =>
    app.inject({ method: 'GET', url: `/api/musteri-tedarikci${yol}`, headers: kim === null ? {} : { cookie: cerezler.get(kim) ?? '' } });
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const firma = (ad: string, ek: { kod?: string; tur?: string; fason?: boolean; aktif?: boolean; telefon?: string; sinif?: string } = {}): Promise<number> => tek(
    `INSERT INTO musteri_tedarikci_firma (ad, kod, tur, fason, aktif, telefon, e_posta, musteri_sinifi, vergi_no, il, adres, vade_gunu, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, 'orn@ornek.invalid', $7, $8, 'Ankara', 'ORN Açık adres', 30, $9) RETURNING id`,
    [ad, ek.kod ?? null, ek.tur ?? 'musteri', ek.fason ?? false, ek.aktif ?? true, ek.telefon ?? null, ek.sinif ?? null, null, yoneticiId]);
  const liste = async (): Promise<FirmaKayitlariCevabi> => {
    const c = await oku('okuyan');
    assert.equal(c.statusCode, 200, c.body);
    return firmaKayitlariCevabi.parse(c.json<FirmaKayitlariCevabi>());
  };

  async function kisi(ad: string, islemler: string[]): Promise<void> {
    const rol = await tek('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
    const yoneticiRolu = await tek("SELECT id FROM rol WHERE kod = 'yonetici'", []);
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol);
      await rolAl(db, yoneticiId, id, yoneticiRolu);
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    kategoriAgaciCozucusuKaydet(() => Promise.resolve([{ tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem', ustAd: 'Hizmet', aktif: true }]));
    ortam = await testVeritabaniKur('mtliste');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisi('okuyan', ['musteri-tedarikci.oku']);
    await kisi('okumayan', ['sayfa.stok']);
  });
  after(async () => { kategoriAgaciCozucusuKaydet(null); await app?.close(); await ortam?.kaldir(); });

  test('yetki: oturumsuz 401, firma okumayan 403; boş listede toplam sıfır', async () => {
    assert.deepEqual([(await oku(null)).statusCode, (await oku('okumayan')).statusCode], [401, 403]);
    assert.deepEqual(await liste(), { firmalar: [], toplam: 0 });
  });

  test('aktifler önce, ad Türkçe sırada; bütün eski kodlar, kategoriler ve sektörler satırda; sınır aşılınca toplam bütün firmaları söyler', async () => {
    const pasif = await firma('ORN Aa pasif', { aktif: false });
    const cd = await firma('ORN Çelik', { kod: 'ORN-3', tur: 'ikisi', fason: true, telefon: '0(532) 000 00 01', sinif: 'A' });
    const d = await firma('ORN Dişli', { tur: 'tedarikci' });
    const c = await firma('ORN Civata');
    for (const [kod, zaman] of [['ORN-1', '2026-01-01'], ['ORN-2', '2026-02-01']]) {
      await o().sahip.sorgu('INSERT INTO musteri_tedarikci_kod_gecmisi (firma_id, kod, birakan_id, birakildi) VALUES ($1, $2, $3, $4)', [cd, kod, yoneticiId, zaman]);
    }
    for (const kod of ['isil', 'silinmis']) {
      await o().sahip.sorgu("INSERT INTO musteri_tedarikci_firma_kategorisi (firma_id, kategori_turu, kategori_kodu, aciklama) VALUES ($1, 'hizmet', $2, 'gizli not')", [cd, kod]);
    }
    const sektor = (await o().sahip.tek<{ kod: string; ad: string }>('SELECT kod, ad FROM musteri_tedarikci_sektor ORDER BY sira, kod LIMIT 1'))!;
    await o().sahip.sorgu('INSERT INTO musteri_tedarikci_firma_sektoru (firma_id, sektor_kodu) VALUES ($1, $2)', [cd, sektor.kod]);
    const l = await liste();
    assert.deepEqual(l.firmalar.map((f) => f.id), [c, cd, d, pasif]);
    assert.equal(l.toplam, 4);
    const { iz, ...celik } = l.firmalar[1]!;
    assert.equal(iz?.acan.ad, 'Deneme Yönetici');
    assert.deepEqual(celik, {
      id: cd, kod: 'ORN-3', ad: 'ORN Çelik', tur: 'ikisi', fason: true, vergiNo: null, il: 'Ankara', aktif: true, logoCariKodu: null, logoKayitNo: null,
      telefon: '0(532) 000 00 01', ePosta: 'orn@ornek.invalid', musteriSinifi: 'A', eskiKodlar: ['ORN-2', 'ORN-1'],
      kategoriler: [{ tur: 'hizmet', kod: 'isil', ad: 'Isıl işlem' }, { tur: 'hizmet', kod: 'silinmis', ad: null }], sektorler: [sektor],
    });
    assert.deepEqual([l.firmalar[2]!.kategoriler, l.firmalar[2]!.sektorler, l.firmalar[2]!.eskiKodlar], [[], [], []]);
    const sinirli = await o().vt.tx((db) => servis.firmaKayitlari(db, 2));
    assert.deepEqual([sinirli.firmalar.map((f) => f.id), sinirli.toplam], [[c, cd], 4], 'kesilen kısım pasifler ve addaki son harfler');
  });

  // Aynı firmayı sayfalı uç da bulur; ekranın araması telefon, il ve kategoriyi de tarar, ama bunlardan azını bulmaz.
  test('arama kuralı sayfalı uçla aynı firmaları bulur: Türkçe harf, eski kod ve joker karakter', async () => {
    await firma('ORN IŞIK Kaplama', { kod: 'ORN-I1' });
    await firma('ORN Yüzde %10 A_B');
    const { firmalar } = await liste();
    for (const q of ['IŞIK', 'ışık', 'isik', 'ORN-1', 'orn-2', 'orn çel', '%', '_', '%10 a_', 'yok boyle']) {
      const eski = (await oku('okuyan', `/firmalar?ara=${encodeURIComponent(q)}`)).json<FirmaListesiCevabi>().satirlar.map((f) => f.id);
      const aranan = aramaMetni(q)!;
      const yeni = firmalar.filter((f) => [f.ad, f.kod, f.vergiNo, ...f.eskiKodlar].some((m) => aramaEslesir(aranan, m))).map((f) => f.id);
      assert.deepEqual(yeni.toSorted((a, z) => a - z), eski.toSorted((a, z) => a - z), q);
    }
  });

  test('alan listesi kapalı: açık adres, not, vade, para birimi ve bakiye reddedilir', () => {
    const f = { id: 1, kod: null, ad: 'ORN', tur: 'musteri', fason: false, vergiNo: null, il: null, aktif: true, logoCariKodu: null, logoKayitNo: null,
      telefon: null, ePosta: null, musteriSinifi: null, eskiKodlar: [], kategoriler: [], sektorler: [] };
    assert.equal(firmaKaydi.safeParse(f).success, true);
    for (const alan of ['adres', 'aciklama', 'vadeGunu', 'paraBirimi', 'bakiye']) assert.equal(firmaKaydi.safeParse({ ...f, [alan]: 'x' }).success, false, alan);
    assert.equal(firmaKaydi.safeParse({ ...f, kategoriler: [{ tur: 'hizmet', kod: 'isil', ad: null, aciklama: 'not' }] }).success, false, 'kategori notu');
  });
});
