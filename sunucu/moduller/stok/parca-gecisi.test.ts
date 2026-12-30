import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { KaliteDurumu, KonumAyrintiCevabi, SayimFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Db } from '#cekirdek/db.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { kuraliKos } from '../../../ekran-testleri/benzetim/denetci/kural.ts';
import k23, { gecisleriOku } from '../../../ekran-testleri/benzetim/denetci/kurallar/k23-parca-gecisi.ts';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import {
  cncTakimCikisi, devreyeStokYaz, girisKontroluUygula, istasyonLotKarari, kopmaAraParcaCikar, parcaKalitesiniCevir, partiKaliteDurumuYap, smartesFasonOnuYaz, uretimSayimiYansit,
  urunSevkiYansit,
} from './disari.ts';
import { donenParcaOrtami } from './donen-parca-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { hataliLotOrtami, kaliteOrtami } from './hatali-lot-ortak.test.ts';
import { PARCA_GECISLERI, type GecisIslemi } from './parca-gecisi-kurallar.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// ADR 0036 madde 4: tablonun her kutusu burada gerçek kapıdan yazılır. Denemeler sonucu kendileri ölçmez; dosyanın sonunda yazılan geçişler tabloyla iki yönde
// karşılaştırılır. Kapısı olmayan kutu tabloda kalamaz, tabloda olmayan geçiş yazılamaz.
type Kutu = `${GecisIslemi} ${'kalite' | 'yer'}: ${string} iken ${string}`;
const yazilan = new Map<Kutu, string>();
// Kutusu olmayan, dar bir kuralla izinli geçişler; hepsi aşağıda adıyla yazılıdır.
const kuralla = new Set<Kutu>();
// sonra: denemenin hazırlığında kapısız yazılan hareketler okunmaz.
const gecisleriTopla = async (vt: TestVeritabani['vt'], sonra = 0): Promise<void> => {
  const gecisler = (await gecisleriOku(vt)).filter((g) => g.hareket.id > sonra);
  for (const g of gecisler) {
    // Geri alma ve geri çevirme asıl geçişin tersidir, kutu yazmaz; hatalıdan dönen ayrılmanın kutusuyla okunur.
    if (g.ters && g.islem !== 'hatali') continue;
    for (const [eksen, [eski, yeni]] of [['kalite', g.kalite], ['yer', g.yer]] as const) {
      if (eski === yeni) continue;
      if (g.kuralla) kuralla.add(`${g.islem} ${eksen}: ${eski} iken ${yeni}`);
      else yazilan.set(`${g.islem} ${eksen}: ${eski} iken ${yeni}`, `hareket ${String(g.hareket.id)} (${g.hareket.tur})`);
    }
  }
  assert.deepEqual(gecisler.filter((g) => g.fazla > 0n).map((g) => [g.hareket.id, g.islem, g.kalite, g.yer]), [], 'izinsiz geçiş');
};
const tablodaki = (): Kutu[] => (Object.keys(PARCA_GECISLERI) as GecisIslemi[]).flatMap((i) => (['kalite', 'yer'] as const).flatMap((e) =>
  Object.entries(PARCA_GECISLERI[i][e]).flatMap(([eski, l]) => (l as readonly string[]).map((yeni): Kutu => `${i} ${e}: ${eski} iken ${yeni}`))));

