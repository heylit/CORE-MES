import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { isiBirKezCalistir } from '#cekirdek/zamanlayici.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { planIhtiyaciCozucusu, planIhtiyaclariniYaz } from './disari.ts';
import { isler } from './isler.ts';
import { fasonYoksayEkle, planYoksayYaz } from './sorgular.ts';

// 4905 a: yoksaymayı bitiren işin kuralları; ihtiyaç hesabı burada verilir, gerçek planla zincir plan/on-talep-stok.test.ts'tedir.
describe('ihtiyacı biten ön talep yoksayması (4905, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisiId = 0;
  let a = 0;
  let b = 0;
  let fasonIsEmriId = 0;
  const is = isler.find((x) => x.ad === 'satin-alma-yoksayma-bitisi')!;
  const kos = () => isiBirKezCalistir(ortam!.vt, is);
  const ihtiyac = (...nolar: number[]) => nolar.map((malzemeNo) => ({ malzemeNo, miktar: 10, gerekenTarih: '2026-11-10', emirler: [], stokBilinmiyor: false }));
  const yoksay = (malzemeNo: number, neden = 'ORN') => ortam!.vt.tx((db) => planYoksayYaz(db, { malzemeNo, miktar: 10, neden, kisiId }));
  const kalan = async (): Promise<number[]> =>
    (await ortam!.sahip.sorgu<{ no: number }>("SELECT malzeme_no AS no FROM satin_alma_on_talep_yoksay WHERE kaynak = 'plan' ORDER BY 1")).map((x) => x.no);
  const izSayisi = async (): Promise<number> =>
    (await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/is/satin-alma-yoksayma-bitisi'"))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('satin_alma_yoksayma_bitisi');
    const s = ortam.sahip;
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('YB-ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = async (sira: number) => (await s.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YB-ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yb-orn-${sira}`, sira, JSON.stringify({ id: `yb-orn-${sira}`, com: { ad: 'Deneme çubuk' } }), kisiId]))!.no;
    a = await kart(1);
    b = await kart(2);
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('YBM', 'Deneme Merkezi') RETURNING id"))!.id;
    const ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('YBI', 'Deneme istasyon', $1) RETURNING id", [im]))!.id;
    const tip = (await s.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('YB-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const emir = (await s.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-YB', 'Deneme parça', 5, $1, $2, 'planli') RETURNING id", [ist, kisiId]))!.id;
    fasonIsEmriId = (await s.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, 1, 20, $2, 'Deneme fason') RETURNING id", [emir, tip]))!.id;
  });
  after(async () => { planIhtiyaciCozucusu(null); await ortam?.kaldir(); });
  afterEach(async () => { await ortam!.sahip.sorgu('DELETE FROM satin_alma_on_talep_yoksay'); });

  test('A5, A12: yalnız ihtiyacı bitenin yoksayması biter, denetim kaydına bir kez yazılır; ikinci tur bir şey yapmaz', async () => {
    planIhtiyaciCozucusu(() => Promise.resolve(ihtiyac(b)));
    await yoksay(a);
    await yoksay(b);
    const once = await izSayisi();
    assert.equal(await kos(), 'tamam');
    assert.deepEqual(await kalan(), [b]);
    await kos();
    assert.deepEqual(await kalan(), [b]);
    assert.equal(await izSayisi(), once + 1);
  });

  test('B1: canlı planda ihtiyaç hiç kalmayınca bütün plan yoksaymaları biter; canlıya almada da', async () => {
    planIhtiyaciCozucusu(() => Promise.resolve([]));
    await yoksay(a);
    await yoksay(b);
    await kos();
    assert.deepEqual(await kalan(), []);
    await yoksay(a);
    await yoksay(b);
    await ortam!.vt.tx((db) => planIhtiyaclariniYaz(db, []));
    assert.deepEqual(await kalan(), []);
  });

  test('A6: hesap sürerken yeniden yoksayılan malzemenin kararı kalır', async () => {
    await yoksay(a, 'ilk');
    await yoksay(b);
    planIhtiyaciCozucusu(async () => { await yoksay(a, 'yeni'); return []; });
    await kos();
    assert.deepEqual(await kalan(), [a]);
    assert.deepEqual(await ortam!.sahip.tek('SELECT neden FROM satin_alma_on_talep_yoksay WHERE malzeme_no = $1', [a]), { neden: 'yeni' });
    const iz = await ortam!.sahip.tek<{ govde: { silinen: { malzemeNo: number }[] } }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/is/satin-alma-yoksayma-bitisi' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(iz?.govde.silinen.map((x) => x.malzemeNo), [b], 'denetim kaydına yalnız silinen yazılır');
  });

  test('A7: bağ yokken ya da hesap hata verince hiçbir yoksayma silinmez, iş hata verir', async () => {
    await yoksay(a);
    planIhtiyaciCozucusu(null);
    await assert.rejects(kos());
    planIhtiyaciCozucusu(() => Promise.reject(new Error('Deneme hesap hatası')));
    await assert.rejects(kos());
    assert.deepEqual(await kalan(), [a]);
  });

  test('A8, A9: plan yoksayması yokken hesap yapılmaz; fason yoksayması hesabı başlatmaz ve silinmez', async () => {
    let cagri = 0;
    planIhtiyaciCozucusu(() => { cagri++; return Promise.resolve([]); });
    await kos();
    assert.equal(cagri, 0);
    await ortam!.vt.tx((db) => fasonYoksayEkle(db, { isEmriId: fasonIsEmriId, neden: 'ORN', kisiId }));
    await kos();
    assert.equal(cagri, 0);
    await yoksay(a);
    await kos();
    assert.equal(cagri, 1);
    assert.deepEqual(await kalan(), []);
    assert.equal((await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM satin_alma_on_talep_yoksay WHERE kaynak = 'fason'"))!.n, 1);
  });
});
