import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { okutCozCevabi, teslimCevabi, type OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4404 D4 (A2, R1): malzeme etiketi (TS) okutulunca eylem okutana göredir. Alan istasyon teslim alır; gönderen, kapsamı dışındaki kişi
// ve kapanmış (eski) etiket yalnız bilgi alır. Eski etiket parçanın şimdiki yerini aynı emrin malzemesiyle açılan son teslimden söyler.
// Bulunmayan TS no hata vermez, tanınmayan kod yoluna düşer (Risk + Test D1 bakışı). Veriler ORN-/Deneme.
const PAROLA = 'dogru-parola-1';

describe('4404 malzeme etiketi okutma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const id = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  let malzeme = 0;
  let kabul = 0;
  let istasyon = 0;
  let istasyonKonumu = 0;
  let sira = 0;

  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const y = await o().vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, k, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, k, yonetici!.id);
      return k;
    });
    kisiler.set(ad, y);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function istek(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: unknown }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: c.body ? c.json() : undefined };
  }
  const okut = async (kim: string, kod: string): Promise<OkutCozCevabi> => {
    const c = await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return okutCozCevabi.parse(c.govde);
  };
  const teslimOkut = async (kim: string, kod: string): Promise<Extract<OkutCozCevabi, { tur: 'teslim' }>> => {
    const c = await okut(kim, kod);
    assert.equal(c.tur, 'teslim', JSON.stringify(c));
    return c as Extract<OkutCozCevabi, { tur: 'teslim' }>;
  };
  // Zincir teslimleri SQL ile: kapanış anı sabit, iptal ve red kendi nedenleriyle (kısıtlar durumla tutarlı).
  const kayit = async (p: { emir: number | null; partiId?: number | null; durum: 'yolda' | 'red' | 'iptal'; kaynak?: number; hedef?: number }): Promise<number> => {
    sira += 1;
    const kapali = p.durum !== 'yolda';
    return id(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id,
                                gonderim, durum, red_nedeni, kapatan_kisi_id, kapanis)
       VALUES ($1, $2, $3, 40, $4, $5, $6, $7, $8, '2026-10-14T08:00:00Z', $9, CASE WHEN $9 = 'red' THEN 'Deneme red' END,
               CASE WHEN $10 THEN $8::int END, CASE WHEN $10 THEN '2026-10-14T09:00:00Z'::timestamptz END) RETURNING id`,
      [`TS-${String(800000 + sira)}`, `orn-okut-ts-${String(sira)}`, malzeme, p.partiId ?? null, p.kaynak ?? kabul, p.hedef ?? istasyonKonumu, p.emir,
        kisiler.get('depo'), p.durum, kapali]);
  };
  const emir = (): Promise<number> =>
    id("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P-1', 'Örnek parça', 5, $1, $2) RETURNING id", [istasyon, kisiler.get('yonetici')]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_okut_teslim');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    for (const [rol, islemler] of Object.entries({ depo: ['stok.giris', 'stok.transfer', 'stok.istek'], operator: ['stok.istek'] })) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const ad of ['depo', 'operator', 'operator_kisitli']) await kisiEkle(ad, ad === 'depo' ? 'depo' : 'operator');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OTS-', 0)");
    malzeme = await id(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ots-1', 'hammadde', 'OTS-', 1, 'aktif', $1, $2, $2) RETURNING no AS id`, [JSON.stringify({ id: 'ots-1', com: { ad: 'Örnek çubuk' } }), kisiler.get('yonetici')]);
    kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const im = await id("INSERT INTO is_merkezi (kod, ad) VALUES ('OTSIM', 'Örnek merkez') RETURNING id", []);
    istasyon = await id("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('OTSIS', 'Örnek istasyon', $1, true) RETURNING id", [im]);
    // Kısıtlı operatör başka bir iş merkezinin kapsamında: bu istasyona gelen teslimi alamaz.
    const baska = await id("INSERT INTO is_merkezi (kod, ad) VALUES ('OTSIM2', 'Örnek merkez 2') RETURNING id", []);
    await ortam.sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_kisitli'), baska]);
    await malKabulAlaniCiz(ortam.vt);
    const g = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar: '10' }] });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
  });
  after(async () => { await ortam?.kaldir(); });

  test('yoldaki etiket: alan istasyon teslim alır; gönderen ve kapsamı dışındaki kişi bilgi görür; no ile ve küçük harfle de bulunur', async () => {
    const g = await istek('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '4', statuId: null, not: null, kaynak: { konumId: kabul }, hedef: { istasyonId: istasyon }, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = teslimCevabi.parse(g.govde).teslim;
    istasyonKonumu = t.hedef.konumId;
    const alan = await teslimOkut('operator', `TS:${String(t.id)}`);
    assert.equal(alan.eylem, 'teslim-al');
    assert.equal(alan.teslim.id, t.id);
    assert.equal(alan.teslim.no, t.no);
    assert.equal(alan.guncel, null);
    assert.equal((await teslimOkut('depo', `TS:${String(t.id)}`)).eylem, 'gonderdin');
    assert.equal((await teslimOkut('operator_kisitli', `TS:${String(t.id)}`)).eylem, 'yolda');
    assert.equal((await teslimOkut('operator', t.no)).teslim.id, t.id, 'elle yazılan belge no');
    assert.equal((await teslimOkut('operator', t.no.toLowerCase())).teslim.id, t.id, 'küçük harf');
    // Alınınca etiket eskir: teslim alınmaz, emirsiz teslimde parça alan yerdedir (güncel teslim yok).
    const al = await istek('operator', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '4' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const eski = await teslimOkut('operator', `TS:${String(t.id)}`);
    assert.equal(eski.eylem, 'kapandi');
    assert.equal(eski.teslim.durum, 'teslim');
    assert.equal(eski.guncel, null);
  });

  test('R1: eski etiket aynı emrin malzemesiyle açılan son teslimi gösterir; iptal, başka emir ve başka parti sayılmaz', async () => {
    const e = await emir();
    const ilk = await kayit({ emir: e, durum: 'red' });
    const sonraki = await kayit({ emir: e, durum: 'yolda', kaynak: kabul, hedef: istasyonKonumu });
    await kayit({ emir: e, durum: 'iptal' });
    await kayit({ emir: await emir(), durum: 'yolda' });
    const parti = await id("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-LT-OTS') RETURNING id", [malzeme, kisiler.get('depo')]);
    await kayit({ emir: e, partiId: parti, durum: 'yolda' });
    const c = await teslimOkut('operator', `TS:${String(ilk)}`);
    assert.equal(c.eylem, 'kapandi');
    assert.equal(c.guncel?.id, sonraki);
    assert.equal(c.guncel?.durum, 'yolda');
    // En yeni teslimin kendi etiketi güncel değildir: kapanmamışsa kendi eylemiyle gelir.
    assert.equal((await teslimOkut('operator', `TS:${String(sonraki)}`)).eylem, 'teslim-al');
  });

  test('bulunmayan TS hata vermez: tanınmayan kod; bozuk TS gövdesi teslim sayılmaz', async () => {
    assert.deepEqual(await okut('operator', 'TS:999999'), { tur: 'bilinmiyor', kod: 'TS:999999' });
    assert.deepEqual(await okut('operator', 'TS-999999'), { tur: 'bilinmiyor', kod: 'TS-999999' });
    assert.equal((await okut('operator', 'TS-ORN-1')).tur, 'bilinmiyor');
  });
});
