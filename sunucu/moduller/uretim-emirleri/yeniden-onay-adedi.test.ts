import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adetCozuculeri } from './adet-degisimi.ts';
import { emirAdediDegistiDinle, uretimEmriAc } from './disari.ts';
import { MALZEMESI_VERILMIS, bolunmusAdetUyarisi, essizKalanUyarisi, yenidenEsle } from './siparis-acilisi-kurallar.ts';

// 5828: onayı geri alınan siparişin emri yeniden onayda başka adetle bağlanınca talep, ayrılan malzeme ve adet izi de haberdar olur.
// Adet başına 2 çubuk (A) ve 0,5 vida (B). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }
interface Onay extends Hata { acilisUyarilari?: string[] }

describe('5828 eşleşme (saf)', () => {
  const p = (k: string, adet: number, malzemeNo = 1) => ({ k, adet, malzemeNo, emirTuru: 'seri' as const });
  const e = (id: number, adet: number, malzemeNo = 1) => ({ id, adet, malzemeNo, emirTuru: 'seri' as const });
  const oku = (r: ReturnType<typeof yenidenEsle<ReturnType<typeof p>>>) => [r.bagla.map((x) => `${x.parti.k}${String(x.emirId)}`), r.ac.map((x) => x.k), r.iptal];

  test('önce adedi de aynı olan emir eşleşir: silinen kalemin emri iptal olur, yer değiştiren adetler emirlerini bulur', () => {
    assert.deepEqual(oku(yenidenEsle([p('a', 9)], [e(1, 5), e(2, 9)])), [['a2'], [], [1]]);
    assert.deepEqual(oku(yenidenEsle([p('a', 9), p('b', 5)], [e(1, 5), e(2, 9)])), [['a2', 'b1'], [], []]);
    assert.deepEqual(oku(yenidenEsle([p('a', 7), p('b', 5)], [e(1, 5), e(2, 9)])), [['a2', 'b1'], [], []]);
  });
  test('adedi tutan yoksa açılış sırasıyla; malzemesi başka olan adedi aynı diye eşleşmez', () => {
    assert.deepEqual(oku(yenidenEsle([p('a', 7)], [e(3, 9), e(2, 5)])), [['a2'], [], [3]]);
    assert.deepEqual(oku(yenidenEsle([p('a', 5)], [e(1, 5, 2)])), [[], ['a'], [1]]);
  });
});

