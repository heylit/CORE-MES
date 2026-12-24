import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

// 4967 RT-1: depodaki statülü miktar ile emirlere göre süreçte bekleyen miktar aynı satırda; hesap sunucudadır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
type Satir = StatuluKarsilastirmaCevabi['satirlar'][number];

describe('4967 statülü stok ile emirlerin karşılaştırması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let konumId = 0;
  let hurdaNedeni = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KRM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`KRI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KRMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  let urunNo = 0;
  let rev = 0;
  // Her test kendi ürünüyle çalışır: rota OP 10, 20, 30 (yürürlükte).
  async function urunKur(oplar: readonly number[] = [10, 20, 30]): Promise<void> {
    sayac += 1;
    urunNo = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'KR-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`kr-dnm-${sayac}`, sayac, JSON.stringify({ id: `kr-dnm-${sayac}`, com: { ad: 'Deneme mamul', birim: 'adet' } }), yoneticiId]))!.no;
    rev = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urunNo, yoneticiId]))!.id;
    for (const [i, op] of oplar.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [urunNo, op, rev]);
      await o().sahip.sorgu('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6)', [rev, urunNo, op, i + 1, tipId, `Adım ${op}`]);
    }
  }
  const statuEkle = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, $2, $3, '#112233', 'YM') RETURNING id", [String(urunNo), `OP ${op} çıktısı`, `${urunNo}-o${op}`]))!.id;
  const stokKoy = async (statuId: number, miktar: string, kalite = 'serbest'): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())", [urunNo, konumId, statuId, kalite, miktar]);
  };
  const ac = async (adet: number, rotasiz = false): Promise<number> => {
    const makineler = [await makine(), await makine(), await makine()];
    // Rotasız emrin açılış ucu adımsız açar; test aynı adımları revizyonsuz yazar.
    const revizyon = (rotasiz ? null : rev) as number;
    return (await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }))).uretimEmriId;
  };
  // Adımı başlatır, sayar ve istenirse bitirir (ilk parça kararı onaylanır).
  const isle = async (id: number, saglam: number, secim: { hurda?: number; bitir?: boolean } = {}): Promise<void> => {
    const op = kim('operator');
    await tx((db) => emirBaslat(db, op, id));
    await tx((db) => emirSayim(db, op, id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    if (saglam > 1) await tx((db) => emirSayim(db, op, id, { tur: 'saglam', adet: saglam - 1 }));
    if (secim.hurda) await tx((db) => emirSayim(db, op, id, { tur: 'hurda', adet: secim.hurda!, hurdaNedeniId: hurdaNedeni }));
    if (secim.bitir !== false) await tx((db) => emirBitir(db, op, id));
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const oku = async (ad = 'yonetici'): Promise<StatuluKarsilastirmaCevabi> => {
    const c = await istek<StatuluKarsilastirmaCevabi>(ad, 'GET', '/stok/statulu-karsilastirma');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const satir = async (op: number, ad?: string): Promise<Satir | undefined> => (await oku(ad)).satirlar.find((s) => s.malzemeId === urunNo && s.opNo === op);
  before(async () => {
    ortam = await testVeritabaniKur('stok_karsilastirma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('KR.PROJE', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KR-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KR-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    hurdaNedeni = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KR-H', 'Deneme nedeni', 900) RETURNING id"))!.id;
    const depo = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM stok_depo ORDER BY id LIMIT 1'))!.id;
    konumId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, 'KR-Z', 'depo_zemini', 'Deneme zemin') RETURNING id", [depo]))!.id;
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
  });
  after(async () => {
    await ortam?.kaldir();
  });

  test('depodaki miktar ile emrin bekleyeni aynı satırda; red sayılmaz, karar bekleyen sayılır ve ayrıca yazılır; hurda düşülür', async () => {
    await urunKur();
    const s10 = await statuEkle(10);
    await stokKoy(s10, '5'); await stokKoy(s10, '2', 'karar_bekliyor'); await stokKoy(s10, '4', 'red');
    const id = await ac(10);
    await isle(id, 9, { hurda: 1 });
    const s = await satir(10);
    assert.deepEqual([s?.depoda, s?.emirlere, s?.fark, s?.kararBekleyen, s?.sahipsiz, s?.birim, s?.statuler], ['7', '9', '-2', '2', '5', 'adet', ['OP 10 çıktısı']]);
    assert.deepEqual(s?.emirler.map((e) => [e.id, e.miktar]), [[id, '9']]);
    await isle(id, 4, { bitir: false });
    assert.equal((await satir(10))?.emirlere, '5', 'sonraki adımın sağlam sayacı düşülür');
    await o().sahip.sorgu('DELETE FROM recete_rota_statu WHERE kaynak_adim = $1', [`${urunNo}-o20`]);
    const s20 = await satir(20);
    assert.deepEqual([s20?.depoda, s20?.emirlere, s20?.fark, s20?.sahipsiz, s20?.statuler], [null, '4', null, null, []], 'statüsü olmayan adımın deposu tutulmaz');
    await statuEkle(20);
    assert.deepEqual([(await satir(20))?.depoda, (await satir(20))?.fark], ['0', '-4'], 'statüsü açılmış, stoğu olmayan adımda depo sıfırdır');
  });

  // Ham madde ilk istasyondadır; sayım onu statüye kendisi taşır, karşılaştırılan miktar stoğun yazdığıdır.
  const hamAc = async (tur = 'hammadde', birim = 'kg'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $5, 'KR-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`kr-ham-${sayac}`, sayac, JSON.stringify({ id: `kr-ham-${sayac}`, com: { ad: 'Deneme girdi', birim } }), yoneticiId, tur]))!.no;
  };
  const girdiKoy = async (id: number, ham: number, birAdet: string, stok: string): Promise<void> => {
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar)
      SELECT id, $2, $3 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10`, [id, ham, birAdet]);
    await o().sahip.sorgu(`WITH k AS (
        INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT z.depo_id, 'KR-IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_konum z, uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id
         WHERE z.id = $2 AND i.uretim_emri_id = $1 AND i.op_no = 10 RETURNING id)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $3, id, 'serbest', $4, now() FROM k`, [id, konumId, ham, stok]);
  };
  const malzemeSatiri = async (malzeme: number, op: number): Promise<(string | null | undefined)[]> => {
    const s = (await oku()).satirlar.find((x) => x.malzemeId === malzeme && x.opNo === op);
    return [s?.depoda, s?.emirlere, s?.fark];
  };
  const dagit = async (id: number, adetler: number[]): Promise<void> => {
    const c = await istek('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: await surum(id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  test('parça başı 5 kg taşıyan emirde emir tarafı da kg yazılır; partiye bölününce değişmez', async () => {
    await urunKur();
    await statuEkle(10);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    const hamSatiri = async () => (await oku()).satirlar.find((s) => s.malzemeId === ham && s.opNo === 10);
    const s = await hamSatiri();
    assert.deepEqual([s?.depoda, s?.emirlere, s?.fark, s?.birim, s?.emirler.map((e) => e.miktar)], ['45', '45', '0', 'kg', ['45']]);
    await dagit(id, [6, 3]);
    const p = await hamSatiri();
    assert.deepEqual([p?.fark, p?.emirler.map((e) => e.miktar)], ['0', ['30', '15']]);
  });

  test('aynı adımda iki malzeme iki satırdır, birimleri toplanmaz', async () => {
    await urunKur();
    const s10 = await statuEkle(10);
    const id = await ac(9), ham = await hamAc(), eski = await hamAc('hammadde', 'adet');
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '7', now())", [eski, konumId, s10]);
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(eski, 10)], [['45', '45', '0'], ['7', '0', '7']]);
  });

  test('küsuratlı kg fark göstermez: sonraki adım sürerken ve üç partiye bölününce', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '0.3333', '10');
    await isle(id, 9);
    await isle(id, 4, { bitir: false });
    assert.deepEqual(await malzemeSatiri(ham, 10), ['1.666', '1.666', '0']);
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const bolunen = await ac(9), ham2 = await hamAc();
    await girdiKoy(bolunen, ham2, '0.3334', '10');
    await isle(bolunen, 9);
    await dagit(bolunen, [4, 4, 1]);
    assert.deepEqual(await malzemeSatiri(ham2, 10), ['3.001', '3.002', '0']);
  });

  test('sonraki adım sürerken hurdaya ayrılan parça önceki adımdan düşer', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    await isle(id, 4, { hurda: 2, bitir: false });
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [['15', '15', '0'], ['20', '20', '0']]);
  });

  test('ilk parçası karar bekleyen adımda da iki taraf eşittir', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    await tx((db) => emirBaslat(db, kim('operator'), id));
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [['40', '40', '0'], ['5', '5', '0']]);
  });

  test('emre elle verilen girdi eksik sayılmaz, miktarı satırda yazar; gerçek eksik görünür', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    const konum = (await o().sahip.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE malzeme_id = $1', [ham]))!.id;
    const c = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: ham, konumId: konum, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const oku2 = async (op: number) => {
      const s = (await oku()).satirlar.find((x) => x.malzemeId === ham && x.opNo === op);
      return [s?.depoda, s?.emirlere, s?.fark, s?.elleVerilen];
    };
    const eksilt = (miktar: string) => o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - $2 WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [ham, miktar]);
    await tx((db) => emirBaslat(db, kim('operator'), id));
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 5 }));
    assert.deepEqual(await oku2(10), ['25', '25', '0', null], 'elle verilen henüz sayıma girmedi');
    await eksilt('2');
    assert.deepEqual(await oku2(10), ['23', '25', '-2', null], 'gerçek eksik elle verilene yazılmaz');
    await eksilt('-2');
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 3 }));
    await eksilt('2');
    assert.deepEqual(await oku2(10), ['33', '40', '-2', '5'], 'yalnız sayıma giren kısım düşülür');
    await eksilt('-2');
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => emirBitir(db, kim('operator'), id));
    assert.deepEqual(await oku2(10), ['35', '45', '0', '10']);
    await eksilt('2');
    assert.deepEqual(await oku2(10), ['33', '45', '-2', '10']);
    await eksilt('-2');
    await dagit(id, [5, 4]);
    assert.deepEqual(await oku2(10), ['35', '45', '0', '10'], 'partiye bölününce elle verilen ana emirde kalır');
  });

  test('elle verilen girdi, parça sonraki adıma geçerken de eksik sayılmaz', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    const konum = (await o().sahip.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE malzeme_id = $1', [ham]))!.id;
    assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: ham, konumId: konum, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: id })).durum, 200);
    await isle(id, 9);
    await isle(id, 4, { bitir: false });
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [['15', '25', '0'], ['20', '20', '0']]);
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 5 }));
    assert.deepEqual([(await malzemeSatiri(ham, 10))[2], (await malzemeSatiri(ham, 20))[2]], [undefined, '0']);
    await tx((db) => emirBitir(db, kim('operator'), id));
    assert.equal((await malzemeSatiri(ham, 20))[2], '0');
  });

  // Hurda sağlamdan sonra sayılırsa elle verilen hurdaya gider (bekleyen parça yok), önce sayılırsa sağlama; iki sırada da gerçek eksik görünür.
  test('elle verilen hurdaya giderse de gerçek eksik görünür: iki sayım sırası, sonraki adımın hurdası', async () => {
    const kur = async (): Promise<{ id: number; ham: number }> => {
      await urunKur();
      await statuEkle(10); await statuEkle(20);
      const id = await ac(9), ham = await hamAc();
      await girdiKoy(id, ham, '5', '45');
      const konum = (await o().sahip.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE malzeme_id = $1', [ham]))!.id;
      assert.equal((await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: ham, konumId: konum, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: id })).durum, 200);
      return { id, ham };
    };
    const say = (id: number, tur: 'saglam' | 'hurda', adet: number) =>
      tx((db) => emirSayim(db, kim('operator'), id, tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: hurdaNedeni }));
    const farklar = async (ham: number) => (await oku()).satirlar.filter((x) => x.malzemeId === ham).map((x) => [x.opNo, x.fark, x.elleVerilen]);
    // Statülerin birinden 2 kg gerçekten eksilir; sonra yerine konur.
    const eksikken = async (ham: number) => {
      const b = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 2 ORDER BY statu_id LIMIT 1', [ham]))!.id;
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 2 WHERE id = $1', [b]);
      const f = await farklar(ham);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 2 WHERE id = $1', [b]);
      return f;
    };

    const a = await kur();
    await isle(a.id, 7, { hurda: 2 });
    assert.deepEqual([await farklar(a.ham), await eksikken(a.ham)], [[[10, '0', null]], [[10, '-2', null]]], 'önce sağlam, sonra hurda');

    const b = await kur();
    await tx((db) => emirBaslat(db, kim('operator'), b.id));
    await say(b.id, 'hurda', 2);
    await say(b.id, 'saglam', 1);
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, b.id, 'onay'));
    await say(b.id, 'saglam', 6);
    await tx((db) => emirBitir(db, kim('operator'), b.id));
    assert.deepEqual([await farklar(b.ham), await eksikken(b.ham)], [[[10, '0', '10']], [[10, '-2', '10']]], 'önce hurda, sonra sağlam');

    const c = await kur();
    await isle(c.id, 9);
    await isle(c.id, 7, { bitir: false });
    assert.deepEqual(await farklar(c.ham), [[10, '0', '10'], [20, '0', null]]);
    await say(c.id, 'hurda', 2);
    assert.deepEqual([await farklar(c.ham), await eksikken(c.ham)], [[[20, '0', null]], [[20, '-2', null]]], 'sonraki adımın hurdası elle verileni tüketti');
  });

  test('yeniden işleme adımı açıkken ve bitince parça önceki adımın çıktısı sayılır', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const id = await ac(9), ham = await hamAc(), yok = [undefined, undefined, undefined];
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    const c = await istek('planlama', 'POST', `/adimli-emirler/${id}/ek-adim`, { surum: await surum(id), oncekiOpNo: 10, opNo: 15, tur: 'rework', ad: 'Yeniden işleme',
      operasyonTipiId: tipId, kaynak: { tur: 'makine', id: await makine() }, ayarSuresiDk: null, birimSureDk: '1', terminGun: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await isle(id, 4, { bitir: false });
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [['45', '45', '0'], yok]);
    await tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 5 }));
    await tx((db) => emirBitir(db, kim('operator'), id));
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [['45', '45', '0'], yok]);
    await isle(id, 9);
    assert.deepEqual([await malzemeSatiri(ham, 10), await malzemeSatiri(ham, 20)], [yok, ['45', '45', '0']]);
  });

  test('çıktı kartı yazan adımın parçası statüsüz stoktur: eski revizyondan kalan statü fark göstermez; sonraki adım kartın adediyle eşleşir', async () => {
    await urunKur();
    await statuEkle(10); await statuEkle(20);
    const kart = await hamAc('yarimamul', 'adet');
    for (const op of [10, 20, 30]) {
      await o().sahip.sorgu('INSERT INTO rota_adim_ciktisi (adim_id, cikti_malzeme_id) SELECT id, $3 FROM rota_adimi WHERE revizyon_id = $1 AND op_no = $2', [rev, op, op === 10 ? kart : null]);
    }
    const id = await ac(9), ham = await hamAc();
    await girdiKoy(id, ham, '5', '45');
    await isle(id, 9);
    assert.equal((await oku()).satirlar.some((x) => x.opNo === 10 && [ham, kart, urunNo].includes(x.malzemeId)), false);
    await isle(id, 4, { bitir: false });
    assert.deepEqual(await malzemeSatiri(kart, 20), ['4', '4', '0']);
  });

  test('rotasız emirde biten adımın hurdası düşülür', async () => {
    await urunKur();
    const id = await ac(10, true);
    await isle(id, 9, { hurda: 1 });
    assert.equal((await satir(10))?.emirlere, '9');
  });

  test('ilk adımı bitmiş 9 adet 6 ve 3 olarak partilere dağıtılınca toplam 9 kalır; üst kayıt ayrıca sayılmaz', async () => {
    await urunKur();
    const id = await ac(9);
    await isle(id, 9);
    assert.equal((await satir(10))?.emirlere, '9');
    const c = await istek<{ altEmirIdleri: number[] }>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: await surum(id), partiler: [{ adet: 6 }, { adet: 3 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = await satir(10);
    assert.equal(s?.emirlere, '9');
    assert.deepEqual(s?.emirler.map((e) => [e.id, e.miktar]), [[c.govde.altEmirIdleri[0], '6'], [c.govde.altEmirIdleri[1], '3']]);
    await isle(c.govde.altEmirIdleri[1]!, 3);
    assert.deepEqual([(await satir(10))?.emirlere, (await satir(20))?.emirlere], ['6', '3'], 'partinin bitirdiği adım sonraki satıra geçer');
  });

  test('ikinci adımdan ayrılıp üçüncüde katılacak kol: her aşamada parça tek yerde sayılır', async () => {
    await urunKur();
    const id = await ac(9);
    await isle(id, 9);
    const b = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${id}/bol`, { adimSira: 2, adet: 3, birlesmeOpNo: 30, surum: await surum(id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await satir(10))?.emirlere, '9', 'ana emirde 6, kolda 3');
    await isle(id, 6);
    assert.deepEqual([(await satir(10))?.emirlere, (await satir(20))?.emirlere], ['3', '6'], 'kolun 3 parçası hâlâ OP 10 çıktısıdır');
    // Kolun adımına kaynağı plan atar; burada doğrudan yazılır.
    const m = await makine();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = (SELECT istasyon_id FROM makine WHERE id = $2) WHERE uretim_emri_id = $1', [b.govde.altEmirId, m]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM makine WHERE id = $2) WHERE id = $1', [b.govde.altEmirId, m]);
    await isle(b.govde.altEmirId, 3);
    assert.deepEqual([(await satir(10))?.emirlere, (await satir(20))?.emirlere], [undefined, '9']);
  });

  test('0,1 ve 0,2 toplamı 0,3 ile eşit çıkar; adımı rotada olmayan statüde emir tarafı bilinmez', async () => {
    await urunKur();
    const s10 = await statuEkle(10);
    await stokKoy(s10, '0.1'); await stokKoy(s10, '0.2', 'sartli');
    assert.deepEqual([(await satir(10))?.depoda, (await satir(10))?.emirlere, (await satir(10))?.fark], ['0.3', '0', '0.3']);
    const eski = await statuEkle(90);
    await stokKoy(eski, '2');
    const s = (await oku()).satirlar.find((x) => x.anahtar === `s${eski}|${urunNo}`);
    assert.deepEqual([s?.depoda, s?.emirlere, s?.fark, s?.neden, s?.opNo], ['2', null, null, 'rotada-yok', null]);
  });

  test('emir okuma yetkisi olmayana emir miktarı, fark, emir no ve kaynak emir gitmez; stok okuması olmayan 403 alır', async () => {
    await urunKur();
    await stokKoy(await statuEkle(10), '5');
    const id = await ac(10);
    await isle(id, 10);
    for (const [ad, islem] of [['yalniz_stok', 'sayfa.stok'], ['yalniz_rota', 'sayfa.recete-rota']] as const) {
      const rol = (await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, islem]);
      await kisiEkle(ad, `test_${ad}`);
    }
    const c = await oku('yalniz_stok');
    assert.equal(c.emirGorunur, false);
    const s = c.satirlar.find((x) => x.malzemeId === urunNo);
    assert.deepEqual([s?.depoda, s?.emirlere, s?.fark, s?.emirler, s?.kaynakEmir], ['5', null, null, [], null]);
    assert.equal(c.satirlar.some((x) => x.emirler.length > 0 || x.kaynakEmir !== null), false);
    assert.equal(c.satirlar.filter((x) => x.malzemeId === urunNo).length, 1, 'yalnız emirden gelen satır da gelmez');
    assert.equal((await istek('yalniz_rota', 'GET', '/stok/statulu-karsilastirma')).durum, 403);
  });
});
