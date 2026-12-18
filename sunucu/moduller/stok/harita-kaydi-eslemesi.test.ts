import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { fabrikaKayitCevabi, kayitCevabi } from '#paylasilan/sozlesme/atolye.ts';
import type { FabrikaKayitCevabi, KayitCevabi, SalonOzeti, YerlesimGovdesi } from '#paylasilan/sozlesme/atolye.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4604 (madde 6): "Haritadan eşle" adımı yok. Fabrika Haritası'nda kaydedilen raf gözü ve stok alanı aynı işlemde stok konumu olur;
// konum olamayan yer kaydı durdurmaz, uyarı olarak döner. Depo olmayan bölümün gözü konum olmaz (bölüm kuralı bu dilimde değişmez).
const PAROLA = 'dogru-parola-1';

describe('harita kaydı stok konumlarını aynı işlemde eşler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let sayac = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const iste = async <T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() as T };
  };
  const yeniKod = (onek: string): string => `${onek}${(sayac += 1)}`;
  // Sıra numaralı kodlamada raf kodu yalnız harftir.
  const rafKodu = (): string => `HK${String.fromCharCode(65 + (sayac += 1))}`;
  const salonKur = async (): Promise<SalonOzeti> => {
    const c = await iste<SalonOzeti>('POST', '/atolye/salonlar', { kod: yeniKod('HK'), ad: 'Deneme bölümü', genislik: 40, derinlik: 24, hucreBoyu: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const yerlesim = (s: SalonOzeti, ek: Partial<YerlesimGovdesi> = {}): YerlesimGovdesi => ({
    surum: s.surum,
    salon: { kod: s.kod, ad: s.ad, genislik: Number(s.genislik), derinlik: Number(s.derinlik), hucreBoyu: Number(s.hucreBoyu), giris: null },
    istasyonYerleri: [], raflar: [], alanlar: [], duvarlar: [], ...ek,
  });
  const raf = (kod: string) => ({
    id: null, kod, ad: 'Palet rafı', tur: 'palet' as const, bolmeSayisi: 2, katSayisi: 2, gozSayisi: 1,
    bolmeGenisligi: 2.7, derinlik: 1.1, yukseklik: 5, x: 10, z: 3, donus: 0, aktif: true,
  });
  const gozKonumu = async (salonId: number): Promise<number> => (await o().vt.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM stok_konum k JOIN atolye_goz g ON g.id = k.atolye_goz_id JOIN atolye_raf r ON r.id = g.raf_id
     WHERE r.salon_id = $1 AND k.aktif`, [salonId]))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('stok_harita_kaydi_eslemesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('bölüm yerleşimi kaydı: rafın gözleri ve stok alanı eşleme komutu olmadan konum olur; raf kalkınca boş konum kapanır', async () => {
    const s = await salonKur();
    const kod = rafKodu();
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim(s, {
      raflar: [raf(kod)],
      alanlar: [{ id: null, tur: 'depo_zemini', ad: 'Deneme zemini', x: 30, z: 18, donus: 0, genislik: 4, derinlik: 4, kapi: null }],
    }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    kayitCevabi.parse(c.govde);
    assert.deepEqual(c.govde.koduDegisenler, []);
    assert.equal(c.govde.uyarilar.filter((u) => u.kural === 'Stok konumu').length, 0);
    assert.equal(await gozKonumu(s.id), 4, 'iki bölme, iki kat, kat başına bir göz');
    const zemin = await o().vt.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM stok_konum k JOIN atolye_alan a ON a.id = k.atolye_alan_id WHERE a.salon_id = $1 AND k.aktif AND a.tur = 'depo_zemini'", [s.id]);
    assert.equal(zemin?.n, 1);

    const sonra = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${s.id}`)).govde;
    const kaldir = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim({ ...s, surum: sonra.salon.surum }));
    assert.equal(kaldir.durum, 200, JSON.stringify(kaldir.govde));
    assert.equal(await gozKonumu(s.id), 0);
  });

  test('kodu başka konumda olan göz kaydı durdurmaz: uyarı döner, öbür gözler konum olur', async () => {
    const s = await salonKur();
    const kod = rafKodu();
    // Rafın ilk gözünün alacağı kodu elle açılmış başka bir konum tutar (eski sistemden kalan ya da elle açılmış konum gibi).
    const ilk = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim(s, { raflar: [raf(kod)] }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const tutulan = await o().vt.tek<{ kod: string; id: number }>(
      'SELECT k.kod, k.id FROM stok_konum k JOIN atolye_goz g ON g.id = k.atolye_goz_id JOIN atolye_raf r ON r.id = g.raf_id WHERE r.salon_id = $1 ORDER BY k.kod LIMIT 1', [s.id]);
    assert.ok(tutulan);
    await o().sahip.sorgu("UPDATE stok_konum SET atolye_goz_id = NULL, tur = 'depo_zemini', bolme_no = NULL, kat_no = NULL, aktif = true WHERE id = $1", [tutulan.id]);
    const sonra = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${s.id}`)).govde;
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim({ ...s, surum: sonra.salon.surum }, { raflar: [{ ...raf(kod), id: sonra.raflar[0]!.id }] }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const uyari = c.govde.uyarilar.find((u) => u.kural === 'Stok konumu');
    assert.ok(uyari, JSON.stringify(c.govde.uyarilar));
    assert.match(uyari.mesaj, /^1 yer stok konumu olmadı/);
    assert.equal(await gozKonumu(s.id), 3);
  });

  // Rafın gözünü atolye açık işte zaten silmez (ATL-13); bu test öğesi haritadan düşmüş konumu doğrudan kurar (bölüm silinmesi gibi)
  // ve sonraki kayıtta boş olanın kapandığını, yolda teslimin hedefinin açık kaldığını denetler.
  test('haritadan düşen göz konumu kayıtta kapanır; yolda teslimin hedefi olan kapanmaz', async () => {
    const s = await salonKur();
    const ilk = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim(s, { raflar: [raf(rafKodu())] }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const gozler = await o().vt.sorgu<{ id: number }>(
      'SELECT k.id FROM stok_konum k JOIN atolye_goz g ON g.id = k.atolye_goz_id JOIN atolye_raf r ON r.id = g.raf_id WHERE r.salon_id = $1 ORDER BY k.kod', [s.id]);
    assert.equal(gozler.length, 4);
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['HK-DNM-']);
    const m = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'hk-dnm-1', 'sarf', 'HK-DNM-', 1, 'aktif', '{"id":"hk-dnm-1","com":{"ad":"Deneme sarf"}}', id, id FROM kisi ORDER BY id LIMIT 1 RETURNING no`);
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, durum)
       SELECT 'TS-HK-1', 'TS-HK-1', $1, 1, $2, $3, id, 'yolda' FROM kisi ORDER BY id LIMIT 1`, [m!.no, gozler[1]!.id, gozler[0]!.id]);
    await o().sahip.sorgu('UPDATE stok_konum SET atolye_goz_id = NULL WHERE id = ANY($1::int[])', [[gozler[0]!.id, gozler[1]!.id]]);
    const sonra = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${s.id}`)).govde;
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim({ ...s, surum: sonra.salon.surum }, { raflar: [{ ...raf(sonra.raflar[0]!.kod), id: sonra.raflar[0]!.id }] }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const aktif = await o().vt.sorgu<{ id: number }>('SELECT id FROM stok_konum WHERE id = ANY($1::int[]) AND aktif ORDER BY id', [[gozler[0]!.id, gozler[1]!.id]]);
    assert.deepEqual(aktif.map((k) => k.id), [gozler[0]!.id], 'yolda teslimin hedefi açık kalır, boş olan kapanır');
  });

  test('raf kodu değişince göz konumlarının kodu aynı kayıtta değişir; bölüm ve fabrika kaydı cevabı kodu değişenleri taşır', async () => {
    const s = await salonKur();
    const [eski, yeni, son] = [rafKodu(), rafKodu(), rafKodu()];
    const ilk = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim(s, { raflar: [raf(eski)] }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const k1 = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${s.id}`)).govde;
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`,
      yerlesim({ ...s, surum: k1.salon.surum }, { raflar: [{ ...raf(yeni), id: k1.raflar[0]!.id }] }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    kayitCevabi.parse(c.govde);
    assert.equal(c.govde.koduDegisenler.length, 4, JSON.stringify(c.govde.koduDegisenler));
    assert.ok(c.govde.koduDegisenler.every((d) => d.eskiKod.startsWith(eski) && d.yeniKod.startsWith(yeni)), JSON.stringify(c.govde.koduDegisenler));

    const f = (await iste<FabrikaKayitCevabi>('GET', '/atolye/fabrika')).govde;
    const b = f.bolumler.find((x) => x.salon.id === s.id)!;
    const fabrika = { x: Number(b.salon.fabrika.x), z: Number(b.salon.fabrika.z), donus: Number(b.salon.fabrika.donus) };
    const r = await iste<FabrikaKayitCevabi>('POST', '/atolye/fabrika/kaydet', {
      bolumler: [{ salonId: s.id, fabrika, yerlesim: yerlesim({ ...s, surum: b.salon.surum }, { raflar: [{ ...raf(son), id: k1.raflar[0]!.id }] }) }],
    });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    fabrikaKayitCevabi.parse(r.govde);
    assert.equal(r.govde.koduDegisenler.length, 4, JSON.stringify(r.govde.koduDegisenler));
    assert.ok(r.govde.koduDegisenler.every((d) => d.eskiKod.startsWith(yeni) && d.yeniKod.startsWith(son)));
  });

  test('4604: depodan çıkarılmış bölümün deposu harita kaydında yeniden açılır, gözleri konum olur; fabrika planı kaydı da eşler', async () => {
    const d = await salonKur();
    const ilk = await iste<KayitCevabi>('POST', `/atolye/salonlar/${d.id}/yerlesim-kaydet`, yerlesim(d, { raflar: [raf(rafKodu())] }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal(await gozKonumu(d.id), 4);
    // Eski "Depodan çıkar" sonucu: depo kaydı pasif, konumları kapalı.
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE depo_id = (SELECT id FROM stok_depo WHERE atolye_salon_id = $1)', [d.id]);
    await o().sahip.sorgu('UPDATE stok_depo SET aktif = false WHERE atolye_salon_id = $1', [d.id]);
    assert.equal(await gozKonumu(d.id), 0);
    const kayitli = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${d.id}`)).govde;
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${d.id}/yerlesim-kaydet`,
      yerlesim({ ...d, surum: kayitli.salon.surum }, { raflar: [{ ...raf(kayitli.raflar[0]!.kod), id: kayitli.raflar[0]!.id }, { ...raf(rafKodu()), x: 20, z: 12 }] }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await o().vt.tek<{ aktif: boolean }>('SELECT aktif FROM stok_depo WHERE atolye_salon_id = $1', [d.id]))?.aktif, true);
    assert.equal(await gozKonumu(d.id), 8, 'eski raf gözleri yeniden açılır, yeni raf gözleri eklenir');

    const s = await salonKur();
    const f = (await iste<FabrikaKayitCevabi>('GET', '/atolye/fabrika')).govde;
    const b = f.bolumler.find((x) => x.salon.id === s.id);
    assert.ok(b);
    const fabrika = { x: Number(b.salon.fabrika.x), z: Number(b.salon.fabrika.z), donus: Number(b.salon.fabrika.donus) };
    const r = await iste<FabrikaKayitCevabi>('POST', '/atolye/fabrika/kaydet', {
      bolumler: [{ salonId: s.id, fabrika, yerlesim: yerlesim({ ...s, surum: b.salon.surum }, { raflar: [raf(rafKodu())] }) }],
    });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    fabrikaKayitCevabi.parse(r.govde);
    assert.deepEqual(r.govde.koduDegisenler, []);
    assert.equal(await gozKonumu(s.id), 4);
  });
});
