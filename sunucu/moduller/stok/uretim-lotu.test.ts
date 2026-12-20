import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4620 D1: üretim lotu iskeleti. Göç yalnız ekler (eski refakat kartı değişmez, listeye girmez); numara tekil, ek kökle tutarlı,
// soy yalnız eklenir; yeni akışta aynı emir + aynı malzeme lotuna ikinci lot açılabilir (E3), eskide açılamaz.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek'], operator: ['stok.istek'] };

describe('stok: üretim lotu iskeleti (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let malzeme = 0;
  let parti = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function oku(kim: string): Promise<{ durum: number; govde: unknown }> {
    const c = await app.inject({ method: 'GET', url: '/api/stok/uretim-lotlari', headers: { cookie: cerezler.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  async function liste() {
    const c = await oku('depo');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return uretimLotlariCevabi.parse(c.govde);
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = (): number => kisiler.get('yonetici')!;
  // Emir tablosuna yabancı anahtar yoktur (Aşama 2); iskelet yalnız stok tarafını sınar, emir numarası okunamazsa boş döner.
  const EMIR = 990001;
  async function kartVeLot(): Promise<{ malzemeId: number; partiId: number; lotNo: string }> {
    malzeme += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULT-DNM-']);
    const malzemeId = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'ULT-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ult-dnm-${malzeme}`, malzeme, JSON.stringify({ id: `ult-dnm-${malzeme}`, com: { ad: `Lot deneme ${malzeme}` } }), kisi()],
    ))!.no;
    parti += 1;
    const lotNo = `LT-ULT${String(parti).padStart(3, '0')}`;
    const partiId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id', [malzemeId, lotNo, kisi()]))!.id;
    return { malzemeId, partiId, lotNo };
  }
  const kartAc = async (p: { malzemeId: number; partiId: number }, sira: number, ek: Record<string, unknown> = {}): Promise<number> => {
    const alanlar = { uretim_emri_id: EMIR, sira, malzeme_id: p.malzemeId, parti_id: p.partiId, acan_kisi_id: kisi(), ...ek };
    const adlar = Object.keys(alanlar);
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (${adlar.join(', ')}) VALUES (${adlar.map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id`, Object.values(alanlar)))!.id;
  };
  const kisitAdi = async (is: () => Promise<unknown>): Promise<string | undefined> => {
    try { await is(); } catch (h) { return (h as { constraint?: string; message?: string }).constraint ?? (h as Error).message; }
    return undefined;
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_lotu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator']) await kisiEkle(rol);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: stok okuması olmayan 403, oturumsuz 401; lot yokken liste boş, akış ayarı varsayılan kapalı', async () => {
    assert.equal((await oku('operator')).durum, 403);
    assert.equal((await oku('oturumsuz')).durum, 401);
    assert.deepEqual(await liste(), { akisAcik: false, lotlar: [], sinirda: false });
  });

  test('eski kart (numarasız) listeye girmez; numaralı lot künyesiyle gelir; ayar açılınca akisAcik', async () => {
    const p = await kartVeLot();
    const eski = await kartAc(p, 1);
    const eskiSatir = await o().sahip.tek<{ lot_no: string | null; ek: string | null; atlanan_adimlar: number[]; son_harf_sira: number }>(
      'SELECT lot_no, ek, atlanan_adimlar, son_harf_sira FROM stok_refakat_partisi WHERE id = $1', [eski]);
    assert.deepEqual(eskiSatir, { lot_no: null, ek: null, atlanan_adimlar: [], son_harf_sira: 0 });
    assert.deepEqual((await liste()).lotlar, []);

    const kok = await kartAc(p, 2, { lot_no: 'UL-2600001', mamul_revizyonu: 'C', adet: 40 });
    const a = await kartAc(p, 3, { lot_no: 'UL-2600001-A', kok_refakat_partisi_id: kok, ek: 'A', mamul_revizyonu: 'C', adet: 15 });
    const l = await liste();
    assert.deepEqual(l.lotlar.map((x) => [x.id, x.lotNo, x.kokLotNo, x.kaynakLotNo, x.mamulRevizyonu, x.adet, x.durum, x.malzemeAd]), [
      [a, 'UL-2600001-A', 'UL-2600001', p.lotNo, 'C', 15, 'acik', 'Lot deneme 1'],
      [kok, 'UL-2600001', null, p.lotNo, 'C', 40, 'acik', 'Lot deneme 1'],
    ]);
    assert.equal(l.lotlar[0]!.emirNo, null, 'okunamayan emir numarası uydurulmaz');
    assert.equal(l.akisAcik, false);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true', $1)", [kisi()]);
    assert.equal((await liste()).akisAcik, true);
    await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.uretim-lotu-akisi'");
  });

  test('yeni akışta aynı emir + aynı lot ikinci üretim lotu açar (E3); eski akışta tek açık kart kalır', async () => {
    const p = await kartVeLot();
    await kartAc(p, 10);
    assert.equal(await kisitAdi(() => kartAc(p, 11)), 'stok_refakat_partisi_tek');
    await kartAc(p, 12, { lot_no: 'UL-2600010' });
    await kartAc(p, 13, { lot_no: 'UL-2600011' });
  });

  test('kısıtlar: numara tekil, ek yalnız kökle, kökün eki yok, kendine kök olmaz, aynı toplama adımı aynı emre tek lot', async () => {
    const p = await kartVeLot();
    const kok = await kartAc(p, 20, { lot_no: 'UL-2600020' });
    assert.equal(await kisitAdi(() => kartAc(p, 21, { lot_no: 'UL-2600020' })), 'stok_refakat_partisi_lot_no_tek');
    assert.equal(await kisitAdi(() => kartAc(p, 22, { lot_no: 'UL-2600021', ek: 'A' })), 'stok_refakat_partisi_ek_koklu');
    assert.equal(await kisitAdi(() => kartAc(p, 23, { lot_no: 'UL-2600020-A', kok_refakat_partisi_id: kok })), 'stok_refakat_partisi_ek_koklu');
    assert.equal(await kisitAdi(() => kartAc(p, 24, { kok_refakat_partisi_id: kok, ek: 'A' })), 'stok_refakat_partisi_ek_numarali');
    assert.equal(await kisitAdi(() => kartAc(p, 25, { lot_no: 'UL-2600020-I1', kok_refakat_partisi_id: kok, ek: 'I1' })), 'stok_refakat_partisi_ek_bicimi');
    assert.equal(await kisitAdi(() => kartAc(p, 26, { lot_no: ' UL-2600022' })), 'stok_refakat_partisi_lot_no_bicimi');
    assert.equal(await kisitAdi(() => o().sahip.sorgu('UPDATE stok_refakat_partisi SET kok_refakat_partisi_id = id, ek = $2 WHERE id = $1', [kok, 'B'])),
      'stok_refakat_partisi_kok_kendisi_degil');
    assert.equal(await kisitAdi(() => kartAc(p, 27, { lot_no: 'UL-2600023', son_harf_sira: -1 })), 'stok_refakat_partisi_son_harf_sira_eksi_degil');

    const toplama = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_toplama (no, ad, kisi_id) VALUES ('TL-ULT-1', 'ULT', $1) RETURNING id", [kisi()]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_toplama_kalemi (toplama_id, malzeme_id, istenen) VALUES ($1, $2, 10)', [toplama, p.malzemeId]);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum ORDER BY id LIMIT 1'))!.id;
    const adim = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_toplama_adimi (toplama_id, sira, malzeme_id, konum_id, parti_id, miktar) VALUES ($1, 1, $2, $3, $4, 10) RETURNING id',
      [toplama, p.malzemeId, konum, p.partiId]))!.id;
    await kartAc(p, 30, { lot_no: 'UL-2600030', toplama_adimi_id: adim });
    assert.equal(await kisitAdi(() => kartAc(p, 31, { lot_no: 'UL-2600031', toplama_adimi_id: adim })), 'stok_refakat_partisi_toplama_tek');
    await kartAc(p, 1, { uretim_emri_id: EMIR + 1, lot_no: 'UL-2600032', toplama_adimi_id: adim });
  });

  test('soy yalnız eklenir; kendine bağ ve sıfır miktar reddedilir; tür listesi', async () => {
    const p = await kartVeLot();
    const ust = await kartAc(p, 40, { lot_no: 'UL-2600040' });
    const alt = await kartAc(p, 41, { lot_no: 'UL-2600040-A', kok_refakat_partisi_id: ust, ek: 'A' });
    const soy = (tur: string, u = ust, a = alt, miktar = '5') => o().sahip.sorgu(
      'INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, $3, $4, $5)', [u, a, tur, miktar, kisi()]);
    // Tüketim satırı sarf hareketine bağlıdır (D7b); kısıtları uretim-lotu-tuketim.test.ts'te.
    for (const tur of ['bolme', 'birlesme', 'karantina', 'hurda', 'rework', 'devir']) await soy(tur);
    assert.equal(await kisitAdi(() => soy('tuketim')), 'stok_uretim_lotu_soyu_tuketim_hareketli');
    assert.equal(await kisitAdi(() => soy('bolme')), 'stok_uretim_lotu_soyu_tek');
    assert.equal(await kisitAdi(() => soy('tasima')), 'stok_uretim_lotu_soyu_tur_degeri');
    assert.equal(await kisitAdi(() => soy('bolme', ust, ust)), 'stok_uretim_lotu_soyu_kendine_degil');
    assert.equal(await kisitAdi(() => soy('bolme', alt, ust, '0')), 'stok_uretim_lotu_soyu_miktar_pozitif');
    assert.match(String(await kisitAdi(() => o().sahip.sorgu("UPDATE stok_uretim_lotu_soyu SET miktar = 9 WHERE tur = 'bolme'"))), /yalnız eklenir|yalniz|ekleme/i);
    assert.match(String(await kisitAdi(() => o().sahip.sorgu("DELETE FROM stok_uretim_lotu_soyu WHERE tur = 'bolme'"))), /yalnız eklenir|yalniz|ekleme/i);
  });

  test('emir akışı işareti emir başına tek ve değişmez (T7)', async () => {
    await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [EMIR, kisi()]);
    assert.ok(await kisitAdi(() => o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [EMIR, kisi()])));
    assert.ok(await kisitAdi(() => o().sahip.sorgu('DELETE FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [EMIR])));
  });
});