describe('parça geçişleri: üretim, fason, sevk, depo', () => {
  const t = fasonOrtami('stok_gecis');
  const { o, istek, isKur, say, gidis, donusYazildi, verildi } = t;
  t.kanaliAyarla('terminal');
  before(async () => { await t.karantinaAc(); });

  const olur = async <C = unknown>(c: Promise<{ durum: number; govde: unknown }>): Promise<C> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde as C; };
  const yolla = <C = unknown>(yol: string, govde?: object): Promise<C> => olur<C>(istek('yonetici', 'POST', yol, govde));
  const tek = async (sql: string, ...p: unknown[]): Promise<number> => (await o().sahip.tek<{ n: number }>(sql, p))!.n;
  // Modül kapısı tek işlemdir; yazdığı bütün hareketlerin fişi aynı akıştadır.
  const kapi = async <C>(akis: string | null, is: (db: Db) => Promise<C>): Promise<C> => t.tx(async (db) => {
    const c = await is(db);
    assert.deepEqual((await db.sorgu<{ a: string | null }>('SELECT DISTINCT akis AS a FROM stok_hareket_fisi WHERE islem_kimligi = pg_current_xact_id()')).map((x) => x.a), [akis]);
    return c;
  });
  const konum = (tur: string, firmaId: number | null = null): Promise<number> => tek(
    `INSERT INTO stok_konum (depo_id, kod, tur, firma_id, bolme_no, kat_no) SELECT min(id), 'ORN-PG-' || (SELECT count(*) FROM stok_konum), $1::text, $2::int,
       CASE WHEN $1::text = 'raf_gozu' THEN 1 END, CASE WHEN $1::text = 'raf_gozu' THEN 1 END FROM stok_depo RETURNING id AS n`, tur, firmaId);
  const sonParti = (malzemeId: number): Promise<number> => tek('SELECT max(id)::int AS n FROM stok_parti WHERE malzeme_id = $1', malzemeId);
  const al = async (malzemeId: number, miktar: string, konumId: number): Promise<number> => {
    await yolla('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar, konumId }] });
    return sonParti(malzemeId);
  };
  // Muayeneli giriş ve kararları; karar verilmeyen miktar bekler.
  const muayeneliAl = async (malzemeId: number, miktar: string, ...kararlar: ['karar_bekliyor' | 'red', string, 'serbest' | 'red' | 'sartli' | 'iade'][]): Promise<number> => {
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [malzemeId]);
    await yolla('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    const [partiId, malKabulSatirId] = [await sonParti(malzemeId), await tek('SELECT max(id)::int AS n FROM stok_mal_kabul_satiri')];
    for (const [kaynak, m, sonuc] of kararlar) await kapi('kalite', (db) => girisKontroluUygula(db, t.yonetici(), { malKabulSatirId, partiId, kaynak, miktar: m, sonuc, aciklama: 'ORN karar' }));
    return partiId;
  };
  const uygunsuzluk = (partiId: number, hedef: 'red' | 'serbest', enCok?: string) =>
    kapi('kalite', (db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId, hedef, aciklama: 'ORN karar', ...(enCok === undefined ? {} : { enCok }) }));
  const cikis = (malzemeId: number, konumId: number, miktar: string, cikisNedeni: string, ek: object = {}) => yolla('/stok/cikis', { malzemeId, konumId, miktar, partiId: null, cikisNedeni, ...ek });

  interface Satir { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }
  const stoktaki = (malzemeId: number): Promise<Satir[]> => o().sahip.sorgu<Satir & Record<string, unknown>>(
    `SELECT konum_id AS "konumId", parti_id::int AS "partiId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu", miktar::float8::text AS miktar FROM stok_bakiye
      WHERE malzeme_id = $1 AND miktar > 0 ORDER BY id`, [malzemeId]);
  const satiri = async (malzemeId: number, uyan: (s: Satir) => boolean = () => true): Promise<Satir> => { const s = (await stoktaki(malzemeId)).find(uyan); assert.ok(s, 'stok satırı yok'); return s; };
  const sartliMi = (s: Satir): boolean => s.kaliteDurumu === 'sartli';
  const statuluMu = (s: Satir): boolean => s.statuId !== null;
  // Parça bugünkü yerinden hedefe, hâliyle taşınır.
  const gotur = async (malzemeId: number, hedefKonumId: number, g: { uyan?: (s: Satir) => boolean; miktar?: string; emirId?: number } = {}): Promise<void> => {
    const { konumId, miktar, ...hal } = await satiri(malzemeId, g.uyan);
    await yolla('/stok/teslimler/gonder', {
      malzemeId, ...hal, miktar: g.miktar ?? miktar, kaynak: { konumId }, hedef: { konumId: hedefKonumId }, birak: true, not: null, kaynakKimligi: randomUUID(),
      ...(g.emirId === undefined ? { emirsiz: true } : { uretimEmriId: g.emirId, kartOnayi: true }),
    });
  };
  // İstasyondaki malzemenin yerine şartlı kabul edilmiş aynı miktar konur.
  const sartliylaDegistir = async (malzemeId: number, k: Dizi, miktar: string): Promise<void> => {
    await cikis(malzemeId, k.konum, miktar, 'diger');
    await muayeneliAl(malzemeId, miktar, ['karar_bekliyor', miktar, 'sartli']);
    await gotur(malzemeId, k.konum, { uyan: sartliMi, emirId: k.id });
  };
  const sayimYap = async (konumId: number, satirlar: (Omit<Satir, 'konumId' | 'miktar'> & { malzemeId: number; sayilan: string })[]): Promise<void> => {
    const g = await olur<KonumAyrintiCevabi>(istek('yonetici', 'GET', `/stok/konumlar/${String(konumId)}`));
    await yolla('/stok/sayim', { konumId, okunanHareketId: g.sonHareketId, satirlar: satirlar.map(({ sayilan, ...x }) => {
      const b = g.bakiyeler.find((y) => y.malzemeId === x.malzemeId && y.partiId === x.partiId && y.statuId === x.statuId && y.kaliteDurumu === x.kaliteDurumu);
      return { ...x, sayilanMiktar: sayilan, beklenenMiktar: b?.miktar ?? '0', beklenenYolda: b?.yolda ?? '0' };
    }) });
    const { farklar } = await olur<SayimFarklariCevabi>(istek('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const f of farklar.filter((x) => x.durum === 'bekliyor')) await yolla(`/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum });
  };
  // Gözdeki malzeme önce 1 fazla, sonra 2 eksik sayılır.
  const fazlaVeEksikSay = async (malzemeId: number, konumId: number): Promise<void> => {
    for (const fark of [1, -2]) {
      const gozdeki = (await stoktaki(malzemeId)).filter((s) => s.konumId === konumId);
      await sayimYap(konumId, gozdeki.map(({ partiId, statuId, kaliteDurumu, miktar }) => ({ malzemeId, partiId, statuId, kaliteDurumu, sayilan: String(Number(miktar) + fark) })));
    }
  };
  const istasyonu = (konumId: number): Promise<number> => tek('SELECT istasyon_id AS n FROM stok_konum WHERE id = $1', konumId);
  const urunu = (k: Dizi): Promise<number> => tek('SELECT malzeme_no AS n FROM uretim_emri WHERE id = $1', k.id);
  // Son adımı fason olan işin firmadan dönen kalemi ürünün kartıdır.
  const urunuyle = async (x: FasonIsi): Promise<FasonIsi> => ({ ...x, k: { ...x.k, ham: await urunu(x.k) } });
  const kart = async (kimlik: string, onek: string, tur: string, ek: { cnc_kutuphane_kimligi?: string } = {}): Promise<number> => {
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0)', [onek]);
    return tek(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, cnc_kutuphane_kimligi)
       VALUES ($1, $2, $3, 1, 'aktif', $4, $5, $5, $6) RETURNING no AS n`, kimlik, tur, onek, JSON.stringify({ id: kimlik, com: { ad: 'ORN kart', birim: 'adet' } }), t.yonetici(), ek.cnc_kutuphane_kimligi ?? null);
  };
  // Depo, fasona gidecek parçayı firmanın aracına yükler: parça yoldan firmaya geçer.
  const yukle = async (k: Dizi): Promise<number> => {
    const kalem = await tek("SELECT max(id)::int AS n FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", k.id);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'firma' WHERE id = $1", [kalem]);
    await yolla(`/stok/depo-sevk/${String(kalem)}/cikis`);
    return kalem;
  };
  const tabloyaYaz = (operasyon: object) => yolla('/stok/uretim-girisi-tablosu/kaydet', { onaylanan: [], operasyonlar: [operasyon], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null });
  const urunSevki = (k: Dizi, isId: number, onceki: 'planlandi' | 'yolda', yeni: 'yolda' | 'tamamlandi', adet: string, firmaId: number | null = null) =>
    kapi('sevk', (db) => urunSevkiYansit(db, { onceki, yeni, kisiId: t.yonetici(), satirlar: [{ isId, uretimEmriId: k.id, adet, firmaId }] }));

  test('sayım, fason gidiş ve dönüş, son adım; sevk yola çıkmadan', async () => {
    const x = await isKur({ stok: '0' });
    await al(x.k.ham, '45', x.k.konum);
    await say(x.k.id, 9);
    await gidis(x, 9);
    await donusYazildi(x, 9);
    await t.tamamla(x);
    await gotur(x.k.ham, x.k.konum, { emirId: x.k.id });
    await say(x.k.id, 9);
    await urunSevki(x.k, 900001, 'planlandi', 'tamamlandi', '2');
    await uygunsuzluk((await satiri(await urunu(x.k))).partiId!, 'red', '2');
    await urunSevki(x.k, 900002, 'planlandi', 'tamamlandi', '7');
  });
  test('şartlı malzemeden ürün; sevk yola çıkar, tamamlanır', async () => {
    const k = await t.kur({ stok: '0', ikinciOp: 30 });
    await al(k.ham, '45', k.konum);
    await sartliylaDegistir(k.ikinci, k, '10');
    for (const _op of [10, 20, 30]) await say(k.id, 9);
    const firmaId = await t.fasonFirmasi();
    for (const [isId, adet] of [[900011, '3'], [900012, '6']] as const) {
      await urunSevki(k, isId, 'planlandi', 'yolda', adet, firmaId);
      await urunSevki(k, isId, 'yolda', 'tamamlandi', adet, firmaId);
    }
  });

  describe('fason', () => {
    test('girişte kontrollü dönüş ve kararı', async () => {
      const x = await isKur({ kontrol: 'karantina' });
      await say(x.k.id, 9);
      await gidis(x, 9);
      await donusYazildi(x, 9);
      await t.fasonKarari(x, { serbest: 4, red: 2 });
      await yolla(`/kalite-merkezi/giris/fason/${String(x.isEmriId)}/karar`, { sartli: 3 });
    });
    test('ilk operasyonu fason işin malzemesi gidişle firmaya geçer, dönüşte orada düşer; stokta yoksa firmada açılır', async () => {
      for (const stok of ['45', '0']) {
        const x = await isKur({ fasonOp: 10, stok });
        await gidis(x, 9);
        await yolla('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: x.k.ham, miktar: '9', siparisSatirId: await t.hizmetSiparisi(x.firma), fasonIsi: { isEmriId: x.isEmriId } }] });
      }
    });
    test('firması seçilmeden gidip dönen ilk operasyonun stokta olmayan malzemesi firmasız yerde açılır', async () => {
      const x = await isKur({ fasonOp: 10, stok: '0' });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [x.isEmriId]);
      await yolla('/stok/uretim-girisi-tablosu/kaydet', {
        operasyonlar: [{ isEmriId: x.isEmriId, giden: { eski: null, yeni: 9 }, saglam: { eski: null, yeni: 9 }, firmasiz: true }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [],
      });
    });
    test('gidişin sevkiyat işi tamamlanır, geri alınır, sonra düzeltilir', async () => {
      const x = await isKur();
      await say(x.k.id, 9);
      await gidis(x, 9);
      const isId = await tek("SELECT is_id AS n FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1", x.k.id);
      const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
      for (const durum of ['tamamlandi', 'havuzda', 'tamamlandi']) await yolla(`/sevkiyat/isler/${String(isId)}/durum`, { durum, tarih, not: null });
      await donusYazildi(x, 5);
      await olur(t.gidisDuzelt(x, 7));
    });
    test('parça firmadan firmaya aktarılır', async () => {
      const x = await isKur({ kontrol: 'eski', fasonEk: { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 }, sonFason: await t.fasonFirmasi() });
      await verildi(x.k, '10');
      await say(x.k.id, 9);
      await t.eskiGidis(x, 9);
      await yolla('/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 8, hurdaAdet: 1 });
    });
    test('depo çıkışı geri alınır', async () => {
      const x = await isKur();
      await say(x.k.id, 9);
      await gidis(x, 9);
      await yolla(`/stok/depo-sevk/${String(await yukle(x.k))}/geri-al`);
    });
    test('elle verilenin bir kısmı gider', async () => {
      const x = await isKur();
      await verildi(x.k, '45');
      await say(x.k.id, 9);
      await gidis(x, 5);
      await donusYazildi(x, 5);
    });
    test('üretim girişi tablosundan gider, düzeltilir', async () => {
      const x = await isKur();
      await say(x.k.id, 9);
      await tabloyaYaz({ isEmriId: x.isEmriId, giden: { eski: null, yeni: 9 } });
      await olur(t.gidisDuzelt(x, 7));
    });
    test('son adım, şartlı parça', async () => {
      const x = await isKur({ kontrol: 'rota', ikinciOp: 10, fasonOp: 30 });
      await sartliylaDegistir(x.k.ikinci, x.k, '14');
      for (const _op of [10, 20]) await say(x.k.id, 9);
      await gidis(x, 9);
      await donusYazildi(await urunuyle(x), 9);
    });
    test('şartlı parça firmada hurda olur', async () => {
      const x = await isKur({ ikinciOp: 10 });
      await sartliylaDegistir(x.k.ikinci, x.k, '18');
      await say(x.k.id, 9);
      await tabloyaYaz({ isEmriId: x.isEmriId, giden: { eski: null, yeni: 9 }, saglam: { eski: null, yeni: 7 }, hurda: { eski: null, yeni: 2 }, siparisSatirId: await t.hizmetSiparisi(x.firma) });
    });
    for (const oburDal of ['serbest', 'sartli'] as const) test(`iki dal fasonda birleşir, biri firmadayken reddedilir, öbürü ${oburDal}`, async () => {
      const x = await isKur({ kontrol: 'karantina', fasonOp: 30, adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }] });
      await cikis(x.k.ham, x.k.konum, '45', 'diger');
      const p = await al(x.k.ham, '45', x.k.konum);
      if (oburDal === 'sartli') await sartliylaDegistir(x.k.ikinci, x.k, '18');
      await say(x.k.id, 9, 0, 10);
      await say(x.k.id, 9, 0, 20);
      await gidis(x, 9);
      await uygunsuzluk(p, 'red', '10');
      const urunle = await urunuyle(x);
      await donusYazildi(urunle, 5);
      await donusYazildi(urunle, 4);
    });
    for (const yuklendi of [false, true]) {
      const nerede = yuklendi ? 'firmadan' : 'yoldan';
      test(`dönüş ${nerede} doğrudan istasyona`, async () => {
        const x = await isKur();
        await say(x.k.id, 9);
        await gidis(x, 9);
        if (yuklendi) await yukle(x.k);
        await donusYazildi(x, 9, { konumId: x.k.konum });
      });
      test(`iki fason ardışık, ikincinin gidişi ${nerede} düzeltilir`, async () => {
        const sonFason = await t.fasonFirmasi();
        const x = await isKur({ sonFason });
        await say(x.k.id, 9);
        await gidis(x, 9);
        await donusYazildi(x, 9);
        await t.tamamla(x);
        const isEmriId = await t.adimi(x.k.id, 30);
        await gidis({ k: x.k, firma: sonFason, isEmriId }, 9);
        if (yuklendi) await yukle(x.k);
        const h = await tek("SELECT max(id)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis'", isEmriId);
        const hedefKonumId = await tek("SELECT min(id) AS n FROM stok_konum WHERE tur = 'kabul'");
        await yolla(`/adimli-emirler/${String(x.k.id)}/is-emirleri/${String(isEmriId)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet: 7, gerekce: 'ORN düzeltme', hedefKonumId });
      });
      test(`malzemesi raftan elle verilen iş, dönüş ${nerede}`, async () => {
        const x = await isKur({ stok: '0' });
        const raf = await konum('raf_gozu');
        const partiId = await al(x.k.ham, '45', raf);
        await cikis(x.k.ham, raf, '45', 'uretime_sarf', { partiId, uretimEmriId: x.k.id });
        await say(x.k.id, 9);
        await t.eskiGidis(x, 9);
        if (yuklendi) await yukle(x.k);
        await donusYazildi(x, 9);
      });
    }
    test('emirsiz parça gider, firmada hurda olur, döner; reddedilmişi de', async () => {
      const no = await kart('orn-emirsiz', 'ORN-EF-', 'ticari_mal');
      const [raf, firmaId] = [await konum('depo_zemini'), await t.fasonFirmasi()];
      const partiId = await al(no, '20', raf);
      const { kalemId, donusKalemId } = await yolla<{ kalemId: number; donusKalemId: number }>('/stok/emirsiz-fason', { malzemeId: no, partiId, konumId: raf, firmaId, miktar: '10', islem: 'ORN kaplama', tasima: 'firma' });
      await yolla(`/stok/depo-sevk/${String(kalemId)}/geri-al`);
      await yolla(`/stok/depo-sevk/${String(kalemId)}/cikis`);
      const firmaKonumu = await tek("SELECT id AS n FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", firmaId);
      const hurdaVeDonus = async (): Promise<void> => {
        await yolla(`/stok/depo-sevk/${String(donusKalemId)}/hurda`, { miktar: '1', neden: 'ORN kırıldı' });
        await yolla('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: no, miktar: '2', partiId, siparisSatirId: await t.hizmetSiparisi(firmaId), fason: { malzemeId: no, konumId: firmaKonumu, partiId } }] });
      };
      await hurdaVeDonus();
      await uygunsuzluk(partiId, 'red');
      await hurdaVeDonus();
    });
  });

  describe('terminal ve kalite kararı', () => {
    test('ilk parça reddedilir, yenisi onaylanır; fazla sayılan geri alınır', async () => {
      const k = await t.kur({ stok: '0' });
      await al(k.ham, '45', k.konum);
      await t.makineVer(k.id);
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id));
      for (const karar of ['ret', 'onay'] as const) {
        await t.sayimYaz(k.id, 1);
        await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), k.id, karar));
      }
      await t.sayimYaz(k.id, 4);
      await t.sayimYaz(k.id, -2);
    });
    test('giriş kararları; şartlı malzeme işlenir', async () => {
      const k = await t.kur({ stok: '0' });
      await muayeneliAl(k.ham, '20', ['karar_bekliyor', '5', 'serbest'], ['karar_bekliyor', '15', 'red'], ['red', '10', 'sartli'], ['red', '5', 'iade']);
      await gotur(k.ham, k.konum, { uyan: sartliMi, emirId: k.id });
      for (const _op of [10, 20, 30]) await say(k.id, 2);
    });
    test('uygunsuzluk: serbest ve şartlı lot reddedilir, serbest bırakılır', async () => {
      const k = await t.kur({ stok: '0' });
      for (const p of [await al(k.ham, '45', k.konum), await muayeneliAl(k.ham, '30', ['karar_bekliyor', '30', 'sartli'])]) {
        await uygunsuzluk(p, 'red', '20');
        await uygunsuzluk(p, 'serbest', '10');
      }
    });
    test('işe kırmızı malzeme girer', async () => {
      const k = await t.kur({ stok: '0', ikinciOp: 20 });
      await al(k.ham, '45', k.konum);
      await uygunsuzluk(await al(k.ikinci, '18', k.konum), 'red');
      await cikis(k.ikinci, k.konum, '18', 'diger');
      for (const adet of [8, 7, 6]) await say(k.id, adet, 1);
    });
    const olcumleCevir = async (k: Dizi, enCok: number, kaynak: 'serbest' | 'karar_bekliyor', hedef: 'sartli' | 'karar_bekliyor' | 'red'): Promise<void> => {
      const isEmriId = await t.adimi(k.id, 10);
      await kapi('kalite', (db) => parcaKalitesiniCevir(db, { ayirmaId: 1, uretimEmriId: k.id, isEmriId, kisiId: t.yonetici(), kartlar: [{ refakatPartisiId: null, adet: 9 }], enCok, kaynak, hedef, aciklama: 'ORN ölçüm' }));
    };
    test('ölçüm parçayı bekletir, reddeder; bekleyen parça işlenmeye devam eder', async () => {
      const k = await t.kur({ stok: '0' });
      await al(k.ham, '45', k.konum);
      await say(k.id, 9);
      await olcumleCevir(k, 5, 'serbest', 'karar_bekliyor');
      await olcumleCevir(k, 1, 'karar_bekliyor', 'red');
      await say(k.id, 9);
      await say(k.id, 9);
    });
    for (const parca of ['sartli', 'karar_bekliyor'] as const) test(`${parca} parçaya kırmızı malzeme eklenir`, async () => {
      const k = await t.kur({ stok: '0', ikinciOp: 20 });
      await al(k.ham, '45', k.konum);
      await cikis(k.ikinci, k.konum, '18', 'diger');
      await uygunsuzluk(await al(k.ikinci, '18', k.konum), 'red');
      await say(k.id, 9);
      await olcumleCevir(k, 9, 'serbest', parca);
      await say(k.id, 9);
    });
    test('girdisiz işin ilk parçası karar bekler', async () => {
      await say((await t.kur({ adimlar: [{ op: 10 }] })).id, 9);
    });
    test('iki dal ara adımda birleşir', async () => {
      const k = await t.kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }, { op: 40, oncul: [30] }] });
      for (const op of [10, 20, 30, 40]) await say(k.id, 9, 0, op);
    });
  });

  describe('depo', () => {
    test('işlenmiş ve kırmızı parça hurdaya, rafa, istasyona taşınır; her yerden çıkar', async () => {
      const k = await t.kur({ stok: '0' });
      const partiId = await al(k.ham, '45', k.konum);
      const hurda = await konum('hurda');
      await gotur(k.ham, hurda, { miktar: '10' });
      await cikis(k.ham, hurda, '4', 'fire', { partiId });
      await uygunsuzluk(partiId, 'red', '5');
      await say(k.id, 3);
      await gotur(k.ham, hurda, { miktar: '5', uyan: statuluMu, emirId: k.id });
      const depo = await konum('depo_zemini');
      await gotur(k.ham, depo, { miktar: '5', uyan: (s) => statuluMu(s) && s.konumId === k.konum, emirId: k.id });
      // İşlenmiş parça elle yalnız reddedilince ve fire nedeniyle çıkar.
      await uygunsuzluk(partiId, 'red');
      for (const yer of [k.konum, depo]) {
        const { konumId, miktar: _m, ...hal } = await satiri(k.ham, (s) => statuluMu(s) && s.konumId === yer);
        await cikis(k.ham, konumId, '2', 'fire', hal);
      }
    });
    test('sayım: her kalite ve her yer, fazla ve eksik', async () => {
      const k = await t.kur({ stok: '0' });
      await muayeneliAl(k.ham, '40', ['karar_bekliyor', '10', 'serbest'], ['karar_bekliyor', '10', 'sartli'], ['karar_bekliyor', '10', 'red']);
      for (const konumId of new Set((await stoktaki(k.ham)).map((s) => s.konumId))) await fazlaVeEksikSay(k.ham, konumId);
      const { partiId } = await satiri(k.ham, (s) => s.kaliteDurumu === 'serbest');
      const firmaKonumu = await konum('fason', await t.fasonFirmasi());
      for (const sayilan of ['4', '1']) await sayimYap(firmaKonumu, [{ malzemeId: k.ham, partiId, statuId: null, kaliteDurumu: 'serbest', sayilan }]);
      const y = await t.kur({ stok: '0' });
      await al(y.ham, '45', y.konum);
      await say(y.id, 5);
      await fazlaVeEksikSay(y.ham, y.konum);
      const hurda = await konum('hurda');
      await gotur(y.ham, hurda, { miktar: '5', uyan: (s) => s.statuId === null });
      await fazlaVeEksikSay(y.ham, hurda);
    });
    test('şartlı ve kırmızı malzeme çıkar', async () => {
      const k = await t.kur({ stok: '0' });
      await muayeneliAl(k.ham, '30', ['karar_bekliyor', '10', 'sartli'], ['karar_bekliyor', '10', 'red']);
      for (const kaliteDurumu of ['sartli', 'red'] as const) {
        const { konumId, partiId } = await satiri(k.ham, (s) => s.kaliteDurumu === kaliteDurumu);
        await cikis(k.ham, konumId, '4', kaliteDurumu === 'red' ? 'fire' : 'diger', { partiId, kaliteDurumu });
      }
    });
    test('takım hurda yerinden rafa döner, CNC kurulumuna çıkar', async () => {
      const no = await kart('orn-takim', 'ORN-TK-', 'sarf', { cnc_kutuphane_kimligi: 'orn-takim' });
      const [raf, hurda] = [await konum('raf_gozu'), await konum('hurda')];
      const partiId = await al(no, '10', raf);
      await gotur(no, hurda, { miktar: '4' });
      await gotur(no, raf, { miktar: '1', uyan: (s) => s.konumId === hurda });
      await cikis(no, raf, '1', 'diger', { partiId });
      await cikis(no, hurda, '1', 'fire', { partiId });
      assert.equal((await kapi('cnc', (db) => cncTakimCikisi(db, t.yonetici(), { malzemeId: no, miktar: '1', aciklama: 'ORN takım değişimi' }))).yeterli, true);
    });
  });

  test('muayeneli takım girer, şartlısı ve kırmızısı çıkar; takım kaplamaya gider, döner', async () => {
    const no = await kart('orn-takim-muayene', 'ORN-TM-', 'sarf', { cnc_kutuphane_kimligi: 'orn-takim-muayene' });
    const muayeneli = await muayeneliAl(no, '6', ['karar_bekliyor', '2', 'serbest'], ['karar_bekliyor', '2', 'sartli'], ['karar_bekliyor', '2', 'red']);
    for (const kaliteDurumu of ['sartli', 'red'] as const) await cikis(no, (await satiri(no, (s) => s.kaliteDurumu === kaliteDurumu)).konumId, '1', 'fire', { partiId: muayeneli, kaliteDurumu });
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [no]);
    const [raf, firmaId] = [await konum('depo_zemini'), await t.fasonFirmasi()];
    const partiId = await al(no, '6', raf);
    await yolla('/stok/emirsiz-fason', { malzemeId: no, partiId, konumId: raf, firmaId, miktar: '6', islem: 'ORN kaplama', tasima: 'firma' });
    const konumId = await tek("SELECT id AS n FROM stok_konum WHERE firma_id = $1 AND tur = 'fason'", firmaId);
    await yolla('/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: no, miktar: '6', partiId, siparisSatirId: await t.hizmetSiparisi(firmaId), fason: { malzemeId: no, konumId, partiId } }] });
  });

  describe('devreye alma ve SmartES', () => {
    test('süren iş devreye alınır', async () => {
      const k = await t.kur({ stok: '0' });
      const partiId = await al(k.ham, '45', k.konum);
      const [op10, op20, istasyonId, urun] = [await t.adimi(k.id, 10), await t.adimi(k.id, 20), await istasyonu(k.konum), await urunu(k)];
      const devreyeAlmaId = await tek(`INSERT INTO smartes_devreye_alma (uretim_emri_id, yazan_kisi_id, gerekce, hammadde, kalan, gecmis_adet, bitmis_karari, bitmis_soruldu)
        VALUES ($1, $2, 'ORN', 'dus', false, 100, 'gir', true) RETURNING id AS n`, k.id, t.yonetici());
      const adsiz = { kod: null, ad: null, birim: null };
      await kapi('emir', (db) => devreyeStokYaz(db, {
        uretimEmriId: k.id, devreyeAlmaId, kisiId: t.yonetici(),
        girdiler: [{ ...adsiz, isEmriId: op10, malzemeId: k.ham, onerilen: 1, adet: 1, ihtiyac: '5', verilen: '0', miktar: '5', adaylar: [], eksik: null, sonSayim: null, acilisGirisi: null, engel: null,
          kaynaklar: [{ konumId: k.konum, konum: 'ORN', partiId, lotNo: null, eldeki: '45', malzemeId: k.ham, statuId: null, miktar: '5' }] }],
        onler: [{ ...adsiz, isEmriId: op20, oncekiOpNo: 10, fason: false, malzemeId: k.ham, statuId: k.statuler[0]!, istasyonId, statuAd: null, yon: 'eksik', onerilen: 4, adet: 4, miktar: '20', olmali: 4, var: 0,
          konum: null, kaynaklar: [], yetmeyen: null, uyarilar: [], engel: null }],
        bitmis: { isEmriId: op10, malzemeId: urun, istasyonId, onerilen: 2, adet: 2, girilmis: 0, miktar: '2', konumId: k.konum, konum: null, engel: null },
      }));
    });
    test('fasonun önüne yazılan parça bağ kopunca çıkar', async () => {
      const x = await isKur();
      const istasyonId = await istasyonu(x.k.konum);
      await kapi(null, (db) => smartesFasonOnuYaz(db, { uretimEmriId: x.k.id, isEmriId: x.isEmriId, istasyonId, adet: 5, kisiId: t.yonetici(), acilma: '2026-01-05T08:00:00Z' }));
      await kapi('emir', (db) => kopmaAraParcaCikar(db, { uretimEmriId: x.k.id, onler: [{ isEmriId: x.isEmriId, oncekiOpNo: 10, istasyonId }], kisiId: t.yonetici() }));
    });
  });

  test('buraya kadar izinsiz geçiş yok', async () => { await gecisleriTopla(o().vt); });
});

