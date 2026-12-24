import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { partiIziCevabi, sonPartilerCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { HareketCevabi, PartiIziCevabi, RefakatPartisiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { uretimSayimiYansit } from './servis.ts';
import { sonPartiler } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4927 (ST-2): üretilen partiden malzemesine geri iz ve bunun tersi. Düşüm yazıldığı emirde kalır; bölünen, birleşen ve devredilen parçada
// malzeme başka emirden okunur. İki yön hep birlikte sınanır: geri izde görünen lotun ileri izinde o parti vardır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.cikis', 'stok.geri-al', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

interface Cevap<T = unknown> { durum: number; govde: T }

describe('stok: üretilen partinin malzemesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let denemeProjeId = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let sira = 0;
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['PIZ-DNM-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'PIZ-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`piz-dnm-${sira}`, tur, sira, JSON.stringify({ id: `piz-dnm-${sira}`, com: { ad: `Parti izi deneme ${sira}` } }), kisiler.get('yonetici')],
    );
    return r!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`PIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`PIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`PMK${sira}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  const malKabul = async (malzemeId: number, miktar: string, dokumNo: string | null = null): Promise<{ id: number; lot_no: string }> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, ...(dokumNo === null ? {} : { parti: { dokumNo, tedarikciPartiNo: `TP-${dokumNo}`, sertifikaNo: `S-${dokumNo}` } }) }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
  };
  const iz = async (partiId: number) => {
    const c = await istek('depo', 'GET', `/stok/partiler/${partiId}/iz`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return partiIziCevabi.parse(c.govde);
  };

  // Adımsız emir: üretim girişi elle yazılabilir.
  async function basitEmir(): Promise<number> {
    const { id } = await istasyon();
    return (await o().sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-1', 'Deneme', 10, $1, $2) RETURNING id", [id, kisiler.get('yonetici')]))!.id;
  }
  // Rotalı emir (bölünme ve birleşme yalnız onda vardır); hm verilirse adım onu tüketir.
  async function emirAc(mm: number, hm: number, makine: number): Promise<number> {
    sira += 1;
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`PT-${sira}`]))!.id;
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', $3, 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici'), `Z${String.fromCharCode(65 + (sira % 26))}`]))!.id;
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
      }],
    }))).uretimEmriId;
  }
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const cikis = async (malzemeId: number, partiId: number, miktar: string, uretimEmriId: number, cikisNedeni: 'uretime_sarf' | 'fire' = 'uretime_sarf'): Promise<number> => {
    const c = await istek<HareketCevabi>('depo', 'POST', '/stok/cikis', { malzemeId, konumId: await kabulKonumu(), partiId, miktar, cikisNedeni, uretimEmriId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  const geriAl = async (hareketId: number): Promise<void> => {
    const c = await istek('depo', 'POST', `/stok/hareketler/${hareketId}/geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const uretimGirisi = async (uretimEmriId: number, malzemeId: number, miktar: string): Promise<{ hareketId: number; partiId: number }> => {
    const c = await istek<HareketCevabi>('depo', 'POST', '/stok/uretim-girisi', { uretimEmriId, malzemeId, miktar });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2', [malzemeId, uretimEmriId]);
    return { hareketId: c.govde.hareketIdler[0]!, partiId: p!.id };
  };
  // Fişe bağlanma denetimi bu kayıtlarda aranmaz: iz yalnız hareketin kendisini okur.
  const hareketKaydi = async (sql: string, p: unknown[]): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu(sql, p);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
  };
  // Rotalı emirde giriş sayımla olur; sayım burada sınanmaz, girişin kaydı doğrudan yazılır.
  const girisKaydi = async (uretimEmriId: number, malzemeId: number): Promise<number> => {
    const parti = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id::int', [malzemeId, `PIZ-UP-${uretimEmriId}`, uretimEmriId, kisiler.get('depo')]))!.id;
    await hareketKaydi(
      `INSERT INTO stok_hareketi (tur, malzeme_id, miktar, parti_id, parti_secimi, hedef_konum_id, giris_kaynagi, uretim_emri_id, kisi_id)
       VALUES ('giris', $1, 2, $2, 'giris', (SELECT id FROM stok_konum WHERE kod = 'URETIM'), 'uretim', $3, $4)`, [malzemeId, parti, uretimEmriId, kisiler.get('depo')]);
    return parti;
  };
  const ozet = (l: PartiIziCevabi) => (l.yapildigi ?? []).map((x) => [x.partiId, x.miktar, x.kaynak, x.kart]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_parti_izi');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.PARTIIZI', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('kartsız akış: emre düşülen lotlar; fire ve geri alınan düşüm yok, kısmi düzeltme net; iki yön tutar', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const e = await basitEmir();
    const [a, b, c, d] = [await malKabul(hm, '10', 'DK-1'), await malKabul(hm, '10', 'DK-2'), await malKabul(hm, '10', 'DK-3'), await malKabul(hm, '10', 'DK-4')];
    await geriAl(await cikis(hm, a.id, '5', e));
    await cikis(hm, a.id, '4', e);
    await cikis(hm, a.id, '1', e, 'fire');
    await cikis(hm, b.id, '2', e);
    await cikis(hm, c.id, '3', e, 'fire');
    await geriAl(await cikis(hm, d.id, '3', e));
    const { partiId, hareketId } = await uretimGirisi(e, mm, '6');

    const l = await iz(partiId);
    assert.deepEqual(ozet(l), [[a.id, '4', 'emir', false], [b.id, '2', 'emir', false]]);
    const ilk = l.yapildigi![0]!;
    assert.deepEqual([ilk.lotNo, ilk.dokumNo, ilk.tedarikciPartiNo, ilk.sertifikaNo, ilk.malzemeId], [a.lot_no, 'DK-1', 'TP-DK-1', 'S-DK-1', hm]);
    const emirNo = (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e]))!.no;
    assert.equal(ilk.emirNo, emirNo);
    assert.deepEqual(l.emirNolari, [{ id: e, emirNo }]);

    const ileri = await iz(a.id);
    assert.equal(ileri.yapildigi, null, 'satın alınan partide bölüm yok');
    assert.deepEqual(ileri.emirCiktilari.map((x) => [x.partiId, x.emirId, x.emirNo, x.eldeki]), [[partiId, e, emirNo, '6']]);
    assert.equal(ileri.emirCiktilariKesildi, false);
    assert.deepEqual((await iz(c.id)).emirCiktilari, [], 'yalnız hurdaya çıkan lot üründe değildir');
    assert.deepEqual((await iz(d.id)).emirCiktilari, [], 'düşümü geri alınan lot üründe değildir');

    // Üretim girişi geri alınınca üretilmiş parça yoktur: lotun izinde görünmez, malzemenin listesinde işaretli kalır.
    await geriAl(hareketId);
    assert.deepEqual((await iz(a.id)).emirCiktilari, []);
    const son = sonPartilerCevabi.parse((await istek('depo', 'GET', `/stok/malzemeler/${mm}/son-partiler?uretilen=1`)).govde).partiler;
    assert.deepEqual(son.map((x) => [x.partiId, x.uretim]), [[partiId, { emirId: e, emirNo, geriAlindi: true }]]);
  });

  test('düşümü olmayan emirde liste boştur; lotsuz düşüm miktarıyla görünür', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const e = await basitEmir();
    const { partiId } = await uretimGirisi(e, mm, '1');
    assert.deepEqual((await iz(partiId)).yapildigi, []);
    await hareketKaydi("INSERT INTO stok_hareketi (tur, malzeme_id, miktar, kaynak_konum_id, cikis_nedeni, uretim_emri_id, kisi_id) VALUES ('cikis', $1, 2, $2, 'uretime_sarf', $3, $4)",
      [hm, await kabulKonumu(), e, kisiler.get('depo')]);
    const [satir] = (await iz(partiId)).yapildigi!;
    assert.deepEqual([satir?.partiId, satir?.lotNo, satir?.miktar, satir?.malzemeId], [null, null, '2', hm]);
  });

  test('parçanın kendi lotu yapıldığı malzeme sayılmaz; hareketi çok olan lotun ilk emri kaybolmaz; 200 partiyi aşan liste kesildiğini söyler', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const [ilk, kalabalik] = [await basitEmir(), await basitEmir()];
    const lot = await malKabul(hm, '10');
    await cikis(hm, lot.id, '1', ilk);
    const { partiId } = await uretimGirisi(ilk, mm, '1');
    const dus = `INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, miktar, kaynak_konum_id, cikis_nedeni, uretim_emri_id, kisi_id)
      SELECT 'cikis', $1, $2, 'kisi', 1, (SELECT id FROM stok_konum WHERE kod = 'KABUL'), 'uretime_sarf', $3, $4 FROM generate_series(1, $5::int)`;
    await hareketKaydi(dus, [mm, partiId, ilk, kisiler.get('depo'), 1]);
    assert.deepEqual(ozet(await iz(partiId)), [[lot.id, '1', 'emir', false]]);

    await hareketKaydi(dus, [hm, lot.id, kalabalik, kisiler.get('depo'), 501]);
    const ileri = await iz(lot.id);
    assert.deepEqual([ileri.emirCiktilari.map((x) => x.partiId), ileri.emirCiktilariKesildi], [[partiId], false], 'emirler son 500 hareketten okunmaz');

    await hareketKaydi(
      `WITH e AS (INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) SELECT 'P-1', 'Deneme', 1, u.istasyon_id, $3 FROM uretim_emri u, generate_series(1, 200) WHERE u.id = $2 RETURNING id),
         p AS (INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) SELECT $1, 'PIZ-COK-' || id, id, $3 FROM e RETURNING id, uretim_emri_id),
         g AS (INSERT INTO stok_hareketi (tur, malzeme_id, miktar, parti_id, parti_secimi, hedef_konum_id, giris_kaynagi, uretim_emri_id, kisi_id)
               SELECT 'giris', $1, 1, id, 'giris', (SELECT id FROM stok_konum WHERE kod = 'URETIM'), 'uretim', uretim_emri_id, $3 FROM p)
       INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, miktar, kaynak_konum_id, cikis_nedeni, uretim_emri_id, kisi_id)
       SELECT 'cikis', $4, $5, 'kisi', 1, (SELECT id FROM stok_konum WHERE kod = 'KABUL'), 'uretime_sarf', id, $3 FROM e`, [mm, kalabalik, kisiler.get('depo'), hm, lot.id]);
    const cok = await iz(lot.id);
    assert.deepEqual([cok.emirCiktilari.length, cok.emirCiktilariKesildi], [200, true]);
  });

  test('bölünen ve birleşen emir: düşüm öteki emirde kalsa da lot görünür, iki yön tutar; başka ürünü üreten üst emir karışmaz', async () => {
    const [mm, hm, montaj] = [await kart('mamul'), await kart('hammadde'), await kart('mamul')];
    const { makine } = await istasyon();
    const [ust, kol, katilan, ayri, ana] = [await emirAc(mm, hm, makine), await emirAc(mm, hm, makine), await emirAc(mm, hm, makine), await emirAc(mm, hm, makine), await emirAc(montaj, hm, makine)];
    const lotlar = [];
    for (const [i, e] of [ust, kol, katilan, ayri, ana].entries()) {
      const lot = await malKabul(hm, '5', `BB-${i}`);
      await cikis(hm, lot.id, '2', e);
      lotlar.push(lot.id);
    }
    const [lUst, lKol, lKatilan, , lAna] = lotlar as [number, number, number, number, number];
    const parti = await girisKaydi(kol, mm);
    // kol üstten bölünmüş, katilan kola birleşmiş, üst de montaj emrinin altında (ürünü başka).
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [kol, ust]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [katilan, kol]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [ust, ana]);
    assert.deepEqual(ozet(await iz(parti)), [[lKol, '2', 'emir', false], [lKatilan, '2', 'birlesen', false], [lUst, '2', 'ust', false]]);
    for (const [ad, lot, beklenen] of [['üst', lUst, [parti]], ['kol', lKol, [parti]], ['katılan', lKatilan, [parti]], ['ayrı emir', lotlar[3]!, []], ['montaj', lAna, []]] as const) {
      const l = await iz(lot);
      assert.deepEqual(l.emirCiktilari.map((x) => x.partiId), beklenen, ad);
      if (beklenen.length > 0) assert.ok(l.emirler.includes(kol), `${ad}: sevki izlenen emirler ürünün emrini de taşır`);
    }
  });

  test('kartlı akış: kartın lotu önce gelir, kart dışı düşüm gizlenmez; düşümü yazılmamış kart lotunda miktar yok; iptal kartın lotu gelmez', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine);
    const ilkAdim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e]))!.id;
    const [disi, lot, iptal] = [await malKabul(hm, '9', 'KT-0'), await malKabul(hm, '10', 'KT-1'), await malKabul(hm, '10', 'KT-2')];
    const ac = async (l: { lot_no: string }) => (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${l.lot_no}` })).govde.refakat;
    const [r, r2] = [await ac(lot), await ac(iptal)];
    const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '10', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' })).durum, 200);
    await cikis(hm, disi.id, '1', e);
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: ilkAdim, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: '3', refakatPartisiId: r.id }));
    const urun = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 AND refakat_partisi_id = $2', [mm, r.id]))!.id;
    assert.deepEqual(ozet(await iz(urun)), [[lot.id, '3', 'emir', true], [disi.id, '1', 'emir', false]]);
    const ileri = await iz(lot.id);
    assert.deepEqual([ileri.ciktilar.map((x) => x.partiId), ileri.emirCiktilari], [[urun], []], 'kartın çıktısı iki kez yazılmaz');
    assert.deepEqual((await iz(disi.id)).emirCiktilari.map((x) => x.partiId), [urun], 'kart dışından karışan lotun izi de ürüne varır');

    // Ürünün kartına birleşen kart: lotu bağlı ama düşümü yok. İptal edilince gelmez.
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $2, birlesme_zamani = now() WHERE id = $1', [r2.id, r.id]);
    assert.deepEqual(ozet(await iz(urun)), [[iptal.id, null, 'emir', true], [lot.id, '3', 'emir', true], [disi.id, '1', 'emir', false]]);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now() WHERE id = $1", [r2.id, kisiler.get('depo')]);
    assert.deepEqual(ozet(await iz(urun)).map((x) => x[0]), [lot.id, disi.id]);
  });

  test('parçası başka partiye geçen lot: devredilen partide kaynak emrin düşümü de görünür, iki yön tutar', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const { makine } = await istasyon();
    const [eski, yeni] = [await emirAc(mm, hm, makine), await emirAc(mm, hm, makine)];
    const [a, b] = [await malKabul(hm, '5', 'DV-1'), await malKabul(hm, '5', 'DV-2')];
    await cikis(hm, a.id, '2', eski);
    await cikis(hm, b.id, '1', yeni);
    const kaynak = await girisKaydi(eski, mm);
    const hedef = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id::int", [mm, `PIZ-DV-${sira}`, yeni, kisiler.get('depo')]))!.id;
    const uretim = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'URETIM'"))!.id;
    await hareketKaydi("INSERT INTO stok_hareketi (tur, malzeme_id, miktar, parti_id, parti_secimi, hedef_parti_id, kaynak_konum_id, hedef_konum_id, kisi_id) VALUES ('transfer', $1, 2, $2, 'kisi', $3, $4, $4, $5)",
      [mm, kaynak, hedef, uretim, kisiler.get('depo')]);
    assert.deepEqual(ozet(await iz(hedef)), [[b.id, '1', 'emir', false], [a.id, '2', 'devir', false]]);
    assert.deepEqual((await iz(a.id)).emirCiktilari.map((x) => x.partiId).sort((x, y) => x - y), [kaynak, hedef]);
    assert.deepEqual((await iz(b.id)).emirCiktilari.map((x) => x.partiId), [hedef], 'yeni emrin lotu eski partiye yazılmaz');
    // Devir geri alınınca parça kaynağına döner: iki yönde de iz kalmaz.
    await hareketKaydi(`INSERT INTO stok_hareketi (tur, malzeme_id, miktar, parti_id, parti_secimi, hedef_parti_id, kaynak_konum_id, hedef_konum_id, kisi_id, geri_alinan_id)
      SELECT 'geri_alma', malzeme_id, miktar, hedef_parti_id, 'kisi', parti_id, hedef_konum_id, kaynak_konum_id, kisi_id, id FROM stok_hareketi WHERE tur = 'transfer' AND hedef_parti_id = $1`, [hedef]);
    assert.deepEqual(ozet(await iz(hedef)), [[b.id, '1', 'emir', false]]);
    assert.deepEqual((await iz(a.id)).emirCiktilari.map((x) => x.partiId), [kaynak]);
  });

  test('son partiler: üretilenler yalnız istenince gelir; satın alma ve Malzeme 360 okuması değişmez', async () => {
    const mm = await kart('mamul');
    const e = await basitEmir();
    const { partiId } = await uretimGirisi(e, mm, '1');
    const alinan = await malKabul(mm, '2', 'SP-1');
    const oku = async (ek: string) => sonPartilerCevabi.parse((await istek('depo', 'GET', `/stok/malzemeler/${mm}/son-partiler${ek}`)).govde).partiler;
    assert.deepEqual((await oku('')).map((x) => [x.partiId, x.uretim]), [[alinan.id, undefined]]);
    assert.deepEqual((await oku('?uretilen=1')).map((x) => [x.partiId, x.uretim?.geriAlindi]), [[partiId, false]]);
    assert.deepEqual((await o().vt.tx((db) => sonPartiler(db, mm))).map((x) => x.partiId), [alinan.id]);
    assert.equal((await istek('operator', 'GET', `/stok/malzemeler/${mm}/son-partiler?uretilen=1`)).durum, 403);
  });
});