describe('5828 yeniden onayda adet (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaId = 0;
  let tipId = 0;
  let istasyonId = 0;
  let urun = 0;
  let cubuk = 0;
  let vida = 0;
  let rev = 0;
  let sayac = 0;
  let yonetici: Kullanici | null = null;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const giris = async (kullaniciAdi: string): Promise<void> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  };
  const kart = (sira: number, tur: string, ad: string) => o().sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`, [`orn-${String(sira)}`, tur, sira, JSON.stringify({ id: `orn-${String(sira)}`, com: { ad, birim: 'adet' } }), yoneticiId]).then((x) => x!.no);

  // Onayı geri alınmış sipariş: her kalem yeni adediyle, emri eski adediyle çözülmüş bekler.
  const bekleyen = async (kalemler: { eski: number | null; yeni: number }[]) => {
    sayac += 1;
    const no = `ORN-S${String(sayac)}`;
    const id = await tek("INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id) VALUES ($1, 'taslak', $2, current_date, current_date + 30, 20, $3) RETURNING id", [no, firmaId, yoneticiId]);
    const projeId = await tek("INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, 'Deneme proje', $2, $3) RETURNING id", [`P.${no}`, firmaId, yoneticiId]);
    const emirler: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      await o().sahip.sorgu("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 5, 'uret')", [id, i + 1, urun, k.yeni]);
      if (k.eski === null) continue;
      const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici!, {
        projeId, malzemeNo: urun, adet: k.eski!, teslim: null, oncelik: 3, kaynakRotaRevizyonId: rev, isEmirleri: [{
          sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: null, ayarSuresiDk: '10.00', birimSureDk: '1.5000', terminGun: null, bagimlilik: 'bekleyen',
          devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: cubuk, miktar: '2' }, { malzemeNo: vida, miktar: '0.5' }],
        }],
      }));
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak', acilis_kaynagi = 'siparis_onayi', cozulen_siparis_id = $2 WHERE id = $1", [uretimEmriId, id]);
      emirler.push(uretimEmriId);
    }
    // Onaysız siparişin projesinde emir açılmaz; bağ emirlerden sonra kurulur.
    await o().sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ekleyen_id) VALUES ($1, $2, $3)', [projeId, id, yoneticiId]);
    return { id, no, projeId, emirler };
  };
  const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
  const onayla = async (id: number, kisi = 'yonetici') => istek<Onay>(kisi, 'POST', `/siparisler/${String(id)}/onayla`, { surum: await surum(id) });
  const onayUyarilari = async (id: number, kisi = 'yonetici'): Promise<string[]> => {
    const c = await onayla(id, kisi);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.acilisUyarilari ?? [];
  };
  const geriAl = async (id: number) => assert.equal((await istek('yonetici', 'POST', `/siparisler/${String(id)}/onay-geri-al`, { surum: await surum(id), neden: 'Deneme' })).durum, 200);
  const emir = async (id: number) => (await o().sahip.tek<{ no: string; adet: number; durum: string; bagli: boolean; proje: number }>(
    'SELECT emir_no AS no, adet, durum, siparis_satiri_id IS NOT NULL AS bagli, proje_id AS proje FROM uretim_emri WHERE id = $1', [id]))!;
  const ayir = (id: number, miktar = 10) => o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [cubuk, id, miktar]);
  const ayrilan = async (id: number) => Number((await o().sahip.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1', [id]))!.m ?? 0);
  const izler = async (id: number) => (await o().sahip.sorgu<{ e: number; y: number; k: number; n: string }>(
    'SELECT eski_adet AS e, yeni_adet AS y, kisi_id AS k, neden AS n FROM uretim_emirleri_adet_degisimi WHERE uretim_emri_id = $1 ORDER BY id', [id])).map((x) => [x.e, x.y, x.k, x.n]);
  const talep = async (id: number): Promise<string> => {
    const t = randomUUID();
    sayac += 1;
    await o().sahip.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                           VALUES ($1, 2099, $4, 'Deneme talep', $2, $2, 'onayda', '', $3)`, [t, yoneticiId, id, sayac]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme vida', 2.5, 'adet')", [t, randomUUID()]);
    return (await o().sahip.tek<{ no: string }>('SELECT no FROM satin_alma_talep WHERE id = $1', [t]))!.no;
  };
  const teslim = async (id: number, db: Pick<TestVeritabani['sahip'], 'sorgu'> = o().sahip): Promise<void> => {
    sayac += 1;
    const depo = await tek("SELECT id FROM stok_konum WHERE tur <> 'istasyon' ORDER BY id LIMIT 1");
    const ist = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'ORN-IST'"))?.id
      ?? await tek("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'ORN-IST', 'istasyon', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [istasyonId]);
    await db.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, uretim_emri_id)
                           VALUES ($1, $1, $2, 10, $3, $4, $5, $6)`, [`ORN-T${String(sayac)}`, cubuk, depo, ist, yoneticiId, id]);
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_yeniden_onay_adedi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId));
    await giris('yonetici');
    // Emri yalnız siparişten açabilen onaycı: emir sayfasından adet değiştiremez.
    const rol = await tek("INSERT INTO rol (kod, ad) VALUES ('gecici_onayci', 'Deneme onaycı') RETURNING id");
    for (const i of ['siparisler.oku', 'siparisler.onayla', 'projeler.yaz', 'uretim-emirleri.emir-ac']) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme Onaycı', kullaniciAdi: 'onayci', parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol);
      await rolAl(db, yoneticiId, k, (await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id);
    });
    await giris('onayci');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    const im = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNM', 'Deneme Merkezi') RETURNING id");
    istasyonId = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNI', 'Deneme İstasyonu', $1) RETURNING id", [im]);
    tipId = await tek(`INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, varsayilan_ayar_dk, varsayilan_birim_dk, varsayilan_istasyon_id)
                       VALUES ('ORN-T', 'Deneme tipi', 'TAL', 7, 2, $1) RETURNING id`, [istasyonId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart(1, 'mamul', 'Deneme mamul');
    cubuk = await kart(2, 'hammadde', 'Deneme çubuk');
    vida = await kart(3, 'hammadde', 'Deneme vida');
    rev = await tek("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id", [urun, yoneticiId]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('adet azalınca ayrılanın fazlası çözülür, artınca ayırma eklenmez; iz onaylayanı ve siparişi, uyarı talebi yazar (düzenleme yetkisi aranmaz)', async () => {
    for (const [yeni, kalan] of [[2, 4], [9, 10]] as const) {
      const s = await bekleyen([{ eski: 5, yeni }]);
      const id = s.emirler[0]!;
      await ayir(id);
      const t = await talep(id);
      const uyarilar = await onayUyarilari(s.id, 'onayci');
      const e = await emir(id);
      assert.deepEqual(uyarilar, [`${e.no}: Talep ${t} değişmez; miktarı satın alma düzeltir.`]);
      assert.deepEqual([e.adet, e.durum, e.bagli], [yeni, 'taslak', true]);
      assert.equal(await ayrilan(id), kalan);
      const kisi = await tek("SELECT id FROM kisi WHERE kullanici_adi = 'onayci'");
      assert.deepEqual(await izler(id), [[5, yeni, kisi, `Sipariş ${s.no} yeniden onaylandı.`]]);
    }
  });

  test('üç kalemde yalnız değişen emirler iz ve uyarı alır; art arda iki yeniden onayda her değişiklik ayrı izdir', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 2 }, { eski: 7, yeni: 7 }, { eski: 20, yeni: 30 }]);
    const nolar = await Promise.all(s.emirler.map((x) => talep(x)));
    const uyarilar = await onayUyarilari(s.id);
    const e = await Promise.all(s.emirler.map(emir));
    assert.deepEqual(e.map((x) => x.adet), [2, 7, 30]);
    assert.deepEqual(uyarilar, [0, 2].map((i) => `${e[i]!.no}: Talep ${nolar[i]!} değişmez; miktarı satın alma düzeltir.`));
    assert.deepEqual((await Promise.all(s.emirler.map(izler))).map((x) => x.length), [1, 0, 1]);
    await geriAl(s.id);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 5 WHERE siparis_id = $1 AND sira = 1', [s.id]);
    await onayUyarilari(s.id);
    assert.deepEqual((await izler(s.emirler[0]!)).map((x) => x.slice(0, 2)), [[5, 2], [2, 5]]);
  });

  test('malzemesi istasyona yolda olan emirde adet ve iz yazılır, ayrılan kalır, uyarı söyler', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 2 }]);
    const id = s.emirler[0]!;
    await ayir(id);
    await teslim(id);
    const uyarilar = await onayUyarilari(s.id);
    assert.deepEqual(uyarilar, [`${(await emir(id)).no}: ${MALZEMESI_VERILMIS}`]);
    assert.deepEqual([(await emir(id)).adet, await ayrilan(id), (await izler(id)).length], [2, 10, 1]);
  });

  test('beklerken partilere bölünmüş emrin adedi değişmez, onay uyarır', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 9 }]);
    const kol = await bekleyen([{ eski: 5, yeni: 5 }]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1, acilis_kaynagi = NULL WHERE id = $2', [s.emirler[0], kol.emirler[0]]);
    const uyarilar = await onayUyarilari(s.id);
    const e = await emir(s.emirler[0]!);
    assert.deepEqual([e.adet, e.bagli, await izler(s.emirler[0]!)], [5, true, []]);
    assert.deepEqual(uyarilar, [`${e.no}: ${bolunmusAdetUyarisi(5, 9)}`]);
  });

  test('takvimli kalemde önce adet uyar, sonra yeni adet partilere dağılır', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 9 }]);
    await o().sahip.sorgu(`INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin)
                           SELECT id, x.sira, x.adet, current_date + x.gun FROM siparisler_siparis_satiri, (VALUES (1, 4, 20), (2, 5, 30)) x (sira, adet, gun) WHERE siparis_id = $1`, [s.id]);
    assert.deepEqual(await onayUyarilari(s.id), []);
    const partiler = await o().sahip.sorgu<{ adet: number }>('SELECT adet FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY bolunme_sira', [s.emirler[0]]);
    assert.deepEqual([partiler.map((x) => x.adet), (await izler(s.emirler[0]!)).map((x) => x.slice(0, 2))], [[4, 5], [[5, 9]]]);
  });

  test('siparişin projesi de değiştiyse emir yeni projede, yeni adette, tek izle; stok reddederse onay da geri döner', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 2 }]);
    await o().sahip.sorgu('DELETE FROM projeler_proje_siparis WHERE siparis_id = $1', [s.id]);
    const birak = emirAdediDegistiDinle(async () => { throw new Error('deneme reddi'); });
    try { assert.ok((await onayla(s.id)).durum >= 500); } finally { birak(); }
    assert.deepEqual([(await emir(s.emirler[0]!)).adet, await izler(s.emirler[0]!)], [5, []]);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [s.id]))!.durum, 'taslak');
    await onayUyarilari(s.id);
    const e = await emir(s.emirler[0]!);
    assert.deepEqual([e.adet, e.proje !== s.projeId, (await izler(s.emirler[0]!)).length], [2, true, 1]);
  });

  test('aynı malzemeyi kullanan iki sipariş aynı anda yeniden onaylanır, biri yeni emir de açar: ikisi de yazılır, izler tektir', async () => {
    for (let i = 0; i < 4; i++) {
      const [a, b] = [await bekleyen([{ eski: 5, yeni: 2 }, { eski: null, yeni: 3 }]), await bekleyen([{ eski: 6, yeni: 3 }, { eski: 8, yeni: 1 }])];
      const hepsi = [...a.emirler, ...b.emirler];
      for (const x of hepsi) await ayir(x, 20);
      const c = await Promise.all([onayla(a.id), onayla(b.id)]);
      assert.deepEqual(c.map((x) => x.durum), [200, 200], JSON.stringify(c.map((x) => x.govde.mesaj)));
      assert.deepEqual(await Promise.all(hepsi.map(async (x) => [(await emir(x)).adet, await ayrilan(x), (await izler(x)).length])), [[2, 4, 1], [3, 6, 1], [1, 2, 1]]);
    }
  });

  test('onay, iptal ve kapatma kilitlenmeye düşerse baştan koşar; iz ve proje bir kez yazılır', async () => {
    // Öteki işlem malzemeyi tutup emri bekler, uç emri tutup malzemeyi bekler; önce bekleyen uç kurban seçilir.
    const kilitlenerek = async (emirId: number, komut: () => Promise<{ durum: number }>): Promise<number> => {
      let sonuc!: Promise<{ durum: number }>;
      await o().vt.tx(async (db) => {
        await adetCozuculeri().malzemeCiktiMi(db, emirId, [cubuk], true);
        sonuc = komut();
        await new Promise((r) => { setTimeout(r, 500); });
        await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [emirId]);
      });
      return (await sonuc).durum;
    };
    const s = await bekleyen([{ eski: 5, yeni: 2 }]);
    await ayir(s.emirler[0]!);
    assert.equal(await kilitlenerek(s.emirler[0]!, () => onayla(s.id)), 200);
    assert.deepEqual([(await emir(s.emirler[0]!)).adet, await ayrilan(s.emirler[0]!), (await izler(s.emirler[0]!)).length], [2, 4, 1]);
    for (const yol of ['iptal', 'kapat']) {
      const x = await bekleyen([{ eski: 5, yeni: 5 }]);
      await ayir(x.emirler[0]!);
      await onayUyarilari(x.id);
      const govde = { surum: await surum(x.id), neden: 'Deneme', ...(yol === 'kapat' && { emirleriIptalEt: true }) };
      assert.equal(await kilitlenerek(x.emirler[0]!, () => istek('yonetici', 'POST', `/siparisler/${String(x.id)}/${yol}`, govde)), 200, yol);
      assert.deepEqual([(await emir(x.emirler[0]!)).durum, await ayrilan(x.emirler[0]!)], ['iptal', 0]);
    }
  });

  // Öteki işlem emri kilitleyip değiştirirken onay gelir: onay emri okumuştur, kilitte bekler.
  const arada = async (siparisId: number, is: (db: Pick<TestVeritabani['sahip'], 'sorgu'>) => Promise<unknown>): Promise<string[]> => {
    let onay!: ReturnType<typeof onayla>;
    await o().vt.tx(async (db) => {
      await is(db);
      onay = onayla(siparisId);
      await new Promise((r) => { setTimeout(r, 400); });
    });
    const c = await onay;
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.acilisUyarilari ?? [];
  };

  test('okunduktan sonra plana alınan emre dokunulmaz, onay durmaz; "Stoktan" yapılan kalemin emri yeni emir açılmasa da iptal olur', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 2 }]);
    await arada(s.id, (db) => db.sorgu("UPDATE uretim_emri SET durum = 'planli', surum = surum + 1 WHERE id = $1", [s.emirler[0]]));
    const e = await emir(s.emirler[0]!);
    assert.deepEqual([e.adet, e.durum, e.bagli, await izler(s.emirler[0]!)], [5, 'planli', false, []]);

    const st = await bekleyen([{ eski: 5, yeni: 5 }]);
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri SET karsilama = 'stok' WHERE siparis_id = $1", [st.id]);
    await onayUyarilari(st.id);
    assert.equal((await emir(st.emirler[0]!)).durum, 'iptal');
  });

  test('karşılıksız emrin malzemesi onayla aynı anda istasyona yola çıkarsa emir iptal olmaz, onay uyarır', async () => {
    const s = await bekleyen([{ eski: 5, yeni: 5 }]);
    const id = s.emirler[0]!;
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri SET karsilama = 'stok' WHERE siparis_id = $1", [s.id]);
    const uyarilar = await arada(s.id, async (db) => { await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [id]); await teslim(id, db); });
    const e = await emir(id);
    assert.deepEqual([e.durum, uyarilar], ['taslak', [essizKalanUyarisi(e.no)]]);
  });
});
