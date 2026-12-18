import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KayitCevabi, SalonOzeti, YerlesimGovdesi } from '#paylasilan/sozlesme/atolye.ts';
import type { KonumlarCevabi, ZeminCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kareKoduOner, karePlani, kareyiKaplayan, type KareBolumu } from './kurallar.ts';

// 4604 D3 (kart S2 a): rafa ya da stok alanına ait olmayan zemin karesi ilk kullanımda (etiketi basılınca) konum olur; kimlik bölüm,
// sütun ve satırdır, kod `<bölüm deposu>-<kare>`. Harita kaydında stoklu kare yerinden oynarsa ya da üstüne raf veya stok alanı çizilirse
// kayıt durur; boş kare konumu kapanır ya da kimliğindeki karenin yeni merkezini alır.
const PAROLA = 'dogru-parola-1';

describe('stok kare konumu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const iste = async <T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() as T };
  };
  // 40 x 24 m, 4 m kare: A-J sütun, 1-6 satır.
  const salonKur = async (): Promise<SalonOzeti> => {
    const c = await iste<SalonOzeti>('yonetici', 'POST', '/atolye/salonlar', { kod: `KK${(sayac += 1)}`, ad: 'Deneme bölümü', genislik: 40, derinlik: 24, hucreBoyu: 4 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const yerlesim = (s: SalonOzeti, ek: Partial<YerlesimGovdesi> = {}, hucreBoyu = Number(s.hucreBoyu)): YerlesimGovdesi => ({
    surum: s.surum,
    salon: { kod: s.kod, ad: s.ad, genislik: Number(s.genislik), derinlik: Number(s.derinlik), hucreBoyu, giris: null },
    istasyonYerleri: [], raflar: [], alanlar: [], duvarlar: [], ...ek,
  });
  // C2 karesinin (x 8-12, z 4-8) üstüne oturan raf.
  const raf = () => ({
    id: null, kod: `KR${String.fromCharCode(65 + (sayac += 1))}`, ad: 'Palet rafı', tur: 'palet' as const, bolmeSayisi: 1, katSayisi: 1, gozSayisi: 1,
    bolmeGenisligi: 2, derinlik: 1, yukseklik: 2, x: 10, z: 6, donus: 0, aktif: true,
  });
  const kaydet = (s: SalonOzeti, ek: Partial<YerlesimGovdesi> = {}, hucreBoyu?: number) =>
    iste<KayitCevabi & { mesaj?: string }>('yonetici', 'POST', `/atolye/salonlar/${s.id}/yerlesim-kaydet`, yerlesim(s, ek, hucreBoyu));
  const surum = async (s: SalonOzeti): Promise<SalonOzeti> => ({ ...s, surum: (await o().vt.tek<{ surum: number }>('SELECT surum FROM atolye_salon WHERE id = $1', [s.id]))!.surum });
  const kareAc = (kim: string, salonId: number, sutun: number, satir: number) =>
    iste<{ konum: { id: number; kod: string; tur: string }; mesaj?: string }>(kim, 'POST', '/stok/zemin-kareleri/konum', { salonId, sutun, satir });
  const konum = async (id: number) => (await o().vt.tek<{ aktif: boolean; x: string; z: string; depo: string }>(
    'SELECT k.aktif, k.zemin_x AS x, k.zemin_z AS z, d.kod AS depo FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id WHERE k.id = $1', [id]))!;
  const kart = async (): Promise<number> => {
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['KK-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'kk-dnm-' || $1::int, 'sarf', 'KK-DNM-', $1::int, 'aktif', jsonb_build_object('id', 'kk-dnm-' || $1::int, 'com', jsonb_build_object('ad', 'Deneme sarf')), id, id
         FROM kisi ORDER BY id LIMIT 1 RETURNING no`, [(sayac += 1)]))!.no;
  };
  const stokKoy = async (konumId: number): Promise<void> => {
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 2, now())', [await kart(), konumId]);
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_kare_konumu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    const giris = async (kullaniciAdi: string) => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    };
    await giris('yonetici');
    for (const rol of ['depo', 'kalite']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yonetici, k, r);
        await rolAl(db, yonetici, k, yon);
      });
      await giris(rol);
    }
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kural: raf ve stok alanı kareyi kapatır, makine ve yürüyüş yolu kapatmaz; stoklu kayma ve üstü kapanma durur, boş kare kapanır ya da yeni merkez alır', () => {
    const kapsam = (s: number, r: number) => ({ sutun0: s, sutun1: s, satir0: r, satir1: r });
    const b: KareBolumu = {
      salonId: 1, sutunSayisi: 10, satirSayisi: 6, hucreBoyu: 4, nesneler: [
        { tur: 'raf', altTur: 'palet', ad: 'R1', kapsam: kapsam(0, 0) }, { tur: 'alan', altTur: 'kabul', ad: 'Kabul', kapsam: kapsam(1, 0) },
        { tur: 'alan', altTur: 'yuruyus_yolu', ad: 'Yol', kapsam: kapsam(2, 0) }, { tur: 'makine', altTur: 'talasli', ad: 'M1', kapsam: kapsam(3, 0) },
      ],
    };
    assert.equal(kareyiKaplayan(b, 0, 0)?.ad, 'R1');
    assert.equal(kareyiKaplayan(b, 1, 0)?.ad, 'Kabul');
    assert.equal(kareyiKaplayan(b, 2, 0), null);
    assert.equal(kareyiKaplayan(b, 3, 0), null);
    const k = (id: number, sutun: number, satir: number, satirSayisi: number, x = (sutun + 0.5) * 4, z = (satir + 0.5) * 4) =>
      ({ id, kod: `K${id}`, salonId: 1, sutun, satir, x, z, aktif: true, satirSayisi });
    const plan = karePlani([
      k(1, 5, 5, 1), k(2, 0, 0, 1), k(3, 0, 0, 0), k(4, 5, 2, 1, 26, 10), k(5, 5, 2, 0, 26, 10), k(6, 12, 2, 0), k(7, 12, 2, 2),
      { ...k(8, 5, 5, 3), aktif: false }, { ...k(9, 5, 5, 3), salonId: 2 },
    ], new Map([[1, b]]));
    assert.deepEqual(plan.durdur, [
      'K2 (üstüne raf çizildi: R1)', 'K4 (hücre boyu ya da bölüm ölçüsü değişti, kare yerinden oynuyor)', 'K7 (hücre boyu ya da bölüm ölçüsü değişti, kare yerinden oynuyor)',
    ]);
    assert.deepEqual(plan.kapat, [3, 6]);
    assert.deepEqual(plan.merkez, [{ id: 5, x: 22, z: 10 }]);
    assert.equal(kareKoduOner('ORN1', 'C4', new Set()), 'ORN1-C4');
    assert.equal(kareKoduOner('ORN1', 'C4', new Set(['ORN1-C4'])), 'ORN1-C4-2');
    assert.equal(kareKoduOner('ABCDEFGHIJ', 'ABC9999', new Set(['ABCDEFGHIJ-ABC9999'])).length <= 20, true);
  });

  test('kare ilk kullanımda konum olur: bölüm deposu yoksa açılır, ikinci çağrı aynı konumu döner, Konumlar ve zemin yeri karedir', async () => {
    const s = await salonKur();
    const c = await kareAc('depo', s.id, 2, 1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.konum.kod, `${s.kod}-C2`);
    assert.equal(c.govde.konum.tur, 'depo_zemini');
    assert.deepEqual(await konum(c.govde.konum.id), { aktif: true, x: '10.00', z: '6.00', depo: s.kod });
    const ikinci = await kareAc('depo', s.id, 2, 1);
    assert.equal(ikinci.govde.konum.id, c.govde.konum.id);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_konum WHERE zemin_salon_id = $1', [s.id]))!.n, 1);
    const l = await iste<KonumlarCevabi>('depo', 'GET', `/stok/konumlar?metin=${s.kod}-C2`);
    assert.equal(l.govde.satirlar.find((x) => x.id === c.govde.konum.id)?.yer, `${s.kod} C2`);
    const z = await iste<ZeminCevabi>('depo', 'GET', '/stok/zemin');
    assert.deepEqual(z.govde.bolumler.find((b) => b.salonId === s.id)?.konumlar.map((x) => [x.kod, x.hucre]), [[`${s.kod}-C2`, 'C2']]);
  });

  test('raf altındaki ve bölüm dışındaki kare konum olmaz; stok yazmayan açamaz', async () => {
    const s = await salonKur();
    assert.equal((await kaydet(s, { raflar: [raf()] })).durum, 200);
    const alti = await kareAc('depo', s.id, 2, 1);
    assert.equal(alti.durum, 422, JSON.stringify(alti.govde));
    assert.match(alti.govde.mesaj ?? '', /Bu kare rafın içinde .*rafın gözünü seçin/);
    assert.equal((await kareAc('depo', s.id, 10, 1)).durum, 400);
    assert.equal((await kareAc('depo', 999_999, 0, 0)).durum, 404);
    assert.equal((await kareAc('kalite', s.id, 0, 0)).durum, 403);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_konum WHERE zemin_salon_id = $1', [s.id]))!.n, 0);
  });

  test('harita kaydı: stoklu karenin üstüne raf çizilirse ya da hücre boyu değişirse kayıt durur ve hiçbir şey yazılmaz', async () => {
    const s = await salonKur();
    const k = (await kareAc('depo', s.id, 2, 1)).govde.konum;
    await stokKoy(k.id);
    const rafli = await kaydet(await surum(s), { raflar: [raf()] });
    assert.equal(rafli.durum, 422, JSON.stringify(rafli.govde));
    assert.match(rafli.govde.mesaj ?? '', new RegExp(`stoklu kare konumu yerinden oynuyor: ${k.kod} \\(üstüne raf çizildi: Palet rafı\\)\\. Önce stoğu taşıyın`));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM atolye_raf WHERE salon_id = $1', [s.id]))!.n, 0);
    const boy = await kaydet(await surum(s), {}, 3);
    assert.equal(boy.durum, 422, JSON.stringify(boy.govde));
    assert.match(boy.govde.mesaj ?? '', /hücre boyu ya da bölüm ölçüsü değişti/);
    assert.equal((await o().vt.tek<{ h: string }>('SELECT hucre_boyu AS h FROM atolye_salon WHERE id = $1', [s.id]))!.h, '4.00');
    assert.deepEqual(await konum(k.id), { aktif: true, x: '10.00', z: '6.00', depo: s.kod });
  });

  // Test bakışı D3 tur 1 madde 1: bakiyesiz ama yolda teslimin hedefi olan kare de stoklu sayılır (kapanırsa teslim alınamaz).
  test('harita kaydı: yolda teslimin hedefi olan bakiyesiz kare de durdurur; raf ve hücre boyu yazılmaz, konum açık kalır', async () => {
    const s = await salonKur();
    const k = (await kareAc('depo', s.id, 2, 1)).govde.konum;
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const kisi = (await o().vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'depo'"))!.id;
    await o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id)
       VALUES ('ORN-TS-KK-' || $4::text, 'orn-kk-teslim-' || $4::text, $1, 1, $2, $3, $5)`, [await kart(), kabul, k.id, s.id, kisi]);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE konum_id = $1', [k.id]))!.n, 0);
    const rafli = await kaydet(await surum(s), { raflar: [raf()] });
    assert.equal(rafli.durum, 422, JSON.stringify(rafli.govde));
    assert.match(rafli.govde.mesaj ?? '', new RegExp(`stoklu kare konumu yerinden oynuyor: ${k.kod} \\(üstüne raf çizildi`));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM atolye_raf WHERE salon_id = $1', [s.id]))!.n, 0);
    const boy = await kaydet(await surum(s), {}, 3);
    assert.equal(boy.durum, 422, JSON.stringify(boy.govde));
    assert.equal((await o().vt.tek<{ h: string }>('SELECT hucre_boyu AS h FROM atolye_salon WHERE id = $1', [s.id]))!.h, '4.00');
    assert.deepEqual(await konum(k.id), { aktif: true, x: '10.00', z: '6.00', depo: s.kod });
  });

  // Test bakışı D3 tur 1 madde 2: elle depodan çıkarılmış (pasif) bölüm deposu ilk kare konumunda yeniden açılır; ikinci depo açılmaz.
  test('pasif bölüm deposunda kare açılınca o depo aktif olur ve kare ona bağlanır', async () => {
    const s = await salonKur();
    const depoId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_depo (kod, ad, atolye_salon_id, aktif) VALUES ($1, $2, $3, false)
       ON CONFLICT (atolye_salon_id) DO UPDATE SET kod = EXCLUDED.kod, aktif = false RETURNING id`, [`P${s.kod}`, s.kod, s.id]))!.id;
    assert.deepEqual(await o().vt.tek('SELECT aktif FROM stok_depo WHERE id = $1', [depoId]), { aktif: false });
    const c = await kareAc('depo', s.id, 0, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.konum.kod, `P${s.kod}-A1`);
    assert.deepEqual(await o().vt.tek('SELECT aktif FROM stok_depo WHERE id = $1', [depoId]), { aktif: true });
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_depo WHERE atolye_salon_id = $1', [s.id]))!.n, 1);
    assert.equal((await konum(c.govde.konum.id)).depo, `P${s.kod}`);
  });

  test('harita kaydı: boş kare konumu üstü kapanınca kapanır, raf kalkınca aynı kimlikle yeniden açılır; hücre boyu değişince yeni merkezi alır', async () => {
    const s = await salonKur();
    const k = (await kareAc('depo', s.id, 2, 1)).govde.konum;
    const ilk = await kaydet(await surum(s), { raflar: [raf()] });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal((await konum(k.id)).aktif, false);
    assert.equal((await kaydet(await surum(s))).durum, 200);
    const yeniden = await kareAc('depo', s.id, 2, 1);
    assert.equal(yeniden.govde.konum.id, k.id);
    assert.equal((await konum(k.id)).aktif, true);
    const boy = await kaydet(await surum(s), {}, 3);
    assert.equal(boy.durum, 200, JSON.stringify(boy.govde));
    assert.deepEqual(await konum(k.id), { aktif: true, x: '7.50', z: '4.50', depo: s.kod });
  });
});
