import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { istasyonlarinIsMalzemeleri, istasyonlaraYoldaki, istasyonlardanEmirTeslimleri } from './disari.ts';
import { binde } from './kurallar.ts';
import { cikisYap, isMalzemeleri, isMalzemesiIste, istasyonSepetleri, malKabulYap, malzemeIstekleriListesi, sonIslemlerim, teslimAl, teslimGonder, teslimKutusu, teslimReddet, uretimHazirligi } from './servis.ts';
import { emirlerinParcaBirimleri, satirlariOlc } from './servis/uretim.ts';
import { emirsizSatirlariBol, kaynakPaylari, konumdakiSerbest, type EmirsizKaynak } from './servis/rezerv-emri.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 1868: Teslim al'daki iş malzemeleri ve iki sepet, istasyondaki her adım ve girdi için ayrı sorgu atıyordu (terminal dakikada bir
// çağırır; yük testinde istek başına 236 ve 208 sorgu). Sorgu sayısı emir ve girdi sayısıyla büyümemeli; cevap aynı kalmalı. Veriler uydurmadır.
describe('teslim kutusu sorgu sayısı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let k: Kullanici;
  let alan: Kullanici;
  let projeId = 0;
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).'); return ortam; };

  const sorguSay = <T>(f: (db: Db) => Promise<T>): Promise<[T, number]> => o().vt.tx(async (db) => {
    let n = 0;
    const sayan = new Proxy(db, {
      get: (h, ad, al) => {
        const d = Reflect.get(h, ad, al) as unknown;
        if (typeof d !== 'function') return d;
        return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
      },
    });
    return [await f(sayan), n];
  });

  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['TKS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'TKS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`tks-dnm-${sira}`, tur, sira, JSON.stringify({ id: `tks-dnm-${sira}`, com: { ad: `Kutu deneme ${sira}`, birim: 'kg' } }), k.id]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'Deneme Merkezi']);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `Deneme istasyon ${sira}`, im!.id]))!.id;
  }
  const revizyon = async (malzemeNo: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
     VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [malzemeNo, k.id]))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const kabul = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = (malzemeId: number, miktar: string) => tx((db) => malKabulYap(db, k, { tur: 'diger', irsaliyeNo: null, satirlar: [{ malzemeId, miktar }] }, () => undefined));
  const teslimEt = async (malzemeId: number, miktar: string, kaynak: { konumId: number } | { istasyonId: number }, hedefIstasyonId: number, statuId: number | null = null) => {
    const g = await tx((db) => teslimGonder(db, k, { malzemeId, miktar, statuId, kaynak, hedef: { istasyonId: hedefIstasyonId }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true }));
    await tx((db) => teslimAl(db, alan, g.teslim.id, { surum: g.teslim.surum, alinan: miktar }));
  };

  let tip = 0;
  let [a, x, c] = [0, 0, 0];
  const hm: number[] = [];
  // ilkAdim: X emrin ilk adımıdır (OP 10 X'te iki girdiyle, OP 20 C'de). Değilse üç adım: OP 10 A'da, OP 20 X'te (iki girdi), OP 30 C'de;
  // X'in kutusu OP 20'nin girdilerini ve önceki adımın parçasını (taşınan) da gösterir.
  async function emirAc(ilkAdim: boolean): Promise<number> {
    const ym = await kart('yarimamul');
    const makine = async (istasyonId: number): Promise<number> =>
      (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) ON CONFLICT (kod) DO UPDATE SET ad = EXCLUDED.ad RETURNING id', [`KM-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
    const adim = async (s: number, istasyonId: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(istasyonId) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const xGirdileri = [{ malzemeNo: hm[1]!, miktar: '1' }, { malzemeNo: hm[2]!, miktar: '0.5' }];
    const isEmirleri = ilkAdim
      ? [await adim(1, x, xGirdileri), await adim(2, c, [{ malzemeNo: hm[3]!, miktar: '0.25' }])]
      : [await adim(1, a, [{ malzemeNo: hm[0]!, miktar: '2.5' }]), await adim(2, x, xGirdileri), await adim(3, c, [{ malzemeNo: hm[3]!, miktar: '0.25' }])];
    const rev = await revizyon(ym);
    const { uretimEmriId } = await tx((db) => uretimEmriAc(db, k, { projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri }));
    // Girdinin bir kısmı istasyonda, birine istek açık, depoda da var: her dal (istasyonda, yerler, istek) dolu okunur.
    await teslimEt(hm[1]!, '3', { konumId: await kabul() }, x);
    if (ilkAdim) await tx((db) => uretimHazirligi(db, k, { uretimEmriId, istasyonId: x }));
    return uretimEmriId;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_kutu_sorgu');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    const id = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    k = { id, ad: 'Deneme Yönetici', islemler: [...ISLEMLER] };
    const alanId = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: 'dogru-parola-1' }));
    alan = { id: alanId, ad: 'Deneme Alan', islemler: [...ISLEMLER] };
    await malKabulAlaniCiz(ortam.vt);
    projeId = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.KUTU', 'Deneme proje', $1) RETURNING id", [id]))!.id;
    tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TKS-1', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    [a, x, c] = [await istasyon(), await istasyon(), await istasyon()];
    for (let i = 0; i < 4; i += 1) { hm.push(await kart('hammadde')); await malKabul(hm[i]!, '500'); }
    await teslimEt(hm[3]!, '4', { konumId: await kabul() }, a);
  });
  after(async () => { await ortam?.kaldir(); });

  const olc = async (emir: number) => {
    const [m, n] = await sorguSay((db) => isMalzemeleri(db, k, x));
    const [sp, ns] = await sorguSay((db) => istasyonSepetleri(db, k, x, emir));
    return { m, n, sp, ns };
  };

  test('X emirlerin ilk adımıyken: emir eklenince iş malzemeleri ve iki sepetin sorgu sayısı değişmez', async () => {
    const e1 = await emirAc(true);
    const once = await olc(e1);
    assert.deepEqual(once.m.isler.map((i) => [i.uretimEmriId, i.opNo, i.malzemeler.length]), [[e1, 10, 2]]);
    assert.ok(once.m.isler[0]!.malzemeler.some((m) => m.istek !== null), 'açık istek okundu');
    for (let i = 0; i < 4; i += 1) await emirAc(true);
    const sonra = await olc(e1);
    assert.equal(sonra.m.isler.length, 5);
    assert.equal(sonra.n, once.n, `1 emirde ${String(once.n)}, 5 emirde ${String(sonra.n)} sorgu (iş malzemeleri)`);
    assert.equal(sonra.ns, once.ns, `1 emirde ${String(once.ns)}, 5 emirde ${String(sonra.ns)} sorgu (iki sepet)`);
  });

  // 4675: emre elle verilen (üretime sarf) okuması da toplu kalır.
  test('elle verilen malzemesi olan emirler eklenince iş malzemelerinin sorgu sayısı değişmez', async () => {
    const elleVerilen = async (): Promise<number> => {
      const e = await emirAc(true);
      const konumId = await kabul();
      for (const m of [hm[1]!, hm[2]!]) await tx((db) => cikisYap(db, k.id, { malzemeId: m, konumId, miktar: '4', cikisNedeni: 'uretime_sarf', uretimEmriId: e }));
      return e;
    };
    const e1 = await elleVerilen();
    const once = await olc(e1);
    assert.ok(once.m.isler.find((i) => i.uretimEmriId === e1)!.malzemeler.every((m) => m.emreVerilen !== undefined), 'elle verilen okundu');
    for (let i = 0; i < 4; i += 1) await elleVerilen();
    const sonra = await olc(e1);
    assert.equal(sonra.m.isler.length, once.m.isler.length + 4);
    assert.equal(sonra.n, once.n, `1 emirde ${String(once.n)}, 5 emirde ${String(sonra.n)} sorgu`);
  });

  // Taşınan girdinin statüsü ve çıktısı Reçete ve Rota çözücüsündendir ve emir başına okunur (toplu çözücü ayrı kart). Stok ve üretim
  // emirleri okumaları emirle büyümez; kalan artış çözücünün sorgularıdır (ölçüm: emir başına 13; eski kodda 54).
  test('X ara adımken: iki sepet emirle büyümez, iş malzemelerinde emir başına artış yalnız çözücü kadardır', async () => {
    const e1 = await emirAc(false);
    const once = await olc(e1);
    assert.ok(once.m.isler.some((i) => i.uretimEmriId === e1 && i.opNo === 20 && i.malzemeler.length === 3), 'iki girdi ve önceki adımın parçası');
    for (let i = 0; i < 3; i += 1) await emirAc(false);
    const sonra = await olc(e1);
    assert.equal(sonra.ns, once.ns, `iki sepet: ${String(once.ns)} -> ${String(sonra.ns)}`);
    assert.ok(sonra.n - once.n <= 3 * 16, `iş malzemeleri: ${String(once.n)} -> ${String(sonra.n)} (3 emir eklendi)`);
  });

  // 4700: emirsiz lottaki statülü parçanın emirlere bölünmesi emir başına okumaz (sepetin statü çözücüsü ayrıdır, yukarıda).
  test('statülü emirsiz stoğun rezervli emirleri artınca bölmenin sorgu sayısı değişmez', async () => {
    const statuId = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('TKS', 'OP 10', 'tks-op10', '#2F6FDE', 'HM') RETURNING id"))!.id;
    const parti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-TKS', $2) RETURNING id", [hm[1], k.id]))!.id;
    const konumId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [x]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 50, now())', [hm[1], konumId, parti, statuId]);
    const rezervliEmir = async (): Promise<void> => {
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 2)', [hm[1], statuId, await emirAc(true)]);
    };
    const bol = async (): Promise<[number, number]> => {
      const [satirlar, n] = await sorguSay(async (db) => emirsizSatirlariBol(db, await konumdakiSerbest(db, konumId)));
      return [satirlar.filter((s) => s.rezervPayi === true).length, n];
    };
    await rezervliEmir();
    const [paylar, once] = await bol();
    assert.equal(paylar, 1);
    for (let i = 0; i < 4; i += 1) await rezervliEmir();
    assert.deepEqual(await bol(), [5, once], '5 emrin payı aynı sayıda sorguyla');
  });

  // 4705: operatörün iş panosu birden çok istasyonu tek çağrıda okur.
  test('birden çok istasyonun iş malzemeleri tek çağrıda tek tek okunanla aynıdır; istasyon eklenince sorgu sayısı değişmez', async () => {
    const tekTek = async (ist: number) => (await tx((db) => isMalzemeleri(db, k, ist))).isler;
    const toplu = await tx((db) => istasyonlarinIsMalzemeleri(db, [a, x]));
    for (const ist of [a, x]) {
      const beklenen = await tekTek(ist);
      assert.ok(beklenen.length > 0);
      assert.deepEqual(toplu.filter((t) => t.istasyonId === ist).map(({ istasyonId: _i, ...is }) => is), beklenen);
    }
    assert.deepEqual(await tx((db) => istasyonlarinIsMalzemeleri(db, [])), []);
    // Ek istasyonların işi yok: artış istasyon başına sorgu olurdu.
    const ek = [await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    const say = async (ist: number[]) => {
      const emirler = [...new Set(toplu.map((t) => t.uretimEmriId))];
      const [, n] = await sorguSay(async (db) => { await istasyonlarinIsMalzemeleri(db, ist); await istasyonlaraYoldaki(db, ist); await istasyonlardanEmirTeslimleri(db, emirler); });
      return n;
    };
    assert.equal(await say([x, ...ek]), await say([x]));
  });

  test('kaynağın emir payları sepetin gösterdiğiyle aynıdır; emir ve konum eklenince sorgu sayısı değişmez', async () => {
    const b = (await o().sahip.tek<{ malzemeId: number; statuId: number; konumId: number; partiId: number; emir: number }>(
      `SELECT b.malzeme_id AS "malzemeId", b.statu_id AS "statuId", b.konum_id AS "konumId", b.parti_id AS "partiId", (SELECT min(r.uretim_emri_id) FROM stok_rezerve r WHERE r.malzeme_id = b.malzeme_id AND r.statu_id = b.statu_id) AS emir
         FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.statu_id IS NOT NULL`, [x]))!;
    const olcum = (kaynaklar: EmirsizKaynak[]) => sorguSay(async (db) => { const p = await kaynakPaylari(db, kaynaklar); return kaynaklar.map((y) => p(y)); });
    const kaynak = { ...b, serbest: '50' };
    const sepet = (await tx((db) => istasyonSepetleri(db, k, x, b.emir))).cikan.filter((s) => s.rezervPayi === true);
    const [[paylar], once] = await olcum([kaynak]);
    assert.deepEqual(paylar!.filter((p) => p.uretimEmriId === b.emir).map((p) => p.miktar), sepet.map((s) => binde(s.miktar)));
    assert.ok(sepet.length > 0);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 2)', [b.malzemeId, b.statuId, await emirAc(true)]);
    const konumId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE id <> $1 ORDER BY id LIMIT 1', [b.konumId]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 7, now())', [b.malzemeId, konumId, b.partiId, b.statuId]);
    const [[sonra], n] = await olcum([kaynak, { ...kaynak, konumId, serbest: '7' }]);
    assert.deepEqual([sonra!.length, n], [paylar!.length + 1, once]);
  });

  // 4843: her malzemenin hangi işin olduğu satırda yazar; ad ve no listelerin tamamı için bir kez okunur.
  const gonder = (malzemeId: number, uretimEmriId: number | null, miktar = '1') => tx(async (db) => (await teslimGonder(db, k, {
    malzemeId, miktar, statuId: null, uretimEmriId, kaynak: { konumId: (await sorguKabul(db)) }, hedef: { istasyonId: x }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
  })).teslim.id);
  const sorguKabul = async (db: Db) => (await db.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  test('teslim kutusu ve istek listesi emir no ile parça adını taşır, emirsizde alan gelmez; emir eklenince sorgu sayısı değişmez', async () => {
    const m = await kart('hammadde');
    await malKabul(m, '100');
    const kutu = (kisi: Kullanici) => sorguSay((db) => teslimKutusu(db, kisi));
    const istekler = () => sorguSay((db) => malzemeIstekleriListesi(db, k, { sayfa: 1, sayfaBoyu: 100, sirala: 'acilis', yon: 'azalan' }));
    const kimlik = async (emir: number) => ({
      emirNo: (await tx((db) => isMalzemeleri(db, k, x))).isler.find((y) => y.uretimEmriId === emir)!.emirNo,
      urunAd: (await o().sahip.tek<{ ad: string }>("SELECT c.kayit->'com'->>'ad' AS ad FROM uretim_emri e JOIN malzeme_katalog_karti c ON c.no = e.malzeme_no WHERE e.id = $1", [emir]))!.ad,
    });
    const ekle = async (): Promise<[number, number]> => { const e = await emirAc(true); return [e, await gonder(m, e)]; };
    const emirsiz = await gonder(m, null);
    const [e1, t1] = await ekle();
    // Kişi kendi gönderdiğini gelende görmez; iki liste iki kişiden okunur.
    const [ilk, n1] = await kutu(k);
    const [alanin, a1] = await kutu(alan);
    const [istekIlk, i1] = await istekler();
    const beklenen = await kimlik(e1);
    assert.ok(beklenen.urunAd.length > 0);
    for (const l of [alanin.gelenler, ilk.gonderdiklerim]) {
      const t = l.find((y) => y.id === t1)!, bos = l.find((y) => y.id === emirsiz)!;
      assert.deepEqual({ emirNo: t.emirNo, urunAd: t.urunAd }, beklenen);
      assert.deepEqual([Object.hasOwn(bos, 'emirNo'), Object.hasOwn(bos, 'urunAd')], [false, false], 'emirsizde uydurulmaz');
    }
    for (const l of [ilk.isteklerim, istekIlk.satirlar]) {
      const i = l.find((y) => y.uretimEmriId === e1)!;
      assert.deepEqual({ emirNo: i.emirNo, urunAd: i.urunAd }, beklenen);
    }
    const is = (await tx((db) => isMalzemeleri(db, k, x))).isler.find((y) => y.uretimEmriId === e1)!;
    assert.deepEqual({ emirNo: is.emirNo, urunAd: is.urunAd }, beklenen);
    for (let i = 0; i < 4; i += 1) await ekle();
    const [, n5] = await kutu(k);
    const [son, a5] = await kutu(alan);
    const [, i5] = await istekler();
    assert.equal(son.gelenler.length, alanin.gelenler.length + 4);
    assert.deepEqual([n5, a5, i5], [n1, a1, i1], 'teslim kutusu ve istek listesi');
  });

  test('istek, kişinin onayladığı miktar yazılacak miktar değilse yazılmaz; aynıysa ve verilmemişse yazılır', async () => {
    const e = await emirAc(true);
    const oku = async () => (await tx((db) => isMalzemeleri(db, k, x))).isler.find((y) => y.uretimEmriId === e)!;
    const m = (await oku()).malzemeler.find((y) => y.eksik)!;
    await o().sahip.sorgu("DELETE FROM stok_malzeme_istegi WHERE uretim_emri_id = $1", [e]);
    const eksik = Number(m.gereken) - Number(m.istasyonda) - Number(m.emreVerilen ?? 0);
    assert.ok(eksik > 0);
    const iste = (beklenenMiktar?: string) => tx((db) => isMalzemesiIste(db, k, {
      istasyonId: x, uretimEmriId: e, opNo: 10, malzemeId: m.malzemeId, kaynakKonumId: null, buEmrin: null, kaynakKimligi: randomUUID(), ...(beklenenMiktar === undefined ? {} : { beklenenMiktar }),
    }));
    const acik = async () => (await o().sahip.sorgu<{ miktar: string }>("SELECT miktar::text FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2", [e, m.malzemeId])).map((y) => Number(y.miktar));
    await assert.rejects(iste(String(eksik + 1)), /Miktar siz onaylarken değişti/);
    assert.deepEqual(await acik(), []);
    await iste(eksik.toFixed(3));
    assert.deepEqual(await acik(), [eksik]);
    await o().sahip.sorgu("DELETE FROM stok_malzeme_istegi WHERE uretim_emri_id = $1", [e]);
    await iste();
    assert.deepEqual(await acik(), [eksik]);
  });

  // 4868 G3: yolda gelen malzeme ikinci kez istenmez; yalnız bu emrin bu istasyona gelen teslimi sayılır.
  test('istek yolda geleni düşer; hepsi yoldaysa reddedilir, teslim reddedilince eksik geri gelir', async () => {
    const e = await emirAc(true), baska = await emirAc(true);
    await o().sahip.sorgu('DELETE FROM stok_malzeme_istegi WHERE uretim_emri_id = ANY($1::int[])', [[e, baska]]);
    const m = hm[2]!; // istasyonda hiç yok: 10 adet x 0,5
    const oku = async (emir = e) => (await tx((db) => isMalzemeleri(db, k, x))).isler.find((y) => y.uretimEmriId === emir)!.malzemeler.find((y) => y.malzemeId === m)!;
    const iste = (beklenenMiktar?: string) => tx((db) => isMalzemesiIste(db, k, {
      istasyonId: x, uretimEmriId: e, opNo: 10, malzemeId: m, kaynakKonumId: null, buEmrin: null, kaynakKimligi: randomUUID(), ...(beklenenMiktar === undefined ? {} : { beklenenMiktar }),
    }));
    const istenen = async () => (await o().sahip.sorgu<{ miktar: string }>('SELECT miktar::text FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [e])).map((y) => Number(y.miktar));
    const once = await oku();
    assert.deepEqual([once.gereken, once.istasyonda, Object.hasOwn(once, 'yolda')], ['5', '0', false]);
    await gonder(m, null, '1');
    await gonder(m, baska, '1');
    assert.equal(Object.hasOwn(await oku(), 'yolda'), false, 'emirsiz ve başka emrin teslimi sayılmaz');
    assert.equal((await oku(baska)).yolda, '1');
    await gonder(m, e, '1');
    const ikinci = await gonder(m, e, '1');
    assert.equal((await oku()).yolda, '2', 'iki teslim toplanır');
    // Yalnız serbest sayılır; işin kullanamayacağı malzeme yoldayken iyisi istenebilir.
    const kalite = (d: string) => o().sahip.sorgu('UPDATE stok_teslim SET kalite_durumu = $2 WHERE id = $1', [ikinci, d]);
    for (const d of ['karar_bekliyor', 'sartli', 'red']) {
      await kalite(d);
      assert.equal((await oku()).yolda, '1', d);
    }
    await kalite('serbest');
    await assert.rejects(iste('5'), /Miktar siz onaylarken değişti/);
    // İki kişi aynı anda basarsa tek istek açılır.
    await Promise.allSettled([iste('3'), iste('3')]);
    assert.deepEqual(await istenen(), [3]);
    await assert.rejects(iste('3'), /açık istek var/);
    await o().sahip.sorgu('DELETE FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [e]);
    const kalan = await gonder(m, e, '3');
    await assert.rejects(iste(), /malzemesi yolda; .*teslim alın/);
    assert.deepEqual(await istenen(), []);
    for (const id of [ikinci, kalan]) await tx((db) => teslimReddet(db, alan, id, { surum: 1, neden: 'ORN' }));
    await iste('4');
    assert.deepEqual(await istenen(), [4]);
  });

  test('günün bütün işlemlerine ulaşılır: ondan sonrası da listede', async () => {
    const m = await kart('hammadde');
    await malKabul(m, '50');
    for (let i = 0; i < 12; i += 1) await gonder(m, null);
    assert.ok((await tx((db) => sonIslemlerim(db, k))).islemler.length > 10);
  });

  // 4698: istasyon sepeti ve teslim kutusu, satırların emirleri için bir parçanın stok miktarını okur; okuma emir sayısıyla büyümez.
  test('parça birimleri salt okunur okumada tek seferde çözülür', async () => {
    const emirler = [await emirAc(false), await emirAc(false), await emirAc(false), await emirAc(false)];
    const say = (l: number[]) => sorguSay(async (db) => { await db.sorgu('SET TRANSACTION READ ONLY'); return emirlerinParcaBirimleri(db, l); });
    const [bir, n1] = await say(emirler.slice(0, 1));
    const [dort, n4] = await say(emirler);
    assert.deepEqual([bir.size, dort.size], [1, 4]);
    assert.equal(n4, n1, `1 emirde ${String(n1)}, 4 emirde ${String(n4)} sorgu`);
  });
  test('parça olmayan malzemenin satırı stok birimini taşır; adetle izlenen kartta birim gelmez', async () => {
    const [cubuk, civata] = [await kart('hammadde'), await kart('hammadde')];
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '\"Adet\"') WHERE no = $1", [civata]);
    const satir = (malzemeId: number) => ({ malzemeId, statuId: null, uretimEmriId: null });
    assert.deepEqual(await tx((db) => satirlariOlc(db, [satir(cubuk), satir(civata)])), [{ ...satir(cubuk), birim: 'kg' }, satir(civata)]);
  });

  // 4822: ayrılanı sıfırlanmış, açık eksili emirler: parçası lotta durur, partisiz satırda eksidedir.
  test('açık eksili emirler artınca bölmenin sorgu sayısı değişmez', async () => {
    const malzemeId = await kart('hammadde');
    const statuId = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('TKS', 'OP 20', 'tks-op20', '#2F6FDE', 'HM') RETURNING id"))!.id;
    const parti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-TKS2', $2) RETURNING id", [malzemeId, k.id]))!.id;
    const konumId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [x]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 50, now())', [malzemeId, konumId, parti, statuId]);
    const bol = async (): Promise<[number, number]> => {
      const [satirlar, n] = await sorguSay(async (db) => emirsizSatirlariBol(db, (await konumdakiSerbest(db, konumId)).filter((s) => s.malzemeId === malzemeId)));
      return [satirlar.filter((s) => s.rezervPayi === true).length, n];
    };
    const eksiliEmir = async (): Promise<void> => {
      const e = await emirAc(true);
      for (const [partiId, kaynak, hedef] of [[parti, 'karar_bekliyor', 'serbest'], [null, 'serbest', 'karar_bekliyor']] as const) {
        await o().sahip.sorgu(
          `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu)
             VALUES ('transfer', $1, $2, $2, 2, $3, $4, $5, $6, $7, $7, $8, $9) RETURNING id),
           f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $3) RETURNING id)
           INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [malzemeId, konumId, k.id, e, partiId, partiId === null ? null : 'kisi', statuId, kaynak, hedef]);
      }
      await o().sahip.sorgu(
        `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, NULL, $3, -2, now())
         ON CONFLICT ON CONSTRAINT stok_bakiye_tek DO UPDATE SET miktar = stok_bakiye.miktar - 2`, [malzemeId, konumId, statuId]);
    };
    await eksiliEmir();
    const [ilk, eksili] = await bol();
    assert.equal(ilk, 1);
    for (let i = 0; i < 4; i += 1) await eksiliEmir();
    assert.deepEqual(await bol(), [5, eksili], '5 eksili emrin payı aynı sayıda sorguyla');
  });

  test('şartlı satırları emirlere bölmenin sorgu sayısı emir ve satırla artmaz; şartlı satır yoksa ek sorgu atılmaz', async () => {
    const statuId = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('TKS', 'OP 10', 'tks-sartli', '#2F6FDE', 'HM') RETURNING id"))!.id;
    const konumId = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [x]))!.id;
    const malzemeId = await kart('hammadde');
    const satirAc = async (kalite: 'serbest' | 'sartli'): Promise<number> => {
      const parti = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int AS id', [malzemeId, `ORN-LOT-SRT-${String(sira += 1)}`, k.id]))!.id;
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, 50, now())', [malzemeId, konumId, parti, statuId, kalite]);
      return parti;
    };
    const emirParcasi = async (parti: number): Promise<void> => {
      await o().sahip.sorgu(
        `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu)
           VALUES ('transfer', $1, $2, $2, 2, $3, $4, $5, 'kisi', $6, $6, 'karar_bekliyor', 'sartli') RETURNING id),
         f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $3) RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [malzemeId, konumId, k.id, await emirAc(true), parti, statuId]);
    };
    const bol = async (): Promise<[number, number]> => {
      const [satirlar, n] = await sorguSay(async (db) => emirsizSatirlariBol(db, (await konumdakiSerbest(db, konumId)).filter((s) => s.malzemeId === malzemeId)));
      return [satirlar.filter((s) => s.rezervPayi === true && s.kaliteDurumu === 'sartli').length, n];
    };
    await satirAc('serbest');
    const [, yokken] = await bol();
    const parti = await satirAc('sartli');
    await emirParcasi(parti);
    const [bir, once] = await bol();
    assert.equal(bir, 1);
    assert.ok(once - yokken <= 4, `şartlı satırsız ${String(yokken)}, şartlıyla ${String(once)} sorgu`);
    for (let i = 0; i < 3; i += 1) await emirParcasi(parti);
    await emirParcasi(await satirAc('sartli'));
    assert.deepEqual(await bol(), [5, once], '5 emir, 2 satır aynı sayıda sorguyla');
  });
});
