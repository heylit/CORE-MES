import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MalzemeIstegiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acilacakKalan } from './kurallar.ts';

// 5769: eksik alınan teslim geri alınıp yeniden eksik alınınca kalan için yine istek açılır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }
interface Satir { id: number; miktar: number; durum: string; surum: number }

test('5769 açılacak kalan: iptal olan önceki kalan sayılmaz, duran sayılır; eksik kalmadıysa istek açılmaz', () => {
  assert.equal(acilacakKalan('10', '6', []), '4');
  assert.equal(acilacakKalan('10', '6', [{ durum: 'iptal', miktar: '4.000' }]), '4');
  assert.equal(acilacakKalan('10', '3', [{ durum: 'iptal', miktar: '4' }, { durum: 'hazirlaniyor', miktar: '4' }]), '3');
  assert.equal(acilacakKalan('10', '6', [{ durum: 'teslim', miktar: '4' }]), null);
  assert.equal(acilacakKalan('10', '12', []), null);
});

describe('stok: eksik alınan isteğin kalanı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0, kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const id = (ad: string): number => kisiler.get(ad)!;
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, id('yonetici'), k, r);
        await rolAl(db, id('yonetici'), k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }

  // 100 adetlik lot, bir istasyon ve istasyona açılmış istek.
  async function kurulum(istenen: string) {
    sira += 1;
    const h = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'ORN-KL-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-kl-${sira}`, sira, JSON.stringify({ id: `orn-kl-${sira}`, com: { ad: `ORN malzeme ${sira}`, birim: 'adet' } }), id('yonetici')]))!.no;
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: h, miktar: '100' }] }));
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KLM${sira}`, 'ORN merkez']);
    const a = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KLI${sira}`, `ORN istasyon ${sira}`, im]);
    const i = tamam(await istek<MalzemeIstegiCevabi>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: istenen, istasyonId: a, not: null, kaynakKimligi: randomUUID() })).istek;
    return { h, a, ana: i.id };
  }
  type Kurulum = Awaited<ReturnType<typeof kurulum>>;
  const gonder = async (k: Kurulum, miktar: string, istekId = k.ana) => tamam(await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder',
    { malzemeId: k.h, miktar, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: k.a }, istekId, kartOnayi: true, not: null, kaynakKimligi: randomUUID() })).teslim;
  const teslimAl = (t: { id: number; surum: number }, alinan: string, kimlik?: string) => istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan }, kimlik);
  // Depo gönderir, istasyon alır; dönen, geri alınacak hareket.
  async function al(k: Kurulum, miktar: string, istekId = k.ana): Promise<number> {
    const t = await gonder(k, miktar, istekId);
    tamam(await teslimAl(t, miktar));
    return (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [t.id]))!.h;
  }
  const geriAl = async (hareketId: number) => tamam(await istek('yonetici', 'POST', `/stok/hareketler/${hareketId}/geri-al`, {}));
  const istekler = async (k: Kurulum): Promise<Satir[]> =>
    (await o().vt.sorgu<Satir & { miktar: string }>('SELECT id, miktar::text AS miktar, durum, surum FROM stok_malzeme_istegi WHERE malzeme_id = $1 ORDER BY id', [k.h])).map((x) => ({ ...x, miktar: Number(x.miktar) }));
  const kalanlar = async (k: Kurulum) => (await istekler(k)).filter((x) => x.id !== k.ana).map((x) => [x.miktar, x.durum]);
  const ana = async (k: Kurulum) => { const r = (await o().vt.tek<{ durum: string; karsilanan: string | null }>('SELECT durum, karsilanan::text AS karsilanan FROM stok_malzeme_istegi WHERE id = $1', [k.ana]))!; return [r.durum, r.karsilanan === null ? null : Number(r.karsilanan)]; };
  const sonKalan = async (k: Kurulum) => (await istekler(k)).at(-1)!;

  before(async () => {
    ortam = await testVeritabaniKur('stok_istek_kalani');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yonetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of [['depo', ['stok.giris', 'stok.transfer', 'stok.istek']], ['operator', ['stok.istek']]] as const) {
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1 ON CONFLICT DO NOTHING', [rol, i]);
    }
    for (const [ad, rol] of [['yonetici', null], ['depo', 'depo'], ['operator', 'operator']] as const) await giris(ad, rol);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KL-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('K1, K2: geri alınıp yeniden eksik alınınca kalan yeniden açılır; her turda tek açık kalan durur', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'acik']]]);
    await geriAl(ilk);
    assert.deepEqual([await ana(k), await kalanlar(k)], [['acik', null], [[4, 'iptal']]]);
    const ikinci = await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'iptal'], [4, 'acik']]]);
    await geriAl(ikinci);
    assert.deepEqual(await kalanlar(k), [[4, 'iptal'], [4, 'iptal']]);
    await al(k, '7');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 7], [[4, 'iptal'], [4, 'iptal'], [3, 'acik']]]);
  });

  test('K3, K4: hazırlanan kalan durur; yeniden eksik alınınca yalnız onun karşılamadığı kadar istek açılır', async () => {
    for (const [alinan, beklenen] of [['6', [[4, 'hazirlaniyor']]], ['3', [[4, 'hazirlaniyor'], [3, 'acik']]]] as const) {
      const k = await kurulum('10');
      const ilk = await al(k, '6');
      const kalan = await sonKalan(k);
      tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${kalan.id}/hazirla`, { surum: kalan.surum }));
      await geriAl(ilk);
      await al(k, alinan);
      assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', Number(alinan)], beklenen]);
    }
  });

  test('K5: teslim alınmış kalan sayılır; yeni istek açılmaz', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '4', (await sonKalan(k)).id);
    await geriAl(ilk);
    await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'teslim']]]);
  });

  test('K6: geri almadan sonra tamamı alınırsa kalan yoktur', async () => {
    const k = await kurulum('10');
    await geriAl(await al(k, '6'));
    await al(k, '10');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 10], [[4, 'iptal']]]);
  });

  test('K7, K8: geri almadan sonra Teslim al iki kez basılırsa ya da aynı istek yeniden gönderilirse tek kalan açılır', async () => {
    const k = await kurulum('10');
    await geriAl(await al(k, '6'));
    const t = await gonder(k, '6');
    const c = await Promise.all([teslimAl(t, '6'), teslimAl(t, '6')]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde.mesaj)));
    assert.deepEqual(await kalanlar(k), [[4, 'iptal'], [4, 'acik']]);

    const k2 = await kurulum('10');
    await geriAl(await al(k2, '6'));
    const t2 = await gonder(k2, '6');
    const kimlik = randomUUID();
    const [ilk, tekrar] = [await teslimAl(t2, '6', kimlik), await teslimAl(t2, '6', kimlik)];
    assert.deepEqual([ilk.durum, tekrar.durum, tekrar.govde], [200, 200, ilk.govde]);
    assert.deepEqual(await kalanlar(k2), [[4, 'iptal'], [4, 'acik']]);
  });

  test('K9: depo isteği elle eksik kapatırken iki kez basarsa tek kalan açılır', async () => {
    const k = await kurulum('10');
    await geriAl(await al(k, '6'));
    const surum = (await istekler(k)).find((x) => x.id === k.ana)!.surum;
    const kapat = () => istek('depo', 'POST', `/stok/malzeme-istekleri/${k.ana}/teslim-et`, { surum, karsilanan: '6' });
    const c = await Promise.all([kapat(), kapat()]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], JSON.stringify(c.map((x) => x.govde.mesaj)));
    assert.deepEqual(await kalanlar(k), [[4, 'iptal'], [4, 'acik']]);
  });

  test('K10: kalanın kendisi eksik alınıp geri alınır ve yeniden eksik alınırsa onun kalanı da açılır', async () => {
    const k = await kurulum('10');
    await al(k, '6');
    const kalan = (await sonKalan(k)).id;
    await geriAl(await al(k, '1', kalan));
    await al(k, '1', kalan);
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'teslim'], [3, 'iptal'], [3, 'acik']]]);
  });

  test('K11: geri almadan sonra emri kapanan isteğin kalanı açılmaz', async () => {
    const k = await kurulum('10');
    await geriAl(await al(k, '6'));
    const emir = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-KL', 'ORN parca', 10, $1, $2) RETURNING id", [k.a, id('yonetici')]);
    await o().sahip.sorgu('UPDATE stok_malzeme_istegi SET uretim_emri_id = $2 WHERE id = $1', [k.ana, emir]);
    const surum = (await istekler(k)).find((x) => x.id === k.ana)!.surum;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [emir]);
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${k.ana}/teslim-et`, { surum, karsilanan: '6' }));
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'iptal']]]);
  });

  test('K12-K14: kalanın teslimi yoldayken ana teslim geri alınırsa kalan durur; alınınca toplam 10, reddedilince tek açık istek', async () => {
    for (const [alinmis, son, beklenen] of [['0', 'al', [[4, 'teslim']]], ['2', 'al', [[4, 'teslim']]], ['0', 'reddet', [[4, 'acik']]]] as const) {
      const k = await kurulum('10');
      const ilk = await al(k, '6');
      const kalan = (await sonKalan(k)).id;
      const parcalar = [];
      for (const m of alinmis === '0' ? ['4'] : ['2', '2']) parcalar.push(await gonder(k, m, kalan));
      if (alinmis !== '0') tamam(await teslimAl(parcalar.shift()!, '2'));
      await geriAl(ilk);
      assert.deepEqual(await kalanlar(k), [[4, 'acik']], 'yoldaki kalan iptal olmaz');
      await al(k, '6');
      const t = parcalar[0]!;
      tamam(son === 'al' ? await teslimAl(t, alinmis === '0' ? '4' : '2') : await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: t.surum, neden: 'ORN neden' }));
      assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], beklenen]);
    }
  });

  test('K16: iki parça alınan kalanın bir parçası, sonra ana teslim geri alınırsa kalan durur; yeni istek açılmaz', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    const kalan = (await sonKalan(k)).id;
    const [p1, p2] = [await gonder(k, '2', kalan), await gonder(k, '2', kalan)];
    for (const p of [p1, p2]) tamam(await teslimAl(p, '2'));
    assert.deepEqual(await kalanlar(k), [[4, 'teslim']]);
    await geriAl((await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [p2.id]))!.h);
    await geriAl(ilk);
    assert.deepEqual(await kalanlar(k), [[4, 'acik']], 'alınmış parçası olan kalan iptal olmaz');
    await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'acik']]]);
  });

  test('K15: elle iptal edilen kalan, ana teslim geri alınıp yeniden eksik alınınca yeniden istenir', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    const kalan = await sonKalan(k);
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${kalan.id}/iptal-et`, { surum: kalan.surum }));
    await geriAl(ilk);
    await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'iptal'], [4, 'acik']]]);
  });
});