describe('parça geçişleri: hatalı lot', () => {
  const ortam = hataliLotOrtami('stok_gecis_hatali');
  const { basla, bitir, ekle, hatali, istek, karar, kayitIptal, kisiler, kur, o, say, tamam, tasi } = ortam;
  const { al, hataliKur, kaliteye } = kaliteOrtami(ortam);

  test('hareket yokken ve yalnız açılış fişi varken denetim "denenmedi" der', async () => {
    const bak = async (): Promise<string> => (await kuraliKos(k23, o().vt)).sonuc;
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n, 0);
    assert.equal(await bak(), 'denenmedi');
    await kur({ statulu: true });
    await o().sahip.sorgu("INSERT INTO stok_hareket_fisi (tur, islem_kimligi, akis) VALUES ('acilis', NULL, NULL)");
    await o().sahip.sorgu('ALTER TABLE stok_hareket_fisi_satiri DISABLE TRIGGER USER');
    const { length } = await o().sahip.sorgu("UPDATE stok_hareket_fisi_satiri SET fis_id = (SELECT id FROM stok_hareket_fisi WHERE tur = 'acilis') RETURNING hareket_id");
    await o().sahip.sorgu('ALTER TABLE stok_hareket_fisi_satiri ENABLE TRIGGER USER');
    assert.ok(length > 0);
    assert.equal(await bak(), 'denenmedi');
  });
  test('kısmi karar: red, şartlı, yeniden işle', async () => {
    const x = await kur({ statulu: true });
    await basla(x.e, x.lot.id);
    await say(x.e, 3, x.lot.id);
    const { kayit } = await hatali(x.e, 3, x.lot);
    await karar(kayit, 'red', { adet: 1, beklenenAdet: 3 });
    await karar(kayit, 'sartli_kabul', { adet: 1, beklenenAdet: 2 });
    await karar(kayit, 'rework', { beklenenAdet: 1 });
  });
  test('reddedilen lottan ayrılan parça geri alınır', async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]);
    await o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: x.e, isEmriId, istasyonId: x.ist[1]!.id, kisiId: kisiler.get('yonetici')!, karar: 'ret', adet: '10', lotNo: 'ORN-LOT' }));
    const h = await hatali(x.e, 1, x.lot);
    assert.equal((await kayitIptal(x.e, h.kayit)).durum, 200);
  });
  test('iki adımı aynı istasyonda olan işte ayrılan parça kaliteye gider, kabul edilir', async () => {
    const { x, h: ilk } = await hataliKur({ adim: 3 });
    await karar(ilk.kayit, 'kabul');
    await say(x.e, 9, ilk.lot.id);
    await bitir(x.e);
    // Kurulum rotasının hâli operasyona bağlı değildir; bağlanmayan hâlin parçası hiçbir istasyonda işlenmiş okunmaz.
    const op = await ekle('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT malzeme_id, 10, id FROM rota_revizyonu WHERE malzeme_id = $1 RETURNING id', [x.mm]);
    await o().sahip.sorgu('UPDATE recete_rota_statu SET operasyon_id = $1 WHERE id = $2', [op, x.statu(10)]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = $1 WHERE uretim_emri_id = $2 AND op_no = 10', [op, x.e]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $1, makine_id = $2 WHERE uretim_emri_id = $3 AND op_no = 20', [x.ist[0]!.id, x.ist[0]!.makine, x.e]);
    const lot = await ortam.bugunku(ilk.lot.id);
    await basla(x.e, lot.id);
    const { kayit } = await hatali(x.e, 1, lot);
    for (const t of (await kaliteye(kayit)).teslimler) await al(t);
    await karar(kayit, 'kabul');
  });
  test('şartlı kabul edilmiş parça yeniden ayrılır, geri alınır', async () => {
    const { x, h } = await hataliKur({ adet: 2, hataliAdet: 2, adim: 3 });
    await karar(h.kayit, 'sartli_kabul');
    const lot = await ortam.bugunku(h.lot.id);
    for (const t of await o().vt.sorgu<{ id: number; surum: number; miktar: string }>("SELECT id, surum, miktar::text AS miktar FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1", [x.hm])) await ortam.teslim('operator', t, t.miktar);
    await basla(x.e, lot.id);
    assert.equal((await kayitIptal(x.e, (await hatali(x.e, 1, lot)).kayit)).durum, 200);
  });
  test('serbest ayrılan geri alınır', async () => {
    const { x, h } = await hataliKur();
    assert.equal((await kayitIptal(x.e, h.kayit)).durum, 200);
  });
  for (const [sayilan, sonra] of [['0', 'red'], ['2', 'red'], ['2', 'kabul']] as const) test(`kararı bekleyen payı sayımda ${sayilan} yazılan parça, karar ${sonra}`, async () => {
    const { x, h } = await hataliKur();
    const konumId = x.ist[0]!.konum;
    const satirlar = await o().vt.sorgu<{ malzemeId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string; miktar: string; lot: number | null }>(
      `SELECT b.malzeme_id AS "malzemeId", b.parti_id::int AS "partiId", b.statu_id::int AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar, p.refakat_partisi_id AS lot
         FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE b.konum_id = $1 AND b.miktar > 0`, [konumId]);
    await tamam(istek('yonetici', 'POST', '/stok/sayim', { konumId, satirlar: satirlar.map(({ miktar, lot, ...s }) => ({ ...s, beklenenMiktar: miktar, beklenenYolda: '0', sayilanMiktar: lot === h.hLot!.id ? sayilan : miktar })) }));
    const { farklar } = await tamam(istek<SayimFarklariCevabi>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const f of farklar.filter((y) => y.durum === 'bekliyor')) await tamam(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(f.id)}/onayla`, { surum: f.surum }));
    await karar(h.kayit, sonra);
  });
  test('buraya kadar izinsiz geçiş yok', async () => { await gecisleriTopla(o().vt); });
});

describe('parça geçişleri: hatalı lotu stoksuz eski kayıt', () => {
  const ortam = hataliLotOrtami('stok_gecis_eski_hatali');
  const { basla, eskiKayitYap, hatali, karar, o } = ortam;
  const { al, hataliKur, kaliteye } = kaliteOrtami(ortam);
  // Kaliteye teslim payı ana lottan ayırır; red kararlı parça doğrudan kırmızı ayrılır.
  const reddedilipGider = async (x: Parameters<typeof eskiKayitYap>[0], h: Parameters<typeof eskiKayitYap>[1]): Promise<void> => {
    await eskiKayitYap(x, h);
    const { n } = (await o().vt.tek<{ n: number }>('SELECT max(id)::float8 AS n FROM stok_hareketi'))!;
    await karar(h.kayit, 'red');
    for (const t of (await kaliteye(h.kayit)).teslimler) await al(t);
    await gecisleriTopla(o().vt, n);
  };
  test('serbest parça', async () => {
    const { x, h } = await hataliKur();
    await reddedilipGider(x, h);
  });
  test('şartlı parça', async () => {
    const { x, h } = await hataliKur({ adet: 2, hataliAdet: 2, adim: 3 });
    await karar(h.kayit, 'sartli_kabul');
    const lot = await ortam.bugunku(h.lot.id);
    for (const t of await o().vt.sorgu<{ id: number; surum: number; miktar: string }>("SELECT id, surum, miktar::text AS miktar FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = $1", [x.hm])) await ortam.teslim('operator', t, t.miktar);
    await basla(x.e, lot.id);
    await reddedilipGider(x, await hatali(x.e, 1, lot));
  });
});

describe('parça geçişleri: uygunsuzluk', () => {
  const { ac, baslayan, bekler, lotun, o, tamir, yeniFreze } = uygunsuzlukKarariOrtami('stok_gecis_uygunsuzluk');
  test('ilk parça kararını bekleyen parça uygunsuzluğa alınır, kapanınca yeniden bekler', async () => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 5);
    await ac('orn-gecis', e.parti);
    assert.deepEqual(await lotun(e.parti), [0, 0, 5]);
    await tamir('orn-gecis');
    assert.deepEqual(await lotun(e.parti), [0, 5, 0]);
  });
  test('buraya kadar izinsiz geçiş yok', async () => { await gecisleriTopla(o().vt); });
});

describe('parça geçişleri: fasondan dönen parça son adımda yerinde sayılır', () => {
  const { o, ekle, gonder, istek, kabul, kabulKonumu, kisi, olur, sonIstasyon, tekFason } = donenParcaOrtami('stok_gecis_donen');
  // Statüsü değişmeden karar bekleyen parça sayım azalınca geldiği kaliteye döner.
  for (const kalite of ['serbest', 'sartli'] as const) test(`${kalite} dönen parça karar bekler, sayım geri alınır`, async () => {
    const e = await tekFason('karantina');
    await gonder(e.id, e.op20, 10);
    await olur(kabul(e, e.op20, 10));
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { [kalite]: 10 }));
    const [{ istasyon }, kisiId] = [await sonIstasyon(e), (await kisi('operator')).id];
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: '10', statuId: null, partiId: e.parti, kaliteDurumu: kalite, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: istasyon }, uretimEmriId: e.id, kartOnayi: true, not: null,
      kaynakKimligi: randomUUID(),
    });
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' }));
    const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id]);
    for (const fark of ['4', '-4']) await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e.id, isEmriId, istasyonId: istasyon, kisiId, fark, kaliteDurumu: 'karar_bekliyor' }));
    const isin = (await gecisleriOku(o().vt)).filter((x) => x.hareket.uretimEmriId === e.id);
    assert.deepEqual(isin.slice(-2).map((x) => x.kalite), [[kalite, 'karar_bekliyor'], ['karar_bekliyor', kalite]]);
    assert.deepEqual(isin.filter((x) => x.fazla > 0n), []);
  });
});

// 5401: OP 10'un ilk parça kararını bekleyen parça sonraki adımda sayılır. Kapanan eksinin ve ters çevirmenin kutusu tabloya yazılmaz, gecisleriTopla çağrılmaz.
describe('parça geçişleri: kararını beklerken ilerlemiş parça', { timeout: 120_000 }, () => {
  const { ac, adimaSay, alindi, gonder, istasyon, kararVer, o } = gecenKararOrtami('stok_gecis_gecen');
  const gecisleri = async (e: { id: number }): Promise<string[]> => {
    const isin = (await gecisleriOku(o().vt)).filter((x) => x.hareket.uretimEmriId === e.id);
    assert.deepEqual(isin.filter((x) => x.fazla > 0n), []);
    return isin.filter((x) => x.kalite[0] !== x.kalite[1]).map((x) => `${x.islem} ${x.kalite.join(' > ')}`);
  };
  test('yoldayken sayılmış parça gelince eksisinin yerine geçer, serbest kalmaz', async () => {
    const e = await ac();
    await adimaSay(e, 10, 4, true);
    const t = await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    await adimaSay(e, 20, 3);
    await alindi(t, 3);
    assert.ok((await gecisleri(e)).includes('elle karar_bekliyor > serbest'));
  });
  test('sayılmamış ara adıma dönen reddedilmiş parça, oradaki eksiyi kapatır', async () => {
    const e = await ac({ adimlar: 4, op30: await istasyon('talasli'), opler: [10, 20, 30] });
    await adimaSay(e, 10, 1);
    await adimaSay(e, 10, 2, true);
    await adimaSay(e, 30, 3);
    await kararVer(e, 10, 'ret');
    await adimaSay(e, 30, -2);
    assert.ok((await gecisleri(e)).includes('terminal red > serbest'));
  });
  test('önceki adımın kararı parçaya döndüğünde yazılıyorsa kalitenin geçişidir', async () => {
    const e = await ac();
    await adimaSay(e, 10, 3, true);
    await alindi(await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' }), 3);
    await adimaSay(e, 20, 3, true);
    await kararVer(e, 10, 'onay');
    await adimaSay(e, 20, -3, true);
    assert.deepEqual((await gecisleri(e)).slice(-1), ['kalite karar_bekliyor > serbest']);
  });
});

// 5745: parça önceki operasyonun istasyonunda dururken sonraki operasyonda ayrılır; kararı ve geri alması onu işin saydığı istasyona götürür.
describe('parça geçişleri: önceki istasyonda ayrılan parça', { timeout: 120_000 }, () => {
  const t = basOperasyonOrtami('stok_gecis_ayri_istasyon'), { adimaBasla, adimaSay, ekle, istek, o, olur, statu, yer } = t;
  // 35 parça OP 20'de sayılır, 3'ü OP 30'un istasyonuna gider, 5'i OP 30'da ayrılır.
  const kur = async (sayilan: number): Promise<{ e: number; kayit: number; bitir: () => Promise<void> }> => {
    const e = await t.ac({ es: true, lotlu: true, baslat: 10 }), ist = await t.istasyon('talasli'), hal = statu.get(20)!;
    if ((await o().sahip.tek('SELECT 1 FROM recete_rota_statu WHERE id = $1 AND operasyon_id IS NULL', [hal])) !== null) {
      const op = await ekle('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT malzeme_id, 20, min(id) FROM rota_revizyonu WHERE malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1) GROUP BY 1 RETURNING id', [e.id]);
      await o().sahip.sorgu('UPDATE recete_rota_statu SET operasyon_id = $1 WHERE id = $2', [op, hal]);
    }
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = (SELECT operasyon_id FROM recete_rota_statu WHERE id = $2) WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, hal]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = 30', [e.id, ist.id, ist.makine]);
    const bitir = async (op: number): Promise<void> => t.bitir(e.id, await t.isEmriNo(e.id, op));
    await adimaSay(e, 10, 35);
    await bitir(10);
    await adimaBasla(e, 20);
    await adimaSay(e, 20, 35);
    await bitir(20);
    const { teslim } = await olur(istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '3', statuId: hal, partiId: e.parti, kaynak: { konumId: yer.freze.konum }, hedef: { istasyonId: ist.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '3' }));
    await adimaBasla(e, 30);
    const { kayitId } = await olur(istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 5, isEmriId: await t.isEmriNo(e.id, 30) }));
    if (sayilan > 0) await adimaSay(e, 30, sayilan);
    return { e: e.id, kayit: kayitId, bitir: () => bitir(30) };
  };
  const yerDegisen = async (e: number): Promise<string[]> => (await gecisleriOku(o().vt)).filter((g) => g.kuralla && (g.hareket.uretimEmriId === e)).map((g) => `${g.islem} ${g.kalite.join('>')} ${g.yer.join('>')}`);
  test('eksiye sayılmış parçanın ayrılması geri alınır, iş biter: parça eksinin yerine geçer', async () => {
    const { e, kayit, bitir } = await kur(35);
    await olur(istek('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali-kayitlari/${String(kayit)}/iptal`, { gerekce: 'ORN yanlış girildi' }));
    await bitir();
    assert.deepEqual(await yerDegisen(e), ['emir serbest>serbest islenmis>sirada']);
  });
  for (const karar of ['kabul', 'sartli_kabul'] as const) test(`ayrılan parça ${karar}: kendi hâliyle işin istasyonuna gider, kalitesi orada değişir`, async () => {
    const { e, kayit } = await kur(0), kisi = await t.kisi('yonetici');
    await o().vt.tx((db) => hataliKarariVer(db, kisi, kayit, { karar, not: 'ORN not', ncrKimlik: null }));
    assert.ok((await yerDegisen(e)).includes('kalite karar_bekliyor>karar_bekliyor islenmis>sirada'));
  });
  test('buraya kadar izinsiz geçiş yok', async () => { await gecisleriTopla(o().vt); });
});

test('tablo, gerçek kapılardan yazılan geçişlerdir: fazlası da eksiği de yok', () => {
  const tablo = new Set(tablodaki());
  assert.deepEqual({
    'yazıldı, tabloda yok (geçiş doğruysa kutusu eklenir)': [...yazilan].filter(([k]) => !tablo.has(k)).map(([k, h]) => `${k}, ${h}`),
    'tabloda var, hiçbir kapı yazmadı (denemesi eklenir ya da kutusu silinir)': [...tablo].filter((k) => !yazilan.has(k)),
  }, { 'yazıldı, tabloda yok (geçiş doğruysa kutusu eklenir)': [], 'tabloda var, hiçbir kapı yazmadı (denemesi eklenir ya da kutusu silinir)': [] });
  assert.deepEqual([...kuralla].sort(), ['emir yer: islenmis iken sirada', 'kalite yer: islenmis iken sirada', 'kalite yer: sirada iken islenmis'], 'dar kuralla izinli geçişler');
});
