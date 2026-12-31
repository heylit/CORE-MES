import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MalzemeTakibiCevabi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import type { MalzemeIstegiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malzemeIstekleri } from './disari.ts';
import { acilacakKalan, binde, kalanlarinIstedigi } from './kurallar.ts';
import { iptalinDurumu } from './malzeme-takibi-kurallar.ts';

// 5769: eksik alınan teslim geri alınıp yeniden eksik alınınca kalan için yine istek açılır. 5774: kalan duruyorken geri alınan istek yeniden
// açılmaz, eksiğini yeni kalan ister; her dizide istenen 10 kalır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }
interface Satir { id: number; miktar: number; durum: string; surum: number }

test('5769, 5774 açılacak kalan: duran kalanın istediği düşülür; iptal olanın yalnız gideni sayılır; eksik kalmadıysa istek açılmaz', () => {
  const k = (durum: 'iptal' | 'hazirlaniyor' | 'teslim', miktar: string, giden = '0') => ({ durum, miktar, giden: binde(giden) });
  const acilacak = (istenen: string, karsilanan: string, oncekiler: ReturnType<typeof k>[]) => acilacakKalan(istenen, karsilanan, kalanlarinIstedigi(oncekiler));
  assert.equal(acilacak('10', '6', []), '4');
  assert.equal(acilacak('10', '6', [k('iptal', '4.000')]), '4');
  assert.equal(acilacak('10', '0', [k('iptal', '4', '3')]), '7');
  assert.equal(acilacak('10', '3', [k('iptal', '4'), k('hazirlaniyor', '4')]), '3');
  assert.equal(acilacak('10', '6', [k('teslim', '4', '4')]), null);
  assert.equal(acilacak('10', '12', []), null);
});
test('5774 iptal görünen isteğin durumu: açık kalanı varsa onunki, hepsi alındıysa toplamı, kalanı yoksa iptal', () => {
  const iptal = { durum: 'iptal', karsilanan: null } as const;
  assert.deepEqual(iptalinDurumu(iptal, []), iptal);
  assert.deepEqual(iptalinDurumu(iptal, [iptal]), iptal);
  assert.deepEqual(iptalinDurumu(iptal, [{ durum: 'teslim', karsilanan: '4' }, { durum: 'stok_yok', karsilanan: null }]), { durum: 'stok_yok', karsilanan: null });
  assert.deepEqual(iptalinDurumu(iptal, [{ durum: 'teslim', karsilanan: '4.000' }, iptal, { durum: 'teslim', karsilanan: '6.000' }]), { durum: 'teslim', karsilanan: '10' });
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
  // Kişiye gidecek toplam: açık istek miktarını, kapanan ve iptal olan yalnız gidenini tutar.
  const toplam = async (k: Kurulum): Promise<number> => Number((await o().vt.tek<{ n: string }>(
    `SELECT sum(CASE WHEN i.durum IN ('teslim', 'iptal') THEN t.giden ELSE greatest(i.miktar, t.giden) END)::text AS n FROM stok_malzeme_istegi i
       CROSS JOIN LATERAL (SELECT COALESCE(sum(CASE durum WHEN 'yolda' THEN miktar WHEN 'teslim' THEN alinan END), 0) AS giden FROM stok_teslim WHERE istek_id = i.id) t WHERE i.malzeme_id = $1`, [k.h]))!.n);
  const hazirla = async (r: Satir) => tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${r.id}/hazirla`, { surum: r.surum }));
  const hareketi = async (teslimId: number): Promise<number> => (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [teslimId]))!.h;
  // İstek iki parçada alınır; dönen, parçaların hareketleri.
  async function ikiParca(k: Kurulum, miktar: string, istekId = k.ana): Promise<[number, number]> {
    const p = [await gonder(k, miktar, istekId), await gonder(k, miktar, istekId)] as const;
    for (const t of p) tamam(await teslimAl(t, miktar));
    return [await hareketi(p[0].id), await hareketi(p[1].id)];
  }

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

  test('K3, K4 (D1-D3): hazırlanan kalan durur, ana isteğin eksiğini yeni kalan ister; o da eksik alınırsa yalnız onun eksiği açılır', async () => {
    for (const [alinan, beklenen] of [['6', [[4, 'hazirlaniyor'], [6, 'teslim']]], ['5', [[4, 'hazirlaniyor'], [6, 'teslim'], [1, 'acik']]]] as const) {
      const k = await kurulum('10');
      const ilk = await al(k, '6');
      await hazirla(await sonKalan(k));
      await geriAl(ilk);
      assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], [[4, 'hazirlaniyor'], [6, 'acik']], 10]);
      await al(k, alinan, (await sonKalan(k)).id);
      assert.deepEqual([await kalanlar(k), await toplam(k)], [beklenen, 10]);
    }
  });

  // Yayından önce doğan kayıtta ana istek duran kalanıyla birlikte açıktır; yeni kayıtta bu hâl doğmaz.
  test('D22: ana istek hazırlanan kalanıyla birlikte açıksa eksik alınınca yalnız kalanın karşılamadığı kadar istek açılır', async () => {
    for (const [alinan, beklenen] of [['6', [[4, 'hazirlaniyor']]], ['3', [[4, 'hazirlaniyor'], [3, 'acik']]]] as const) {
      const k = await kurulum('10');
      await geriAl(await al(k, '6'));
      await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'hazirlaniyor', kapatan_kisi_id = NULL WHERE id = $1", [(await sonKalan(k)).id]);
      await al(k, alinan);
      assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['teslim', Number(alinan)], beklenen, 10]);
    }
  });

  test('K5 (D4, D7): teslim alınmış kalan sayılır; geri alınan kadar yeni istek açılır, o da geri alınırsa kendi miktarıyla açılır', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '4', (await sonKalan(k)).id);
    await geriAl(ilk);
    assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], [[4, 'teslim'], [6, 'acik']], 10]);
    const yeni = await al(k, '6', (await sonKalan(k)).id);
    assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'teslim'], [6, 'teslim']], 10]);
    await geriAl(yeni);
    assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'teslim'], [6, 'acik']], 10]);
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

  test('K12-K14 (D5, D20): kalanın teslimi yoldayken ana teslim geri alınırsa kalan durur; alınınca, eksik alınınca ve reddedilince toplam 10', async () => {
    for (const [alinmis, son, beklenen] of [['0', '4', [[4, 'teslim'], [6, 'teslim']]], ['2', '2', [[4, 'teslim'], [6, 'teslim']]], ['0', '3', [[4, 'teslim'], [6, 'teslim'], [1, 'acik']]], ['0', 'reddet', [[4, 'acik'], [6, 'teslim']]]] as const) {
      const k = await kurulum('10');
      const ilk = await al(k, '6');
      const kalan = (await sonKalan(k)).id;
      const parcalar = [];
      for (const m of alinmis === '0' ? ['4'] : ['2', '2']) parcalar.push(await gonder(k, m, kalan));
      if (alinmis !== '0') tamam(await teslimAl(parcalar.shift()!, '2'));
      await geriAl(ilk);
      assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'acik'], [6, 'acik']], 10], 'yoldaki kalan iptal olmaz');
      await al(k, '6', (await sonKalan(k)).id);
      const t = parcalar[0]!;
      tamam(son !== 'reddet' ? await teslimAl(t, son) : await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: t.surum, neden: 'ORN neden' }));
      assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], beklenen, 10]);
    }
  });

  test('K16: iki parça alınan kalanın bir parçası, sonra ana teslim geri alınırsa kalan durur; eksiği yeni istek ister', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    const kalan = (await sonKalan(k)).id;
    const [, p2] = await ikiParca(k, '2', kalan);
    assert.deepEqual(await kalanlar(k), [[4, 'teslim']]);
    await geriAl(p2);
    await geriAl(ilk);
    assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'acik'], [6, 'acik']], 10], 'alınmış parçası olan kalan iptal olmaz');
    await al(k, '6', (await sonKalan(k)).id);
    assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], [[4, 'acik'], [6, 'teslim']], 10]);
  });

  test('K15 (D12): elle iptal edilen kalan, ana teslim geri alınıp yeniden eksik alınınca yeniden istenir', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    const kalan = await sonKalan(k);
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${kalan.id}/iptal-et`, { surum: kalan.surum }));
    await geriAl(ilk);
    assert.deepEqual([await ana(k), await toplam(k)], [['acik', null], 10]);
    await al(k, '6');
    assert.deepEqual([await ana(k), await kalanlar(k)], [['teslim', 6], [[4, 'iptal'], [4, 'acik']]]);
  });

  test('D6, D8: iki parçayla kapanan isteğin parçaları sırayla geri alınınca hep tek açık istek kalır', async () => {
    const k = await kurulum('10');
    const [p1, p2] = await ikiParca(k, '3');
    await hazirla(await sonKalan(k));
    await geriAl(p2);
    assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['teslim', 3], [[4, 'hazirlaniyor'], [3, 'acik']], 10]);
    await geriAl(p1);
    assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], [[4, 'hazirlaniyor'], [3, 'iptal'], [6, 'acik']], 10]);
  });

  test('D15, D18, D19: kalanın da kalanı varken teslimler hangi sırayla ya da birlikte geri alınırsa alınsın toplam 10 kalır', async () => {
    for (const sirasi of ['kalan', 'ana', 'birlikte'] as const) {
      const k = await kurulum('10');
      const ilk = await al(k, '6');
      const ikinci = await al(k, '3', (await sonKalan(k)).id);
      await al(k, '1', (await sonKalan(k)).id);
      if (sirasi === 'birlikte') tamam(await istek('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [ilk, ikinci] }));
      else for (const h of sirasi === 'ana' ? [ilk, ikinci] : [ikinci, ilk]) await geriAl(h);
      const acik = (await istekler(k)).filter((x) => x.durum === 'acik').map((x) => x.miktar).sort();
      assert.deepEqual([await ana(k), acik, await toplam(k)], [['iptal', null], [3, 6], 10], sirasi);
    }
  });

  test('D16: bir kısmı alınmış, bir kısmı yoldaki kalanı depo iptal ederse ana teslim geri alınınca giden parçalar yeniden istenmez', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    const kalan = (await sonKalan(k)).id;
    const alinan = await gonder(k, '2', kalan);
    await gonder(k, '1', kalan);
    tamam(await teslimAl(alinan, '2'));
    tamam(await istek('depo', 'POST', `/stok/malzeme-istekleri/${kalan}/iptal-et`, { surum: (await sonKalan(k)).surum }));
    await geriAl(ilk);
    assert.deepEqual([await ana(k), await kalanlar(k), await toplam(k)], [['iptal', null], [[4, 'iptal'], [7, 'acik']], 10]);
  });

  test('D23: kalan için istenenden fazla alındıysa fazlası düşülmez; geri alınan kadarı yeniden istenir', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '5', (await sonKalan(k)).id);
    await geriAl(ilk);
    assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'teslim'], [6, 'acik']], 11]);
  });

  test('D10, D21: eş zamanlı geri almada ve kalan o sırada alınırken tek yeni istek açılır', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '4', (await sonKalan(k)).id);
    const iki = await Promise.all([1, 2].map(() => istek('yonetici', 'POST', `/stok/hareketler/${ilk}/geri-al`, {})));
    assert.equal(iki.filter((x) => x.durum === 200).length, 1, JSON.stringify(iki));
    assert.deepEqual([await kalanlar(k), await toplam(k)], [[[4, 'teslim'], [6, 'acik']], 10]);

    const k2 = await kurulum('10');
    const ilk2 = await al(k2, '6');
    const yolda = await gonder(k2, '4', (await sonKalan(k2)).id);
    const c = await Promise.all([istek('yonetici', 'POST', `/stok/hareketler/${ilk2}/geri-al`, {}), teslimAl(yolda, '3')]);
    assert.deepEqual(c.map((x) => x.durum), [200, 200], JSON.stringify(c));
    assert.deepEqual([(await kalanlar(k2)).map(String).sort(), await toplam(k2)], [['1,acik', '4,teslim', '6,acik'], 10]);

    const k3 = await kurulum('10');
    const parcalar = await ikiParca(k3, '3');
    await al(k3, '4', (await sonKalan(k3)).id);
    const d = await Promise.all(parcalar.map((h) => istek('yonetici', 'POST', `/stok/hareketler/${h}/geri-al`, {})));
    assert.deepEqual(d.map((x) => x.durum), [200, 200], JSON.stringify(d));
    assert.deepEqual([await ana(k3), (await istekler(k3)).filter((x) => x.durum === 'acik').map((x) => x.miktar), await toplam(k3)], [['iptal', null], [6], 10]);
  });

  test('D11: emri kapanmış isteğin kalanı duruyorken teslimi geri alınırsa yeni istek açılmaz', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '4', (await sonKalan(k)).id);
    const emir = await ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, iptal) VALUES ('ORN-KL', 'ORN parca', 10, $1, $2, 'iptal', now()) RETURNING id", [k.a, id('yonetici')]);
    await o().sahip.sorgu('UPDATE stok_malzeme_istegi SET uretim_emri_id = $2 WHERE id = $1', [k.ana, emir]);
    await geriAl(ilk);
    assert.deepEqual([await ana(k), await kalanlar(k)], [['iptal', null], [[4, 'teslim']]]);
  });

  test('D13, D14, D17: yeni kalan aynı kişiye, yere ve kaynağa açılır; izde tek istek, isteyen kayıtta bekliyor görünür', async () => {
    const k = await kurulum('10');
    const ilk = await al(k, '6');
    await al(k, '4', (await sonKalan(k)).id);
    const kaynak = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) SELECT kod || $2, ad, is_merkezi_id, true FROM istasyon WHERE id = $1 RETURNING id', [k.a, 'K']);
    await o().sahip.sorgu('UPDATE stok_malzeme_istegi SET kaynak_istasyon_id = $2 WHERE id = $1', [k.ana, kaynak]);
    await geriAl(ilk);
    const alanlar = (i: number) => o().vt.tek<{ kisi: number; istasyon: number; kaynak: number; kimlik: string }>('SELECT kisi_id AS kisi, istasyon_id AS istasyon, kaynak_istasyon_id AS kaynak, kaynak_kimligi AS kimlik FROM stok_malzeme_istegi WHERE id = $1', [i]);
    const { kimlik, ...eski } = (await alanlar(k.ana))!, { kimlik: _, ...yeni } = (await alanlar((await sonKalan(k)).id))!;
    assert.deepEqual(yeni, eski);
    const izler = tamam(await istek<MalzemeTakibiCevabi>('operator', 'GET', '/stok/teslim-kutusu/takip')).satirlar.filter((x) => x.malzemeAd === `ORN malzeme ${sira}`);
    assert.deepEqual(izler.map((x) => [Number(x.istenen), Number(x.bekleyen), x.iptal, x.iptalKalan]), [[10, 6, false, undefined]]);
    const durumu = async () => { const x = (await o().vt.tx((db) => malzemeIstekleri(db, [kimlik]))).get(kimlik)!; return [x.durum, x.karsilanan === null ? null : Number(x.karsilanan)]; };
    assert.deepEqual(await durumu(), ['acik', null]);
    const son = await sonKalan(k);
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'teslim', karsilanan = 6, kapatan_kisi_id = $2 WHERE id = $1", [son.id, id('depo')]);
    assert.deepEqual(await durumu(), ['teslim', 10]);
  });
});
