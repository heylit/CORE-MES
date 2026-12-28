import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { istasyonSepetiCevabi, islerCevabi, rafaYerlestirCevabi, sonIslemlerimCevabi, teslimKutusuCevabi, type IstasyonSepetiSatiri, type TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { urunSevkiYansit } from './disari.ts';
import { birakilanKaliteEngeli, birakmaGeriAlEngeli, DEPODA_RAF_BEKLER, KARARSIZ_BIRAKILMAZ, rafaBirakilanMi, sonAdimYerleri } from './kurallar.ts';
import { kaliteDegistir } from './servis.ts';

// 5440: rotası biten parça sevkiyat alanına ya da depoya bırakılır; mal kabul alanı adıyla önerilmez. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

test('yerlerin sırası: sevkiyat alanları, depo, depo zemini, ara alanlar; depo girişi yoksa "raf" yok', () => {
  const zemin = [{ id: 3, kod: 'ORN-Z', ad: 'Zemin' }], araAlanlar = [{ id: 4, kod: 'ORN-A', ad: null }];
  const sevkiyat = [{ konumId: 1, alanId: 9, kod: 'ORN-S1', ad: 'Sevkiyat', yer: 'ORN1 A1' }, { konumId: 2, alanId: 8, kod: 'ORN-S2', ad: 'Sevkiyat', yer: null }];
  const l = sonAdimYerleri({ sevkiyat, depoGirisi: { id: 7, kod: 'KABUL', ad: 'Mal kabul' }, zemin, araAlanlar });
  assert.deepEqual(l.map((y) => [y.konumId, y.tur, y.yer]), [[1, 'sevkiyat', 'ORN1 A1'], [2, 'sevkiyat', null], [7, 'raf', null], [3, 'zemin', null], [4, 'ara', null]]);
  assert.deepEqual(sonAdimYerleri({ sevkiyat: [], depoGirisi: null, zemin: [], araAlanlar: [] }), []);
});

test('kararsız ve red parça sevke ve depoya bırakılmaz; başka gönderim yolu kapanmaz', () => {
  for (const kalite of ['karar_bekliyor', 'red'] as const) {
    assert.equal(birakilanKaliteEngeli({ kalite, hedefTuru: 'sevkiyat', birak: false }), KARARSIZ_BIRAKILMAZ);
    for (const hedefTuru of ['kabul', 'raf_gozu', 'depo_zemini']) assert.equal(birakilanKaliteEngeli({ kalite, hedefTuru, birak: true }), KARARSIZ_BIRAKILMAZ);
    assert.equal(birakilanKaliteEngeli({ kalite, hedefTuru: 'kabul', birak: false }), null, 'depocunun teslim alacağı gönderim');
    assert.equal(birakilanKaliteEngeli({ kalite, hedefTuru: 'karantina', birak: true }), null);
  }
  for (const kalite of ['serbest', 'sartli'] as const) assert.equal(birakilanKaliteEngeli({ kalite, hedefTuru: 'sevkiyat', birak: true }), null);
});

test('bırakılan yalnız istasyondan alana ya da depoya gidişte, süre içinde ve bir kez geri alınır', () => {
  const t = { okutarak: true, durum: 'teslim', itirazNedeni: null, itirazSonu: '2026-12-28T15:00:00Z' }, y = { kaynakIstasyonId: 4, hedefIstasyonId: null }, simdi = Date.parse('2026-12-28T14:59:00Z');
  assert.equal(birakmaGeriAlEngeli(t, y, simdi), null);
  assert.match(birakmaGeriAlEngeli(t, y, simdi + 60_000)!, /süresi bitti/);
  assert.match(birakmaGeriAlEngeli({ ...t, itirazNedeni: 'x' }, y, simdi)!, /geri alınmış/);
  for (const [a, b] of [[{ ...t, okutarak: false }, y], [{ ...t, durum: 'yolda' }, y], [t, { ...y, hedefIstasyonId: 5 }], [t, { ...y, kaynakIstasyonId: null }]] as const) assert.match(birakmaGeriAlEngeli(a, b, simdi)!, /^Yalnız istasyondan/);
});

test('depoda raf bekleyen adı yalnız istasyondan bırakılan bitmiş parçanındır; geri verilen hammadde ve depocunun teslim alacağı gönderim yerinin adını taşır', () => {
  const g = { okutarak: true, urun: true, kaynakIstasyonId: 4, hedefTuru: 'kabul' };
  assert.equal(rafaBirakilanMi(g), true);
  for (const fark of [{ okutarak: false }, { urun: false }, { kaynakIstasyonId: null }, { hedefTuru: 'depo_zemini' }, { hedefTuru: 'sevkiyat' }, { hedefTuru: null }]) assert.equal(rafaBirakilanMi({ ...g, ...fark }), false, JSON.stringify(fark));
});

describe('stok: son adımda teslim yerleri (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let salon = 0;
  let kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, k, r);
        await rolAl(db, kisiler.get('yonetici')!, k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  interface Ist { id: number; ad: string; konum: number; makine: number }
  async function istasyon(tipi: IstasyonTipi): Promise<Ist> {
    const n = sira += 1, ad = `ORN istasyon ${String(n)}`;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SAM${String(n)}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`SAI${String(n)}`, ad, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, ad, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SAK${String(n)}`, 'Tezgah', id]) };
  }
  async function sevkiyatAlani(ad: string): Promise<number> {
    const n = sira += 1;
    const alan = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', $2, 14, 14, 0, 4, 2) RETURNING id", [salon, ad]);
    return ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur, atolye_alan_id) SELECT id, $1, $2, 'sevkiyat', $3 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`ORN-SVK-${String(n)}`, ad, alan]);
  }
  async function goz(): Promise<number> {
    const n = sira += 1, depo = await ekle("SELECT id FROM stok_depo WHERE kod = 'ANA'");
    const raf = await ekle(
      `INSERT INTO stok_raf (depo_id, kod, tur, numaralama, bolme_sayisi, kat_sayisi, bolme_genislik_m, derinlik_m, kat_araligi_m)
       VALUES ($1, $2, 'palet', 'sirali', 9, 1, 2.7, 1.1, 1.5) RETURNING id`, [depo, `S${String(n)}`]);
    return ekle("INSERT INTO stok_konum (depo_id, kod, tur, raf_id, bolme_no, kat_no) VALUES ($1, $2, 'raf_gozu', $3, 1, 1) RETURNING id", [depo, `S${String(n)}-01-01`, raf]);
  }
  // Tek adımlı emir; sağlamı sayılır, hepsi sayıldıysa biter.
  async function bitenEmir(ist: Ist, adet: number, sayilan = adet): Promise<number> {
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: ist.makine }, bilesenler: [], ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    };
    const planlamaci = await kisi('planlama_proje'), operator = await kisi('operator');
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim],
    }));
    await o().vt.tx((db) => emirBaslat(db, operator, id));
    await o().vt.tx((db) => emirSayim(db, operator, id, sayimGovdesi.parse({ tur: 'saglam', adet: sayilan }), { ilkParca: 'gerekmez' }));
    if (sayilan === adet) await o().vt.tx((db) => emirBitir(db, operator, id, undefined));
    return id;
  }
  const satiri = async (ist: Ist, emirId: number): Promise<IstasyonSepetiSatiri | undefined> => {
    const c = await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return istasyonSepetiCevabi.parse(c.govde).satirlar.find((x) => x.uretimEmriId === emirId);
  };
  const kutu = async () => teslimKutusuCevabi.parse((await istek('operator', 'GET', '/stok/teslim-kutusu')).govde);
  // Ekranın yazdığı gövde: sevkiyat alanı ve "Depo rafa koysun" bırakmadır, emriyle gider.
  const birak = (ist: Ist, x: IstasyonSepetiSatiri, hedef: number, miktar: number, kim = 'operator', birakma = true) => istek<TeslimCevabi>(kim, 'POST', '/stok/teslimler/gonder', {
    malzemeId: x.malzemeId, miktar: String(miktar), partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId: ist.id }, hedef: { konumId: hedef }, uretimEmriId: x.uretimEmriId, not: null, kaynakKimligi: randomUUID(),
    ...(x.kaliteDurumu === undefined ? {} : { kaliteDurumu: x.kaliteDurumu }), ...(birakma ? { birak: true } : {}),
  });
  const bakiye = async (konumId: number, emirId: number): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.konum_id = $1 AND p.uretim_emri_id = $2', [konumId, emirId]))!.m);
  const rafIsleri = async (emirId: number) => {
    const c = await istek('depo', 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const idler = new Set((await o().vt.sorgu<{ id: number }>('SELECT b.id::int AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [emirId])).map((b) => `rafa:${String(b.id)}`));
    return islerCevabi.parse(c.govde).satirlar.filter((x) => idler.has(x.anahtar));
  };
  const sevk = (emirId: number, adet: number) => o().vt.tx((db) => urunSevkiYansit(db, {
    onceki: 'planlandi', yeni: 'tamamlandi', kisiId: kisiler.get('yonetici')!, satirlar: [{ isId: 720000 + (sira += 1), uretimEmriId: emirId, adet: `${String(adet)}.0000`, firmaId: null }],
  }));

  before(async () => {
    ortam = await testVeritabaniKur('stok_son_adim_yer');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.SONYER', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SA-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SA-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-sa-1', 'mamul', 'ORN-SA-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-sa-1', com: { ad: 'ORN mamul', birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    salon = (await malKabulAlaniCiz(ortam.vt)).salonId;
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kabul 12: "Depo rafa koysun" parçayı beklemeden depoya geçirir, tek "Rafa yerleştir" açılır, geldiği istasyon yazar; raftan sevk edilir', async () => {
    const ist = await istasyon('talasli');
    const yerler = (await kutu()).sonAdimYerleri!;
    assert.deepEqual(yerler.map((y) => [y.konumId, y.tur]), [[kabul, 'raf']], 'sevkiyat alanı çizili değilken yalnız depo');
    const e = await bitenEmir(ist, 6);
    const x = (await satiri(ist, e))!;
    assert.deepEqual([x.sonrakiYok, x.depoda, Number(x.miktar)], ['son-adim', undefined, 6]);
    assert.deepEqual(await rafIsleri(e), [], 'üretim istasyonundaki parça raf işi değildir');
    const c = await birak(ist, x, kabul, 4);
    assert.deepEqual([c.durum, c.govde.teslim?.durum], [200, 'teslim'], JSON.stringify(c.govde));
    assert.deepEqual([await bakiye(ist.konum, e), await bakiye(kabul, e)], [2, 4], 'teslim alma beklenmez');
    const [is, ...fazla] = await rafIsleri(e);
    assert.deepEqual(fazla, []);
    assert.deepEqual([is?.ozet, is?.miktar, is?.nereden, is?.aciklama], ['Rafa yerleştir', '4', ist.ad, `${ist.ad} istasyonundan geldi. Göz önerisi yok; gözü seçin.`]);
    const id = is!.eylemler.find((y) => y.anahtar === 'rafa-yerlestir')!.kayitId;
    assert.equal(rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${String(id)}`)).govde).birakanIstasyon, ist.ad);
    // Kalan aynı parçaya ikinci satır açmaz.
    assert.equal((await birak(ist, (await satiri(ist, e))!, kabul, 2)).durum, 200);
    assert.deepEqual((await rafIsleri(e)).map((y) => y.miktar), ['6']);
    const raf = await goz();
    const y = await istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: raf, miktar: '6' });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual([await rafIsleri(e), await bakiye(raf, e)], [[], 6]);
    await sevk(e, 6);
    assert.equal(await bakiye(raf, e), 0);
  });

  test('raftan kabule geri inen parça istasyondan gelmiş görünmez; iki istasyondan geçen lot son geldiği istasyonu yazar', async () => {
    const [bir, iki] = [await istasyon('talasli'), await istasyon('talasli')], e = await bitenEmir(bir, 3), raf = await goz();
    const x = (await satiri(bir, e))!;
    const tasi = (kaynakKonumId: number, hedefKonumId: number) => istek('yonetici', 'POST', '/stok/tasima', { malzemeId: urun, partiId: x.partiId, kaynakKonumId, hedefKonumId, miktar: '3' });
    assert.equal((await birak(bir, x, kabul, 3)).durum, 200);
    for (const [a, b] of [[kabul, raf], [raf, kabul]] as const) { const c = await tasi(a, b); assert.equal(c.durum, 200, JSON.stringify(c.govde)); }
    const [inen] = await rafIsleri(e);
    assert.deepEqual([inen?.nereden, inen?.aciklama?.includes(bir.ad) ?? false], ['KABUL', false]);
    const c = await tasi(kabul, iki.konum); assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await birak(iki, { ...x }, kabul, 3)).durum, 200);
    assert.equal((await rafIsleri(e))[0]?.nereden, iki.ad);
  });

  test('depo bekleyerek aldığı parçayı kabul alanında arar: nereden konumdur, geldiği istasyon yine yazar', async () => {
    const ist = await istasyon('talasli');
    const e = await bitenEmir(ist, 3);
    const g = await birak(ist, (await satiri(ist, e))!, kabul, 3, 'operator', false);
    assert.equal(g.govde.teslim.durum, 'yolda');
    const al = await istek('depo', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '3' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const [is] = await rafIsleri(e);
    assert.deepEqual([is?.nereden, is?.aciklama?.startsWith(`${ist.ad} istasyonundan geldi.`)], ['KABUL', true]);
    const id = is!.eylemler[0]!.kayitId;
    assert.equal(rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${String(id)}`)).govde).birakanIstasyon, undefined);
  });

  test('kabul 12, 13 ve D14: çizili sevkiyat alanları önce gelir; depo istasyonunda parça depodadır, tek raf işi vardır ve sevkiyat alanına gidince kalkar', async () => {
    const depoIst = await istasyon('depo'), ist = await istasyon('talasli');
    const e = await bitenEmir(depoIst, 5);
    await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-CIZILMEMIS', 'sevkiyat' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    assert.deepEqual((await satiri(depoIst, e))?.depoda, { sevkiyatAlani: false }, 'haritada çizilmemiş alan sayılmaz');
    const [bir, iki] = [await sevkiyatAlani('ORN Sevkiyat 1'), await sevkiyatAlani('ORN Sevkiyat 2')];
    const k = await kutu();
    assert.deepEqual(k.sonAdimYerleri!.map((y) => [y.konumId, y.tur]), [[bir, 'sevkiyat'], [iki, 'sevkiyat'], [kabul, 'raf']]);
    assert.ok(k.sonAdimYerleri![0]!.yer?.startsWith('TEST-KABUL '), 'alanın haritadaki yeri');
    assert.ok(k.zemin!.konumlar.some((y) => y.konumId === bir), 'taşıma yolu sevkiyat alanına çizilir');
    assert.deepEqual(k.depoKonumlari.map((d) => Object.keys(d).sort()), k.depoKonumlari.map(() => ['ad', 'id', 'kod']));

    const x = (await satiri(depoIst, e))!;
    assert.deepEqual([x.depoda, x.sonrakiYok], [{ sevkiyatAlani: true }, 'son-adim']);
    assert.deepEqual((await rafIsleri(e)).map((y) => [y.miktar, y.aciklama?.split('.')[0]]), [['5', 'Depo istasyonunda duruyor']]);
    assert.equal((await birak(depoIst, x, iki, 2)).durum, 200);
    assert.deepEqual((await rafIsleri(e)).map((y) => y.miktar), ['3'], 'kısmen giden kalan adetle durur');
    assert.equal((await birak(depoIst, (await satiri(depoIst, e))!, iki, 3)).durum, 200);
    assert.deepEqual([await rafIsleri(e), await bakiye(iki, e)], [[], 5]);
    await sevk(e, 5);
    assert.equal(await bakiye(iki, e), 0, 'sevkiyat alanından sevk edilir');

    // Üretim istasyonu depoda sayılmaz.
    const uretimde = await bitenEmir(ist, 2);
    assert.equal((await satiri(ist, uretimde))?.depoda, undefined);
  });

  test('şartlı parça şartlı kalarak bırakılır; karar bekleyen bırakılmaz; depocu da aynı yerlere bırakır', async () => {
    const ist = await istasyon('talasli');
    const e = await bitenEmir(ist, 4);
    const x = (await satiri(ist, e))!;
    for (const hedef of ['karar_bekliyor', 'sartli'] as const) {
      await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: urun, konumId: ist.konum, partiId: x.partiId, statuId: null, kaynak: 'serbest', hedef, miktar: 1000n, uretimEmriId: e, aciklama: 'ORN kalite' }));
    }
    const l = istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`)).govde).satirlar.filter((y) => y.uretimEmriId === e);
    const sartli = l.find((y) => y.kaliteDurumu === 'sartli')!;
    const s = await birak(ist, sartli, kabul, 1);
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    assert.deepEqual((await rafIsleri(e)).map((y) => [y.durum, y.miktar]), [['Şartlı', '1']]);
    const svk = await sevkiyatAlani('ORN Sevkiyat 3');
    for (const hedef of [kabul, svk]) {
      const bekleyen = await birak(ist, l.find((y) => y.kaliteDurumu === 'karar_bekliyor')!, hedef, 1);
      assert.deepEqual([bekleyen.durum, bekleyen.govde.mesaj], [400, KARARSIZ_BIRAKILMAZ]);
    }
    const d = await birak(ist, l.find((y) => y.kaliteDurumu === undefined)!, kabul, 2, 'depo');
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await bakiye(ist.konum, e), await bakiye(kabul, e)], [1, 3]);
  });

  const geriAl = (kim: string, t: { id: number; surum: number }, kimlik?: string) => istek<TeslimCevabi>(kim, 'POST', `/stok/teslimler/${String(t.id)}/geri-al`, { surum: t.surum }, kimlik);
  test('G3: yanlış yere bırakan kendi geri alır; parça istasyona döner, raf işi kalkar, doğru yere yeniden bırakılır', async () => {
    const ist = await istasyon('talasli'), e = await bitenEmir(ist, 5), svk = await sevkiyatAlani('ORN Sevkiyat 4');
    const b = await birak(ist, (await satiri(ist, e))!, kabul, 5);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await rafIsleri(e)).length, 1);
    // Bırakan her listede aynı yeri okur; mal kabul alanının adı yazmaz.
    const giden = (await kutu()).gonderdiklerim.find((t) => t.id === b.govde.teslim.id);
    const son = sonIslemlerimCevabi.parse((await istek('operator', 'GET', '/stok/teslim-kutusu/son-islemlerim')).govde).islemler.find((x) => x.tur === 'teslim' && x.id === b.govde.teslim.id);
    assert.deepEqual([b.govde.teslim.hedef.ad, giden?.hedef.ad, son?.nereye.ad], [DEPODA_RAF_BEKLER, DEPODA_RAF_BEKLER, DEPODA_RAF_BEKLER]);
    assert.equal((await geriAl('depo', b.govde.teslim)).durum, 403, 'başkası geri almaz; depo itiraz eder');
    const kimlik = randomUUID();
    const g = await geriAl('operator', b.govde.teslim, kimlik);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await geriAl('operator', b.govde.teslim, kimlik), g, 'cevabı kaybolan istek yinelenince aynı cevap döner');
    assert.equal(g.govde.teslim.itiraz?.neden, 'Bırakan geri aldı');
    assert.ok(g.govde.teslim.itiraz?.iadeTeslimId, 'geri dönüşün teslimi bırakmaya bağlanır');
    assert.deepEqual([await bakiye(ist.konum, e), await bakiye(kabul, e), await rafIsleri(e)], [5, 0, []]);
    assert.equal((await geriAl('operator', g.govde.teslim)).durum, 409, 'ikinci kez geri alınmaz');
    const x = (await satiri(ist, e))!;
    assert.deepEqual([x.sonrakiYok, x.koken, Number(x.miktar)], ['son-adim', 'uretim', 5]);
    const y = await birak(ist, x, svk, 5);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    await sevk(e, 2);
    const gec = await geriAl('operator', y.govde.teslim);
    assert.deepEqual([gec.durum, gec.govde.mesaj?.includes('Burada 3')], [400, true], JSON.stringify(gec.govde));
    assert.deepEqual([await bakiye(ist.konum, e), await bakiye(svk, e)], [0, 3], 'reddedilen geri alma hiçbir şey yazmaz');
  });

  test('G3: kısmen bırakılan ve rafa konan geri alınmaz ya da yalnız kalan kadar durur; süresi geçen depoya söylenir', async () => {
    const ist = await istasyon('talasli'), e = await bitenEmir(ist, 6);
    const b = await birak(ist, (await satiri(ist, e))!, kabul, 4);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const g = await geriAl('operator', b.govde.teslim);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(await bakiye(ist.konum, e), 6);
    const sepet = istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`)).govde).satirlar.filter((y) => y.uretimEmriId === e);
    assert.equal(sepet.reduce((t, y) => t + Number(y.miktar), 0), 6);
    // Dönen parçanın kalite durumu değişince de burada bitmiş ürün kalır, yeni gelen girdi sayılmaz.
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: urun, konumId: ist.konum, partiId: sepet[0]!.partiId, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 1000n, uretimEmriId: e, aciklama: 'ORN kalite' }));
    const sonra = istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(ist.id)}`)).govde).satirlar.filter((y) => y.uretimEmriId === e);
    assert.deepEqual(sonra.map((y) => [y.kaliteDurumu ?? 'serbest', Number(y.miktar), y.koken, y.sonrakiYok]).sort(), [['sartli', 1, 'uretim', 'son-adim'], ['serbest', 5, 'uretim', 'son-adim']]);
    const iki = await birak(ist, sepet[0]!, kabul, 5);
    assert.equal(iki.durum, 200, JSON.stringify(iki.govde));
    await o().sahip.sorgu("UPDATE stok_teslim SET itiraz_sonu = now() - interval '1 minute' WHERE id = $1", [iki.govde.teslim.id]);
    const gec = await geriAl('operator', iki.govde.teslim);
    assert.deepEqual([gec.durum, gec.govde.mesaj?.startsWith('Geri alma süresi bitti')], [409, true]);
  });

  test('depo itiraz edince istasyon ürünü geri alır; ürün yeni gelen girdi sayılmaz ve yeniden bırakılır', async () => {
    const ist = await istasyon('talasli'), e = await bitenEmir(ist, 3);
    const b = await birak(ist, (await satiri(ist, e))!, kabul, 3);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const i = await istek('depo', 'POST', `/stok/teslimler/${String(b.govde.teslim.id)}/itiraz`, { surum: b.govde.teslim.surum, neden: 'ORN yanlış yer' });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const iade = (i.govde as TeslimCevabi).teslim.itiraz!.iadeTeslimId!;
    const al = await istek('operator', 'POST', `/stok/teslimler/${String(iade)}/teslim-al`, { surum: 1, alinan: '3' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const x = (await satiri(ist, e))!;
    assert.deepEqual([x.sonrakiYok, x.koken, Number(x.miktar), await rafIsleri(e)], ['son-adim', 'uretim', 3, []]);
    assert.equal((await birak(ist, x, kabul, 3)).durum, 200);
  });

  test('G3: depocu rafa koyarken operatör geri alırsa biri olur, öteki reddedilir; parça iki yere yazılmaz', async () => {
    const ist = await istasyon('talasli'), e = await bitenEmir(ist, 12);
    for (let n = 0; n < 4; n += 1) {
      const b = await birak(ist, (await satiri(ist, e))!, kabul, 3);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const id = (await rafIsleri(e))[0]!.eylemler.find((y) => y.anahtar === 'rafa-yerlestir')!.kayitId;
      const raf = await goz(), once = await bakiye(ist.konum, e);
      const rafaKoy = () => istek('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId: raf, miktar: '3' });
      const [k, g] = n % 2 === 0
        ? await Promise.all([rafaKoy(), geriAl('operator', b.govde.teslim)])
        : (await Promise.all([geriAl('operator', b.govde.teslim), rafaKoy()])).reverse() as [Cevap<unknown>, Cevap<unknown>];
      assert.equal([k, g].filter((c) => c.durum === 200).length, 1, JSON.stringify([k, g]));
      assert.ok([k, g].every((c) => c.durum === 200 || c.durum === 400 || c.durum === 409), JSON.stringify([k, g]));
      const rafta = k.durum === 200;
      assert.deepEqual([await bakiye(raf, e), await bakiye(kabul, e), await bakiye(ist.konum, e)], rafta ? [3, 0, once] : [0, 0, once + 3]);
    }
  });

  test('H4, H5, H6, H7: tek raf işi ve mal kabul kaydı yok; kapanan alana gidilmez; iki kişi aynı parçayı iki kez taşımaz; üretim sürerken depoda sayılan kadardır', async () => {
    const ist = await istasyon('talasli'), e = await bitenEmir(ist, 4);
    const x = (await satiri(ist, e))!;
    const silinen = await sevkiyatAlani('ORN Sevkiyat 5');
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [silinen]);
    const kapali = await birak(ist, x, silinen, 4);
    assert.deepEqual([kapali.durum, kapali.govde.mesaj], [422, 'Konum pasif; stok yazılamaz.']);
    assert.equal(await bakiye(ist.konum, e), 4);
    const kabulKaydi = async () => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_mal_kabul'))!.n;
    const once = await kabulKaydi();
    const ikisi = await Promise.all([birak(ist, x, kabul, 4), birak(ist, x, kabul, 4, 'depo')]);
    assert.deepEqual(ikisi.map((c) => c.durum).sort((a, b) => a - b), [200, 400], JSON.stringify(ikisi.map((c) => c.govde)));
    assert.deepEqual([await bakiye(ist.konum, e), await bakiye(kabul, e), (await rafIsleri(e)).length], [0, 4, 1]);
    assert.equal(await kabulKaydi(), once, 'mal kabul kaydı açılmaz');
    const depoIst = await istasyon('depo'), d = await bitenEmir(depoIst, 6, 3);
    const s = (await satiri(depoIst, d))!;
    assert.deepEqual([Number(s.miktar), s.depoda !== undefined], [3, true]);
  });
});
