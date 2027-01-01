import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { KmGirisKayitlariCevabi, KmKararOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { sevkIzleri } from '../sevkiyat/disari.ts';
import { malKabulAlaniCiz, onayKarari } from '../../test-ortak.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { EmirCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { iadelerinAsilLotlari } from './disari.ts';
import { ecoYaz } from './degisiklik-karari-ortak.test.ts';

// 4892 (kullanıcı 23.12 a): müşteriden dönen parça kartın ayarına bakmadan karantinaya karar bekliyor girer; kalite kararı olmadan sevke ve
// siparişe çıkmaz. Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }

describe('stok: müşteri iadesi giriş kontrolünden geçer (4892, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yoneticiId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kim = 'yonetici'): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const malzeme = async (tur = 'mamul', gkk: boolean | null = false, birim = 'adet'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5, $6) RETURNING no`,
      [`ornmi-${sayac}`, tur, sayac, JSON.stringify({ id: `ornmi-${sayac}`, com: { ad: `ORN ${tur}`, birim } }), yoneticiId, gkk]))!.no;
  };
  interface Kabul extends Hata { belge: { id: number; no: string } }
  // Varsayılan iade: sevki bulunamayan, uygunsuzluk açtırmayan neden (yanlış ya da fazla gönderim).
  const SEVKSIZ = { neden: 'yanlis_fazla', sevkHareketId: null, aciklama: 'ORN etiketsiz geldi' };
  const kabul = (tur: 'iade' | 'diger', m: number, miktar: string, ek: Record<string, unknown> = {}, kim = 'yonetici') =>
    istek<Kabul>('POST', '/stok/mal-kabul', {
      tur, irsaliyeNo: 'ORN-IRS-1', ...(tur === 'iade' ? { musteriFirmaId: firmaId } : {}), satirlar: [{ malzemeId: m, miktar, ...(tur === 'iade' ? { iade: SEVKSIZ } : {}), ...ek }],
    }, kim);
  const satirlari = (belgeId: number) => o().sahip.sorgu<{ id: number; parti: number }>(
    'SELECT id, parti_id AS parti FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [belgeId]);
  const iadeEt = async (m: number, miktar: string, kim = 'yonetici', iade: Record<string, unknown> = SEVKSIZ): Promise<{ belge: number; satir: number; parti: number }> => {
    const r = await kabul('iade', m, miktar, { iade }, kim);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const [s] = await satirlari(r.govde.belge.id);
    return { belge: r.govde.belge.id, satir: s!.id, parti: s!.parti };
  };
  // Bakiye konum türü ve kaliteye göre: 'karantina:karar_bekliyor' -> 3.
  const bakiye = async (m: number, parti?: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ a: string; m: string }>(
    `SELECT k.tur || ':' || b.kalite_durumu AS a, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND ($2::int IS NULL OR b.parti_id = $2) AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [m, parti ?? null])).map((r) => [r.a, Number(r.m)]));
  interface Giris { malKabulSatirId: number; miktar: string; durum: string; iade?: boolean; tedarikciAdi: string | null; siparisNo: string | null }
  const bekleyen = async (satir: number): Promise<Giris | undefined> =>
    (await istek<{ kayitlar: Giris[] }>('GET', '/kalite-merkezi/giris/bekleyenler')).govde.kayitlar.find((x) => x.malKabulSatirId === satir);
  const gkk = (satir: number, saglam: string, hatali: string, kim = 'yonetici') =>
    istek<Hata>('POST', `/kalite-merkezi/giris/${satir}/gkk`, { kabul: saglam, hatali }, kim);
  const kararVer = (satir: number, satirlar: readonly (readonly [karar: string, miktar: string])[], kim = 'yonetici', ciddiyet = 'Majör') => istek<Hata>('POST', `/kalite-merkezi/giris/${satir}/iade-karari`,
    { satirlar: satirlar.map(([k, miktar]) => ({ karar: k, miktar, not: `ORN gerekçe ${k}`, ...(k === 'geri_gonder' ? { irsaliyeNo: 'ORN-IRS-GERI' } : {}) })), ciddiyet }, kim);
  const yenidenKontrol = (satir: number, saglam: string, hatali: string, kim = 'yonetici') =>
    istek<Hata>('POST', `/kalite-merkezi/giris/${satir}/yeniden-kontrol`, { saglam, hatali, not: null }, kim);
  const cikislar = (parti: number) => o().sahip.sorgu<{ neden: string; m: string; emir: number | null }>(
    "SELECT cikis_nedeni AS neden, abs(miktar)::float8::text AS m, uretim_emri_id AS emir FROM stok_hareketi WHERE parti_id = $1 AND tur = 'cikis' ORDER BY id", [parti]);
  const ncr = async (satir: number, ek = ''): Promise<Record<string, unknown> | undefined> =>
    (await o().sahip.tek<{ g: Record<string, unknown> }>("SELECT govde AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [`ncr-iade-${satir}${ek}`]))?.g;
  const ayrilan = async (m: number): Promise<number> =>
    Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1', [m]))!.m);
  const siparis = async (malzemeNo: number, miktar: number): Promise<{ id: number; satir: number }> => {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [`ORN-SS-${String(sayac).padStart(4, '0')}`, firmaId, yoneticiId]);
    const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, 'stok') RETURNING id",
      [id, malzemeNo, miktar]);
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
    const r = await istek<Hata>('POST', `/siparisler/${id}/onayla`, { surum });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return { id, satir };
  };
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: sevk işi bugünün işidir, sunucu da bugünü gerçek saatten okur
  // Aday bırakılır, işe çevrilir, tetiklenir: kalem depoda son çıkışı bekler.
  const depoya = async (satirId: number): Promise<number> => {
    const b = await istek<Hata & { kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${satirId}`], tasima: 'biz' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalemId = b.govde.kalemIdleri[0]!;
    const c = await istek<Hata & { is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, {
      tarih: gun(0), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const t = await istek<Hata>('POST', `/sevkiyat/isler/${c.govde.is.id}/tetikle`);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const liste = await istek<{ satirlar: { kalemId: number; kaynak: string; adet: string | null }[] }>('GET', '/stok/depo-sevk');
    const s = liste.govde.satirlar.find((x) => x.kalemId === kalemId);
    assert.equal(s?.kaynak, 'siparis', 'tetiklenen sipariş kalemi depoya düşer');
    return kalemId;
  };
  const cikis = (kalemId: number, adet?: number) => istek<Hata & { hareketIdler: number[]; uyarilar?: string[] }>('POST', `/stok/depo-sevk/${kalemId}/cikis`, adet === undefined ? undefined : { adet });

  before(async () => {
    ortam = await testVeritabaniKur('stok_musteri_iadesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const giris = async (kullaniciAdi: string): Promise<void> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    };
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    for (const rol of ['depo', 'kalite']) {
      const rolId = async (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
      const [verilen, yonetici] = [await rolId(rol), await rolId('yonetici')];
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yoneticiId, k, verilen);
        await rolAl(db, yoneticiId, k, yonetici);
      });
      await giris(rol);
    }
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('karantina konumu yoksa iade alınmaz; hiçbir şey yazılmaz', async () => {
    const m = await malzeme();
    const r = await kabul('iade', m, '3');
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /[Kk]arantina/);
    assert.deepEqual(await bakiye(m), {});
    await tek("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
  });

  test('her tür kartta, giriş kontrolü ayarı açık ya da kapalı: iade karantinaya karar bekliyor girer ve Kalite Merkezi\'ne düşer', async () => {
    for (const tur of ['mamul', 'yarimamul', 'ticari_mal', 'hammadde', 'sarf']) {
      for (const ayar of tur === 'sarf' ? [null] : [true, false]) {
        const m = await malzeme(tur, ayar);
        const i = await iadeEt(m, '3');
        assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 3 }, `${tur}, ayar ${String(ayar)}`);
        const b = await bekleyen(i.satir);
        assert.deepEqual([b?.durum, b?.miktar, b?.iade, b?.tedarikciAdi, b?.siparisNo], ['gkk_bekliyor', '3', true, null, null], `${tur}, ayar ${String(ayar)}`);
      }
    }
    const kabulKonumu = await tek("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1");
    const m = await malzeme();
    assert.equal((await kabul('iade', m, '1', { konumId: kabulKonumu })).durum, 400, 'elle Kabul konumu seçilerek serbest girmez');
    assert.deepEqual(await bakiye(m), {});
  });

  test('karar bekleyen iade müşteriye çıkmaz ve bekleyen siparişe ayrılmaz; sağlam çıkınca ayrılır ve sevk edilir', async () => {
    const m = await malzeme();
    const s = await siparis(m, 3);
    const i = await iadeEt(m, '3');
    assert.equal(await ayrilan(m), 0, 'karar bekleyen iade siparişe ayrılmaz');
    const kalemId = await depoya(s.satir);
    const r = await cikis(kalemId, 3);
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 3 }, 'reddedilen çıkış stoğa dokunmaz');
    const g = await gkk(i.satir, '3', '0');
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 3 });
    assert.equal(await ncr(i.satir), undefined, 'sağlam iadede uygunsuzluk açılmaz');
    const c = await cikis(kalemId, 3);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await bakiye(m), {});
  });

  test('3 parçanın 1\'i hatalı: 2 sağlam hemen sevk edilir, hatalı karantinada kalır ve uyarıyla da çıkmaz', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '3');
    assert.equal((await gkk(i.satir, '2', '1')).durum, 200);
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 2, 'karantina:red': 1 });
    const ikiKalem = await depoya((await siparis(m, 2)).satir);
    const tekKalem = await depoya((await siparis(m, 1)).satir);
    assert.equal((await cikis(ikiKalem, 2)).durum, 200);
    assert.equal((await cikis(tekKalem, 1)).durum, 409, 'karantinadaki red parça sevk edilmez');
    assert.deepEqual(await bakiye(m), { 'karantina:red': 1 });
  });

  test('hatalının reddi müşteriye geri gönderir: uygunsuzluğun kaynağı müşteri şikâyeti, tedarikçi yazılmaz; şartlı kabul şartlı girer', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '2');
    assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
    const r = await kararVer(i.satir, [['geri_gonder', '2']]);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await bakiye(m), await cikislar(i.parti)], [{}, [{ neden: 'musteriye_iade', m: '2', emir: null }]]);
    const n = await ncr(i.satir, '-karar');
    assert.deepEqual([n?.kaynak, n?.mrb, n?.durum], ['Müşteri şikâyeti', 'Müşteriye geri gönder', 'Kapalı']);
    assert.match(String(n?.mrbGerekce), /irsaliye ORN-IRS-GERI/);
    assert.match(String(n?.tanim), /^Müşteri iadesi: /);
    assert.doesNotMatch(String(n?.tanim), /tedarikçi/);
    const olay = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM musteri_tedarikci_karne_olayi WHERE kaynak = 'kalite-merkezi'");
    assert.equal(olay?.n, 0, 'iade tedarikçi karnesine yazılmaz');

    const m2 = await malzeme();
    const i2 = await iadeEt(m2, '2');
    assert.equal((await gkk(i2.satir, '0', '2')).durum, 200);
    assert.equal((await kararVer(i2.satir, [['sartli_kabul', '2']])).durum, 200);
    assert.deepEqual(await bakiye(m2), { 'kabul:sartli': 2 });
  });

  test('iki iade iki ayrı lottur; birinin kararı ötekine ve depodaki lota dokunmaz; var olan lot seçilemez, demirbaş alınmaz', async () => {
    const m = await malzeme('hammadde');
    const depodaki = await kabul('diger', m, '5');
    assert.equal(depodaki.durum, 200, JSON.stringify(depodaki.govde));
    const asil = (await satirlari(depodaki.govde.belge.id))[0]!.parti;
    const secili = await kabul('iade', m, '1', { partiId: asil });
    assert.equal(secili.durum, 400, JSON.stringify(secili.govde));
    assert.match(secili.govde.mesaj, /kendi lotuyla/);
    const [a, b] = [await iadeEt(m, '2'), await iadeEt(m, '1')];
    assert.equal(new Set([asil, a.parti, b.parti]).size, 3);
    assert.equal((await gkk(a.satir, '0', '2')).durum, 200);
    assert.deepEqual([await bakiye(m, asil), await bakiye(m, a.parti), await bakiye(m, b.parti)],
      [{ 'kabul:serbest': 5 }, { 'karantina:red': 2 }, { 'karantina:karar_bekliyor': 1 }]);
    assert.equal((await bekleyen(b.satir))?.miktar, '1');
    const demirbas = await kabul('iade', await malzeme('demirbas', null), '1');
    assert.equal(demirbas.durum, 400, JSON.stringify(demirbas.govde));
    assert.match(demirbas.govde.mesaj, /Demirbaş/);
  });

  test('düzeltme: karardan önce yanlış iade geri alınır ve doğru adet yine karantinaya girer; karardan sonra 409', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '3');
    const d = await istek<Kabul>('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '2', iade: SEVKSIZ }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 2 });
    assert.equal(await bekleyen(i.satir), undefined, 'düzeltilen satır listeden çıkar');
    const yeni = (await satirlari(d.govde.belge.id))[0]!;
    assert.equal((await bekleyen(yeni.id))?.miktar, '2');
    assert.equal((await gkk(yeni.id, '2', '0')).durum, 200);
    assert.equal((await istek('POST', `/stok/mal-kabuller/${d.govde.belge.id}/duzelt`, { satirlar: [] })).durum, 409);
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 2 });
  });

  test('serbest girmiş eski iade değişmeden kalır; düzeltilirse yeni satırı karantinaya girer', async () => {
    const m = await malzeme('hammadde');
    const eski = await kabul('diger', m, '4');
    assert.equal(eski.durum, 200, JSON.stringify(eski.govde));
    // Kuraldan önce alınmış iade: belge değişmez olduğundan tür yalnız tetikleyici kapalıyken yazılabilir.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER USER');
      await db.sorgu("UPDATE stok_mal_kabul SET tur = 'iade' WHERE id = $1", [eski.govde.belge.id]);
      await db.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER USER');
    });
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 4 });
    assert.equal(await bekleyen((await satirlari(eski.govde.belge.id))[0]!.id), undefined);
    const musterisiz = await istek<Kabul>('POST', `/stok/mal-kabuller/${eski.govde.belge.id}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '3', iade: SEVKSIZ }] });
    assert.equal(musterisiz.durum, 400, 'müşterisi yazılmamış eski iade düzeltilirken müşteri istenir');
    const d = await istek<Kabul>('POST', `/stok/mal-kabuller/${eski.govde.belge.id}/duzelt`, { musteriFirmaId: firmaId, satirlar: [{ malzemeId: m, miktar: '3', iade: SEVKSIZ }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 3 });
  });

  test('yetki: depocu iade alır ama kontrol ve karar veremez; kaliteci verir', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '2.5', 'depo');
    assert.equal((await gkk(i.satir, '2.5', '0', 'depo')).durum, 403);
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 2.5 });
    assert.equal((await gkk(i.satir, '1.5', '1', 'kalite')).durum, 200);
    assert.equal((await kararVer(i.satir, [['kabul', '1']], 'depo')).durum, 403);
    assert.equal((await yenidenKontrol(i.satir, '1', '0', 'depo')).durum, 403);
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 1.5, 'karantina:red': 1 });
  });

  interface Sevk { hareketId: number; miktar: string; iadeEdilen: string; kalan: string; partiId: number | null; partiEtiketi: string | null; siparisNo: string | null; irsaliyeNo: string | null; musteriBelli: boolean }
  const sevkler = async (m: number, firma = firmaId, ek = ''): Promise<Sevk[]> => {
    const r = await istek<{ satirlar: Sevk[] }>('GET', `/stok/iade-sevkleri?malzemeId=${m}&firmaId=${firma}${ek}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.satirlar;
  };
  // Depoda 5, müşteriye 3 çıkmış kart: asıl lot, sevk hareketi ve sevk kalemi.
  const sevkli = async (tur = 'hammadde', birim = 'adet'): Promise<{ m: number; asil: number; kalemId: number; sevk: number; siparisNo: string }> => {
    const m = await malzeme(tur, false, birim);
    const k = await kabul('diger', m, '5');
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const s = await siparis(m, 3);
    const kalemId = await depoya(s.satir);
    const c = await cikis(kalemId, 3);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const l = await sevkler(m);
    assert.equal(l.length, 1);
    return { m, asil: (await satirlari(k.govde.belge.id))[0]!.parti, kalemId, sevk: l[0]!.hareketId, siparisNo: (await o().sahip.tek<{ no: string }>('SELECT no FROM siparisler_siparis WHERE id = $1', [s.id]))!.no };
  };
  const firmaAc = (ad: string, tur: string) => tek('INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, yoneticiId]);
  const ncrSayisi = async (): Promise<number> => (await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND govde IS NOT NULL"))!.n;
  const ncrYaz = async (kimlik: string, degisen: Record<string, unknown>, kim = 'yonetici') => {
    const k = (await o().sahip.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
    return istek<Hata & { bilgi?: string }>('POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, { govde: { ...k.govde, ...degisen }, surum: k.surum }, kim);
  };

  test('hatalı iade sevkine bağlanır: uygunsuzluk kabulle açılır, asıl lot ve sipariş yazılır, depodaki asıl lota dokunulmaz', async () => {
    const { m, asil, sevk, siparisNo } = await sevkli();
    const [l] = await sevkler(m);
    assert.deepEqual([l?.miktar, l?.iadeEdilen, l?.kalan, l?.partiId, l?.siparisNo, l?.musteriBelli], ['3', '0', '3', asil, siparisNo, true]);
    const once = await ncrSayisi();
    const i = await iadeEt(m, '2', 'depo', { neden: 'hatali', sevkHareketId: sevk, aciklama: 'ORN çapak' });
    assert.equal(await ncrSayisi(), once + 1);
    const n = await ncr(i.satir);
    assert.deepEqual([n?.kaynak, n?.durum, n?.mrb, n?.lot, n?.emir, n?.miktar, n?.sorumlu], ['Müşteri şikâyeti', 'Açık', 'Karar bekliyor', '', '', 2, 'Deneme depo']);
    for (const parca of ['mal kabulde sistem açtı', 'Deneme Müşteri', 'neden Hatalı', siparisNo, l!.partiEtiketi!, 'ORN çapak']) assert.ok(String(n?.tanim).includes(parca), `${parca}: ${String(n?.tanim)}`);
    assert.deepEqual([await bakiye(m, asil), await bakiye(m, i.parti)], [{ 'kabul:serbest': 2 }, { 'karantina:karar_bekliyor': 2 }]);
    // 5702: iadenin etiketi sevkte çıkan asıl lotu yazar; iade olmayan lotta boştur.
    const lotNo = (await o().vt.tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [asil]))!.l;
    assert.deepEqual([...await o().vt.tx((db) => iadelerinAsilLotlari(db, [i.parti, asil]))], [[i.parti, lotNo]]);
    assert.equal((await ncrYaz(`ncr-iade-${i.satir}`, { ciddiyet: 'Kritik' }, 'depo')).durum, 403, 'depocu uygunsuzluğu kalite ucundan değiştiremez');

    interface Bilgi { musteriAdi: string; neden: string; siparisNo: string; asilLot: string; asilLotEldeki: string; ncrNo: string }
    const b = (await bekleyen(i.satir)) as unknown as { iadeBilgisi: Bilgi };
    assert.deepEqual([b.iadeBilgisi.musteriAdi, b.iadeBilgisi.neden, b.iadeBilgisi.siparisNo, b.iadeBilgisi.asilLot, b.iadeBilgisi.asilLotEldeki, b.iadeBilgisi.ncrNo],
      ['Deneme Müşteri', 'hatali', siparisNo, l!.partiEtiketi, '2', n?.no]);
    const a = (await istek<{ belge: { musteri: { id: number } | null }; satirlar: { iade: { neden: string; sevk: Sevk } }[] }>('GET', `/stok/mal-kabuller/${i.belge}`)).govde;
    assert.deepEqual([a.belge.musteri?.id, a.satirlar[0]?.iade.neden, a.satirlar[0]?.iade.sevk.hareketId], [firmaId, 'hatali', sevk]);
    interface Iz { iadeninLotu: { partiId: number } | null; iadeler: { partiId: number; miktar: string }[] }
    const [asilIz, iadeIz] = [(await istek<Iz>('GET', `/stok/partiler/${asil}/iz`)).govde, (await istek<Iz>('GET', `/stok/partiler/${i.parti}/iz`)).govde];
    assert.deepEqual([asilIz.iadeninLotu, asilIz.iadeler.map((x) => x.partiId), iadeIz.iadeninLotu?.partiId, iadeIz.iadeler], [null, [i.parti], asil, []]);
  });

  test('kalite kararı ikinci uygunsuzluk açmaz, kabulde açılanı sürdürür; karar bitmeden kayıt kapatılamaz ve silinemez', async () => {
    const { m, asil, sevk } = await sevkli();
    const i = await iadeEt(m, '3', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    const kimlik = `ncr-iade-${i.satir}`;
    const no = (await ncr(i.satir))?.no;
    const kapat = () => ncrYaz(kimlik, { durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN gerekçe' });
    const erken = await kapat();
    assert.equal(erken.durum, 409, JSON.stringify(erken.govde));
    assert.match(erken.govde.mesaj, /giriş kontrolü ve kararı bitmedi/);
    const surum = (await o().sahip.tek<{ surum: number }>("SELECT surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!.surum;
    assert.equal((await istek('POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/sil`, { surum: surum })).durum, 409);
    assert.equal((await ncrYaz(kimlik, { sorumlu: 'Deneme Sorumlu' })).durum, 200, 'karar beklerken öteki alanlar yazılır');
    assert.equal((await gkk(i.satir, '1', '2')).durum, 200);
    assert.equal((await kapat()).durum, 409, 'hatalının kararı da beklenir');
    assert.deepEqual(await bakiye(m, i.parti), { 'kabul:serbest': 1, 'karantina:red': 2 });
    const once = await ncrSayisi();
    const eskiUc = await istek<Hata>('POST', `/kalite-merkezi/giris/${i.satir}/karar`, { karar: 'kabul', ncrKimlik: `ncr-baska-${i.satir}`, ncrNo: 'ORN-NCR-BASKA', ciddiyet: 'Minör', not: 'ORN karar gerekçesi' });
    assert.equal(eskiUc.durum, 409, 'iadenin hatalısına tek karar ucundan karar verilmez');
    const r = await kararVer(i.satir, [['kabul', '2']], 'yonetici', 'Minör');
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(await ncrSayisi(), once);
    const n = await ncr(i.satir);
    assert.deepEqual([n?.no, n?.durum, n?.mrb, n?.ciddiyet, n?.miktar, n?.sorumlu], [no, 'Kapalı', 'Olduğu gibi kabul', 'Minör', 2, 'Deneme Sorumlu']);
    assert.match(String(n?.mrbGerekce), /2 adet hatalı[^]*2 adet olduğu gibi kabul: ORN gerekçe kabul/);
    assert.deepEqual([await bakiye(m, i.parti), await bakiye(m, asil)], [{ 'kabul:serbest': 3 }, { 'kabul:serbest': 2 }]);
  });

  test('hepsi sağlam çıkan hatalı iadede uygunsuzluk açık kalır, kaliteci kapatır; kapanış stoğu değiştirmez', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '2', 'yonetici', { neden: 'nakliye_hasari', sevkHareketId: null, aciklama: 'ORN kutu ezik' });
    assert.equal((await gkk(i.satir, '2', '0')).durum, 200);
    assert.equal((await ncr(i.satir))?.durum, 'Açık');
    const r = await ncrYaz(`ncr-iade-${i.satir}`, { durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN gerekçe' });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 2 });
  });

  test('5414: iadenin uygunsuzluğu "Yeniden işle" ile kapatılırken adet sorulmaz; yeniden işlenenin kararı iadededir', async () => {
    const m = await malzeme(), i = await iadeEt(m, '3', 'yonetici', { neden: 'nakliye_hasari', sevkHareketId: null, aciklama: 'ORN kutu ezik' });
    assert.equal((await gkk(i.satir, '1', '2')).durum, 200);
    assert.equal((await kararVer(i.satir, [['yeniden_isle', '2']])).durum, 200);
    const once = await bakiye(m), lot = (await o().sahip.tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [i.parti]))!.l;
    const kapat = () => ncrYaz(`ncr-iade-${i.satir}`, { lot, parcaNo: '', durum: 'Kapalı', mrb: 'Yeniden işle', mrbGerekce: 'ORN gerekçe' });
    const erken = await kapat();
    assert.match(erken.govde.mesaj, /giriş kontrolü ve kararı bitmedi/);
    assert.deepEqual(await bakiye(m), once);
    assert.equal((await yenidenKontrol(i.satir, '2', '0')).durum, 200);
    const n = await ncr(i.satir);
    assert.deepEqual([await bakiye(m), n?.durum, n?.mrb], [{ 'kabul:serbest': 3 }, 'Kapalı', 'Yeniden işle'], 'sağlam çıkınca kaydı sistem kapatır');
  });

  test('bir sevkten gidenden çok iade alınmaz; başka malzemenin, başka müşterinin sevki ve sevk olmayan hareket seçilemez', async () => {
    const { m, sevk } = await sevkli();
    const iade = { neden: 'yanlis_fazla', sevkHareketId: sevk };
    const i = await iadeEt(m, '2', 'yonetici', iade);
    const cok = await kabul('iade', m, '2', { iade });
    assert.equal(cok.durum, 409, JSON.stringify(cok.govde));
    assert.match(cok.govde.mesaj, /en çok 1 iade/);
    assert.deepEqual((await sevkler(m)).map((x) => [x.iadeEdilen, x.kalan]), [['2', '1']]);
    assert.deepEqual((await sevkler(m, firmaId, `&duzeltilenId=${i.belge}`)).map((x) => x.kalan), ['3'], 'düzeltilen belgenin kendi miktarı düşülmez');
    const ikisi = await Promise.all([kabul('iade', m, '1', { iade }), kabul('iade', m, '1', { iade })]);
    assert.deepEqual(ikisi.map((x) => x.durum).sort((a, b) => a - b), [200, 409], 'aynı andaki iki iade sınırı birlikte aşamaz');
    assert.deepEqual(await sevkler(m), [], 'tamamı dönen sevk listede yoktur');
    const ayni = await sevkli();
    const ikiSatir = (a: string, b: string) => istek<Kabul>('POST', '/stok/mal-kabul', {
      tur: 'iade', irsaliyeNo: 'ORN-IRS-2', musteriFirmaId: firmaId, satirlar: [a, b].map((miktar) => ({ malzemeId: ayni.m, miktar, iade: { neden: 'yanlis_fazla', sevkHareketId: ayni.sevk } })),
    });
    assert.equal((await ikiSatir('2', '2')).durum, 409, 'aynı belgenin iki satırı sınırı birlikte aşamaz');
    assert.equal((await ikiSatir('2', '1')).durum, 200);

    const digeri = await sevkli();
    const baskaFirma = await firmaAc('Deneme Başka Müşteri', 'musteri');
    assert.deepEqual(await sevkler(digeri.m, baskaFirma), []);
    const baskaIade = { neden: 'yanlis_fazla', sevkHareketId: digeri.sevk };
    const musteri = await kabul('iade', digeri.m, '1', { iade: baskaIade });
    assert.equal(musteri.durum, 200, JSON.stringify(musteri.govde));
    const r = await istek<Hata>('POST', '/stok/mal-kabul', { tur: 'iade', musteriFirmaId: baskaFirma, satirlar: [{ malzemeId: digeri.m, miktar: '1', iade: baskaIade }] });
    assert.deepEqual([r.durum, r.govde.mesaj], [400, 'Seçilen sevk bu müşteriye yapılmamış.']);
    const karisik = await kabul('iade', m, '1', { iade: baskaIade });
    assert.equal(karisik.durum, 400, JSON.stringify(karisik.govde));
    const giris = await tek("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'giris' ORDER BY id LIMIT 1", [digeri.m]);
    assert.equal((await kabul('iade', digeri.m, '1', { iade: { ...baskaIade, sevkHareketId: giris } })).durum, 400);
  });

  test('iadesi olan sevk geri alınamaz; iade iptal edilince alınır, geri alınmış sevkten iade alınmaz', async () => {
    const { m, sevk, kalemId } = await sevkli();
    const iade = { neden: 'hatali', sevkHareketId: sevk };
    const i = await iadeEt(m, '1', 'yonetici', iade);
    const geri = () => istek<Hata>('POST', `/stok/depo-sevk/${kalemId}/geri-al`);
    const r = await geri();
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /iade alınmış/);
    const iptal = await istek<Hata>('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [] });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    const n = await ncr(i.satir);
    assert.equal(n?.durum, 'Kapalı');
    assert.match(String(n?.tanim), /İade belgesi düzeltildi/);
    const ikinci = await geri();
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 5 });
    const sonra = await kabul('iade', m, '1', { iade });
    assert.equal(sonra.durum, 409, JSON.stringify(sonra.govde));
    assert.deepEqual(await sevkler(m), []);
  });

  test('iade ile sevkin geri alınması aynı anda gelirse yalnız biri yazılır', async () => {
    const { m, sevk, kalemId } = await sevkli();
    const [i, g] = await Promise.all([
      kabul('iade', m, '3', { iade: { neden: 'hatali', sevkHareketId: sevk } }), istek<Hata>('POST', `/stok/depo-sevk/${kalemId}/geri-al`),
    ]);
    assert.deepEqual([i.durum, g.durum].sort((a, b) => a - b), [200, 409], JSON.stringify([i.govde, g.govde]));
    const b = await bakiye(m);
    assert.equal(Object.values(b).reduce((a, x) => a + x, 0), 5, JSON.stringify(b));
  });

  test('düzeltme: sınır eski belge düşülerek hesaplanır, eski uygunsuzluk kapanır, yeni satır kendi kaydını açar; müşteri belgeden gelir', async () => {
    const { m, sevk } = await sevkli();
    const iade = { neden: 'hatali', sevkHareketId: sevk };
    const i = await iadeEt(m, '2', 'yonetici', iade);
    const d = await istek<Kabul & { belge: { musteri: { id: number } | null } }>('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '3', iade }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.belge.musteri?.id, firmaId);
    const yeni = (await satirlari(d.govde.belge.id))[0]!;
    assert.deepEqual([(await ncr(i.satir))?.durum, (await ncr(yeni.id))?.durum, (await ncr(yeni.id))?.miktar], ['Kapalı', 'Açık', 3]);
    assert.deepEqual(await bakiye(m, yeni.parti), { 'karantina:karar_bekliyor': 3 });
  });

  test('eksik ve yersiz iade bilgisi reddedilir; hiçbir şey yazılmaz', async () => {
    const { m, sevk } = await sevkli();
    const once = await bakiye(m);
    const gonder = (govde: Record<string, unknown>) => istek<Hata>('POST', '/stok/mal-kabul', govde);
    const satir = { malzemeId: m, miktar: '1' };
    const tedarikci = await firmaAc('Deneme Tedarikçi', 'tedarikci');
    const denemeler: [string, Record<string, unknown>, RegExp][] = [
      ['müşterisiz (açık kalmış eski sayfa)', { tur: 'iade', satirlar: [satir] }, /müşteriyi seçin/],
      ['nedensiz', { tur: 'iade', musteriFirmaId: firmaId, satirlar: [satir] }, /iade nedenini/],
      ['sevk bulunamadı, açıklamasız', { tur: 'iade', musteriFirmaId: firmaId, satirlar: [{ ...satir, iade: { neden: 'hatali', sevkHareketId: null, aciklama: ' ' } }] }, /açıklama yazın/],
      ['diğer, açıklamasız', { tur: 'iade', musteriFirmaId: firmaId, satirlar: [{ ...satir, iade: { neden: 'diger', sevkHareketId: sevk } }] }, /açıklama yazın/],
      ['tedarikçi firma', { tur: 'iade', musteriFirmaId: tedarikci, satirlar: [{ ...satir, iade: SEVKSIZ }] }, /müşteri türünde/],
      ['olmayan firma', { tur: 'iade', musteriFirmaId: 999999, satirlar: [{ ...satir, iade: SEVKSIZ }] }, /müşteri türünde/],
      ['iade olmayan türde müşteri', { tur: 'diger', musteriFirmaId: firmaId, satirlar: [satir] }, /yalnız müşteri iadesinde/],
      ['iade olmayan türde iade bilgisi', { tur: 'diger', satirlar: [{ ...satir, iade: SEVKSIZ }] }, /yalnız müşteri iadesinde/],
    ];
    for (const [ad, govde, ileti] of denemeler) {
      const r = await gonder(govde);
      assert.equal(r.durum, 400, `${ad}: ${JSON.stringify(r.govde)}`);
      assert.match(r.govde.mesaj, ileti, ad);
    }
    assert.deepEqual(await bakiye(m), once);
  });

  test('satırlardan biri reddedilirse uygunsuzluk da yazılmaz; isteğin yinelenmesi ikinci kayıt açmaz', async () => {
    const { m, sevk } = await sevkli();
    const once = await ncrSayisi();
    const iade = { neden: 'hatali', sevkHareketId: sevk };
    const r = await istek<Hata>('POST', '/stok/mal-kabul', { tur: 'iade', musteriFirmaId: firmaId, satirlar: [{ malzemeId: m, miktar: '1', iade }, { malzemeId: m, miktar: '3', iade }] });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.equal(await ncrSayisi(), once);
    const kimlik = randomUUID();
    const gonder = () => app.inject({
      method: 'POST', url: '/api/stok/mal-kabul', headers: { cookie: cerezler.get('yonetici') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { tur: 'iade', musteriFirmaId: firmaId, satirlar: [{ malzemeId: m, miktar: '1', iade }] },
    });
    assert.deepEqual([(await gonder()).statusCode, (await gonder()).statusCode], [200, 200]);
    assert.equal(await ncrSayisi(), once + 1);
    assert.deepEqual((await sevkler(m)).map((x) => x.kalan), ['2']);
  });

  test('elle yazılan sevkin müşterisi bilinmez: her müşteride görünür ve işaretlenir; ondalıklı miktar ve sınır doğrudur', async () => {
    const m = await malzeme('hammadde', false, 'kg');
    const k = await kabul('diger', m, '10');
    const parti = (await satirlari(k.govde.belge.id))[0]!.parti;
    const konumId = await tek('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1', [parti]);
    const c = await istek<Hata>('POST', '/stok/cikis', { malzemeId: m, konumId, partiId: parti, miktar: '2.5', cikisNedeni: 'sevk', aciklama: 'ORN elle sevk' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [l] = await sevkler(m, await firmaAc('Deneme Üçüncü Müşteri', 'ikisi'));
    assert.deepEqual([l?.miktar, l?.musteriBelli, l?.siparisNo], ['2.5', false, null]);
    const iade = { neden: 'yanlis_fazla', sevkHareketId: l!.hareketId };
    await iadeEt(m, '1.25', 'yonetici', iade);
    assert.deepEqual((await sevkler(m)).map((x) => x.kalan), ['1.25']);
    assert.equal((await kabul('iade', m, '1.251', { iade })).durum, 409);
  });

  test('kişi uygunsuzluğa asıl lotu yazdıysa kalite kararı kaydı kapatmaz: depodaki asıl lot durmaya devam eder', async () => {
    const { m, sevk } = await sevkli();
    const [l] = await sevkler(m);
    const i = await iadeEt(m, '2', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
    const y = await ncrYaz(`ncr-iade-${i.satir}`, { lot: l!.partiEtiketi });
    assert.deepEqual([y.durum, y.govde.bilgi], [200, `Stokta bu kayıtla ayrılan: ${l!.partiEtiketi!} lotundan 2 adet.`], JSON.stringify(y.govde));
    const r = await kararVer(i.satir, [['kabul', '2']]);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const n = await ncr(i.satir);
    assert.deepEqual([n?.durum, n?.mrb], ['Açık', 'Olduğu gibi kabul']);
  });

  test('5411: kararı bekleyen iadenin lotuna değişiklikte hurda denirse uygunsuzluk açılır, parça karantinada kararını bekler', async () => {
    const m = await malzeme(), i = await iadeEt(m, '2');
    const d = await ecoYaz(o().sahip, yoneticiId, [m], [{ hedef: 'stok', hedefId: i.parti }]);
    const r = await istek<EmirCevabi>('POST', `/degisiklik-yonetimi/emirler/${String(d.id)}/mrb-karar`, { kararId: d.kararlar[0], kod: 'hurda', sapmaReferansi: null, aciklama: null, surum: 1 });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const s = r.govde.kararlar[0]!.stokEtkisi!;
    assert.deepEqual([await bakiye(m), s.iadeBekliyor, s.uygunsuzluklar.map((u) => [u.acik, u.ayrilan])], [{ 'karantina:karar_bekliyor': 2 }, true, [[true, '0']]]);
    const f = await ecoYaz(o().sahip, yoneticiId, [m], [{ hedef: 'stok', hedefId: i.parti }]);
    for (const surum of [1, 2]) {
      const b = await istek<EmirCevabi>('POST', `/degisiklik-yonetimi/emirler/${String(f.id)}/mrb-karar`, { kararId: f.kararlar[0], kod: 'beklet', sapmaReferansi: null, aciklama: null, surum });
      assert.equal(b.govde.kararlar[0]?.stokEtkisi?.uygunsuzluklar.length, 1, 'ikinci bekletme iadeyi ayrılmamış sayıp yeni kayıt açmaz');
    }
  });

  test('5399 K17: uygunsuzluğa iadenin kendi lotu yazılırsa parça ayrılmaz, ileti kararın nerede verileceğini söyler', async () => {
    const { m, sevk } = await sevkli();
    const i = await iadeEt(m, '2', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    const lot = (await o().sahip.tek<{ l: string }>('SELECT lot_no AS l FROM stok_parti WHERE id = $1', [i.parti]))!.l, once = await bakiye(m, i.parti);
    const y = await ncrYaz(`ncr-iade-${i.satir}`, { lot });
    assert.deepEqual([y.durum, y.govde.bilgi], [200, `${lot} lotu müşteri iadesi, kararı Giriş kontrolde verilir.`], JSON.stringify(y.govde));
    assert.deepEqual(await bakiye(m, i.parti), once);
  });

  test('iade kabulü ile başka iadenin kalite kararı aynı anda yazılır', async () => {
    const [a, b] = [await sevkli(), await sevkli()];
    const i = await iadeEt(a.m, '3', 'yonetici', { neden: 'hatali', sevkHareketId: a.sevk });
    assert.equal((await gkk(i.satir, '0', '3')).durum, 200);
    const sonuc = await Promise.all([kararVer(i.satir, [['kabul', '3']]), kabul('iade', b.m, '3', { iade: { neden: 'hatali', sevkHareketId: b.sevk } })]);
    assert.deepEqual(sonuc.map((x) => x.durum), [200, 200], JSON.stringify(sonuc.map((x) => x.govde)));
  });

  test('sevk izi: eski ürün sevkinin işi ve depo çıkışının kalemi müşteri ve siparişi verir', async () => {
    const { m, kalemId, siparisNo } = await sevkli();
    const isId = await tek('SELECT is_id AS id FROM sevkiyat_bekleyen WHERE id = $1', [kalemId]);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET belge_no = 'ORN-IRS-77' WHERE id = $1", [isId]);
    const izler = await o().vt.tx((db) => sevkIzleri(db, [
      { anahtar: 1, kalemId, isId: null, uretimEmriId: null }, { anahtar: 2, kalemId: null, isId, uretimEmriId: null }, { anahtar: 3, kalemId: null, isId: null, uretimEmriId: null },
    ]));
    const satisSatirId = await tek('SELECT satis_siparis_satiri_id AS id FROM sevkiyat_bekleyen WHERE id = $1', [kalemId]);
    assert.deepEqual([izler.get(1), izler.get(2), izler.has(3)],
      [{ firmaIdler: [firmaId], belgeNo: 'ORN-IRS-77', siparisNo, satisSatirId, satisTakvimId: null, emirId: null }, { firmaIdler: [firmaId], belgeNo: 'ORN-IRS-77', siparisNo: null, satisSatirId: null, satisTakvimId: null, emirId: null }, false]);
    assert.equal((await sevkler(m))[0]?.irsaliyeNo, 'ORN-IRS-77');
  });

  test('hatalı adet adet karara bağlanır: kalan bekler, aşan yazılmaz; hurda fire çıkışıdır, yeniden işlenen ancak yeniden kontrolle serbest olur', async () => {
    const { m, asil, sevk } = await sevkli();
    const i = await iadeEt(m, '3', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    assert.equal((await kararVer(i.satir, [['hurda', '1']])).durum, 409, 'giriş kontrolünden önce karar yok');
    assert.equal((await gkk(i.satir, '0', '3')).durum, 200);
    assert.equal((await yenidenKontrol(i.satir, '1', '0')).durum, 409, 'yeniden işlenen yokken');
    const asan = await kararVer(i.satir, [['hurda', '2'], ['yeniden_isle', '2']]);
    assert.equal(asan.durum, 409);
    assert.match(asan.govde.mesaj, /4, kararı bekleyen 3/);
    assert.deepEqual([await bakiye(m, i.parti), await cikislar(i.parti)], [{ 'karantina:red': 3 }, []], 'aşan karardan hiçbir satır yazılmaz');

    assert.equal((await kararVer(i.satir, [['hurda', '1']])).durum, 200);
    interface Kayit { durum: string; iadeKarari: { bekleyen: string; yenidenIslenen: string } }
    const kayit = async (): Promise<Kayit> => (await bekleyen(i.satir)) as unknown as Kayit;
    let k = await kayit();
    assert.deepEqual([k.durum, k.iadeKarari.bekleyen, k.iadeKarari.yenidenIslenen], ['karar_bekliyor', '2', '0']);
    assert.deepEqual([await bakiye(m, i.parti), await cikislar(i.parti)], [{ 'karantina:red': 2 }, [{ neden: 'fire', m: '1', emir: null }]]);
    assert.equal((await kararVer(i.satir, [['yeniden_isle', '2']])).durum, 200);
    k = await kayit();
    assert.deepEqual([k.durum, k.iadeKarari.bekleyen, k.iadeKarari.yenidenIslenen, (await ncr(i.satir))?.durum], ['karar_bekliyor', '0', '2', 'Açık']);
    assert.deepEqual(await bakiye(m, i.parti), { 'karantina:red': 2 }, 'yeniden işlenen karantinada durur');
    const erken = await ncrYaz(`ncr-iade-${i.satir}`, { durum: 'Kapalı' });
    assert.equal(erken.durum, 409, 'yeniden işlenen varken uygunsuzluk kapatılamaz');

    assert.equal((await yenidenKontrol(i.satir, '2', '1')).durum, 400, 'yeniden işlenenden çoğu kontrol edilemez');
    assert.equal((await yenidenKontrol(i.satir, '0', '0')).durum, 400);
    assert.equal((await yenidenKontrol(i.satir, '1', '1')).durum, 200);
    assert.deepEqual(await bakiye(m, i.parti), { 'kabul:serbest': 1, 'karantina:red': 1 });
    k = await kayit();
    assert.deepEqual([k.iadeKarari.bekleyen, k.iadeKarari.yenidenIslenen, (await ncr(i.satir))?.durum], ['1', '0', 'Açık'], 'yine hatalı çıkan yeniden karar bekler');
    assert.equal((await kararVer(i.satir, [['geri_gonder', '1']])).durum, 200);
    assert.equal(await bekleyen(i.satir), undefined);
    const ozet = (await istek<KmKararOzetleriCevabi>('GET', '/kalite-merkezi/karar-ozetleri')).govde.girisler.find((x) => x.malKabulSatirId === i.satir);
    const ayrintili = (await istek<KmGirisKayitlariCevabi>('GET', '/kalite-merkezi/giris/kayitlar?baslangic=2000-01-01&bitis=2099-12-31')).govde.kayitlar.find((x) => x.malKabulSatirId === i.satir)!;
    assert.deepEqual([ozet?.iade, ozet?.musteriAdi, ozet?.karar, ozet?.kararKisiAd, ozet?.kararZaman, ozet?.iadeKarari],
      [true, ayrintili.iadeBilgisi?.musteriAdi, ayrintili.karar, ayrintili.kararKisiAd, ayrintili.kararZaman,
        { ozet: ayrintili.iadeKarari?.ozet, satirlar: ayrintili.iadeKarari?.satirlar.map(({ karar, miktar, saglam }) => ({ karar, miktar, saglam })) }], 'Kayıtlar biten iadeyi aynı sonuçla gösterir (5365)');
    const n = await ncr(i.satir);
    assert.deepEqual([n?.durum, n?.mrb], ['Kapalı', 'Müşteriye geri gönder']);
    for (const parca of ['1 adet hurda', '2 adet yeniden işle', 'Yeniden kontrol: 1 sağlam, 1 hatalı', 'irsaliye ORN-IRS-GERI']) assert.ok(String(n?.mrbGerekce).includes(parca), `${parca}: ${String(n?.mrbGerekce)}`);
    assert.deepEqual([await bakiye(m, i.parti), await bakiye(m, asil)], [{ 'kabul:serbest': 1 }, { 'kabul:serbest': 2 }]);
    assert.equal((await kararVer(i.satir, [['hurda', '1']])).durum, 409, 'biten iadeye karar yazılmaz');
    // Geri gönderme yeni bir sevk satırı değildir; geri giden adet müşteridedir, aynı sevke yeniden iade alınabilir.
    assert.deepEqual((await sevkler(m)).map((x) => [x.hareketId, x.miktar, x.iadeEdilen, x.kalan]), [[sevk, '3', '2', '1']]);
    const yeniden = { iade: { neden: 'hatali', sevkHareketId: sevk } };
    assert.equal((await kabul('iade', m, '2', yeniden)).durum, 409);
    assert.equal((await kabul('iade', m, '1', yeniden)).durum, 200);
    assert.deepEqual(await sevkler(m), []);
  });

  test('geri göndermede irsaliye no zorunlu; gerekçesiz karar ve başka satırda irsaliye reddedilir', async () => {
    const i = await iadeEt(await malzeme(), '2');
    assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
    const gonder = (satir: Record<string, unknown>) => istek<Hata>('POST', `/kalite-merkezi/giris/${i.satir}/iade-karari`, { satirlar: [satir], ciddiyet: 'Majör' });
    assert.equal((await gonder({ karar: 'geri_gonder', miktar: '2', not: 'ORN' })).durum, 400);
    assert.equal((await gonder({ karar: 'hurda', miktar: '2', not: ' ' })).durum, 400);
    assert.equal((await gonder({ karar: 'hurda', miktar: '2', not: 'ORN', irsaliyeNo: 'ORN-1' })).durum, 400);
    assert.equal((await gonder({ karar: 'hurda', miktar: '0', not: 'ORN' })).durum, 400);
  });

  test('karantinadaki iade depodan elle çıkarılamaz; çıkış kalite kararıyladır', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '2');
    const konumId = (await o().sahip.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0', [i.parti]))!.id;
    const fire = (miktar: string) => istek<Hata>('POST', '/stok/cikis', { malzemeId: m, partiId: i.parti, konumId, miktar, cikisNedeni: 'fire', aciklama: 'ORN' });
    assert.equal((await fire('1')).durum, 422, 'karar bekleyen hiçbir nedenle çıkmaz');
    assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
    const r = await fire('1');
    assert.equal(r.durum, 422, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj, /müşteri iadesidir[^]*Kalite Merkezi/);
    assert.deepEqual([await bakiye(m), await cikislar(i.parti)], [{ 'karantina:red': 2 }, []]);
  });

  test('aynı adede aynı anda iki karar: biri yazılır, öteki 409', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '3');
    assert.equal((await gkk(i.satir, '0', '3')).durum, 200);
    const sonuc = await Promise.all([kararVer(i.satir, [['hurda', '3']]), kararVer(i.satir, [['kabul', '3']], 'kalite')]);
    assert.deepEqual(sonuc.map((x) => x.durum).sort(), [200, 409], JSON.stringify(sonuc.map((x) => x.govde)));
    assert.equal(Object.values(await bakiye(m)).reduce((t, x) => t + x, 0) + (await cikislar(i.parti)).reduce((t, x) => t + Number(x.m), 0), 3);
  });

  test('5678: iade kararı ve yeniden kontrol, stoğa dönen adedin etiketini verir; bekleyen, hurda ve geri gönderilen etiket almaz', async () => {
    const i = await iadeEt(await malzeme(), '10');
    const etiketi = async (cevap: Promise<{ durum: number; govde: unknown }>) => {
      const r = await cevap;
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      const etiketler = (r.govde as { etiketler?: { tur: string; id: number }[] }).etiketler ?? [];
      assert.ok(etiketler.every((e) => e.tur === 'kalite-durum'));
      return (await o().sahip.sorgu<{ a: string }>(
        "SELECT kalite_durumu || ' ' || miktar::float8::text AS a FROM stok_bakiye WHERE id = ANY($1::int[]) AND parti_id = $2 ORDER BY 1", [etiketler.map((e) => e.id), i.parti])).map((x) => x.a);
    };
    assert.deepEqual(await etiketi(gkk(i.satir, '0', '10')), []);
    assert.deepEqual(await etiketi(kararVer(i.satir, [['hurda', '1'], ['geri_gonder', '1'], ['yeniden_isle', '4']])), []);
    assert.deepEqual(await etiketi(kararVer(i.satir, [['kabul', '2'], ['sartli_kabul', '1']])), ['sartli 1', 'serbest 2']);
    assert.deepEqual(await etiketi(yenidenKontrol(i.satir, '3', '1')), ['serbest 5']);
  });

  test('aynı anda yazılan iki yarım karar bekleyeni, iki yeniden kontrol yeniden işleneni aşamaz', async () => {
    const i = await iadeEt(await malzeme(), '3');
    assert.equal((await gkk(i.satir, '0', '3')).durum, 200);
    const durum = async () => ((await bekleyen(i.satir)) as unknown as { iadeKarari: { bekleyen: string; yenidenIslenen: string } }).iadeKarari;
    const kararlar = await Promise.all([kararVer(i.satir, [['yeniden_isle', '2']]), kararVer(i.satir, [['yeniden_isle', '2']], 'kalite')]);
    assert.deepEqual(kararlar.map((x) => x.durum).sort(), [200, 409], JSON.stringify(kararlar.map((x) => x.govde)));
    assert.deepEqual([(await durum()).bekleyen, (await durum()).yenidenIslenen], ['1', '2']);
    const kontroller = await Promise.all([yenidenKontrol(i.satir, '0', '2'), yenidenKontrol(i.satir, '0', '2', 'kalite')]);
    assert.equal(kontroller.filter((x) => x.durum === 200).length, 1, JSON.stringify(kontroller.map((x) => x.govde)));
    assert.deepEqual([(await durum()).bekleyen, (await durum()).yenidenIslenen], ['3', '0']);
  });

  test('iadenin sonucu bir kez, son kararla bildirilir', async () => {
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    const i = await iadeEt(await malzeme(), '2');
    assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
    const bildirimler = async (): Promise<number> => (await o().sahip.sorgu(
      "SELECT DISTINCT baslik, metin FROM bildirim_kaydi WHERE tur = 'kalite-merkezi.gkk-yapildi' AND baslik LIKE 'GKK kararı%' AND yol = $1", [`/stok/mal-kabul/${i.belge}`])).length;
    assert.equal((await kararVer(i.satir, [['hurda', '1']])).durum, 200);
    assert.equal(await bildirimler(), 0, 'ara kararda gitmez');
    assert.equal((await kararVer(i.satir, [['kabul', '1']])).durum, 200);
    assert.equal(await bildirimler(), 1);
  });

  test('4455 onay geçmişi iadenin bütün kararlarını okur: hepsi ret, hepsi kabul, karışık', async () => {
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, yoneticiId));
    for (const [kararlar, sonuc] of [
      [[['hurda', '1'], ['geri_gonder', '1']], 'reddedildi'], [[['sartli_kabul', '1'], ['kabul', '1']], 'onaylandi'], [[['hurda', '1'], ['kabul', '1']], 'kapandi'],
    ] as const) {
      const i = await iadeEt(await malzeme(), '2');
      assert.equal((await gkk(i.satir, '0', '2')).durum, 200);
      for (const k of kararlar) assert.equal((await kararVer(i.satir, [k])).durum, 200);
      assert.deepEqual(await onayKarari(o().sahip, 'kalite-merkezi.gkk-karar-bekliyor', `mal-kabul-satiri:${String(i.satir)}:karar`), [sonuc, yoneticiId, null]);
    }
  });

  test('uygunsuzluğa iadenin lotu yazılırsa bekleyen adet redde dönmez, karar bitince kayıt açık kalır ve kaliteci kapatır', async () => {
    const { m, sevk } = await sevkli();
    const i = await iadeEt(m, '2', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    const lot = ((await bekleyen(i.satir)) as unknown as { partiEtiketi: string }).partiEtiketi;
    const y = await ncrYaz(`ncr-iade-${i.satir}`, { lot });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual(await bakiye(m, i.parti), { 'karantina:karar_bekliyor': 2 });
    assert.equal((await gkk(i.satir, '1', '1')).durum, 200);
    assert.equal((await kararVer(i.satir, [['kabul', '1']])).durum, 200);
    const n = await ncr(i.satir);
    assert.deepEqual([n?.durum, n?.mrb], ['Açık', 'Olduğu gibi kabul']);
    assert.equal((await ncrYaz(`ncr-iade-${i.satir}`, { durum: 'Kapalı' })).durum, 200);
  });

  // Kalitecinin parçadan önce elle açtığı müşteri şikâyeti.
  const sikayetAc = async (degisen: Record<string, unknown> = {}): Promise<{ kimlik: string; no: string }> => {
    sayac += 1;
    const kimlik = `ncr-ornsik-${sayac}`, no = `ORN-SIK-${sayac}`;
    const r = await istek<Hata>('POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { no, tarih: gun(0), kaynak: 'Müşteri şikâyeti', ciddiyet: 'Minör', parcaNo: '', parcaAdi: '', rev: '', lot: '', proje: '', emir: '', miktar: 4, hataTipi: '', sorumlu: 'Deneme Sorumlu', durum: 'Açık', tanim: 'ORN müşteri telefonla bildirdi', mrb: 'Karar bekliyor', mrbGerekce: '', ...degisen },
      surum: null,
    });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return { kimlik, no };
  };
  const kayit = async (kimlik: string) => (await o().sahip.tek<{ g: Record<string, unknown> }>("SELECT govde AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!.g;
  interface Sikayet { kimlik: string; no: string; musteriBelli: boolean; parcaNo: string | null }
  const sikayetler = async (m: number, firma = firmaId, ek = '', kim = 'yonetici'): Promise<Sikayet[]> => {
    const r = await istek<{ satirlar: Sikayet[] }>('GET', `/stok/iade-sikayetleri?malzemeId=${m}&firmaId=${firma}${ek}`, undefined, kim);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.satirlar;
  };
  const kodu = async (m: number): Promise<string> => (await istek<{ ozet: { kod: string } }>('GET', `/stok/malzemeler/${m}/ozet`)).govde.ozet.kod;

  test('şikâyet parçadan önce açılmış: iade ona bağlanır, ikinci kayıt açılmaz; kararı ve kapanışı kalitecide kalır, asıl lot bugünkü hâlinde durur', async () => {
    const { m, asil, sevk } = await sevkli();
    const [l] = await sevkler(m);
    const s = await sikayetAc({ parcaNo: await kodu(m), lot: l!.partiEtiketi });
    const asilOnce = await bakiye(m, asil);
    assert.deepEqual(asilOnce, { 'kabul:red': 2 }, 'şikâyetin lotu depodaki asıl lotu zaten durdurur');
    const liste = await sikayetler(m, firmaId, '', 'depo');
    assert.deepEqual([liste[0]?.kimlik, liste[0]?.no, liste[0]?.musteriBelli], [s.kimlik, s.no, false]);
    const once = await ncrSayisi();
    const i = await iadeEt(m, '3', 'depo', { neden: 'hatali', sevkHareketId: sevk, sikayetKimligi: s.kimlik });
    assert.equal(await ncrSayisi(), once);
    let n = await kayit(s.kimlik);
    assert.deepEqual([n.durum, n.miktar, n.ciddiyet, n.sorumlu], ['Açık', 4, 'Minör', 'Deneme Sorumlu']);
    for (const parca of ['ORN müşteri telefonla bildirdi', 'Müşteri iadesi geldi', 'Deneme Müşteri', l!.partiEtiketi!]) assert.ok(String(n.tanim).includes(parca), `${parca}: ${String(n.tanim)}`);
    assert.deepEqual([await bakiye(m, i.parti), await bakiye(m, asil)], [{ 'karantina:karar_bekliyor': 3 }, asilOnce]);
    assert.equal(((await bekleyen(i.satir)) as unknown as { iadeBilgisi: { ncrNo: string } }).iadeBilgisi.ncrNo, s.no);
    assert.equal((await sikayetler(m))[0]?.musteriBelli, true, 'bağlı iade şikâyetin müşterisini belli eder');

    const kapat = () => ncrYaz(s.kimlik, { durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN gerekçe' });
    assert.equal((await kapat()).durum, 409, 'bağlı iadenin kararı bitmeden kapanmaz');
    assert.equal((await gkk(i.satir, '1', '2')).durum, 200);
    const r = await kararVer(i.satir, [['hurda', '2']]);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    n = await kayit(s.kimlik);
    assert.deepEqual([n.durum, n.mrb, n.miktar, n.ciddiyet], ['Açık', 'Karar bekliyor', 4, 'Minör']);
    assert.match(String(n.tanim), /2 adet hatalı[^]*2 adet hurda: ORN gerekçe hurda/);
    assert.equal(await ncrSayisi(), once);
    assert.deepEqual([(await bekleyen(i.satir)) === undefined, await bakiye(m, i.parti), await bakiye(m, asil)], [true, { 'kabul:serbest': 1 }, asilOnce]);
    assert.equal((await kapat()).durum, 200);
  });

  test('kapalı, başka parçanın, başka kaynağın ve başka müşterinin kaydı listelenmez ve seçilemez; hiçbir şey yazılmaz', async () => {
    const { m, sevk } = await sevkli();
    const parcaNo = await kodu(m);
    const baskaParca = await sikayetAc({ parcaNo: await kodu(await malzeme()) });
    const kapali = await sikayetAc({ parcaNo });
    assert.equal((await ncrYaz(kapali.kimlik, { durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN' })).durum, 200);
    const kaynak = await sikayetAc({ parcaNo, kaynak: 'Final muayene' });
    const baska = await sikayetAc({ parcaNo });
    const acik = await sikayetAc({ parcaNo });
    const digerFirma = await firmaAc('ORN Başka Müşteri', 'musteri');
    const b = await kabul('iade', m, '1', { iade: { ...SEVKSIZ, sikayetKimligi: baska.kimlik } });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.match(String((await kayit(baska.kimlik)).tanim), /neden Yanlış ya da fazla gönderim/, 'seçilen şikâyete nedeni ne olursa olsun bağlanır');
    assert.deepEqual((await sikayetler(m, digerFirma)).filter((x) => x.parcaNo !== null).map((x) => x.kimlik), [acik.kimlik]);
    assert.deepEqual((await sikayetler(m)).filter((x) => x.parcaNo !== null).map((x) => x.kimlik).sort(), [acik.kimlik, baska.kimlik].sort());
    const oncekiHareket = await tek('SELECT max(id)::int AS id FROM stok_hareketi');
    const dene = async (sikayetKimligi: string, iade: Record<string, unknown> = SEVKSIZ) => {
      const x = await kabul('iade', m, '1', { iade: { ...iade, sikayetKimligi } });
      return [x.durum, x.govde.mesaj.split(';')[0]];
    };
    assert.deepEqual(await dene(kapali.kimlik), [409, 'Seçilen müşteri şikâyeti kapatılmış']);
    assert.deepEqual(await dene(baskaParca.kimlik), [409, 'Seçilen müşteri şikâyeti başka parçanın']);
    assert.deepEqual(await dene(kaynak.kimlik, { neden: 'hatali', sevkHareketId: sevk }), [400, 'Seçilen müşteri şikâyeti bulunamadı']);
    assert.deepEqual(await dene('ncr-olmayan'), [400, 'Seçilen müşteri şikâyeti bulunamadı']);
    assert.equal(await tek('SELECT max(id)::int AS id FROM stok_hareketi'), oncekiHareket);
    const x = await istek<Kabul>('POST', '/stok/mal-kabul', { tur: 'iade', irsaliyeNo: 'ORN-IRS-1', musteriFirmaId: digerFirma, satirlar: [{ malzemeId: m, miktar: '1', iade: { ...SEVKSIZ, sikayetKimligi: baska.kimlik } }] });
    assert.deepEqual([x.durum, x.govde.mesaj.split(';')[0]], [409, 'Seçilen şikâyet başka müşterinin iadesine bağlı']);
    assert.equal(await tek('SELECT max(id)::int AS id FROM stok_hareketi'), oncekiHareket);
  });

  test('düzeltme: elle açılmış şikâyet kapanmaz ve yeni belgeye taşınır; başka iadesi süren kayıt da kapanmaz', async () => {
    const { m, sevk } = await sevkli();
    const s = await sikayetAc({ parcaNo: await kodu(m) });
    const iade = { neden: 'hatali', sevkHareketId: sevk, sikayetKimligi: s.kimlik };
    const i = await iadeEt(m, '1', 'yonetici', iade);
    interface Ayrinti { satirlar: { iade: { sikayet: { kimlik: string; no: string } | null } }[] }
    const ayrinti = async (id: number) => (await istek<Ayrinti>('GET', `/stok/mal-kabuller/${id}`)).govde.satirlar[0]?.iade.sikayet;
    assert.deepEqual(await ayrinti(i.belge), s);
    const d = await istek<Kabul>('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '2', iade }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const n = await kayit(s.kimlik);
    assert.equal(n.durum, 'Açık');
    assert.match(String(n.tanim), /İade belgesi düzeltildi/);
    assert.deepEqual(await ayrinti(d.govde.belge.id), s);
    const iptal = await istek<Kabul>('POST', `/stok/mal-kabuller/${d.govde.belge.id}/duzelt`, { satirlar: [] });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.equal((await ncrYaz(s.kimlik, { durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN' })).durum, 200, 'iptal edilen iade şikâyeti tutmaz');

    // Aynı şikâyetin iki kolisi: ikincisi birincinin açtığı kayda bağlanır, birincinin düzeltmesi kaydı kapatmaz.
    const ilk = await iadeEt(m, '1', 'yonetici', { neden: 'hatali', sevkHareketId: sevk });
    const kimlik = `ncr-iade-${ilk.satir}`;
    assert.equal(await ayrinti(ilk.belge), null, 'kendi açtığı kayıt seçilmiş şikâyet değildir');
    const ikinci = await iadeEt(m, '1', 'yonetici', { neden: 'hatali', sevkHareketId: sevk, sikayetKimligi: kimlik });
    assert.ok((await sikayetler(m)).some((x) => x.kimlik === kimlik));
    assert.ok(!(await sikayetler(m, firmaId, `&duzeltilenId=${ilk.belge}`)).some((x) => x.kimlik === kimlik), 'düzeltilen belgenin kendi kaydı seçilmez');
    assert.equal((await istek('POST', `/stok/mal-kabuller/${ilk.belge}/duzelt`, { satirlar: [] })).durum, 200);
    assert.equal((await kayit(kimlik)).durum, 'Açık');
    assert.equal((await gkk(ikinci.satir, '0', '1')).durum, 200);
    assert.equal((await kararVer(ikinci.satir, [['hurda', '1']])).durum, 200);
    assert.deepEqual([(await kayit(kimlik)).durum, (await kayit(kimlik)).mrb], ['Kapalı', 'Hurda'], 'kayıt süren iadenin kararıyla kapanır');
  });

  test('şikâyet bağlanırken kapatılırsa yalnız biri yazılır: kapanan kayda iade bağlanmaz, bağlanan kayıt kapanmaz', async () => {
    const m = await malzeme();
    for (let tur = 0; tur < 4; tur += 1) {
      const s = await sikayetAc();
      const [k, b] = await Promise.all([
        ncrYaz(s.kimlik, { durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN' }), kabul('iade', m, '1', { iade: { ...SEVKSIZ, sikayetKimligi: s.kimlik } }, 'depo'),
      ]);
      assert.deepEqual([k.durum, b.durum].sort(), [200, 409], JSON.stringify([k.govde, b.govde]));
      if (b.durum === 409) assert.match(b.govde.mesaj, /şikâyeti kapatılmış/);
      assert.equal((await kayit(s.kimlik)).durum, k.durum === 200 ? 'Kapalı' : 'Açık');
    }
  });

  test('açık şikâyet listesi mal kabul yetkisi ister', async () => {
    const r = await istek<Hata>('GET', `/stok/iade-sikayetleri?malzemeId=${await malzeme()}&firmaId=${firmaId}`, undefined, 'kalite');
    assert.equal(r.durum, 403);
  });
});
