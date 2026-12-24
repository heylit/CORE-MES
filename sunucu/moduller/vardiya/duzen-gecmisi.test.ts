import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { RaporCevabi } from '#paylasilan/sozlesme/rapor.ts';
import type { YemekGunuCevabi } from '#paylasilan/sozlesme/idari-isler.ts';
import type { GunlukMesaiCevabi, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { basladigiGunTakvimi, calismaSuresi, calismaTakvimi, calismaTakvimleri, kisilerinIsGunleri, tesisIsGunleri, vardiyaKadrosu, vardiyaMatrisi } from './disari.ts';
import { haftaGunu, tarihEkle } from './kurallar.ts';
import type { SakliDuzen } from './kurallar.ts';
import { gunlukMesai, matrisYaz } from './servis.ts';
import { bugun as bugunOku } from './sorgular.ts';
import { uclar } from './uclar.ts';

const PAROLA = 'dogru-parola-1';
const bekleme = () => { let resolve!: (d: undefined) => void; const promise = new Promise<undefined>((r) => { resolve = r; }); return { promise, resolve }; };

describe('4888: vardiya düzeni bugün değişince geçmiş gün değişmez (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let bugun = '';
  let dun = '';
  let merkez = 0;
  let gunduz = 0;
  let aksam = 0;
  let merkezB = 0;
  let kisi = 0;
  let ofisci = 0;
  let departman = 0;
  let yonetici: Kullanici;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const vt = (): TestVeritabani['vt'] => o().vt;
  const komut = async <T = TakvimCevabi>(url: string, payload?: unknown): Promise<T> => {
    const y = await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: payload as object });
    assert.equal(y.statusCode, 200, y.body);
    return y.json() as T;
  };
  const bugunkuTakvim = async () => (await app.inject({ method: 'GET', url: '/api/vardiya-takvimi', headers: { cookie: cerez } })).json() as TakvimCevabi;
  const yerelSaat = (an: string) => tesisSaati(Date.parse(an)).slice(-5);
  const aksamiYaz = async (acik: boolean) => {
    for (const g of [dun, bugun]) await komut('/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: haftaGunu(g), vardiyaId: aksam, acik });
  };
  const kayitlar = async () => (await o().sahip.sorgu<{ g: string }>("SELECT to_char(son_gun, 'YYYY-MM-DD') AS g FROM vardiya_duzen_gecmisi ORDER BY son_gun")).map((x) => x.g);
  const kayit = async (sonGun: string) => (await o().sahip.tek<{ duzen: SakliDuzen }>('SELECT duzen FROM vardiya_duzen_gecmisi WHERE son_gun = $1', [sonGun]))!.duzen;
  const gecmiseYaz = (sonGun: string, duzen: SakliDuzen) =>
    o().sahip.sorgu('INSERT INTO vardiya_duzen_gecmisi (son_gun, duzen) VALUES ($1, $2::jsonb)', [sonGun, JSON.stringify(duzen)]);
  const duzenTablolari = (db: Db) => Promise.all(['vardiya', 'vardiya_molasi', 'vardiya_matrisi', 'vardiya_kisi', 'vardiya_gunu', 'vardiya_departman', 'vardiya_varsayilani']
    .map((tablo) => db.sorgu(`SELECT * FROM ${tablo} t ORDER BY t::text`)));
  // Sahte saat: test şemasındaki aynı adlı işlev, yalnız arama yolunu değiştiren işlemde yerleşik clock_timestamp'in önüne geçer.
  const saatiKur = (yerelAn: string) => o().sahip.sorgu(
    `CREATE OR REPLACE FUNCTION clock_timestamp() RETURNS timestamptz LANGUAGE sql AS $$ SELECT '${yerelAn}'::timestamp AT TIME ZONE 'Europe/Istanbul' $$`);
  const sahteSaatle = (db: Db) => db.sorgu(`SET LOCAL search_path = "${o().sema}", pg_catalog`);
  const sure = (tarih: string) => vt().tx((db) => calismaSuresi(db, merkez, tarih));

  before(async () => {
    ortam = await testVeritabaniKur('vardiya_duzen_gecmisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const kisiAc = (kullaniciAdi: string) => vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const yoneticiId = await kisiAc('yonetici');
    kisi = await kisiAc('operator');
    ofisci = await kisiAc('ofisci');
    yonetici = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
    cerez = String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } })).headers['set-cookie']).split(';')[0]!;
    merkez = (await komut<{ id: number }>('/is-merkezleri', { kod: 'VG-A', ad: 'Deneme merkez', aciklama: null })).id;
    merkezB = (await komut<{ id: number }>('/is-merkezleri', { kod: 'VG-B', ad: 'Deneme merkez B', aciklama: null })).id;
    const istasyon = (await komut<{ id: number }>('/istasyonlar', { kod: 'VG-I', ad: 'Deneme istasyon', isMerkeziId: merkez })).id;
    await komut('/makineler', { kod: 'VG-M', ad: 'Deneme makine', istasyonId: istasyon });
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 30, '100.00')", [istasyon, kisi]);
    departman = (await o().sahip.tek<{ no: number }>(
      "INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_dep', 'Deneme departman', $1, $1) RETURNING no", [yoneticiId]))!.no;
    await o().sahip.sorgu(`INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, departman_no, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id)
      VALUES ('dnm_ofis', 'Ad', 'Deneme', $1, $2, $4, $3, $3)`, [ofisci, departman, yoneticiId, merkez]);
    bugun = await vt().tx(bugunOku);
    dun = tarihEkle(bugun, -1);
    // Yerleşik düzen doğrudan yazılır: komutla yazılsa düzen bugün başlamış sayılır.
    const ac = async (ad: string, bas: string, bit: string) =>
      (await o().sahip.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]))!.id;
    gunduz = await ac('Gündüz', '08:00', '16:00');
    aksam = await ac('Akşam', '16:00', '00:00');
  });
  after(async () => { await ortam?.kaldir(); });

  beforeEach(async () => {
    // Defter yalnız eklenir; her test yerleşik düzenden başlasın diye tetik yalnız burada kapanır.
    await o().sahip.sorgu('ALTER TABLE vardiya_duzen_gecmisi DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM vardiya_duzen_gecmisi');
    await o().sahip.sorgu('ALTER TABLE vardiya_duzen_gecmisi ENABLE TRIGGER USER');
    for (const tablo of ['vardiya_kisi', 'vardiya_departman', 'vardiya_varsayilani', 'vardiya_gunu', 'vardiya_matrisi', 'vardiya_molasi']) await o().sahip.sorgu(`DELETE FROM ${tablo}`);
    await o().sahip.sorgu("UPDATE vardiya SET ad = CASE id WHEN $1 THEN 'Gündüz' ELSE 'Akşam' END, baslangic = CASE id WHEN $1 THEN '08:00'::time ELSE '16:00' END, bitis = CASE id WHEN $1 THEN '16:00'::time ELSE '00:00' END, aktif = true WHERE id IN ($1, $2)", [gunduz, aksam]);
    await o().sahip.sorgu('DELETE FROM vardiya WHERE id NOT IN ($1, $2)', [gunduz, aksam]);
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, v FROM generate_series(1, 7) g, unnest($2::int[]) v', [merkez, [gunduz, aksam]]);
    await o().sahip.sorgu('INSERT INTO vardiya_gunu (vardiya_id, gun) SELECT $1, g FROM generate_series(1, 7) g', [gunduz]);
  });

  test('K1, K4, K17: akşam bugün kapatılır, sonra açılır: dün 960 kalır, bugün izler; günde tek kayıt olur', async () => {
    assert.deepEqual([await sure(dun), await sure(bugun)], [960, 960]);
    await aksamiYaz(false);
    assert.deepEqual([await sure(dun), await sure(tarihEkle(bugun, -400)), await sure(bugun), await sure(tarihEkle(bugun, 7))], [960, 960, 480, 480]);
    await aksamiYaz(true);
    await aksamiYaz(true);
    assert.deepEqual([await sure(dun), await sure(bugun)], [960, 960]);
    assert.deepEqual(await kayitlar(), [dun]);
  });

  test('K2: saat, mola ve kullanımda bugün değişir, dün aynı kalır', async () => {
    const v = (await bugunkuTakvim()).vardiyalar.find((x) => x.id === gunduz)!;
    const govde = { ad: v.ad, baslangic: '08:00', bitis: '14:00', molalar: [{ baslangic: '10:00', bitis: '10:30' }], aktif: true, surum: v.surum };
    await komut(`/vardiyalar/${gunduz}/guncelle`, govde);
    assert.deepEqual([await sure(dun), await sure(bugun)], [960, 330 + 480]);
    await komut(`/vardiyalar/${gunduz}/guncelle`, { ...govde, aktif: false, surum: v.surum + 1 });
    assert.deepEqual([await sure(dun), await sure(bugun)], [960, 480]);
  });

  test('K3: toplu yaz, kopyala ve haftayı uygula dünü değiştirmez', async () => {
    await aksamiYaz(false);
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkezB, gunduz]);
    for (const [yol, govde, beklenen] of [
      ['/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkez], gunler: [1, 2, 3, 4, 5, 6, 7], vardiyaIdleri: [aksam], kip: 'ayarla' }, 480],
      ['/vardiya-matrisi/kopyala', { kaynakIsMerkeziId: merkezB, hedefIsMerkeziIdleri: [merkez] }, 480],
      ['/vardiya-matrisi/hafta-uygula', { kaynakIsMerkeziId: merkezB }, 480],
    ] as const) {
      await komut(yol, govde);
      assert.deepEqual([await sure(dun), await sure(bugun)], [960, beklenen], yol);
    }
  });

  test('K5, K19, K20: her geçmiş gün kendi döneminin düzenini verir; bir merkezin değişikliği öbürünü etkilemez; sorgu sayısı gün sayısıyla artmaz', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkezB, gunduz]);
    await aksamiYaz(false);
    const temel = await kayit(dun);
    // On gün önceye dek merkez yalnız gündüz, dört gün önceye dek gündüz altı saat; sonrası yerleşik düzen. B hep sekiz saat.
    const yalnizGunduz = { ...temel, matris: { ...temel.matris, [String(merkez)]: temel.matris[String(merkez)]!.filter((x) => x.vardiyaId === gunduz) } };
    const kisa = { ...temel, vardiyalar: temel.vardiyalar.map((v) => (v.id === aksam ? { ...v, bitis: '22:00' } : v)) };
    await gecmiseYaz(tarihEkle(bugun, -10), yalnizGunduz);
    await gecmiseYaz(tarihEkle(bugun, -4), kisa);
    const bas = tarihEkle(bugun, -89);
    let sorguSayisi = 0;
    const oku = (baslangic: string) => vt().tx((db) => {
      const sayan: Db = Object.create(db) as Db;
      sayan.sorgu = ((...a: Parameters<Db['sorgu']>) => { sorguSayisi += 1; return db.sorgu(...a); }) as Db['sorgu'];
      sayan.tek = ((...a: Parameters<Db['tek']>) => { sorguSayisi += 1; return db.tek(...a); }) as Db['tek'];
      return calismaTakvimleri(sayan, [{ tur: 'is-merkezi', id: merkez }, { tur: 'is-merkezi', id: merkezB }], { baslangic, bitis: bugun });
    });
    const t = await oku(bas);
    const uzun = sorguSayisi;
    sorguSayisi = 0;
    await oku(dun);
    assert.equal(uzun, sorguSayisi);
    const beklenen = Array.from({ length: 90 }, (_, i) => (i <= 79 ? 480 : i <= 85 ? 480 + 360 : i <= 88 ? 960 : 480));
    assert.deepEqual(t.get(`is-merkezi:${merkez}`)!.gunler.map((g) => g.dakika), beklenen);
    assert.ok(t.get(`is-merkezi:${merkezB}`)!.gunler.every((g) => g.dakika === 480));
  });

  test('K20: bugünkü düzeni aynı, geçmişi ayrı iki iş merkezi ve iki kişi birlikte okununca takvimleri karışmaz', async (t) => {
    const ofiscininAtamasi = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) SELECT istasyon_id, $2, baslangic, yuzde FROM istasyon_kisi WHERE kisi_id = $1 RETURNING id", [kisi, ofisci]))!.id;
    t.after(() => o().sahip.sorgu('DELETE FROM istasyon_kisi WHERE id = $1', [ofiscininAtamasi]));
    await o().sahip.sorgu("UPDATE vardiya SET bitis = '22:00' WHERE id = $1", [aksam]);
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [merkezB, gunduz]);
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $3), ($2, $4)', [kisi, ofisci, gunduz, aksam]);
    const oku = async () => {
      const kaynaklar = [{ tur: 'is-merkezi', id: merkezB }, { tur: 'is-merkezi', id: merkez }, { tur: 'kisi', id: kisi }, { tur: 'kisi', id: ofisci }] as const;
      return [...(await vt().tx((db) => calismaTakvimleri(db, kaynaklar, { baslangic: dun, bitis: bugun }))).values()].map((x) => x!.gunler.map((g) => g.dakika));
    };
    await komut(`/kisi-vardiyalari/${ofisci}/belirle`, { vardiyaId: gunduz });
    assert.deepEqual(await oku(), [[480, 480], [840, 840], [480, 480], [360, 480]]);
    await komut('/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkez], gunler: [1, 2, 3, 4, 5, 6, 7], vardiyaIdleri: [gunduz], kip: 'ayarla' });
    assert.deepEqual(await oku(), [[480, 480], [840, 480], [480, 480], [360, 480]]);
  });

  test('K6, T4: dün başlayan gece vardiyası dünün, bugün başlayan bugünün saatiyledir; örtüşen dakika bir kez, boşluk sayılmaz', async () => {
    await o().sahip.sorgu("UPDATE vardiya SET baslangic = '23:00', bitis = '07:00' WHERE id = $1", [aksam]);
    const v = (await bugunkuTakvim()).vardiyalar.find((x) => x.id === gunduz)!;
    await komut(`/vardiyalar/${gunduz}/guncelle`, { ad: v.ad, baslangic: '06:00', bitis: '14:00', molalar: [], aktif: true, surum: v.surum });
    await aksamiYaz(false);
    const oku = async (tarih: string) => (await vt().tx((db) => calismaTakvimi(db, { tur: 'is-merkezi', id: merkez }, { baslangic: tarih, bitis: tarih })))!.araliklar
      .map((a) => [yerelSaat(a.baslangic), yerelSaat(a.bitis)]);
    // Bugün: dünün gecesinin taşan kısmı (00-07) ile yeni sabah (06-14) birleşir.
    assert.deepEqual(await oku(bugun), [['00:00', '14:00']]);
    assert.deepEqual(await oku(dun), [['00:00', '07:00'], ['08:00', '16:00'], ['23:00', '00:00']]);
    const son = (await bugunkuTakvim()).vardiyalar.find((x) => x.id === gunduz)!;
    await komut(`/vardiyalar/${gunduz}/guncelle`, { ad: v.ad, baslangic: '09:00', bitis: '14:00', molalar: [], aktif: true, surum: son.surum });
    assert.deepEqual(await oku(bugun), [['00:00', '07:00'], ['09:00', '14:00']]);
  });

  test('K7, T3: kişinin vardiyası bugün değişir ya da kaldırılır: dünün takvimi, günlük mesaisi, iş günü ve kadrosu aynı kalır', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    await komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: aksam });
    const oku = (tarih: string) => vt().tx(async (db) => ({
      takvim: (await calismaTakvimi(db, { tur: 'kisi', id: kisi }, { baslangic: tarih, bitis: tarih }))!.vardiyaId,
      bas: yerelSaat((await basladigiGunTakvimi(db, { tur: 'kisi', id: kisi }, tarih))!.araliklar[0]!.baslangic),
      mesai: (await gunlukMesai(db, tarih)).satirlar.find((x) => x.kisiId === kisi)!.vardiyaId,
      isGunu: (await kisilerinIsGunleri(db, [kisi], { baslangic: tarih, bitis: tarih })).get(kisi)!.vardiyaId,
      kadro: (await vardiyaKadrosu(db, tarih)).filter((k) => k.kisiIdleri.includes(kisi)).map((k) => k.vardiyaId),
    }));
    const once = { takvim: gunduz, bas: '08:00', mesai: gunduz, isGunu: gunduz, kadro: [gunduz] };
    assert.deepEqual(await oku(dun), once);
    assert.deepEqual(await oku(bugun), { takvim: aksam, bas: '16:00', mesai: aksam, isGunu: aksam, kadro: [aksam] });
    // Bilerek kaldırılan vardiya "hiç tanımlanmamış" değildir: ertesi günkü kayıtta boş kalır, sonraki atama onu doldurmaz.
    await komut('/kisi-vardiyalari/toplu-belirle', { kisiIdleri: [kisi], vardiyaId: null });
    assert.deepEqual(await oku(dun), once);
    assert.equal((await oku(bugun)).takvim, null);
  });

  test('4933 K2: kişinin vardiyası bugün kaldırılır: vardiyası seçilmemiş sayısı dün 0, bugün 1; günlük mesai ve yemek aynı sayıyı verir', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    const oku = async <T>(url: string) => {
      const y = await app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
      assert.equal(y.statusCode, 200, y.body);
      return y.json() as T;
    };
    const sayilar = async (tarih: string) => {
      const mesai = await oku<GunlukMesaiCevabi>(`/gunluk-mesai?tarih=${tarih}`);
      const yemek = await oku<YemekGunuCevabi>(`/idari-isler/yemek?tarih=${tarih}`);
      return { mesai: mesai.satirlar.filter((x) => x.vardiyaId === null && (x.plan?.araliklar.length ?? 0) > 0).length, yemek: yemek.vardiyasiz, kadro: yemek.kadro };
    };
    // Ofis çalışanı kadroya yalnız kendi iş gününde girer; hafta sonu girmez.
    const kadro = async (tarih: string) => {
      const ofis = (await vt().tx((db) => kisilerinIsGunleri(db, [ofisci], { baslangic: tarih, bitis: tarih }))).get(ofisci);
      return ofis!.gunler.includes(tarih) ? 2 : 1;
    };
    const [dunku, bugunku] = [await kadro(dun), await kadro(bugun)];
    assert.deepEqual(await sayilar(dun), { mesai: 0, yemek: 0, kadro: dunku });
    await komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: null });
    assert.deepEqual(await sayilar(dun), { mesai: 0, yemek: 0, kadro: dunku });
    assert.deepEqual(await sayilar(bugun), { mesai: 1, yemek: 1, kadro: bugunku });
  });

  test('K7 (ofis): vardiyanın günleri, departman ve tesis varsayılanı bugün değişir, dünün iş günü değişmez', async () => {
    const isGunu = (tarih: string) => vt().tx(async (db) => (await tesisIsGunleri(db, { baslangic: tarih, bitis: tarih })).length);
    const kisininGunu = (tarih: string) => vt().tx(async (db) => (await kisilerinIsGunleri(db, [ofisci], { baslangic: tarih, bitis: tarih })).get(ofisci));
    await o().sahip.sorgu('INSERT INTO vardiya_varsayilani (tek, vardiya_id) VALUES (true, $1)', [gunduz]);
    await o().sahip.sorgu('INSERT INTO vardiya_departman (departman_no, vardiya_id) VALUES ($1, $2)', [departman, gunduz]);
    assert.deepEqual([await isGunu(dun), await isGunu(bugun)], [1, 1]);
    await komut(`/departman-vardiyalari/${departman}/belirle`, { vardiyaId: aksam });
    assert.deepEqual([(await kisininGunu(dun))!.gunler, (await kisininGunu(bugun))!.gunler], [[dun], []]);
    await komut('/vardiya-varsayilani/belirle', { vardiyaId: aksam });
    assert.deepEqual([await isGunu(dun), await isGunu(bugun)], [1, 0]);
    await komut('/vardiya-varsayilani/belirle', { vardiyaId: gunduz });
    await komut('/vardiya-gunleri/degistir', { vardiyaId: gunduz, gunler: [] });
    assert.deepEqual([await isGunu(dun), await isGunu(bugun)], [1, 0]);
  });

  test('K8, K16: geçmiş aralığın raporu değişiklikten önce ve sonra aynı; bugün kapatılan ve adı değişen vardiya süzgeçte bulunur', async () => {
    const sinirlar = [tarihEkle(bugun, -6), dun].map((t) => tesisGunBasi(t)).join(',');
    const oku = async (vardiya?: string) => {
      const y = await app.inject({ method: 'GET', url: `/api/oee/rapor?${new URLSearchParams({ sinirlar, ...(vardiya ? { vardiya } : {}) }).toString()}`, headers: { cookie: cerez } });
      assert.equal(y.statusCode, 200, y.body);
      return y.json() as RaporCevabi;
    };
    const once = { hepsi: await oku(), aksam: await oku('Akşam') };
    assert.deepEqual([once.hepsi.tesis.planliDk, once.aksam.tesis.planliDk], [5 * 960, 5 * 480]);
    const v = (await bugunkuTakvim()).vardiyalar.find((x) => x.id === aksam)!;
    await komut(`/vardiyalar/${aksam}/guncelle`, { ad: 'Gece', baslangic: '18:00', bitis: '20:00', molalar: [], aktif: true, surum: v.surum });
    assert.deepEqual({ hepsi: await oku(), aksam: await oku('Akşam') }, once);
    assert.deepEqual(await oku('Gece'), once.aksam);
    await komut(`/vardiyalar/${aksam}/guncelle`, { ad: 'Gece', baslangic: '18:00', bitis: '20:00', molalar: [], aktif: false, surum: v.surum + 1 });
    assert.deepEqual({ hepsi: await oku(), aksam: await oku('Akşam') }, once);
    assert.equal((await app.inject({ method: 'GET', url: `/api/oee/rapor?sinirlar=${sinirlar}&vardiya=Olmayan`, headers: { cookie: cerez } })).statusCode, 400);
  });

  test('K5, K7, K8: değişim gününü içeren tek aralıkta her gün kendi düzenindedir (kişi takvimi, iş günü, süzgeçli rapor)', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    await o().sahip.sorgu("UPDATE vardiya SET bitis = '22:00' WHERE id = $1", [aksam]);
    await o().sahip.sorgu('INSERT INTO vardiya_varsayilani (tek, vardiya_id) VALUES (true, $1)', [gunduz]);
    await komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: aksam });
    const aralik = { baslangic: tarihEkle(bugun, -2), bitis: bugun };
    const t = await vt().tx((db) => calismaTakvimi(db, { tur: 'kisi', id: kisi }, aralik));
    assert.deepEqual(t!.gunler.map((g) => g.dakika), [480, 480, 360]);
    assert.deepEqual((await vt().tx((db) => kisilerinIsGunleri(db, [kisi], aralik))).get(kisi)!.gunler, [aralik.baslangic, dun, bugun]);
    assert.deepEqual(await vt().tx((db) => tesisIsGunleri(db, aralik)), [aralik.baslangic, dun, bugun]);

    const temel = await kayit(dun);
    await gecmiseYaz(tarihEkle(bugun, -4), { ...temel, vardiyalar: temel.vardiyalar.map((v) => (v.id === aksam ? { ...v, bitis: '23:00' } : v)) });
    const sinirlar = [tarihEkle(bugun, -6), dun].map((g) => tesisGunBasi(g)).join(',');
    const y = await app.inject({ method: 'GET', url: `/api/oee/rapor?${new URLSearchParams({ sinirlar, vardiya: 'Akşam' }).toString()}`, headers: { cookie: cerez } });
    assert.equal((y.json() as RaporCevabi).tesis.planliDk, 3 * 420 + 2 * 360, y.body);
  });

  test('K9: reddedilen komut kayıt bırakmaz', async () => {
    const dene = async (url: string, payload: unknown, kim = cerez) =>
      (await app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: kim, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: payload as object })).statusCode;
    assert.equal(await dene(`/vardiyalar/${gunduz}/guncelle`, { ad: 'Gündüz', baslangic: '08:00', bitis: '15:00', molalar: [], aktif: true, surum: 999 }), 409);
    assert.equal(await dene('/vardiyalar', { ad: 'Gündüz', baslangic: '08:00', bitis: '15:00', molalar: [] }), 409);
    assert.equal(await dene('/vardiya-matrisi/degistir', { isMerkeziId: 2147483647, gun: 1, vardiyaId: gunduz, acik: true }), 409);
    assert.deepEqual(await kayitlar(), []);
  });

  test('K10, K15: iki kişi aynı anda, biri gece yarısından önce başlayıp sonra yazar: geçmiş ikisinden de önceki düzendir', async () => {
    await saatiKur(`${tarihEkle(bugun, 1)}T00:00:30`);
    const { promise: bBasladi, resolve: bBaslat } = bekleme();
    const { promise: aYazdi, resolve: aYaz } = bekleme();
    const yaz = (db: Db, vardiyaId: number) => matrisYaz(db, yonetici, { isMerkeziId: merkez, gun: haftaGunu(bugun), vardiyaId, acik: false });
    // B'nin işlemi bugün başlar (current_date bugün); A yazıp bitirdikten sonra, saat ertesi güne geçmişken yazar.
    const b = vt().tx(async (db) => { await db.sorgu('SELECT 1'); await sahteSaatle(db); bBaslat(undefined); await aYazdi; await yaz(db, gunduz); });
    await bBasladi;
    await vt().tx(async (db) => { await sahteSaatle(db); await yaz(db, aksam); });
    aYaz(undefined);
    await b;
    assert.deepEqual(await kayitlar(), [bugun]);
    assert.equal((await kayit(bugun)).matris[String(merkez)]!.length, 14);
    assert.deepEqual([await sure(dun), await sure(bugun)], [960, 960]);
  });

  test('K10: aynı anda yazan ikinci kişi bekler; biri geri alınsa da geçmiş ilk düzendir', async () => {
    const { promise: aYazdi, resolve: aYaz } = bekleme();
    const { promise: bitir, resolve: aBitir } = bekleme();
    const yaz = (db: Db, vardiyaId: number) => matrisYaz(db, yonetici, { isMerkeziId: merkez, gun: haftaGunu(dun), vardiyaId, acik: false });
    const a = assert.rejects(vt().tx(async (db) => { await yaz(db, aksam); aYaz(undefined); await bitir; throw new Error('geri al'); }), /geri al/);
    await aYazdi;
    const b = vt().tx((db) => yaz(db, gunduz));
    aBitir(undefined);
    await Promise.all([a, b]);
    assert.deepEqual(await kayitlar(), [dun]);
    assert.equal((await kayit(dun)).matris[String(merkez)]!.length, 14);
  });

  test('R3: hafta uygula ile hücre yazımı aynı anda koşar, karşılıklı kilitlenmez', async () => {
    for (let i = 0; i < 5; i += 1) {
      await Promise.all([
        komut('/vardiya-matrisi/hafta-uygula', { kaynakIsMerkeziId: merkez }), komut('/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId: aksam, acik: i % 2 === 1 }),
        komut('/vardiya-matrisi/kopyala', { kaynakIsMerkeziId: merkez, hedefIsMerkeziIdleri: [merkezB] }), komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: gunduz }),
      ]);
    }
  });

  test('K14: gece yarısından sonra yapılan değişiklikte dün tesis saatine göredir', async () => {
    await saatiKur(`${bugun}T00:30:00`);
    await vt().tx(async (db) => { await sahteSaatle(db); await matrisYaz(db, yonetici, { isMerkeziId: merkez, gun: 1, vardiyaId: aksam, acik: false }); });
    assert.deepEqual(await kayitlar(), [dun]);
  });

  test('T1, R2: ilk tanım geriye de geçerlidir; bilerek boşaltılan merkez geçmişte boş kalır', async () => {
    await komut('/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkezB], gunler: [1, 2, 3, 4, 5, 6, 7], vardiyaIdleri: [gunduz], kip: 'ayarla' });
    await komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: gunduz });
    const oku = (tur: 'is-merkezi' | 'kisi', id: number) => vt().tx(async (db) => {
      const t = (await calismaTakvimi(db, { tur, id }, { baslangic: dun, bitis: dun }))!;
      return [t.gunler[0]!.dakika, t.vardiyaTanimli];
    });
    assert.deepEqual(await oku('is-merkezi', merkezB), [480, true]);
    assert.deepEqual(await oku('kisi', kisi), [480, true]);
    const k = await kayit(dun);
    assert.ok(!(String(merkezB) in k.matris) && !(String(kisi) in k.kisiler));
    await gecmiseYaz(tarihEkle(bugun, -5), { ...k, matris: { ...k.matris, [String(merkezB)]: [] } });
    const eski = (await vt().tx((db) => calismaTakvimi(db, { tur: 'is-merkezi', id: merkezB }, { baslangic: tarihEkle(bugun, -6), bitis: tarihEkle(bugun, -5) })))!;
    assert.deepEqual([eski.gunler.map((g) => g.dakika), eski.vardiyaTanimli], [[0, 0], false]);
  });

  test('K18, K21: silinen vardiya ve kişi eski kayıtta durur, okuma sürer; bugün boşaltılan merkezin eski günleri tanımlı görünür', async () => {
    await komut('/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkez], gunler: [1, 2, 3, 4, 5, 6, 7], vardiyaIdleri: [], kip: 'ayarla' });
    const k = await kayit(dun);
    await gecmiseYaz(tarihEkle(bugun, -3), { ...k, matris: { ...k.matris, 2147483000: [{ gun: 1, vardiyaId: 2147483001 }] }, kisiler: { 2147483002: 2147483001 } });
    const t = (await vt().tx((db) => calismaTakvimi(db, { tur: 'is-merkezi', id: merkez }, { baslangic: tarihEkle(bugun, -4), bitis: bugun })))!;
    assert.deepEqual([t.gunler.map((g) => g.dakika), t.vardiyaTanimli], [[960, 960, 960, 960, 0], true]);
  });

  test('K22: geçmişe yazılan kapalı gün düzen kaydı varken de hemen etki eder', async () => {
    await aksamiYaz(false);
    await komut('/takvim-gunleri', { tarih: dun, tur: 'kapali', ad: null });
    assert.equal(await sure(dun), 0);
    await komut(`/takvim-gunleri/${dun}/kaldir`);
    assert.equal(await sure(dun), 960);
  });

  test('4931 K18f: geçmiş tarihli fazla mesai kişinin o günkü vardiyasıyla denetlenir', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    await komut(`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: aksam });
    const dene = async (tarih: string, baslangic: string, bitis: string) => (await app.inject({
      method: 'POST', url: '/api/fazla-mesai', headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      payload: { tarih, baslangic, bitis, kapsam: 'is-merkezi', isMerkeziId: merkez, kisiIdleri: [kisi] },
    })).statusCode;
    // Dün gündüz çalıştı, bugünden sonra akşam çalışıyor; dünün gecesi bugünün akşamına değmez.
    assert.deepEqual([await dene(dun, '09:00', '10:00'), await dene(dun, '17:00', '18:00')], [400, 200]);
    assert.deepEqual([await dene(bugun, '17:00', '18:00'), await dene(bugun, '09:00', '10:00')], [400, 200]);
    await o().sahip.sorgu('DELETE FROM vardiya_fazla_mesai_kisi');
    await o().sahip.sorgu('DELETE FROM vardiya_fazla_mesai');
  });

  test('K11: ekran ve plan girdisi bugünkü düzeni verir', async () => {
    await aksamiYaz(false);
    assert.equal((await vt().tx(vardiyaMatrisi)).filter((m) => m.vardiyaId === aksam).length, 5);
    assert.equal((await bugunkuTakvim()).matris.length, 12);
  });

  // Yeni bir yazma ucu eklenince bu test düşer: uç ya düzeni saklar (govdeler) ya da düzeni değiştirmediği burada söylenir.
  test('K12: düzeni yazan her uç geçmişi saklar', async () => {
    const govdeler: Record<string, () => [string, unknown]> = {
      '/vardiyalar': () => ['/vardiyalar', { ad: 'Ek', baslangic: '08:00', bitis: '12:00', molalar: [] }],
      '/vardiyalar/:id/guncelle': () => [`/vardiyalar/${gunduz}/guncelle`, { ad: 'Gündüz', baslangic: '08:00', bitis: '15:00', molalar: [], aktif: true }],
      '/vardiya-matrisi/degistir': () => ['/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId: aksam, acik: false }],
      '/vardiya-matrisi/hafta-uygula': () => ['/vardiya-matrisi/hafta-uygula', { kaynakIsMerkeziId: merkez }],
      '/vardiya-matrisi/toplu-yaz': () => ['/vardiya-matrisi/toplu-yaz', { isMerkeziIdleri: [merkez], gunler: [2], vardiyaIdleri: [aksam], kip: 'kaldir' }],
      '/vardiya-matrisi/kopyala': () => ['/vardiya-matrisi/kopyala', { kaynakIsMerkeziId: merkez, hedefIsMerkeziIdleri: [merkezB] }],
      '/kisi-vardiyalari/:kisiId/belirle': () => [`/kisi-vardiyalari/${kisi}/belirle`, { vardiyaId: gunduz }],
      '/kisi-vardiyalari/toplu-belirle': () => ['/kisi-vardiyalari/toplu-belirle', { kisiIdleri: [kisi], vardiyaId: aksam }],
      '/vardiya-gunleri/degistir': () => ['/vardiya-gunleri/degistir', { vardiyaId: gunduz, gunler: [1] }],
      '/departman-vardiyalari/:departmanNo/belirle': () => [`/departman-vardiyalari/${departman}/belirle`, { vardiyaId: gunduz }],
      '/vardiya-varsayilani/belirle': () => ['/vardiya-varsayilani/belirle', { vardiyaId: gunduz }],
      '/vardiya-duzeltmeleri': () => ['/vardiya-duzeltmeleri', { ilkGun: dun, sonGun: null, gerekce: 'ORN', satirlar: [{ tur: 'matris', hedefId: merkez, gun: 3, deger: [] }] }],
    };
    // Özet yazmaz; geri alma ve ileri tarihli değişiklik bugünkü düzene dokunmaz (VR-35, VR-36).
    const duzenDisi = /^\/(takvim-gunleri|planli-duruslar|fazla-mesai|vardiya-ileri-degisiklikleri|vardiya-duzeltmeleri\/(ozet|:id))(\/|$)/;
    const yazanlar = uclar.filter((u) => u.yontem === 'POST' && !duzenDisi.test(u.yol)).map((u) => u.yol);
    assert.deepEqual([...yazanlar].sort(), Object.keys(govdeler).sort());
    for (const yol of yazanlar) {
      await o().sahip.sorgu('ALTER TABLE vardiya_duzen_gecmisi DISABLE TRIGGER USER');
      await o().sahip.sorgu('DELETE FROM vardiya_duzen_gecmisi');
      await o().sahip.sorgu('ALTER TABLE vardiya_duzen_gecmisi ENABLE TRIGGER USER');
      const once = await vt().tx(duzenTablolari);
      const [url, govde] = govdeler[yol]!();
      const surum = (await bugunkuTakvim()).vardiyalar.find((x) => x.id === gunduz)!.surum;
      await komut(url, yol.endsWith('/guncelle') ? { ...(govde as object), surum } : govde);
      assert.notDeepEqual(await vt().tx(duzenTablolari), once, `${yol} düzeni değiştirmedi`);
      assert.deepEqual(await kayitlar(), [dun], yol);
    }
  });

  test('K13: saklanan kayıt güncellenmez, silinmez, boşaltılmaz', async () => {
    await aksamiYaz(false);
    for (const sql of ["UPDATE vardiya_duzen_gecmisi SET duzen = '{}'", 'DELETE FROM vardiya_duzen_gecmisi', 'TRUNCATE vardiya_duzen_gecmisi']) {
      await assert.rejects(o().sahip.sorgu(sql), /yalnız ekleme/, sql);
    }
  });
});
