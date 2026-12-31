import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { IS_TURLERI, hareketlerCevabi, islerCevabi, type IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { kisiNoKullaniciAdindan } from '../kisiler/disari.ts';
import { IS_KAYNAKLARI, type IsKaynagi } from './kurallar.ts';
import * as servis from './servis.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4470 D1: depo işleri ucu stok okuma kümesiyle açılır; iskelette liste boş ve her türün sayısı 0'dır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('stok depo işleri ucu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const iste = async (kim: string | null): Promise<{ durum: number; govde: unknown }> => {
    const c = await app.inject({ method: 'GET', url: '/api/stok/isler', headers: kim === null ? {} : { cookie: cerezler.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json() as unknown };
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_depo_isleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const rol of ['depo', 'operator']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yonetici, k, r);
        await rolAl(db, yonetici, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: girişsiz 401, stok okuması olmayan 403, depo 200', async () => {
    assert.equal((await iste(null)).durum, 401);
    assert.equal((await iste('operator')).durum, 403);
    assert.equal((await iste('depo')).durum, 200);
  });

  test('iskelet: liste boş, her tür sayısı 0, okunamayan yok', async () => {
    const c = await iste('depo');
    const g = islerCevabi.parse(c.govde);
    assert.deepEqual(g.satirlar, []);
    assert.deepEqual(Object.keys(g.sayilar).sort(), [...IS_TURLERI].sort());
    assert.ok(Object.values(g.sayilar).every((n) => n === 0));
    assert.deepEqual(g.okunamayanlar, []);
  });
});

