import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { konumlarSorgusu, malzemeIstekleriSorgusu, malzemelerSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { malKabulSatirlariSorgusu } from '#paylasilan/sozlesme/stok-mal-kabul-satirlari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malzemeFisiLogoCozucusu } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4814 D2b: stok listeleri her izinli sütunda sunucuda, bütün listede sıralanır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const KISILER = [['orn-zafer', 'ORN Zafer'], ['orn-cigdem', 'ORN Çiğdem'], ['orn-cem', 'ORN Cem']] as const;

interface Sayfa<S = { id: number }> { satirlar: S[]; toplam: number | null }

describe('stok listelerinin sıralaması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler: number[] = [];
  const kartlar: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<T> {
    const c = await app.inject({
      method: yontem, url: `/api/stok${yol}`, ...(govde === undefined ? {} : { payload: govde }),
      headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  const oku = <S>(yol: string, s: Record<string, string | number>): Promise<Sayfa<S>> =>
    istek('orn-cem', 'GET', `${yol}?${new URLSearchParams(Object.entries(s).map(([a, d]): [string, string] => [a, String(d)])).toString()}`);

  before(async () => {
    ortam = await testVeritabaniKur('stok_siralama');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const [kullaniciAdi, ad] of KISILER) {
      kisiler.push(await ortam.vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA })));
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    await malKabulAlaniCiz(ortam.vt);
    const s = o().sahip;
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SRL-', 0)");
    for (const i of [1, 2, 3]) {
      kartlar.push((await s.tek<{ no: number }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
         VALUES ($1, 'hammadde', 'ORN-SRL-', $2, 'aktif', $3, $4, $4, $5) RETURNING no`,
        [`orn-srl-${String(i)}`, i, JSON.stringify({ id: `orn-srl-${String(i)}`, com: { ad: `ORN Malzeme ${String(i)}`, birim: 'adet' } }), kisiler[0], i === 2]))!.no);
    }
    await s.sorgu(
      `INSERT INTO stok_konum (depo_id, kod, tur, ad, son_sayim) SELECT k.depo_id, x.kod, x.tur, x.ad, x.sayim::timestamptz FROM stok_konum k,
         (VALUES ('ORN-10', 'cam_oda', 'ORN Zımba', '2026-12-02T08:00:00Z'), ('ORN-2', 'depo_zemini', 'ORN Çelik', NULL), ('ORN-1', 'karantina', NULL, '2026-12-01T08:00:00Z')) AS x(kod, tur, ad, sayim)
       WHERE k.kod = 'KABUL'`);
    const musteriFirmaId = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [kisiler[0]]))!.id;
    // Sırayla: Zafer 10 (giriş kontrollü), Çiğdem 2, Cem irsaliyesiz ve partisiz.
    for (const [i, [kim, irsaliyeNo, parti, miktar]] of ([['orn-zafer', 'ORN-10', 'P-10', '3'], ['orn-cigdem', 'ORN-2', 'P-2', '20'], ['orn-cem', null, null, '100']] as const).entries()) {
      await istek<MalKabulCevabi>(kim, 'POST', '/mal-kabul', {
        ...(i === 1 ? { tur: 'iade', musteriFirmaId } : { tur: 'diger' }), ...(irsaliyeNo === null ? {} : { irsaliyeNo }),
        satirlar: [{ malzemeId: kartlar[[1, 0, 2][i]!], miktar, ...(parti === null ? {} : { parti: { tedarikciPartiNo: parti } }),
          ...(i === 1 ? { iade: { neden: 'yanlis_fazla', sevkHareketId: null, aciklama: 'ORN eski sevk' } } : {}) }],
      });
    }
    await s.sorgu('INSERT INTO stok_malzeme_ayari (malzeme_id, kritik_seviye) VALUES ($1, 9), ($2, 10) ON CONFLICT (malzeme_id) DO UPDATE SET kritik_seviye = EXCLUDED.kritik_seviye', [kartlar[1], kartlar[0]]);
    for (const g of ['1', '2']) await s.sorgu("INSERT INTO stok_malzeme_fisi (tur, islem_kimligi, acilis) VALUES ('ambar', $1::text::xid8, $2::timestamptz)", [g, `2026-12-0${g}T08:00:00Z`]);
    for (const [i, [no, durum]] of ([['ORN-10', 'hazirlaniyor'], ['ORN-2', 'stok_yok'], ['ORN-1', 'acik']] as const).entries()) {
      await s.sorgu(
        "INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id, durum, acilis) VALUES ($1, 'orn-srl:' || $1, $2, 1, $3, $4, $5::timestamptz)",
        [no, kartlar[0], kisiler[i], durum, `2026-12-0${String(i + 1)}T08:00:00Z`]);
    }
  });
  after(async () => { await ortam?.kaldir(); });

  const siralar = async <S>(yol: string, sirala: string, alan: (s: S) => unknown, ek: Record<string, string> = {}) => ({
    artan: (await oku<S>(yol, { sirala, yon: 'artan', ...ek })).satirlar.map(alan),
    azalan: (await oku<S>(yol, { sirala, yon: 'azalan', ...ek })).satirlar.map(alan),
  });

  test('konumlar: kod doğal sayı, ad Türkçe harf, tür tanım sırasıyla; adsız ve sayılmamış konum iki yönde de sonda', async () => {
    const kod = (s: { kod: string }) => s.kod;
    const d = async (sirala: string) => siralar<{ kod: string }>('/konumlar', sirala, kod, { metin: 'ORN-' });
    assert.deepEqual(await d('kod'), { artan: ['ORN-1', 'ORN-2', 'ORN-10'], azalan: ['ORN-10', 'ORN-2', 'ORN-1'] });
    assert.deepEqual(await d('ad'), { artan: ['ORN-2', 'ORN-10', 'ORN-1'], azalan: ['ORN-10', 'ORN-2', 'ORN-1'] });
    assert.deepEqual(await d('sayim'), { artan: ['ORN-1', 'ORN-10', 'ORN-2'], azalan: ['ORN-10', 'ORN-1', 'ORN-2'] });
    assert.deepEqual((await d('tur')).artan, ['ORN-2', 'ORN-10', 'ORN-1'], 'depo zemini, cam oda, karantina: tanım sırası');
    const satir = (await siralar<{ satirSayisi: number }>('/konumlar', 'satir', (s) => s.satirSayisi)).azalan as number[];
    assert.deepEqual(satir, [...satir].sort((a, b) => b - a));
    assert.ok(satir[0]! > 0);
  });

  test('mal kabulü yapılanlar: alan kişi ada göre, irsaliye ve parti doğal sayı sırasıyla; boş değer iki yönde de sonda', async () => {
    const d = async (sirala: string) => siralar<{ kisiAd: string }>('/mal-kabul-satirlari', sirala, (s) => s.kisiAd);
    assert.deepEqual(await d('kisi'), { artan: ['ORN Cem', 'ORN Çiğdem', 'ORN Zafer'], azalan: ['ORN Zafer', 'ORN Çiğdem', 'ORN Cem'] });
    for (const alan of ['irsaliye', 'tedarikciParti']) {
      assert.deepEqual(await d(alan), { artan: ['ORN Çiğdem', 'ORN Zafer', 'ORN Cem'], azalan: ['ORN Zafer', 'ORN Çiğdem', 'ORN Cem'] }, alan);
    }
    assert.equal((await d('tur')).artan[0], 'ORN Çiğdem', 'iade, diğer');
    const gkk = await siralar<{ gkk: boolean }>('/mal-kabul-satirlari', 'gkk', (s) => s.gkk);
    // Hangi girişin kontrole girdiği kabul türünün kuralıdır; burada yalnız sıra denenir. Kontrolsüz giriş boş değerdir, iki yönde de sondadır.
    assert.ok(gkk.artan.includes(true) && gkk.artan.includes(false));
    for (const l of [gkk.artan, gkk.azalan]) assert.deepEqual(l, [...l].sort((a, b) => Number(b) - Number(a)));
  });

  test('mal kabulü yapılanlar: düzeltilmiş belge girişi kontrollü sayılmaz, sırada boş değerlerin yanına düşer', async () => {
    const satirlar = (await oku<{ id: number; malKabulId: number; kisiAd: string; gkk: boolean }>('/mal-kabul-satirlari', { sayfaBoyu: 50 })).satirlar;
    const kontrollu = satirlar.find((s) => s.gkk && s.kisiAd === 'ORN Zafer')!;
    await istek<MalKabulCevabi>('orn-zafer', 'POST', `/mal-kabuller/${String(kontrollu.malKabulId)}/duzelt`, { satirlar: [{ malzemeId: kartlar[1], miktar: '4', parti: { tedarikciPartiNo: 'P-10' } }] });
    const s = await oku<{ id: number; malKabulId: number }>('/mal-kabul-satirlari', { sirala: 'gkk', yon: 'artan', sayfaBoyu: 50 });
    assert.notEqual(s.satirlar[0]!.malKabulId, kontrollu.malKabulId);
  });

  test('malzemeler: miktar büyüklüğe göre; kritik seviyesi olmayan iki yönde de sonda', async () => {
    const d = async (sirala: string) => siralar<{ malzemeId: number }>('/malzemeler', sirala, (s) => kartlar.indexOf(s.malzemeId) + 1);
    assert.deepEqual(await d('toplam'), { artan: [2, 1, 3], azalan: [3, 1, 2] });
    assert.deepEqual(await d('kritik'), { artan: [2, 1, 3], azalan: [1, 2, 3] });
  });

  test('malzeme istekleri: no doğal sayı, isteyen ada, durum iş akışına göre', async () => {
    const d = async (sirala: string) => (await siralar<{ no: string }>('/malzeme-istekleri', sirala, (s) => s.no)).artan;
    assert.deepEqual(await d('no'), ['ORN-1', 'ORN-2', 'ORN-10']);
    assert.deepEqual(await d('kim'), ['ORN-1', 'ORN-2', 'ORN-10'], 'Cem, Çiğdem, Zafer');
    assert.deepEqual(await d('durum'), ['ORN-1', 'ORN-2', 'ORN-10'], 'açık, stok yok, hazırlanıyor');
  });

  test('hareketler ve belgeler: zaman iki yönde; Logo durumuyla süzülen belge listesi de yönü uygular', async () => {
    for (const [yol, sirala] of [['/hareketler', 'zaman'], ['/malzeme-fisleri', 'acilis']] as const) {
      const s = await siralar<{ id: number; tur: string }>(yol, sirala, (x) => `${x.tur}-${String(x.id)}`);
      assert.ok(s.artan.length >= 3, yol);
      assert.deepEqual(s.artan, s.azalan.toReversed(), yol);
    }
    malzemeFisiLogoCozucusu(async (_db, l) => new Map(l.map((f) => [f.id, {
      durum: 'bekliyor' as const, gonderimSekli: null, neden: null, kayitNo: null, sonDeneme: null, sonrakiDeneme: null, denemeSayisi: 0, ardisikHata: 0,
    }])));
    const s = await siralar<{ acilis: string }>('/malzeme-fisleri', 'acilis', (x) => x.acilis.slice(0, 10), { tur: 'ambar', logoDurumu: 'bekliyor' });
    assert.deepEqual(s, { artan: ['2026-12-01', '2026-12-02'], azalan: ['2026-12-02', '2026-12-01'] });
    malzemeFisiLogoCozucusu(async () => new Map());
  });

  test('her izinli alan iki yönde sayfalanınca satır yinelenmez ve kaybolmaz; izinsiz alan 400 olur', async () => {
    const dene = async (yol: string, alanlar: readonly string[], kimlik: (s: Record<string, number>) => number = (s) => s.id!) => {
      const hepsi = (await oku<Record<string, number>>(yol, { sayfaBoyu: 200 })).satirlar.map(kimlik);
      assert.ok(hepsi.length >= 3, yol);
      await siralamaSayfalariniDene(alanlar, hepsi, async (s) => ({ satirlar: (await oku<Record<string, number>>(yol, s)).satirlar.map((x) => ({ id: kimlik(x) })) }));
      for (const sirala of ['constructor', 'm.id; DROP TABLE stok_konum']) {
        const c = await app.inject({ method: 'GET', url: `/api/stok${yol}?sirala=${encodeURIComponent(sirala)}`, headers: { cookie: cerezler.get('orn-cem') ?? '' } });
        assert.equal(c.statusCode, 400, `${yol} ${sirala}`);
      }
    };
    await dene('/konumlar', konumlarSorgusu.shape.sirala.unwrap().options);
    await dene('/mal-kabul-satirlari', malKabulSatirlariSorgusu.shape.sirala.unwrap().options);
    await dene('/malzemeler', malzemelerSorgusu.shape.sirala.unwrap().options, (s) => s.malzemeId!);
    await dene('/malzeme-istekleri', malzemeIstekleriSorgusu.shape.sirala.unwrap().options);
  });
});
