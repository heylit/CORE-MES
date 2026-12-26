import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, Teklif, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikTeklifEslesmesi, malzemeKartiKullanimi, projeTeklifSonuclari } from './disari.ts';
import { logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri, satisTeklifiLogoSonucu } from './logo-gonderim.ts';
import * as sorgular from './sorgular.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 4687 D2: teklifin iki kalem kümesi varken her okuma doğru kümeyi görür: ayrıntı geçerli kümeyi, sürüm kendi kümesini.
describe('teklif kalem kümeleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let kisiId = 0;
  let musteriId = 0;
  let sayac = 0;
  // `a` iki kümede de var, `eski` yalnız ilk kümede, `yeni` yalnız ikincide.
  let a = 0;
  let eski = 0;
  let yeni = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  async function oku<T>(yol: string): Promise<T> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function komut<T = TeklifAyrintisi>(t: { id: number; surum: number }, yol: string, govde: Record<string, unknown>): Promise<T> {
    const c = await gonder(`/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function kartAc(): Promise<number> {
    sayac += 1;
    const kimlik = `tk-kume-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'TKK-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: `Deneme mamul ${sayac}` } }), kisiId],
    ))!.no;
  }

  interface IkiKumeli { t: TeklifAyrintisi; ilk: number[]; ikinci: number[] }
  // S1: a x 40 @ 10, eski x 5 @ 20 (500). S2: a x 60 @ 11, yeni x 2 @ 100 (860).
  async function ikiKumeli(kartlar: [number, number, number] = [a, eski, yeni]): Promise<IkiKumeli> {
    const [k1, k2, k3] = kartlar;
    const c = await gonder('/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme talebi', istenenTarih: kaydir('2026-11-30'), aciklama: null,
      satirlar: [{ malzemeNo: k1, tanim: 'Deneme parça A', miktar: '40' }, { malzemeNo: k2, tanim: 'Deneme eski parça', miktar: '5' }],
    });
    assert.equal(c.statusCode, 200, c.body);
    let t = c.json<TeklifAyrintisi>();
    const ilk = t.satirlar.map((s) => s.id);
    t = await komut(t, 'surum-ver', { fiyatlar: t.satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: ['10', '20'][i] })), kdvOrani: '20' });
    const ikinci = await o().vt.tx(async (db) => {
      const idler: number[] = [];
      for (const [i, [malzemeNo, tanim, miktar]] of ([[k1, 'Deneme parça A', '60'], [k3, 'Deneme yeni parça', '2']] as const).entries()) {
        idler.push((await db.tek<{ id: number }>(
          'INSERT INTO siparisler_teklif_satiri (teklif_id, sira, malzeme_no, tanim, miktar, kalem_kumesi) VALUES ($1, $2, $3, $4, $5, 2) RETURNING id',
          [t.id, i + 1, malzemeNo, tanim, miktar]))!.id);
      }
      await sorgular.surumEkle(db, t.id, { iskontoOrani: '0', kdvOrani: '20', teslimGun: null, terminTarihi: null, odemeKosulu: null, gecerlilik: null, aciklama: null },
        idler.map((satirId, i) => ({ satirId, birimFiyat: ['11', '100'][i] ?? '1', birimFiyati: null })), 2, kisiId);
      await sorgular.logoTeklifSirasinaEkle(db, t.id, null);
      return idler;
    });
    return { t: await oku(`/siparisler/teklifler/${t.id}`), ilk, ikinci };
  }
  const donusum = { siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: null };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_kalem_kumesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tk-kume', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tk-kume', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TKK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    [a, eski, yeni] = [await kartAc(), await kartAc(), await kartAc()];
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma TKK', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T4: ayrıntı son sürümün kalemlerini, kabulden sonra kabul edilen sürümünkileri verir; her sürümün tutarı ve formu kendi kalemleriyle', async () => {
    const { t, ilk, ikinci } = await ikiKumeli();
    assert.deepEqual(t.satirlar.map((s) => [s.id, s.miktar]), [[ikinci[0], '60.000'], [ikinci[1], '2.000']]);
    assert.deepEqual(t.surumler.map((v) => [v.surumNo, v.toplam, v.fiyatlar.map((f) => f.satirId)]), [[1, '500.00', ilk], [2, '860.00', ikinci]]);
    const form = (no: number) => o().vt.tx((db) => sorgular.teklifFormuToplamlari(db, t.id, no, '20'));
    assert.deepEqual([(await form(1))?.kdv_haric, (await form(2))?.kdv_haric], ['500.00', '860.00']);
    const k = await komut(t, 'kabul', { surumNo: 1 });
    assert.deepEqual(k.satirlar.map((s) => [s.id, s.miktar]), [[ilk[0], '40.000'], [ilk[1], '5.000']]);
    // Kabul varken fiyat sürümü kabul edilen kümeye verilir; kabul geri alınınca geçerli küme son sürümünkidir, en yeni küme değil.
    const s3 = await komut(k, 'surum-ver', { fiyatlar: ilk.map((satirId) => ({ satirId, birimFiyat: '9' })), kdvOrani: '20' });
    assert.deepEqual([s3.surumler[2]?.toplam, s3.surumler[2]?.fiyatlar.map((f) => f.satirId)], ['405.00', ilk]);
    const g = await komut(s3, 'kabul-geri-al', { not: 'Deneme' });
    assert.deepEqual(g.satirlar.map((s) => s.id), ilk);
  });

  test('T5, T6: Logo teklif belgesi sürümün kendi kalemleriyle gider; sipariş satırı iki kümede aynı sıra ve kart varken iki kez gitmez, kabul edilen sürümün satırına bağlanır', async () => {
    // İki kümede birinci sıradaki kart aynıdır: küme süzülmezse sipariş satırı iki teklif satırıyla eşleşirdi.
    for (const kabul of [1, 2]) {
      const { t, ilk, ikinci } = await ikiKumeli();
      const beklenen = kabul === 1 ? ilk : ikinci;
      const teklifler = (await o().vt.tx((db) => logoyaGidecekSatisTeklifleri(db, 500))).filter((x) => x.no === t.no || x.no.startsWith(`${t.no}-R`));
      assert.deepEqual(teklifler.map((x) => [x.no, x.satirlar.map((s) => [s.satirId, s.miktar, s.birimFiyat])]), [
        [t.no, [[ilk[0], '40.000', '10.0000'], [ilk[1], '5.000', '20.0000']]],
        [`${t.no}-R2`, [[ikinci[0], '60.000', '11.0000'], [ikinci[1], '2.000', '100.0000']]],
      ]);
      const baglama = await o().vt.tx((db) => sorgular.logoBaglamaSirasi(db, 'teklif', t.id));
      assert.deepEqual([baglama?.surum_no, baglama?.kdv_haric], [2, '860.00']);

      const k = await komut(t, 'kabul', { surumNo: kabul });
      const d = await komut<SiparisDonusumCevabi>(k, 'siparise-donustur', donusum);
      const s = await oku<SiparisAyrintisi>(`/siparisler/${d.siparisId}`);
      assert.deepEqual(s.satirlar.map((r) => [r.malzemeNo, r.miktar, r.birimFiyat]),
        kabul === 1 ? [[a, '40.000', '10.0000'], [eski, '5.000', '20.0000']] : [[a, '60.000', '11.0000'], [yeni, '2.000', '100.0000']]);
      const satirlar = await o().vt.tx((db) => sorgular.logoSiparisSatirlari(db, d.siparisId, t.id, kabul));
      assert.deepEqual(satirlar.map((r) => [r.satir_id, r.teklif_satir_id]), s.satirlar.map((r, i) => [r.id, beklenen[i]]));

      // Gönderim kendi sürümünü sıradan okur: sipariş satırları kabul edilen sürümün Logo satırlarına bağlanır.
      for (const x of teklifler) {
        await o().vt.tx((db) => satisTeklifiLogoSonucu(db, x.id, { kayitNo: `ORN-${x.id}`, satirlar: x.satirlar.map((r) => ({ satirId: r.satirId, logoSatirRef: `ORN-${r.satirId}` })) }));
      }
      const onay = await gonder(`/siparisler/${d.siparisId}/onayla`, { surum: s.surum });
      assert.equal(onay.statusCode, 200, onay.body);
      const giden = (await o().vt.tx((db) => logoyaGidecekSatisSiparisleri(db, 500))).filter((x) => x.siparisId === d.siparisId);
      assert.deepEqual(giden.map((x) => x.satirlar.map((r) => [r.satirId, r.teklifSatirRef])), [s.satirlar.map((r, i) => [r.id, `ORN-${beklenen[i]}`])]);
    }
  });

  test('T6b: son sürümü ikinci kümede olan teklifte fiyat sürümü ikinci kümenin kalemlerine verilir', async () => {
    const { t, ikinci } = await ikiKumeli();
    const s3 = await komut(t, 'surum-ver', { fiyatlar: ikinci.map((satirId, i) => ({ satirId, birimFiyat: ['12', '90'][i] })), kdvOrani: '20' });
    assert.deepEqual([s3.surumler[2]?.toplam, s3.surumler[2]?.fiyatlar.map((f) => f.satirId)], ['900.00', ikinci]);
    assert.deepEqual(s3.satirlar.map((s) => [s.id, s.miktar]), [[ikinci[0], '60.000'], [ikinci[1], '2.000']]);
  });

  test('T7: atölyedeki plan taslağının tutarı kendi sürümünün kalemlerinden hesaplanır', async () => {
    const { t } = await ikiKumeli();
    const taslak = (surumNo: number) => o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, plan_surumu, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id, yerlesim)
       SELECT $1, v.id, 'satis', 'aktif', 'deneme', current_date + 30, 10, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2, 'arkaya'
         FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1 AND v.surum_no = $3`, [t.id, kisiId, surumNo]);
    const tutar = async () => (await o().vt.tx((db) => sorgular.atolyeTaslaklari(db))).filter((x) => x.teklif_id === t.id).map((x) => x.tutar);
    await taslak(1);
    assert.deepEqual(await tutar(), ['500.00']);
    await o().sahip.sorgu("UPDATE siparisler_teklif_plan_taslagi SET durum = 'kalkti' WHERE teklif_id = $1", [t.id]);
    await taslak(2);
    assert.deepEqual(await tutar(), ['860.00']);
  });

  // 5254: Logo'ya bağlama penceresi ile atölye taslağı belgenin kendi tutarını verir; satırlar yuvarlanmadan toplansa 9.29 ve 9.99 çıkardı.
  test('5254: kesirli miktarda bağlama ve taslak tutarı teklifin ve siparişin tutarıyla aynıdır', async () => {
    const c = await gonder('/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme kesirli', istenenTarih: kaydir('2026-11-30'), aciklama: null,
      satirlar: [{ malzemeNo: a, tanim: 'Deneme parça A', miktar: '1.5' }, { malzemeNo: eski, tanim: 'Deneme parça B', miktar: '1.5' }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const acilan = c.json<TeklifAyrintisi>();
    const ver = (t: TeklifAyrintisi, iskontoOrani: string) =>
      komut(t, 'surum-ver', { fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '3.33' })), iskontoOrani, kdvOrani: '20' });
    const baglama = async (tur: 'teklif' | 'siparis', id: number) => {
      const b = await o().vt.tx((db) => sorgular.logoBaglamaSirasi(db, tur, id));
      return [b?.kdv_haric, b?.kdv_dahil];
    };
    const iskontolu = await ver(acilan, '7');
    assert.equal(iskontolu.surumler.at(-1)?.toplam, '9.30');
    assert.deepEqual(await baglama('teklif', acilan.id), ['9.30', '11.16']);
    await o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, plan_surumu, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id, yerlesim)
       SELECT $1, v.id, 'satis', 'aktif', 'deneme', current_date + 30, 10, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2, 'arkaya'
         FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1 AND v.surum_no = 1`, [acilan.id, kisiId]);
    assert.deepEqual((await o().vt.tx((db) => sorgular.atolyeTaslaklari(db))).filter((x) => x.teklif_id === acilan.id).map((x) => x.tutar), ['9.30']);

    const son = await ver(iskontolu, '0');
    const d = await komut<SiparisDonusumCevabi>(await komut(son, 'kabul', { surumNo: 2 }), 'siparise-donustur', donusum);
    const s = await oku<SiparisAyrintisi>(`/siparisler/${d.siparisId}`);
    assert.deepEqual([s.araToplam, s.genelToplam], ['10.00', '12.00']);
    assert.deepEqual(await baglama('siparis', d.siparisId), ['10.00', '12.00']);
  });

  test('T8: malzeme süzgeci, açık teklif eşleşmesi ve projenin teklif sonucu yalnız geçerli kümeye bakar; eski sürüm kabul edilince onunkine', async () => {
    const [k1, k2, k3] = [await kartAc(), await kartAc(), await kartAc()];
    const { t, ilk } = await ikiKumeli([k1, k2, k3]);
    const proje = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id, kategori, firma_id) VALUES ('ORN-TKK', 'Deneme', $1, 'PRJ', $2) RETURNING id", [kisiId, musteriId]))!.id;
    await o().sahip.sorgu('UPDATE siparisler_teklif_satiri SET proje_id = $2 WHERE id = $1', [ilk[1], proje]);
    const durum = async () => {
      const liste = await oku<{ satirlar: Teklif[] }>(`/siparisler/teklifler?malzemeNo=${k2}`);
      return o().vt.tx(async (db) => [
        liste.satirlar.map((x) => x.id), await acikTeklifEslesmesi(db, musteriId, [{ malzemeNo: k2, miktar: '5' }]),
        await acikTeklifEslesmesi(db, musteriId, [{ malzemeNo: k3, miktar: '2' }]), (await projeTeklifSonuclari(db, [proje])).get(proje)?.teklifNo ?? null,
      ]);
    };
    assert.deepEqual(await durum(), [[], null, t.no, null]);
    await komut(t, 'kabul', { surumNo: 1 });
    assert.deepEqual(await durum(), [[t.id], t.no, null, t.no]);
    // Proje arşive alınırken eski sürümün kalemi de bağ sayılır: verilmiş belgenin projesi boşa düşmez.
    assert.equal(await o().vt.tx((db) => sorgular.projeyeBagliTeklifVarMi(db, proje)), true);
  });

  test('T9: kart ve satış birimi yalnız eski kümede de olsa kullanımda sayılır; teklif bir kez sayılır', async () => {
    const [k1, k2, k3] = [await kartAc(), await kartAc(), await kartAc()];
    const { t, ilk, ikinci } = await ikiKumeli([k1, k2, k3]);
    for (const no of [k1, k2]) {
      const k = await o().vt.tx((db) => sorgular.kartSiparisKullanimi(db, no));
      assert.deepEqual([k.teklifAdet, k.teklifler.map((x) => x.no)], [1, [t.no]], String(no));
      assert.ok(await o().vt.tx((db) => malzemeKartiKullanimi(db, no)));
    }
    const birim = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO siparisler_siparis_birimi (ad, katsayi, temel_birim, olusturan_id) VALUES ('ORN koli', 5, 'adet', $1) RETURNING id", [kisiId]))!.id;
    const bagla = (satirId: number | undefined) => o().sahip.sorgu(
      'UPDATE siparisler_teklif_satiri SET siparis_birimi_id = $2, birim_miktari = 1, birim_katsayisi = 5 WHERE id = $1', [satirId, birim]);
    const sayi = async () => (await o().vt.tx((db) => sorgular.siparisBirimleri(db))).find((b) => b.id === birim)?.kalem_sayisi;
    await bagla(ilk[1]);
    assert.equal(await sayi(), 1);
    await bagla(ikinci[1]);
    assert.equal(await sayi(), 2);
  });

  test('T10: kart yalnız geçerli kümenin kalemine bağlanır; eski sürümün kalemi 404 ve değişmeden kalır', async () => {
    const { t, ilk, ikinci } = await ikiKumeli();
    const kart = await kartAc();
    const satirMalzemesi = async (id: number | undefined) => (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM siparisler_teklif_satiri WHERE id = $1', [id]))?.m;
    const red = await gonder(`/siparisler/teklifler/${t.id}/satirlar/${ilk[1]}/kart-bagla`, { surum: t.surum, malzemeNo: kart });
    assert.equal(red.statusCode, 404, red.body);
    assert.equal(await satirMalzemesi(ilk[1]), eski);
    const y = await komut(t, `satirlar/${ikinci[1]}/kart-bagla`, { malzemeNo: kart });
    assert.deepEqual(y.satirlar.map((s) => [s.id, s.malzemeNo]), [[ikinci[0], a], [ikinci[1], kart]]);
    assert.deepEqual([await satirMalzemesi(ilk[1]), await satirMalzemesi(ikinci[1])], [eski, kart]);
  });
});
