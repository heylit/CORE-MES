import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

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
  const kabul = (tur: 'iade' | 'diger', m: number, miktar: string, ek: Record<string, unknown> = {}, kim = 'yonetici') =>
    istek<Kabul>('POST', '/stok/mal-kabul', { tur, irsaliyeNo: 'ORN-IRS-1', satirlar: [{ malzemeId: m, miktar, ...ek }] }, kim);
  const satirlari = (belgeId: number) => o().sahip.sorgu<{ id: number; parti: number }>(
    'SELECT id, parti_id AS parti FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [belgeId]);
  const iadeEt = async (m: number, miktar: string, kim = 'yonetici'): Promise<{ belge: number; satir: number; parti: number }> => {
    const r = await kabul('iade', m, miktar, {}, kim);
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
  const karar = (satir: number, k: string, kim = 'yonetici') => istek<Hata>('POST', `/kalite-merkezi/giris/${satir}/karar`,
    { karar: k, ncrKimlik: `ncr-iade-${satir}`, ncrNo: `ORN-NCR-${satir}`, ciddiyet: 'Majör', not: 'ORN gerekçe' }, kim);
  const ncr = async (satir: number): Promise<Record<string, unknown> | undefined> =>
    (await o().sahip.tek<{ g: Record<string, unknown> }>("SELECT govde AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [`ncr-iade-${satir}`]))?.g;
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
    const r = await karar(i.satir, 'red');
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(await bakiye(m), {});
    const n = await ncr(i.satir);
    assert.deepEqual([n?.kaynak, n?.mrb, n?.durum], ['Müşteri şikâyeti', 'Müşteriye geri gönder', 'Açık']);
    assert.match(String(n?.tanim), /^Müşteri iadesi: /);
    assert.doesNotMatch(String(n?.tanim), /tedarikçi/);
    const olay = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM musteri_tedarikci_karne_olayi WHERE kaynak = 'kalite-merkezi'");
    assert.equal(olay?.n, 0, 'iade tedarikçi karnesine yazılmaz');

    const m2 = await malzeme();
    const i2 = await iadeEt(m2, '2');
    assert.equal((await gkk(i2.satir, '0', '2')).durum, 200);
    assert.equal((await karar(i2.satir, 'sartli_kabul')).durum, 200);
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
    const d = await istek<Kabul>('POST', `/stok/mal-kabuller/${i.belge}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '2' }] });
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
    const d = await istek<Kabul>('POST', `/stok/mal-kabuller/${eski.govde.belge.id}/duzelt`, { satirlar: [{ malzemeId: m, miktar: '3' }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 3 });
  });

  test('yetki: depocu iade alır ama kontrol ve karar veremez; kaliteci verir', async () => {
    const m = await malzeme();
    const i = await iadeEt(m, '2.5', 'depo');
    assert.equal((await gkk(i.satir, '2.5', '0', 'depo')).durum, 403);
    assert.deepEqual(await bakiye(m), { 'karantina:karar_bekliyor': 2.5 });
    assert.equal((await gkk(i.satir, '1.5', '1', 'kalite')).durum, 200);
    assert.equal((await karar(i.satir, 'kabul', 'depo')).durum, 403);
    assert.deepEqual(await bakiye(m), { 'kabul:serbest': 1.5, 'karantina:red': 1 });
  });
});
