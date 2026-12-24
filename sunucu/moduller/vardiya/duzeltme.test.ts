import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { RaporCevabi } from '#paylasilan/sozlesme/rapor.ts';
import type { DuzeltmeListesi, DuzeltmeOzeti, DuzeltmeSatiri, TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { basladigiGunTakvimi, calismaTakvimi, calismaTakvimleri, kisilerinIsGunleri, tesisIsGunleri, vardiyaKadrosu } from './disari.ts';
import { duzeltmeYaz } from './duzeltme.ts';
import { haftaGunu, tarihEkle } from './kurallar.ts';
import { gunlukMesai } from './servis.ts';
import { bugun as bugunOku } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

describe('4931: geçmiş günün vardiya düzeni gerekçeyle düzeltilir (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, cerez = '', kisitli = '', ikci = '', gecmissiz = '', operator = '';
  let bugun = '';
  let merkez = 0, merkezB = 0, gunduz = 0, aksam = 0, kisi = 0, kisiB = 0, ofisci = 0, departman = 0;
  let yonetici: Kullanici;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const vt = (): TestVeritabani['vt'] => o().vt;
  // n gün önce.
  const g = (n: number): string => tarihEkle(bugun, -n);
  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, kimlik: string = randomUUID()) =>
    app.inject({ method: yontem, url: `/api${url}`, headers: { cookie: kim, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const tamam = async <T>(yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> => {
    const y = await istek(cerez, yontem, url, payload);
    assert.equal(y.statusCode, 200, y.body);
    return y.json() as T;
  };
  const govde = (ilkGun: string, sonGun: string | null, ...satirlar: DuzeltmeSatiri[]) => ({ ilkGun, sonGun, gerekce: 'ORN yanlış girilmiş', satirlar });
  const duzelt = async (ilkGun: string, sonGun: string | null, ...satirlar: DuzeltmeSatiri[]): Promise<number> =>
    (await tamam<DuzeltmeListesi>('POST', '/vardiya-duzeltmeleri', govde(ilkGun, sonGun, ...satirlar))).duzeltmeler[0]!.id;
  const geriAl = (id: number, kim = cerez, gerekce: string | undefined = 'ORN vazgeçildi') => istek(kim, 'POST', `/vardiya-duzeltmeleri/${id}/geri-al`, { gerekce });
  const ozet = (ilkGun: string, sonGun: string | null, ...satirlar: DuzeltmeSatiri[]) => tamam<DuzeltmeOzeti>('POST', '/vardiya-duzeltmeleri/ozet', { ilkGun, sonGun, satirlar });
  // [n gün önce ... bugün] günlerinin iş merkezi dakikaları.
  const dakikalar = async (n: number, id = merkez): Promise<number[]> => {
    const t = await vt().tx((db) => calismaTakvimleri(db, [{ tur: 'is-merkezi', id }], { baslangic: g(n), bitis: bugun }));
    return t.get(`is-merkezi:${id}`)!.gunler.map((x) => x.dakika);
  };
  const matris = (n: number, ...deger: number[]): DuzeltmeSatiri => ({ tur: 'matris', hedefId: merkez, gun: haftaGunu(g(n)), deger });
  const kisiSatiri = (deger: number | null, hedefId = kisi): DuzeltmeSatiri => ({ tur: 'kisi', hedefId, deger });
  const kisininVardiyalari = (n: number, id = kisi) => vt().tx(async (db) => {
    const sonuc: (number | null)[] = [];
    for (let i = n; i >= 0; i -= 1) sonuc.push((await gunlukMesai(db, g(i))).satirlar.find((x) => x.kisiId === id)!.vardiyaId);
    return sonuc;
  });
  const yerelSaat = (an: string) => tesisSaati(Date.parse(an)).slice(-5);
  const sayilar = async () => (await o().sahip.tek<{ a: number; b: number; c: number; d: number }>(
    `SELECT (SELECT count(*)::int FROM vardiya_duzeltme_islemi) AS a, (SELECT count(*)::int FROM vardiya_duzeltme_satiri) AS b,
            (SELECT count(*)::int FROM vardiya_duzeltme_iptali) AS c, (SELECT count(*)::int FROM vardiya_duzen_gecmisi) AS d`))!;
  const TABLOLAR = ['vardiya_duzeltme_iptali', 'vardiya_duzeltme_satiri', 'vardiya_duzeltme_islemi', 'vardiya_duzen_gecmisi'];

  before(async () => {
    ortam = await testVeritabaniKur('vardiya_duzeltme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const kisiAc = (kullaniciAdi: string) => vt().tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const giris = async (kullaniciAdi: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } })).headers['set-cookie']).split(';')[0]!;
    // Rolü yalnız verilen işlemler olan kişi.
    const rollu = async (ad: string, islemler: string[]) => {
      const id = await kisiAc(ad);
      const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${ad}`]))!.id;
      await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, i FROM unnest($2::text[]) i', [rol, islemler]);
      await o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) VALUES ($1, $2)', [id, rol]);
      await o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = $1 AND rol_id <> $2', [id, rol]);
      return { id, cerez: await giris(ad) };
    };
    yoneticiId = await kisiAc('yonetici');
    [kisi, kisiB, ofisci] = [await kisiAc('operatora'), await kisiAc('operatorb'), await kisiAc('ofisci')];
    yonetici = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
    cerez = await giris('yonetici');
    const k = await rollu('kisitli', ['vardiya.yaz', 'vardiya.gecmis-yaz', 'sayfa.vardiya']);
    kisitli = k.cerez;
    ikci = (await rollu('ikci', ['vardiya.tanim-yaz', 'vardiya.gecmis-yaz'])).cerez;
    gecmissiz = (await rollu('gecmissiz', ['vardiya.yaz', 'sayfa.vardiya'])).cerez;
    operator = (await rollu('operator', ['arkon.operator'])).cerez;
    merkez = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'VD-A', ad: 'Deneme merkez', aciklama: null })).id;
    merkezB = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'VD-B', ad: 'Deneme merkez B', aciklama: null })).id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [k.id, merkez]);
    for (const [kod, m, kisiId] of [['VD-I', merkez, kisi], ['VD-J', merkezB, kisiB]] as const) {
      const istasyon = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod, ad: 'Deneme istasyon', isMerkeziId: m })).id;
      await tamam('POST', '/makineler', { kod: `${kod}-M`, ad: 'Deneme makine', istasyonId: istasyon });
      await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE - 60, '100.00')", [istasyon, kisiId]);
    }
    departman = (await o().sahip.tek<{ no: number }>(
      "INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_dep', 'Deneme departman', $1, $1) RETURNING no", [yoneticiId]))!.no;
    await o().sahip.sorgu(`INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, departman_no, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('dnm_ofis', 'Ad', 'Deneme', $1, $2, $3, $4, $4)`, [ofisci, departman, merkez, yoneticiId]);
    bugun = await vt().tx(bugunOku);
    const ac = async (ad: string, bas: string, bit: string) =>
      (await o().sahip.tek<{ id: number }>('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]))!.id;
    gunduz = await ac('Gündüz', '08:00', '16:00');
    aksam = await ac('Akşam', '16:00', '00:00');
  });
  after(async () => { await ortam?.kaldir(); });

  beforeEach(async () => {
    // Defterler yalnız eklenir; her test yerleşik düzenden başlasın diye tetikler yalnız burada kapanır.
    for (const t of TABLOLAR) await o().sahip.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    for (const t of TABLOLAR) await o().sahip.sorgu(`DELETE FROM ${t}`);
    for (const t of TABLOLAR) await o().sahip.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
    for (const t of ['vardiya_fazla_mesai_kisi', 'vardiya_fazla_mesai', 'vardiya_kisi', 'vardiya_departman', 'vardiya_varsayilani', 'vardiya_gunu', 'vardiya_matrisi', 'vardiya_molasi']) await o().sahip.sorgu(`DELETE FROM ${t}`);
    await o().sahip.sorgu("UPDATE vardiya SET ad = CASE id WHEN $1 THEN 'Gündüz' ELSE 'Akşam' END, baslangic = CASE id WHEN $1 THEN '08:00'::time ELSE '16:00' END, bitis = CASE id WHEN $1 THEN '16:00'::time ELSE '00:00' END, aktif = true", [gunduz]);
    await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT m, g, v FROM generate_series(1, 7) g, unnest($1::int[]) v, unnest($2::int[]) m', [[gunduz, aksam], [merkez, merkezB]]);
    await o().sahip.sorgu('INSERT INTO vardiya_gunu (vardiya_id, gun) SELECT $1, g FROM generate_series(1, 7) g', [gunduz]);
  });

  test('K1, K12, K18: tek günün düzeltmesi yalnız o iş merkezinin o gününü değiştirir; düzeltme yokken her gün aynıdır', async () => {
    assert.deepEqual(await dakikalar(9), Array(10).fill(960));
    // Aralık bir haftayı kapsar; hedef haftanın tek günü olduğu için yalnız o gün değişir.
    await duzelt(g(8), g(2), matris(5, gunduz));
    assert.deepEqual(await dakikalar(9), [960, 960, 960, 960, 480, 960, 960, 960, 960, 960]);
    assert.deepEqual(await dakikalar(9, merkezB), Array(10).fill(960));
    // Bir hafta önceki aynı gün aralığın dışındadır.
    assert.equal((await dakikalar(12))[0], 960);
    assert.deepEqual(await sayilar(), { a: 1, b: 1, c: 0, d: 0 });
  });

  test('K2, K18: kişinin vardiyası aralıkta düzelir; günlük mesai, iş günü, kadro ve takvim o günlerde yeni, dışında eskidir', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    await duzelt(g(4), g(2), kisiSatiri(aksam));
    assert.deepEqual(await kisininVardiyalari(6), [gunduz, gunduz, aksam, aksam, aksam, gunduz, gunduz]);
    const oku = (n: number) => vt().tx(async (db) => [
      (await kisilerinIsGunleri(db, [kisi], { baslangic: g(n), bitis: g(n) })).get(kisi)!.vardiyaId,
      ...(await vardiyaKadrosu(db, g(n))).filter((x) => x.kisiIdleri.includes(kisi)).map((x) => x.vardiyaId),
    ]);
    assert.deepEqual([await oku(5), await oku(4), await oku(2), await oku(1)], [[gunduz, gunduz], [aksam, aksam], [aksam, aksam], [gunduz, gunduz]]);
    // Hiç vardiyası girilmemiş kişinin düzeltmesi de aralığın dışına sızmaz.
    await duzelt(g(4), g(3), kisiSatiri(gunduz, kisiB));
    assert.deepEqual(await kisininVardiyalari(6, kisiB), [null, null, gunduz, gunduz, null, null, null]);
  });

  test('K3, K18e: vardiya saati düzelince OEE raporu ve süzgeci düzeltilmiş saati verir; sonradan adı değişen vardiya bulunur', async () => {
    const rapor = async (vardiya?: string) => (await tamam<RaporCevabi>('GET', `/oee/rapor?${new URLSearchParams({ sinirlar: [g(3), g(1)].map((t) => tesisGunBasi(t)).join(','), ...(vardiya ? { vardiya } : {}) }).toString()}`)).tesis.planliDk;
    const once = [await rapor(), await rapor('Akşam')];
    await duzelt(g(3), g(3), { tur: 'vardiya', hedefId: aksam, deger: { baslangic: '16:00', bitis: '20:00', aktif: true, molalar: [{ baslangic: '18:00', bitis: '18:30' }] } });
    const sonra = [await rapor(), await rapor('Akşam')];
    // İki iş merkezi, birer makine: her birinde 480 yerine 210 dakika.
    assert.deepEqual([once[0]! - sonra[0]!, once[1]! - sonra[1]!], [540, 540]);
    const v = (await tamam<TakvimCevabi>('GET', '/vardiya-takvimi')).vardiyalar.find((x) => x.id === aksam)!;
    await tamam('POST', `/vardiyalar/${aksam}/guncelle`, { ad: 'Gece', baslangic: '16:00', bitis: '00:00', molalar: [], aktif: true, surum: v.surum });
    assert.deepEqual([await rapor('Gece'), await rapor('Akşam')], [sonra[1], sonra[1]]);
  });

  test('K2 (ofis): vardiyanın günü, departman ve tesis varsayılanı düzelir', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_varsayilani (tek, vardiya_id) VALUES (true, $1)', [gunduz]);
    const gunler = () => vt().tx(async (db) => [
      await tesisIsGunleri(db, { baslangic: g(4), bitis: bugun }), (await kisilerinIsGunleri(db, [ofisci], { baslangic: g(4), bitis: bugun })).get(ofisci)!.gunler,
    ]);
    const hepsi = [g(4), g(3), g(2), g(1), bugun];
    assert.deepEqual(await gunler(), [hepsi, hepsi]);
    await duzelt(g(4), g(1), { tur: 'vardiya-gunu', hedefId: gunduz, gun: haftaGunu(g(4)), deger: false });
    await duzelt(g(3), g(3), { tur: 'departman', hedefId: departman, deger: aksam });
    await duzelt(g(1), g(1), { tur: 'varsayilan', deger: aksam });
    assert.deepEqual(await gunler(), [[g(3), g(2), bugun], [g(2), bugun]]);
  });

  test('K2: iş günü sayımı düzeltilen aralığın ortasından başlasa da yalnız istenen günleri verir', async () => {
    await duzelt(g(8), g(2), kisiSatiri(aksam), { tur: 'vardiya-gunu', hedefId: gunduz, gun: haftaGunu(g(1)), deger: true });
    const aralik = { baslangic: g(4), bitis: bugun };
    const r = await vt().tx(async (db) => ({ kisi: (await kisilerinIsGunleri(db, [kisi], aralik)).get(kisi)!.gunler, tesis: await tesisIsGunleri(db, aralik) }));
    assert.deepEqual(r.kisi, [g(4), g(3), g(2), g(1), bugun]);
    assert.ok(r.tesis.every((t) => t >= g(4)), r.tesis.join());
  });

  test('K4, E8: "ve bundan sonra" geçmişi ve bugünü birlikte yazar; sürüm bayatsa ikisi de değişmez; geri alma bugüne dokunmaz', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, aksam]);
    const satirlar = [matris(0, gunduz), matris(1, gunduz), kisiSatiri(gunduz)];
    const id = await duzelt(g(2), null, ...satirlar);
    assert.deepEqual(await dakikalar(3), [960, 960, 480, 480]);
    assert.deepEqual(await kisininVardiyalari(3), [aksam, gunduz, gunduz, gunduz]);
    const { duzeltmeler: [d] } = await tamam<DuzeltmeListesi>('GET', '/vardiya-duzeltmeleri');
    assert.deepEqual([d!.sonGun, d!.bundanSonra, d!.geriAlinabilir], [g(1), true, true]);
    assert.equal((await geriAl(id)).statusCode, 200);
    assert.deepEqual(await dakikalar(3), [960, 960, 960, 480]);
    assert.deepEqual(await kisininVardiyalari(3), [aksam, aksam, aksam, gunduz]);

    const saat: DuzeltmeSatiri = { tur: 'vardiya', hedefId: gunduz, deger: { baslangic: '08:00', bitis: '12:00', aktif: true, molalar: [] } };
    const once = { sayilar: await sayilar(), dakikalar: await dakikalar(3) };
    const surum = (await tamam<TakvimCevabi>('GET', '/vardiya-takvimi')).vardiyalar.find((x) => x.id === gunduz)!.surum;
    const dene = async (vardiyaSurumleri?: Record<string, number>) => (await istek(cerez, 'POST', '/vardiya-duzeltmeleri', { ...govde(g(2), null, saat, kisiSatiri(aksam)), vardiyaSurumleri })).statusCode;
    assert.deepEqual([await dene(), await dene({ [gunduz]: surum + 1 })], [400, 409]);
    assert.deepEqual({ sayilar: await sayilar(), dakikalar: await dakikalar(3) }, once);
    assert.equal(await dene({ [gunduz]: surum }), 200);
    assert.deepEqual(await dakikalar(3), [960, 720, 720, 240]);
  });

  test('K4, K7, K18: hiç tanımı olmayan kişi ve iş merkezinde de seçilen günden öncesi değişmez, geri alınca geçmiş döner', async () => {
    await o().sahip.sorgu('DELETE FROM vardiya_matrisi WHERE is_merkezi_id = $1', [merkez]);
    const [G, A] = [gunduz, aksam];
    const id = await duzelt(g(2), null, kisiSatiri(G), matris(0, G), matris(1, G), matris(2, G), matris(3, G));
    assert.deepEqual([await kisininVardiyalari(5), await dakikalar(5)], [[null, null, null, G, G, G], [0, 0, 0, 480, 480, 480]]);
    assert.equal((await geriAl(id)).statusCode, 200);
    assert.deepEqual([await kisininVardiyalari(5), await dakikalar(5)], [[null, null, null, null, null, G], [0, 0, 0, 0, 0, 480]]);

    // İlk vardiyası bugün girilen kişinin geçmişi onunla okunur (VR-34); aynı gün yapılan düzeltme o geçmişi değiştirmez, ikincisi de.
    await tamam('POST', `/kisi-vardiyalari/${kisiB}/belirle`, { vardiyaId: A });
    assert.deepEqual(await kisininVardiyalari(4, kisiB), [A, A, A, A, A]);
    const ilk = await duzelt(g(2), null, kisiSatiri(G, kisiB));
    const ikinci = await duzelt(g(1), null, kisiSatiri(null, kisiB));
    assert.deepEqual(await kisininVardiyalari(4, kisiB), [A, A, G, null, null]);
    for (const x of [ilk, ikinci]) assert.equal((await geriAl(x)).statusCode, 200);
    assert.deepEqual(await kisininVardiyalari(4, kisiB), [A, A, A, A, null]);
  });

  test('K4: "ve bundan sonra" altı türün hepsini bugünkü düzene de yazar; hiçbirinin seçilen günden öncesi değişmez', async () => {
    const yeni = (await o().sahip.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN yeni', '01:00', '02:00') RETURNING id"))!.id;
    const oku = async (tarih?: string) => {
      const t = await tamam<TakvimCevabi>('GET', `/vardiya-takvimi${tarih === undefined ? '' : `?tarih=${tarih}`}`);
      const v = t.vardiyalar.find((x) => x.id === yeni)!;
      return {
        saat: [v.baslangic, v.bitis, v.molalar], matris: t.matris.filter((x) => x.isMerkeziId === merkez && x.gun === 1).map((x) => x.vardiyaId).sort((a, b) => a - b),
        gun: (t.vardiyaGunleri ?? []).filter((x) => x.vardiyaId === yeni), kisi: t.kisiVardiyalari, departman: t.departmanVardiyalari, varsayilan: t.varsayilanVardiyaId,
      };
    };
    const once = await oku();
    const molalar = [{ baslangic: '02:00', bitis: '02:30' }];
    const satirlar: DuzeltmeSatiri[] = [
      { tur: 'vardiya', hedefId: yeni, deger: { baslangic: '01:00', bitis: '05:00', aktif: true, molalar } }, { tur: 'matris', hedefId: merkez, gun: 1, deger: [yeni] },
      { tur: 'vardiya-gunu', hedefId: yeni, gun: 2, deger: true }, kisiSatiri(yeni), { tur: 'departman', hedefId: departman, deger: yeni }, { tur: 'varsayilan', deger: yeni },
    ];
    const id = (await tamam<DuzeltmeListesi>('POST', '/vardiya-duzeltmeleri', { ...govde(g(2), null, ...satirlar), vardiyaSurumleri: { [yeni]: 1 } })).duzeltmeler[0]!.id;
    const sonra = {
      saat: ['01:00', '05:00', molalar], matris: [yeni], gun: [{ vardiyaId: yeni, gun: 2 }], kisi: [{ kisiId: kisi, vardiyaId: yeni }],
      departman: [{ departmanNo: departman, vardiyaId: yeni }], varsayilan: yeni,
    };
    assert.deepEqual([await oku(g(3)), await oku(g(2)), await oku(g(1)), await oku()], [once, sonra, sonra, sonra]);
    assert.equal((await geriAl(id)).statusCode, 200);
    assert.deepEqual([await oku(g(3)), await oku(g(1)), await oku()], [once, once, sonra]);
    for (const x of ['vardiya_matrisi', 'vardiya_kisi', 'vardiya_departman', 'vardiya_varsayilani', 'vardiya_gunu', 'vardiya_molasi']) await o().sahip.sorgu(`DELETE FROM ${x} WHERE vardiya_id = $1`, [yeni]);
    await o().sahip.sorgu('DELETE FROM vardiya WHERE id = $1', [yeni]);
  });

  test('K18b: geri almada hedefin yazma yetkisi, iş merkezi kapsamı ve tesis geneli ayrı ayrı aranır', async () => {
    const merkezBde = await duzelt(g(3), g(2), { tur: 'matris', hedefId: merkezB, gun: 1, deger: [] });
    const saat: DuzeltmeSatiri = { tur: 'vardiya', hedefId: gunduz, deger: { baslangic: '08:00', bitis: '12:00', aktif: true, molalar: [] } };
    const geneller = [await duzelt(g(3), g(2), saat), await duzelt(g(3), g(2), { tur: 'departman', hedefId: departman, deger: gunduz }), await duzelt(g(3), g(2), { tur: 'varsayilan', deger: gunduz })];
    assert.equal((await geriAl(merkezBde, kisitli)).statusCode, 403, 'iş merkezi kapsam dışı');
    for (const id of geneller) assert.equal((await geriAl(id, kisitli)).statusCode, 403, 'tesis geneli');
    assert.equal((await geriAl(merkezBde, ikci)).statusCode, 403, 'matrisi yazamayan geri alamaz');
    assert.equal((await sayilar()).c, 0);
    assert.equal((await geriAl(geneller[0]!, ikci)).statusCode, 200);
  });

  test('E3, E4: kapalı gün düzeltmenin üstünde kalır; önceki geceden taşan vardiya eski saatiyle biter', async () => {
    await o().sahip.sorgu("UPDATE vardiya SET baslangic = '22:00', bitis = '06:00' WHERE id = $1", [aksam]);
    await duzelt(g(2), g(2), { tur: 'vardiya', hedefId: aksam, deger: { baslangic: '22:00', bitis: '02:00', aktif: true, molalar: [] } });
    const oku = async (n: number) => (await vt().tx((db) => calismaTakvimi(db, { tur: 'is-merkezi', id: merkez }, { baslangic: g(n), bitis: g(n) })))!.araliklar
      .map((a) => [yerelSaat(a.baslangic), yerelSaat(a.bitis)]);
    const gun = (sabah: string) => [['00:00', sabah], ['08:00', '16:00'], ['22:00', '00:00']];
    assert.deepEqual([await oku(3), await oku(2), await oku(1)], [gun('06:00'), gun('06:00'), gun('02:00')]);
    await tamam('POST', '/takvim-gunleri', { tarih: g(2), tur: 'kapali', ad: null });
    assert.equal((await dakikalar(2))[0], 0);
    await tamam('POST', `/takvim-gunleri/${g(2)}/kaldir`);
  });

  test('K5, K6: yetki, gerekçe, aralık, hedef ve kapsam; reddedilen istek kayıt bırakmaz', async () => {
    const dene = async (kim: string, g2: unknown, url = '') => (await istek(kim, 'POST', `/vardiya-duzeltmeleri${url}`, g2)).statusCode;
    const iyi = govde(g(3), g(2), matris(3, gunduz));
    assert.equal(await dene(gecmissiz, iyi), 403, 'geçmiş yetkisi yok');
    assert.equal(await dene(ikci, iyi), 403, 'matris yazma yetkisi yok');
    assert.equal(await dene(ikci, iyi, '/ozet'), 403);
    assert.equal(await dene(cerez, { ...iyi, gerekce: '   ' }), 400);
    for (const [ilk, son] of [[g(3), bugun], [g(3), tarihEkle(bugun, 5)], [g(2), g(3)], [bugun, null]] as const) assert.equal(await dene(cerez, govde(ilk, son, matris(3, gunduz))), 400, `${ilk} ${String(son)}`);
    const YOK = 2147483647;
    const bozuklar: DuzeltmeSatiri[] = [
      matris(3, YOK), { tur: 'matris', hedefId: YOK, gun: 1, deger: [] }, kisiSatiri(gunduz, YOK), kisiSatiri(YOK), { tur: 'departman', hedefId: YOK, deger: gunduz }, { tur: 'varsayilan', deger: YOK },
      { tur: 'vardiya', hedefId: gunduz, deger: { baslangic: '08:00', bitis: '08:00', aktif: true, molalar: [] } }, { tur: 'vardiya-gunu', hedefId: YOK, gun: 1, deger: true },
    ];
    for (const s of bozuklar) assert.equal(await dene(cerez, govde(g(3), g(2), s)), 400, JSON.stringify(s));
    assert.equal(await dene(cerez, govde(g(3), g(2), kisiSatiri(gunduz), kisiSatiri(aksam))), 400, 'aynı hedef iki kez');
    // Biri kapsam dışıysa hiçbiri yazılmaz; tesis geneli hedef iş merkezi kısıtı olmayan kişinindir.
    const b: DuzeltmeSatiri = { tur: 'matris', hedefId: merkezB, gun: 1, deger: [] };
    for (const l of [[matris(3, gunduz), b], [kisiSatiri(gunduz), kisiSatiri(gunduz, kisiB)], [{ tur: 'varsayilan', deger: gunduz }]] as DuzeltmeSatiri[][]) assert.equal(await dene(kisitli, govde(g(3), g(2), ...l)), 403);
    assert.deepEqual(await sayilar(), { a: 0, b: 0, c: 0, d: 0 });
    assert.equal(await dene(kisitli, iyi), 200);
    assert.equal(await dene(ikci, govde(g(3), g(2), kisiSatiri(gunduz))), 200);
  });

  test('K7, K19, K19b: geri alma önceki düzeltmeyi geri getirir; haftanın başka günü ve sıra karışmaz', async () => {
    const a = await duzelt(g(9), g(3), kisiSatiri(gunduz));
    const b = await duzelt(g(6), g(1), kisiSatiri(aksam));
    const [G, A] = [gunduz, aksam];
    assert.deepEqual(await kisininVardiyalari(10), [null, G, G, G, A, A, A, A, A, A, null]);
    assert.equal((await geriAl(b)).statusCode, 200);
    assert.deepEqual(await kisininVardiyalari(10), [null, G, G, G, G, G, G, G, null, null, null]);
    assert.equal((await geriAl(b)).statusCode, 409, 'ikinci kez geri alınmaz');
    const c = await duzelt(g(6), g(1), kisiSatiri(aksam));
    assert.equal((await geriAl(a)).statusCode, 200);
    assert.deepEqual(await kisininVardiyalari(10), [null, null, null, null, A, A, A, A, A, A, null]);
    assert.equal((await geriAl(c)).statusCode, 200);
    assert.deepEqual(await kisininVardiyalari(10), Array(11).fill(null));

    const ilk = await duzelt(g(5), g(4), matris(5, gunduz));
    await duzelt(g(5), g(4), matris(4, aksam));
    await geriAl(ilk);
    assert.deepEqual(await dakikalar(6), [960, 960, 480, 960, 960, 960, 960]);
  });

  test('K8: düzeltmeden sonra bugünkü düzen değişir; düzeltilen ve öteki geçmiş günler bozulmaz', async () => {
    await duzelt(g(3), g(3), matris(3, gunduz));
    for (let n = 0; n < 7; n += 1) await tamam('POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: haftaGunu(g(n)), vardiyaId: gunduz, acik: false });
    assert.deepEqual(await dakikalar(4), [960, 480, 960, 960, 480]);
    assert.equal((await sayilar()).d, 1);
  });

  test('K9: düzeltilen son günde başlayan gece vardiyası ertesi sabah da başladığı günün saatiyledir', async () => {
    await duzelt(g(2), g(2), { tur: 'vardiya', hedefId: aksam, deger: { baslangic: '22:00', bitis: '06:00', aktif: true, molalar: [] } });
    const oku = async (n: number) => (await vt().tx((db) => calismaTakvimi(db, { tur: 'is-merkezi', id: merkez }, { baslangic: g(n), bitis: g(n) })))!.araliklar
      .map((a) => [yerelSaat(a.baslangic), yerelSaat(a.bitis)]);
    assert.deepEqual([await oku(3), await oku(2), await oku(1)], [
      [['08:00', '00:00']], [['08:00', '16:00'], ['22:00', '00:00']], [['00:00', '06:00'], ['08:00', '00:00']],
    ]);
    const gece = await vt().tx((db) => basladigiGunTakvimi(db, { tur: 'is-merkezi', id: merkez }, g(2)));
    assert.equal(gece!.araliklar.reduce((t, a) => t + (Date.parse(a.bitis) - Date.parse(a.baslangic)) / 60_000, 0), 960);
  });

  test('K10, K18a: aynı anda iki düzeltmede kilidi sonra alan geçerlidir; bugünkü değişiklikle birlikte ikisi de korunur', async () => {
    const bekle = () => { let coz!: () => void; const soz = new Promise<void>((r) => { coz = r; }); return { soz, coz }; };
    const [bBasladi, aYazdi] = [bekle(), bekle()];
    const yaz = (db: Db, deger: number) => duzeltmeYaz(db, yonetici, govde(g(3), g(2), kisiSatiri(deger)));
    // B'nin işlemi önce başlar, A'dan sonra yazar: yazildi zamanı daha eski olsa da kimliği büyüktür.
    const b = vt().tx(async (db) => { await db.sorgu('SELECT 1'); bBasladi.coz(); await aYazdi.soz; await yaz(db, aksam); });
    await bBasladi.soz;
    await vt().tx((db) => yaz(db, gunduz));
    aYazdi.coz();
    await b;
    assert.deepEqual(await kisininVardiyalari(4), [null, aksam, aksam, null, null]);
    const cevaplar = await Promise.all([
      istek(cerez, 'POST', '/vardiya-duzeltmeleri', govde(g(2), null, matris(0, gunduz), matris(1, gunduz), matris(2, gunduz))),
      istek(cerez, 'POST', '/vardiya-matrisi/hafta-uygula', { kaynakIsMerkeziId: merkezB }),
      istek(cerez, 'POST', `/kisi-vardiyalari/${kisiB}/belirle`, { vardiyaId: aksam }),
    ]);
    assert.deepEqual(cevaplar.map((c) => c.statusCode), [200, 200, 200]);
    assert.deepEqual((await dakikalar(3)).slice(0, 3), [960, 480, 480]);
  });

  test('K11: silinmiş iş merkezi, kişi ve vardiya düzeltmede geçerken okuma ve geri alma sürer', async () => {
    const v = (await o().sahip.tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('ORN geçici', '01:00', '02:00') RETURNING id"))!.id;
    const id = await duzelt(g(3), g(2), matris(3, v), kisiSatiri(v), { tur: 'vardiya', hedefId: v, deger: { baslangic: '01:00', bitis: '03:00', aktif: true, molalar: [] } });
    await o().sahip.sorgu('DELETE FROM vardiya WHERE id = $1', [v]);
    assert.deepEqual(await dakikalar(3), [0, 960, 960, 960]);
    assert.equal((await gunlukMesaiDurumu(g(3))), 200);
    const { duzeltmeler: [d] } = await tamam<DuzeltmeListesi>('GET', '/vardiya-duzeltmeleri');
    assert.deepEqual(d!.satirlar.map((x) => x.hedefAd), ['Deneme merkez', 'Deneme operatora', null]);
    assert.equal((await tamam<TakvimCevabi>('GET', `/vardiya-takvimi?tarih=${g(3)}`)).kisiVardiyalari.some((x) => x.kisiId === kisi && x.vardiyaId === v), true);
    assert.equal((await geriAl(id)).statusCode, 200);
    assert.deepEqual(await dakikalar(3), [960, 960, 960, 960]);
  });
  const gunlukMesaiDurumu = async (tarih: string) => (await istek(cerez, 'GET', `/gunluk-mesai?tarih=${tarih}`)).statusCode;

  test('K14: sorgu sayısı gün ve düzeltme sayısıyla artmaz', async () => {
    const say = (n: number) => vt().tx(async (db) => {
      let adet = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') adet += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      await calismaTakvimleri(sayan, [{ tur: 'is-merkezi', id: merkez }], { baslangic: g(n), bitis: bugun });
      return adet;
    });
    const once = await say(1);
    for (let i = 0; i < 30; i += 1) await vt().tx((db) => duzeltmeYaz(db, yonetici, govde(g(80 - i), g(40 - i), kisiSatiri(i % 2 ? gunduz : aksam), matris(i % 7, gunduz))));
    assert.equal(await say(89), once);
  });

  test('K13, K18d: özet kesinleşmiş ayı, örtüşecek fazla mesaiyi ve önceki düzeltmeyi sayar, hiçbir şey yazmaz, kişi adı ve tutar dönmez', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    for (const [baslangic, bitis] of [['17:00', '18:00'], ['06:00', '07:00']]) await tamam('POST', '/fazla-mesai', { tarih: g(3), baslangic, bitis, kapsam: 'is-merkezi', isMerkeziId: merkez, kisiIdleri: [kisi] });
    const bos = await ozet(g(3), g(2), kisiSatiri(aksam));
    assert.deepEqual(bos, { sonGun: g(2), gunSayisi: 2, kesinlesmisAylar: [], fazlaMesaiSayisi: 1, oncekiDuzeltmeSayisi: 0 });
    assert.equal((await ozet(g(3), null, kisiSatiri(null))).sonGun, g(1));
    const personel = (await o().sahip.tek<{ no: number }>("SELECT no FROM ik_personel WHERE kimlik = 'dnm_ofis'"))!.no;
    const kesinlestir = (kimlik: string, gun: string, iptal: boolean) => o().sahip.sorgu(
      "INSERT INTO ik_bordro (kimlik, personel_no, donem, iptal, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ($1, $2, date_trunc('month', $3::date), $4, $5, $5)", [kimlik, personel, gun, iptal, yoneticiId]);
    await kesinlestir('dnm-b1', g(40), false);
    await kesinlestir('dnm-b2', g(80), true);
    await duzelt(g(45), g(38), kisiSatiri(aksam));
    const dolu = await ozet(g(82), g(39), kisiSatiri(gunduz));
    assert.deepEqual([dolu.kesinlesmisAylar, dolu.oncekiDuzeltmeSayisi], [[g(40).slice(0, 7)], 1]);
    assert.equal((await ozet(g(82), g(39), matris(39, gunduz))).oncekiDuzeltmeSayisi, 0);
    assert.equal((await sayilar()).a, 1);
  });

  test('K18b, K18c, K19a: geri almada yetki, kapsam ve gerekçe; gerekçe ve yazan yalnız vardiya yetkilisine, kapsamıyla süzülü', async () => {
    const id = await duzelt(g(3), g(2), kisiSatiri(gunduz), kisiSatiri(gunduz, kisiB));
    assert.equal((await geriAl(id, gecmissiz)).statusCode, 403);
    assert.equal((await geriAl(id, kisitli)).statusCode, 403, 'kişilerden biri kapsam dışı');
    assert.equal((await geriAl(id, cerez, ' ')).statusCode, 400);
    assert.equal((await geriAl(2147483647)).statusCode, 404);
    assert.equal((await sayilar()).c, 0);
    const liste = async (kim: string) => (await istek(kim, 'GET', '/vardiya-duzeltmeleri')).json() as DuzeltmeListesi;
    assert.deepEqual((await liste(kisitli)).duzeltmeler.map((d) => [d.satirlar.map((x) => x.hedefAd), d.geriAlinabilir]), [[['Deneme operatora'], false]]);
    assert.deepEqual((await liste(gecmissiz)).duzeltmeler.map((d) => [d.satirlar.length, d.geriAlinabilir, d.gerekce, d.yazan]), [[2, false, 'ORN yanlış girilmiş', 'Deneme yonetici']]);
    await duzelt(g(3), g(2), { tur: 'matris', hedefId: merkezB, gun: 1, deger: [] });
    assert.equal((await liste(kisitli)).duzeltmeler.length, 1, 'yalnız kapsam dışı satırı olan işlem listede yok');
    assert.equal((await istek(operator, 'GET', '/vardiya-duzeltmeleri')).statusCode, 403);
    for (const url of ['/vardiya-takvimi', `/vardiya-takvimi?tarih=${g(3)}`]) {
      const y = await istek(operator, 'GET', url);
      assert.deepEqual([y.statusCode, y.body.includes('ORN yanlış')], [200, false]);
    }
    assert.equal((await geriAl(id)).statusCode, 200);
    assert.deepEqual(await kisininVardiyalari(4, kisiB), Array(5).fill(null));
  });

  test('takvim verilen günün düzenini verir; bugün ve sonrası bugünkü düzendir', async () => {
    await duzelt(g(3), g(3), matris(3, gunduz), kisiSatiri(aksam));
    const oku = async (tarih?: string) => {
      const t = await tamam<TakvimCevabi>('GET', `/vardiya-takvimi${tarih === undefined ? '' : `?tarih=${tarih}`}`);
      return [t.matris.filter((x) => x.isMerkeziId === merkez).length, t.kisiVardiyalari, t.isMerkezleri.find((m) => m.id === merkez)!.haftalikDakika, t.bugun];
    };
    assert.deepEqual(await oku(g(3)), [13, [{ kisiId: kisi, vardiyaId: aksam }], 6240, bugun]);
    const kadro = async (tarih: string) => (await tamam<TakvimCevabi>('GET', `/vardiya-takvimi?tarih=${tarih}`)).kadro.filter((x) => x.kisiIdleri.includes(kisi)).map((x) => x.vardiyaId);
    assert.deepEqual([await kadro(g(3)), await kadro(g(2))], [[aksam], [null, gunduz, aksam]]);
    for (const t of [undefined, bugun, tarihEkle(bugun, 3), g(4), g(2)]) assert.deepEqual(await oku(t), [14, [], 6720, bugun], t);
  });

  test('K18f: düzeltilen güne fazla mesai o günün vardiyasına göre kabul ya da reddedilir', async () => {
    await o().sahip.sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gunduz]);
    await duzelt(g(3), g(3), kisiSatiri(aksam));
    const dene = async (tarih: string, baslangic: string, bitis: string) => (await istek(cerez, 'POST', '/fazla-mesai', { tarih, baslangic, bitis, kapsam: 'is-merkezi', isMerkeziId: merkez, kisiIdleri: [kisi] })).statusCode;
    assert.deepEqual([await dene(g(3), '17:00', '18:00'), await dene(g(3), '09:00', '10:00'), await dene(g(2), '09:00', '10:00')], [400, 200, 400]);
  });

  test('E1, K13: aynı istek iki kez gelirse tek kayıt; kayıtlar güncellenmez, silinmez, boşaltılmaz', async () => {
    const kimlik = randomUUID();
    for (let i = 0; i < 2; i += 1) assert.equal((await istek(cerez, 'POST', '/vardiya-duzeltmeleri', govde(g(3), g(2), kisiSatiri(gunduz)), kimlik)).statusCode, 200);
    assert.equal((await sayilar()).a, 1);
    await geriAl((await o().sahip.tek<{ id: number }>('SELECT id FROM vardiya_duzeltme_islemi'))!.id);
    for (const [tablo, sutun] of [['vardiya_duzeltme_islemi', 'gerekce'], ['vardiya_duzeltme_satiri', 'tur'], ['vardiya_duzeltme_iptali', 'gerekce']]) {
      for (const sql of [`UPDATE ${tablo} SET ${sutun} = ${sutun}`, `DELETE FROM ${tablo}`, `TRUNCATE ${tablo} CASCADE`]) await assert.rejects(o().sahip.sorgu(sql), sql);
    }
  });
});
