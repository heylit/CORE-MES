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

  test('depo olmayan bölümün gözü konum olmaz; fabrika planı kaydı da eşler', async () => {
    const d = await salonKur();
    const ilk = await iste<KayitCevabi>('POST', `/atolye/salonlar/${d.id}/yerlesim-kaydet`, yerlesim(d, { raflar: [raf(rafKodu())] }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const cikar = await iste('POST', `/stok/harita-bolumleri/${d.id}/depo`, { depo: false });
    assert.equal(cikar.durum, 200, JSON.stringify(cikar.govde));
    assert.equal(await gozKonumu(d.id), 0);
    const kayitli = (await iste<KayitCevabi>('GET', `/atolye/salonlar/${d.id}`)).govde;
    const c = await iste<KayitCevabi>('POST', `/atolye/salonlar/${d.id}/yerlesim-kaydet`,
      yerlesim({ ...d, surum: kayitli.salon.surum }, { raflar: [{ ...raf(rafKodu()), x: 20, z: 12 }] }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await gozKonumu(d.id), 0);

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