// 4470 D2 (T4-T8, T17): örnek veriyle (ORN-) gerçek kaynaklardan satır; satır ve sayı süzgeci, tamamlanan işin düşmesi, okunamayan kaynak.
describe('stok depo işleri satırları (gerçek PostgreSQL, örnek veri)', { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let depocu: Kullanici;
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam.vt; };
  const iste = async (): Promise<ReturnType<typeof islerCevabi.parse>> => {
    const c = await app.inject({ method: 'GET', url: '/api/stok/isler', headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200);
    return islerCevabi.parse(c.json());
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_depo_isleri_ornek');
    const liste = (await modulOrnekVerileriniKesfet()).filter((t) => ['atolye', 'istasyonlar', 'kisiler', 'malzemeler', 'stok'].includes(t.modul));
    assert.equal((await ornekVeriYukle(ortam.vt, liste, { ortam: 'gelistirme', parolaUret: () => 'ornek-parola-1', bildir: () => undefined })).durum, 'yuklendi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ornek.depo', parola: 'ornek-parola-1' } });
    assert.equal(g.statusCode, 200);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const o = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerez } });
    depocu = (o.json() as { kullanici: Kullanici }).kullanici;
    assert.ok((await vt().tx((db) => kisiNoKullaniciAdindan(db, 'ornek.depo'))) === depocu.id);
  });
  after(async () => { await ortam?.kaldir(); });

  test('T4/T8: depocu örnek verinin bekleyen isteklerini görür; çip sayıları satırlarla ve iş kutusuyla tutarlı; satırda fiyat yok', async () => {
    const c = await iste();
    const istekler = c.satirlar.filter((s) => s.tur === 'istek');
    assert.ok(istekler.length > 0, 'örnek veride açık istek var');
    for (const t of IS_TURLERI) assert.equal(c.sayilar[t], c.satirlar.filter((s) => s.tur === t).length, t);
    const kutu = await vt().tx((db) => servis.isKutusu(db, depocu.islemler, depocu.id));
    assert.equal(c.sayilar.istek, kutu.teslimBekleyenIstek);
    for (const s of c.satirlar) assert.ok(!Object.keys(s).some((a) => /fiyat|tutar/i.test(a)), s.anahtar);
    // Depocu (stok.transfer) istek satırında teslim eylemini görür.
    assert.ok(istekler.every((s) => s.eylemler.some((e) => e.anahtar === 'teslim-et')));
    assert.deepEqual(c.okunamayanlar, []);
  });

  test('T5/T6: yalnız sayfa.stok taşıyana eylem gitmez; kendi okuması olan kaynağın satırı ve sayısı gelmez', async () => {
    const yalniz = { ...depocu, islemler: ['sayfa.stok'] } as Kullanici;
    // Her kaynak bir satır verir: süzgeç okuyucuya değil işlemlere bakar.
    const sahte = Object.fromEntries(IS_KAYNAKLARI.map((k, i) => [k, async (): Promise<IsSatiri[]> => [{
      anahtar: `x:${k}`, tur: IS_TURLERI[i % IS_TURLERI.length]!, no: 'ORN', ozet: k, malzeme: null, miktar: null, birim: null, nereden: null, nereye: null,
      aciklama: '', durum: '', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'kabul-et', kayitId: 1 }, { anahtar: 'incele', kayitId: 1 }],
    }]])) as Record<IsKaynagi, () => Promise<IsSatiri[]>>;
    const c = await vt().tx((db) => servis.isler(db, yalniz, sahte));
    assert.deepEqual(c.satirlar.map((s) => s.ozet).sort(), ['fasona', 'istek', 'kapali-eksi', 'pano', 'parca', 'rafa', 'sayim', 'toplama', 'urun-sevki']);
    assert.ok(c.satirlar.every((s) => s.eylemler.every((e) => e.anahtar === 'incele')));
    assert.equal(Object.values(c.sayilar).reduce((a, b) => a + b, 0), 9);
    const tam = await vt().tx((db) => servis.isler(db, depocu, sahte));
    assert.ok(tam.satirlar.length > 5);
  });

  test('4600: Yapılanlar satırı ne iş olduğunu, mal kabul belgesini ve birimi taşır; görünüm sunucuda süzer', async () => {
    const oku = async (sorgu: string) => {
      const c = await app.inject({ method: 'GET', url: `/api/stok/hareketler${sorgu}`, headers: { cookie: cerez } });
      assert.equal(c.statusCode, 200);
      return hareketlerCevabi.parse(c.json());
    };
    const hepsi = await oku('?sayfaBoyu=200');
    const kabuller = hepsi.satirlar.filter((h) => h.girisKaynagi === 'mal_kabul');
    assert.ok(kabuller.length > 0, 'örnek veride mal kabul var');
    for (const h of kabuller) {
      assert.equal(h.is, 'mal_kabul');
      assert.match(h.malKabulNo ?? '', /\S/, 'mal kabul belgesinin numarası satırda');
      assert.equal(typeof h.malKabulId, 'number');
    }
    for (const h of hepsi.satirlar.filter((x) => x.girisKaynagi === null)) assert.equal(h.malKabulNo, null, String(h.id));
    assert.ok(hepsi.satirlar.every((h) => h.is !== undefined && h.birim !== undefined));
    const malKabul = await oku('?gorunum=mal_kabul&sayfaBoyu=200');
    assert.deepEqual(malKabul.satirlar.map((h) => h.id).sort(), hepsi.satirlar.filter((h) => h.is === 'mal_kabul' || h.is === 'baslangic').map((h) => h.id).sort());
    assert.equal(malKabul.toplam, malKabul.satirlar.length);
    const transfer = await oku('?gorunum=transfer&sayfaBoyu=200');
    assert.deepEqual(transfer.satirlar.map((h) => h.id).sort(), hepsi.satirlar.filter((h) => h.is === 'transfer').map((h) => h.id).sort());
    assert.equal((await oku('?gorunum=sayim')).satirlar.length, hepsi.satirlar.filter((h) => h.is === 'sayim').length);
    assert.equal((await app.inject({ method: 'GET', url: '/api/stok/hareketler?gorunum=yok', headers: { cookie: cerez } })).statusCode, 400);
  });

  test('4600: her iş kolu kendi iş adını alır; hazır görünümler başlangıcı, iadeyi, sevk fişini ve akışı doğru yere koyar', async () => {
    const sahip = ortam!.sahip;
    const kisi = depocu.id;
    const yer = (await sahip.tek<{ id: number; malzeme: number }>('SELECT konum_id AS id, malzeme_id AS malzeme FROM stok_bakiye LIMIT 1'))!;
    const oteki = (await sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE id <> $1 LIMIT 1', [yer.id]))!.id;
    const istasyon = (await sahip.tek<{ id: number }>('SELECT id FROM istasyon ORDER BY id LIMIT 1'))!.id;
    const emir = (await sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-4600', 'ORN', 1, $1, $2) RETURNING id", [istasyon, kisi]))!.id;
    // Her kol fişiyle birlikte doğrudan yazılır (uçların kuralları başka testlerde); yalnız sınıflama ölçülür.
    const ekle = async (h: { tur: string; giris?: string; neden?: string; akis?: string; geriAlinan?: number; emir?: boolean }): Promise<number> => (await sahip.tek<{ id: number }>(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id, akis) VALUES ($1, pg_current_xact_id(), $5, $6) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, giris_kaynagi, cikis_nedeni, geri_alinan_id, uretim_emri_id, kisi_id, aciklama)
               VALUES ($1, $2, CASE WHEN $1 <> 'giris' THEN $3::int END, CASE WHEN $1 = 'giris' THEN $3::int WHEN $1 = 'transfer' THEN $10::int END, 1, $4, $7, $8, $9, $5, 'ORN 4600')
               RETURNING id),
         s AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id::int FROM h`,
      [h.tur, yer.malzeme, yer.id, h.giris ?? null, kisi, h.akis ?? null, h.neden ?? null, h.geriAlinan ?? null, h.emir ? emir : null, oteki]))!.id;
    const baslangic = await ekle({ tur: 'giris', giris: 'mal_kabul' });
    const belge = (await sahip.tek<{ id: number }>("INSERT INTO stok_mal_kabul (no, tur, kisi_id) VALUES ('MK-ORN-4600', 'baslangic', $1) RETURNING id", [kisi]))!.id;
    await sahip.sorgu('INSERT INTO stok_mal_kabul_satiri (mal_kabul_id, sira, malzeme_id, sayilan_miktar, konum_id, hareket_id) VALUES ($1, 1, $2, 1, $3, $4)', [belge, yer.malzeme, yer.id, baslangic]);
    const beklenen: Record<number, string> = {
      [baslangic]: 'baslangic',
      [await ekle({ tur: 'cikis', neden: 'tedarikci_iade' })]: 'iade',
      [await ekle({ tur: 'cikis', neden: 'uretime_sarf', emir: true })]: 'sarf',
      [await ekle({ tur: 'cikis', neden: 'diger', akis: 'sevk' })]: 'sevk',
      [await ekle({ tur: 'transfer', akis: 'fason' })]: 'fason',
      [await ekle({ tur: 'giris', giris: 'uretim', emir: true })]: 'uretim',
      [await ekle({ tur: 'transfer', akis: 'terminal' })]: 'akis',
    };
    const geri = await ekle({ tur: 'cikis', neden: 'numune' });
    beklenen[geri] = 'cikis';
    beklenen[await ekle({ tur: 'geri_alma', geriAlinan: geri })] = 'geri_alma';
    const oku = async (sorgu: string): Promise<Map<number, string | undefined>> => {
      const c = await app.inject({ method: 'GET', url: `/api/stok/hareketler?sayfaBoyu=200${sorgu}`, headers: { cookie: cerez } });
      assert.equal(c.statusCode, 200);
      return new Map(hareketlerCevabi.parse(c.json()).satirlar.map((h) => [h.id, h.is]));
    };
    const hepsi = await oku('');
    for (const [id, is] of Object.entries(beklenen)) assert.equal(hepsi.get(Number(id)), is, `hareket ${id}`);
    const gorunumde = async (g: string, beklenenIsler: string[]): Promise<void> => {
      const v = await oku(`&gorunum=${g}`);
      for (const [id, is] of Object.entries(beklenen)) assert.equal(v.has(Number(id)), beklenenIsler.includes(is), `${g}: ${is}`);
    };
    await gorunumde('mal_kabul', ['baslangic']);
    await gorunumde('sevk', ['sevk', 'iade']);
    await gorunumde('akis', ['sarf', 'uretim', 'fason', 'akis']);
    await gorunumde('transfer', []);
    await gorunumde('sayim', []);
  });

  test('T7: iptal edilen istek sonraki okumada listeden düşer', async () => {
    const once = await iste();
    // Stokta olmayan istek iptal edilir; depoda karşılığı olan istek teslim denemesine kalır.
    const s = once.satirlar.find((x) => x.tur === 'istek' && x.durum === 'Stok yok')!;
    const id = s.eylemler.find((e) => e.anahtar === 'teslim-et')!.kayitId!;
    const surum = (await vt().tx((db) => servis.malzemeIstegiOku(db, id))).istek.surum;
    await vt().tx((db) => servis.malzemeIstegiGecir(db, depocu, id, 'iptal', { surum }));
    const sonra = await iste();
    assert.ok(!sonra.satirlar.some((x) => x.anahtar === s.anahtar));
    assert.equal(sonra.sayilar.istek, once.sayilar.istek - 1);
  });

  // Depo konumunda (istasyon dışı) yeterli serbest bakiyesi olan satır; örnek verinin depo stoğu.
  const depoBakiyesi = async (malzemeId: number | null, en: string): Promise<{ konumId: number; malzemeId: number; partiId: string | null; miktar: string } | null> =>
    (await ortam!.sahip.tek<{ konumId: number; malzemeId: number; partiId: string | null; miktar: string }>(
      `SELECT b.konum_id AS "konumId", b.malzeme_id AS "malzemeId", b.parti_id::text AS "partiId", b.miktar::text AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
       WHERE k.tur IN ('depo_zemini', 'raf_gozu', 'ara_alan', 'kabul') AND b.miktar >= $2 AND ($1::int IS NULL OR b.malzeme_id = $1) ORDER BY b.id LIMIT 1`, [malzemeId, en])) ?? null;

  test('T7: teslimi yola çıkan istek düşer ve çip iş kutusuyla aynı kalır; yoldaki teslim satırı alınınca düşer', async () => {
    const once = await iste();
    // Depoda karşılığı olan, istasyona açılmış istek (örnek veride çubuk isteği).
    let secilen: { satir: IsSatiri; istek: Awaited<ReturnType<typeof servis.malzemeIstegiOku>>['istek']; yer: NonNullable<Awaited<ReturnType<typeof depoBakiyesi>>> } | undefined;
    for (const satir of once.satirlar.filter((x) => x.tur === 'istek')) {
      const istek = (await vt().tx((db) => servis.malzemeIstegiOku(db, satir.eylemler.find((e) => e.anahtar === 'teslim-et')!.kayitId!))).istek;
      const yer = istek.istasyonId === null ? null : await depoBakiyesi(istek.malzemeId, istek.miktar);
      if (yer !== null) { secilen = { satir, istek, yer }; break; }
    }
    assert.ok(secilen, 'depoda karşılığı olan istek yok');
    const { satir: istekSatiri, istek, yer } = secilen;
    const id = istek.id;
    // Gönderen müdür (4656'dan beri depocu kendi gönderdiğini de görür; bu test başkasının gönderdiğini sınar).
    const gm = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ornek.mudur', parola: 'ornek-parola-1' } });
    const mudurK = ((await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: String(gm.headers['set-cookie']).split(';')[0] ?? '' } })).json() as { kullanici: Kullanici }).kullanici;
    const c = await vt().tx((db) => servis.teslimGonder(db, mudurK, {
      malzemeId: istek.malzemeId, miktar: istek.miktar, statuId: null, kaynak: { konumId: yer.konumId }, hedef: { istasyonId: istek.istasyonId! }, istekId: id,
      not: 'ORN deneme', kaynakKimligi: 'orn-depo-isleri-t7', kartOnayi: true,
    }));
    const yolda = await iste();
    assert.ok(!yolda.satirlar.some((x) => x.anahtar === istekSatiri.anahtar), 'yolda teslimi olan istek listede');
    assert.equal(yolda.sayilar.istek, once.sayilar.istek - 1);
    assert.equal(yolda.sayilar.istek, (await vt().tx((db) => servis.isKutusu(db, depocu.islemler, depocu.id))).teslimBekleyenIstek);
    const teslimAnahtari = `teslim:${c.teslim.id}`;
    assert.ok(yolda.satirlar.some((x) => x.anahtar === teslimAnahtari), 'yoldaki teslim satırı yok');
    await vt().tx((db) => servis.teslimAl(db, depocu, c.teslim.id, { surum: c.teslim.surum, alinan: c.teslim.miktar }));
    const alindi = await iste();
    assert.ok(!alindi.satirlar.some((x) => x.anahtar === teslimAnahtari), 'alınmış teslim listede');
    assert.equal(alindi.sayilar.teslim, yolda.sayilar.teslim - 1);
  });

  test('T7: onay bekleyen sayım farkı satırı onaylanınca düşer', async () => {
    const yer = (await depoBakiyesi(null, '2'))!;
    const sayim = await vt().tx((db) => servis.sayimYap(db, depocu, { konumId: yer.konumId, satirlar: [{ malzemeId: yer.malzemeId, partiId: yer.partiId === null ? null : Number(yer.partiId), sayilanMiktar: '1' }] }));
    assert.ok(sayim.onayaGiden >= 1, 'fark onaya gitmedi (eşik)');
    const bekleyen = await iste();
    const fark = bekleyen.satirlar.find((x) => x.anahtar.startsWith('sayim-farki:'))!;
    assert.ok(fark, 'onay bekleyen sayım farkı satırı yok');
    const farkId = fark.eylemler[0]!.kayitId!;
    const mudur = (await vt().tx((db) => kisiNoKullaniciAdindan(db, 'ornek.mudur')))!;
    const surum = (await vt().tx((db) => servis.sayimFarklari(db))).farklar.find((f) => f.id === farkId)!.surum;
    await vt().tx((db) => servis.sayimFarkiOnayla(db, mudur, farkId, { surum }));
    const sonra = await iste();
    assert.ok(!sonra.satirlar.some((x) => x.anahtar === fark.anahtar), 'onaylanan fark listede');
    assert.equal(sonra.satirlar.filter((x) => x.anahtar.startsWith('sayim-farki:')).length, bekleyen.satirlar.filter((x) => x.anahtar.startsWith('sayim-farki:')).length - 1);
  });

  test('T17: okunamayan kaynak ucu düşürmez; türü okunamayanlarda, öteki satırlar gelir', async () => {
    const okuyucular = { ...servis.IS_OKUYUCULARI, sevk: async (): Promise<IsSatiri[]> => { throw new Error('ORN sorgu hatası'); } };
    const c = await vt().tx((db) => servis.isler(db, depocu, okuyucular));
    assert.deepEqual(c.okunamayanlar, ['sevk']);
    assert.ok(c.satirlar.some((s) => s.tur === 'istek'));
    assert.equal(c.sayilar.sevk, 0);
    // 4670: Isler rozeti okunamayan kaynakta sayı uydurmaz (null); okunurken Bekleyen işler satır sayısıdır.
    assert.equal((await vt().tx((db) => servis.menuSayaclari(db, depocu, undefined, okuyucular)))['is-kutusu'], null);
    assert.equal((await vt().tx((db) => servis.menuSayaclari(db, depocu)))['is-kutusu'], (await iste()).satirlar.length);
  });

  test('4670: stok sayfası olmayan kişide Isler rozeti yok (null); öteki maddeler sayaç taşımaz', async () => {
    const sayfasiz = { ...depocu, islemler: depocu.islemler.filter((i) => i !== 'sayfa.stok') } as Kullanici;
    assert.deepEqual(await vt().tx((db) => servis.menuSayaclari(db, sayfasiz)),
      { 'is-kutusu': null, 'uretim-emri-isleri': null, malzemeler: null, depo: null, 'uretim-lotlari': null });
    assert.equal(typeof (await vt().tx((db) => servis.menuSayaclari(db, depocu)))['is-kutusu'], 'number');
  });
});
