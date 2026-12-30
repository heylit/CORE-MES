import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { FasonBirakmasi, FasonIsi, FasonTasimaCevabi, FasonTasiCevabi, IstasyonSepetiCevabi, IsSatiri, IstasyonSepetleriCevabi, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { fasonGidisSatirlari } from './servis/isler.ts';
import { teslimEtiketleri, uretimEtiketleri } from './servis/teslim-etiketi.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';
import { akisKartNolari, etiketTeslimleri, stokAkisKayitlari } from './disari.ts';

// 5415: fasona gidecek parçanın bırakılması, geri çekilmesi ve depocunun teslim alması. Veriler uydurmadır (ORN-).
describe('fasona gidecek parçanın bırakılması (gerçek PostgreSQL)', () => {
  const { d, o, ekle, istek, kisi, kisiler, emir, uretilen, urunGir, cevir, firma, gonder, hizmetSiparisi, yerde, istasyonda, denge } = sartliFasonOrtami('stok_fason_devri');
  let n = 0;
  let salon: number | null = null;
  const alanAc = async (): Promise<number> => {
    salon ??= await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-FD', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!]);
    const alanId = await ekle("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2) RETURNING id", [salon]);
    return ekle("INSERT INTO stok_konum (depo_id, kod, tur, atolye_alan_id) SELECT id, 'ORN-FD-' || $1::int, 'sevkiyat', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [n += 1, alanId]);
  };
  const oku = async (e: Emir, kim = 'yonetici'): Promise<FasonTasimaCevabi> => {
    const c = await istek<FasonTasimaCevabi>(kim, 'GET', `/stok/fason-adimlari/${String(e.op20)}/tasima`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const parca = (e: Emir, adet: number, gorulenKalan: number) => ({ kaynakKonumId: e.ist.konum, malzemeId: e.malzeme, statuId: e.statu, adet, gorulenKalan, kaynakKimligi: randomUUID() });
  const birak = (e: Emir, adet: number, gorulenKalan: number, kim = 'operator', ek: object = {}) => istek<FasonTasiCevabi>(kim, 'POST', `/stok/fason-adimlari/${String(e.op20)}/birak`, { ...parca(e, adet, gorulenKalan), ...ek });
  const gotur = (e: Emir, hedefKonumId: number, adet: number, gorulenKalan: number, kim = 'operator', ek: object = {}) =>
    istek<FasonTasiCevabi>(kim, 'POST', `/stok/fason-adimlari/${String(e.op20)}/alana-tasi`, { ...parca(e, adet, gorulenKalan), hedefKonumId, ...ek });
  const geriCek = (id: number, gorulenKalan: number, kim = 'operator', ek: object = {}) => istek<{ adet: number }>(kim, 'POST', `/stok/fason-devirleri/${String(id)}/geri-cek`, { gorulenKalan, kaynakKimligi: randomUUID(), ...ek });
  const teslimAl = (id: number, alinan: number, gorulenKalan: number, hedefKonumId: number, ek: object = {}, kim = 'alan') =>
    istek<FasonTasiCevabi>(kim, 'POST', `/stok/fason-devirleri/${String(id)}/teslim-al`, { alinan, gorulenKalan, neden: null, okutuldu: true, hedefKonumId, kaynakKimligi: randomUUID(), ...ek });
  const tamam = <T>(c: Cevap<T>): Cevap<T>['govde'] => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  // Yerin kalanı, bırakılabilir kısmı, bırakmaların açık adedi ve alandaki.
  const ozet = async (e: Emir): Promise<{ kalan: number[]; bosta: number[]; acik: number[]; alanda: number }> => {
    const c = await oku(e);
    return { kalan: c.kaynaklar.map((k) => k.kalan), bosta: c.kaynaklar.map((k) => k.birakilabilir), acik: c.birakmalar.map((b) => b.adet), alanda: c.alanda };
  };
  const birakmalar = async (e: Emir): Promise<FasonBirakmasi[]> => (await oku(e)).birakmalar;
  const etiketler = async (e: Emir): Promise<number[]> => (await o().vt.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_uretim_etiketi WHERE uretim_emri_id = $1 ORDER BY id', [e.id])).map((x) => x.m / e.birim);
  const olaylar = async (e: Emir): Promise<unknown[]> => (await o().vt.sorgu<{ tur: string; m: number; eksik: number | null; neden: string | null; elle: boolean; kisi: string }>(
    `SELECT y.tur, y.miktar::float8 AS m, y.eksik_miktar::float8 AS eksik, y.neden, y.elle, k.kullanici_adi AS kisi FROM stok_fason_devri_olayi y JOIN stok_fason_devri f ON f.id = y.devir_id
       JOIN kisi k ON k.id = y.kisi_id WHERE f.uretim_emri_id = $1 ORDER BY y.id`, [e.id])).map((x) => [x.tur, x.m / e.birim, x.eksik === null ? null : x.eksik / e.birim, x.neden, x.elle, x.kisi]);
  const depodanGonder = async (e: Emir, adet: number): Promise<{ kalemId: number }> =>
    tamam(await istek<{ kalemId: number }>('yonetici', 'POST', '/stok/depo-gonderim', { birak: `fason:${String(e.op20)}`, tasima: 'firma', eylem: 'gonder', adet }));
  // Emrin kilidi tutulurken gelen istekler: hepsi ilk okumasını yapıp kilitte bekler, sonra sırayla işlenir.
  const kilitteBeklet = async <T>(e: Emir, istekler: () => readonly Promise<T>[]): Promise<T[]> => {
    const { bekleyen } = await o().vt.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]))!;
      const l = istekler();
      for (let i = 0; i < 100; i += 1) {
        // Bağlantı listesi işlem içinde donuktur; ayrı bağlantıdan okunur.
        const { n: bekler } = (await o().sahip.tek<{ n: number }>(`WITH RECURSIVE z AS (SELECT $1::int AS pid UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid)))
          SELECT (count(*) - 1)::int AS n FROM z`, [pid]))!;
        if (bekler >= l.length) return { bekleyen: l };
        await new Promise((tamamla) => { setTimeout(tamamla, 50); });
      }
      throw new Error('İstekler kilitte beklemedi.');
    });
    return Promise.all(bekleyen);
  };
  // Sayım farkları tek işlemde sırayla yazılır.
  const say = (e: Emir, ...farklar: number[]): Promise<void> => o().vt.tx(async (db) => {
    for (const f of farklar) {
      const yer = { malzemeId: e.malzeme, konumId: e.ist.konum, partiId: e.parti, statuId: e.statu };
      const miktar = String(Math.abs(f) * e.birim);
      await bakiyeDegistir(db, { ...yer, fark: BigInt(f * e.birim * 1000) });
      await sorgular.hareketYaz(db, hareket({
        tur: f < 0 ? 'sayim_eksik' : 'sayim_fazla', malzemeId: e.malzeme, miktar, kisiId: kisiler.get('yonetici')!, partiId: e.parti, partiSecimi: 'kisi',
        ...(f < 0 ? { kaynakKonumId: e.ist.konum, kaynakStatuId: e.statu, kaynakKaliteDurumu: 'serbest' as const } : { hedefKonumId: e.ist.konum, hedefStatuId: e.statu, hedefKaliteDurumu: 'serbest' as const }),
      }));
    }
  });

  for (const rota of ['girdili', 'girdisiz'] as const) {
    test(`(${rota}) 7'nin 4'ü çıkış alanına bırakılır: stok istasyonda kalır, tek etiket açılır, 3 bırakılmadı; depo 4'ü alır, ikinci etiket açılmaz`, async () => {
      const alan = await alanAc();
      const e = await uretilen({ firma: await firma(), rota }, 7, 0);
      const c = tamam(await birak(e, 4, 7));
      assert.deepEqual([c.teslimler.length, c.etiketler.map((x) => Number(x.miktar) / e.birim)], [0, [4]]);
      assert.deepEqual(await ozet(e), { kalan: [7], bosta: [3], acik: [4], alanda: 0 });
      assert.deepEqual(await istasyonda(e), { serbest: 7 * e.birim });
      const [b] = await birakmalar(e);
      assert.deepEqual([b!.id, b!.hedef, b!.ilkAdet, b!.alinan, b!.etiketler.length, b!.geriCekilir, b!.alinir], [c.birakmaId, null, 4, 0, 1, true, true]);
      tamam(await teslimAl(b!.id, 4, 4, alan));
      assert.deepEqual(await ozet(e), { kalan: [3], bosta: [3], acik: [], alanda: 4 });
      assert.deepEqual([await istasyonda(e), await yerde(e, { konum: alan }), await etiketler(e)], [{ serbest: 3 * e.birim }, { serbest: 4 * e.birim }, [4]]);
      assert.deepEqual(await olaylar(e), [['alindi', 4, null, null, false, 'alan']]);
      const bag = await o().vt.tek<{ m: number }>('SELECT sum(b.miktar)::float8 AS m FROM stok_uretim_etiketi_teslim b JOIN stok_uretim_etiketi x ON x.id = b.etiket_id WHERE x.uretim_emri_id = $1', [e.id]);
      assert.equal(bag!.m, 4 * e.birim, 'teslim, bırakmanın etiketini taşır');
      await denge();
    });
  }
  test('depo yetkisi olmayan operatör götürünce parça alanda sayılmaz, depo bekler; depo yetkisi olan götürünce teslim aynı anda alınır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const c = tamam(await gotur(e, alan, 3, 7));
    assert.deepEqual([c.teslimler, c.birakmaId === null, c.etiketler.length], [[], false, 1]);
    assert.deepEqual(await ozet(e), { kalan: [7], bosta: [4], acik: [3], alanda: 0 });
    assert.deepEqual([(await birakmalar(e))[0]!.hedef?.konumId, (await oku(e, 'operator')).teslimAlir, (await birakmalar(e))[0]!.alinir], [alan, false, true]);
    // Operatör yeniden götürürken yalnız bırakmadığını görür.
    assert.equal((await gotur(e, alan, 5, 7)).durum, 409);
    const y = tamam(await gotur(e, alan, 4, 4, 'yonetici'));
    assert.deepEqual([y.teslimler.length > 0, y.birakmaId], [true, null]);
    assert.deepEqual(await ozet(e), { kalan: [3], bosta: [0], acik: [3], alanda: 4 });
    assert.deepEqual(await olaylar(e), [['alindi', 4, null, null, true, 'yonetici']]);
    assert.equal((await istek('operator', 'POST', `/stok/fason-devirleri/${String(c.birakmaId)}/teslim-al`, { alinan: 3, gorulenKalan: 3, neden: null, okutuldu: true, hedefKonumId: alan, kaynakKimligi: randomUUID() })).durum, 403);
    await denge();
  });
  test('kabul 13, 29: 7 yerine 6 alınır; neden zorunludur, 1 operatörde açık kalır; geri çekilince kapanır, stok değişmez', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const { birakmaId } = tamam(await birak(e, 7, 7));
    const nedensiz = await teslimAl(birakmaId!, 6, 7, alan);
    assert.deepEqual([nedensiz.durum, /nedenini yazın/.test(nedensiz.govde.mesaj ?? '')], [400, true]);
    assert.equal((await teslimAl(birakmaId!, 8, 7, alan)).durum, 400);
    tamam(await teslimAl(birakmaId!, 6, 7, alan, { neden: 'Yerinde eksik', okutuldu: false }));
    assert.deepEqual(await ozet(e), { kalan: [1], bosta: [0], acik: [1], alanda: 6 });
    const [b] = await birakmalar(e);
    assert.deepEqual([b!.id, b!.ilkAdet, b!.alinan, b!.eksikNedeni], [birakmaId, 7, 6, 'Yerinde eksik']);
    assert.equal(tamam(await geriCek(birakmaId!, 1)).adet, 1);
    assert.deepEqual(await ozet(e), { kalan: [1], bosta: [1], acik: [], alanda: 6 });
    assert.deepEqual(await olaylar(e), [['alindi', 6, 1, 'Yerinde eksik', true, 'alan'], ['geri_cekildi', 1, null, null, false, 'operator']]);
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: alan })], [{ serbest: e.birim }, { serbest: 6 * e.birim }]);
    await denge();
  });
  test('plan 48: götürülen 4 parça alınmadan sayım, teslim ve çıkış ona uzanırsa sorar; onaylanınca yazılır ve devir küçülür', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    tamam(await gotur(e, alan, 4, 7));
    type Goz = { sonHareketId: number; bakiyeler: { malzemeId: number; statuId: number | null; partiId: number | null; kaliteDurumu: string; miktar: string; goturulen?: string }[] };
    const goz = async (): Promise<Goz> => (await istek<Goz>('yonetici', 'GET', `/stok/konumlar/${String(e.ist.konum)}`)).govde;
    const satir = (g: Goz) => g.bakiyeler.find((b) => b.malzemeId === e.malzeme && b.statuId === e.statu && b.partiId === e.parti)!;
    assert.equal(Number(satir(await goz()).goturulen), 4 * e.birim);
    const sayim = async (adet: number, ek: object = {}) => {
      const g = await goz();
      return istek<{ kod?: string; ayrinti?: unknown }>('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, okunanHareketId: g.sonHareketId, satirlar: g.bakiyeler.map((b) => ({ malzemeId: b.malzemeId, partiId: b.partiId, statuId: b.statuId, kaliteDurumu: b.kaliteDurumu, beklenenMiktar: b.miktar, sayilanMiktar: b === satir(g) ? String(adet * e.birim) : b.miktar })), ...ek });
    };
    const soru = (c: Cevap<{ kod?: string; ayrinti?: unknown }>): unknown[] => [c.durum, c.govde.kod, c.govde.ayrinti];
    const SORAR = [409, 'ONAY_GEREKLI', { goturulen: { adet: 4 } }];
    assert.deepEqual(soru(await sayim(3)), SORAR);
    const ver = (adet: number, ek: object = {}) => istek<{ kod?: string; ayrinti?: unknown }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: e.statu, partiId: e.parti, kaynak: { konumId: e.ist.konum }, hedef: { konumId: alan }, uretimEmriId: e.id, birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek });
    assert.deepEqual(soru(await ver(4)), SORAR);
    assert.equal((await ver(3)).durum, 200, 'götürülmemiş 3 sorulmadan verilir');
    assert.deepEqual(soru(await ver(1)), SORAR);
    assert.equal((await ver(1, { goturulenOnayi: true })).durum, 200);
    assert.deepEqual((await ozet(e)).acik, [3]);
    assert.equal(Number(satir(await goz()).goturulen), 3 * e.birim);
    await denge();
  });
  test('kabul 2, 17, plan 52: depo listesi bırakılanı önce, yeriyle yazar; eksik alma nedeniyle durur; alan ve firma yoksa neden yazar', async () => {
    type Depo = { durum: string; nereden: string | null; miktar: string | null; kimden?: string | null; birakilan?: { adet: number; bilgi: string | null; yerler: { konumId: number; adet: number }[] }; eylemler: { anahtar: string }[]; emir?: { id: number } | null };
    const liste = async (): Promise<Depo[]> => (await istek<{ satirlar: Depo[] }>('yonetici', 'GET', '/stok/isler')).govde.satirlar;
    const satiri = async (e: Emir): Promise<Depo> => { const l = (await liste()).filter((x) => x.emir?.id === e.id); assert.equal(l.length, 1); return l[0]!; };
    const alan = await alanAc();
    const once = await uretilen({ firma: await firma() }, 7, 0);
    const sonra = await uretilen({ firma: await firma() }, 5, 0);
    const { birakmaId } = tamam(await birak(once, 4, 7));
    const s = await satiri(once);
    assert.deepEqual([s.durum, s.miktar, s.birakilan, s.eylemler.map((x) => x.anahtar)], ['Teslim alınacak', '7', { adet: 4, bilgi: null, yerler: [{ konumId: once.ist.konum, adet: 4 }] }, ['fason-teslim-al', 'fasona-gonder', 'alana-al']]);
    assert.match(s.nereden!, /^Çıkış alanı: .+ \(4\) · Bırakılmadı \(3\)$/);
    const sira = (await liste()).map((x) => x.emir?.id);
    assert.ok(sira.indexOf(once.id) < sira.indexOf(sonra.id), 'bırakılan, sonradan üretilenin de önündedir');
    assert.equal((await satiri(sonra)).birakilan, undefined);
    tamam(await teslimAl(birakmaId!, 3, 4, alan, { neden: 'Yerinde eksik' }));
    assert.deepEqual((await satiri(once)).birakilan, { adet: 1, bilgi: '3/4 alındı: Yerinde eksik', yerler: [{ konumId: once.ist.konum, adet: 1 }] });
    tamam(await gotur(sonra, alan, 5, 5));
    const y = await satiri(sonra);
    assert.deepEqual([/^Sevkiyat alanı: ORN-FD-\d+, ORN-FD .+ \(5\)$/.test(y.nereden ?? '') || y.nereden, y.eylemler.map((x) => x.anahtar)], [true, ['fason-teslim-al', 'fasona-gonder']]);

    const firmasiz = await uretilen({ firma: await firma() }, 2, 0);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [firmasiz.op20]);
    tamam(await birak(firmasiz, 2, 2));
    assert.ok((await satiri(firmasiz)).eylemler.some((x) => x.anahtar === 'fason-teslim-al'));
    const alanlar = await o().vt.sorgu<{ id: number; alan: number }>('SELECT id, atolye_alan_id AS alan FROM stok_konum WHERE atolye_alan_id IS NOT NULL');
    await o().vt.sorgu('UPDATE stok_konum SET atolye_alan_id = NULL WHERE atolye_alan_id IS NOT NULL');
    const yok = await satiri(firmasiz);
    assert.deepEqual([yok.durum, yok.birakilan?.bilgi, yok.eylemler.map((x) => x.anahtar)], ['Teslim alınamaz', 'Teslim alınamaz: sevkiyat alanı çizili değil, firma seçilmedi', []]);
    for (const a of alanlar) await o().vt.sorgu('UPDATE stok_konum SET atolye_alan_id = $1 WHERE id = $2', [a.alan, a.id]);
  });
  test('kabul 9, 24: her bırakma, alma ve geri çekme üretim akışında kim, ne zaman, kaç diye okunur; bırakılmadan alınan tek satırdır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 9, 0);
    const { birakmaId } = tamam(await birak(e, 6, 9));
    tamam(await teslimAl(birakmaId!, 5, 6, alan, { neden: 'Yerinde eksik', okutuldu: false }));
    tamam(await geriCek(birakmaId!, 1));
    const { birakmaId: ikinci } = tamam(await gotur(e, alan, 2, 4));
    tamam(await geriCek(ikinci!, 2));
    tamam(await gotur(e, alan, 4, 4, 'yonetici'));
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
    const adlar = new Map((await o().vt.sorgu<{ id: number; ad: string }>('SELECT id, kullanici_adi AS ad FROM kisi')).map((x) => [x.id, x.ad]));
    const akis = (await o().vt.tx((db) => stokAkisKayitlari(db, { bas: null, bit: null, imlec: null, sinir: 500 }))).filter((x) => x.emirId === e.id && (x.tur === 'fason_birakildi' || x.tur === 'fason_devri'));
    assert.deepEqual(akis.reverse().map((x) => [x.durum, x.adet, x.neden, x.hedef?.id ?? null, x.geriAlindi, adlar.get(x.kisiId!)]), [
      ['birakildi', 6, null, null, false, 'operator'],
      ['alindi_elle', 5, 'Etiketi okutulmadı · 1 adet eksik: Yerinde eksik', alan, false, 'alan'],
      ['geri_cekildi', 1, null, null, false, 'operator'],
      ['birakildi', 2, null, alan, true, 'operator'],
      ['geri_cekildi', 2, null, alan, false, 'operator'],
      ['alindi_birakmasiz', 4, null, alan, false, 'yonetici'],
    ]);
    // 5425: emrin kayıtlarında devirler aynı satırlarla, genel akıştaki gibi durur; başka emrinkinde yoktur. Kart lotun kartıdır.
    const baska = await uretilen({ firma: await firma() }, 2, 0);
    tamam(await birak(baska, 2, 2));
    const emrin = async (id: number) => (await o().vt.tx((db) => stokAkisKayitlari(db, { bas: null, bit: null, imlec: null, sinir: 500, emir: { id, isEmriIdleri: [] } }))).filter((x) => x.tur === 'fason_birakildi' || x.tur === 'fason_devri').reverse();
    assert.deepEqual(await emrin(e.id), akis);
    assert.deepEqual((await emrin(baska.id)).map((x) => [x.emirId, x.adet, x.akisDisi]), [[baska.id, 2, false]]);
    const kart = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [e.id]))!.id;
    const nolari = (tur: string) => akis.filter((x) => x.tur === tur).map((x) => Number(x.id.slice(2)));
    const { devir } = await o().vt.tx((db) => akisKartNolari(db, { baslatmalar: [], hareketler: [], teslimler: [], kartIdleri: [], devirler: { birakmalar: nolari('fason_birakildi'), olaylar: nolari('fason_devri') } }));
    assert.deepEqual(akis.map((x) => devir.get(x.id)?.id), akis.map(() => kart));
  });
  test('kabul 1, 6, 12: istasyon sepeti bırakılanı kendi satırında, bırakılmamışı adediyle söyler; bırakma yokken satır değişmez', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    type Satir = IstasyonSepetiCevabi['satirlar'][number];
    const satirlar = async (kim: string): Promise<(readonly [number | undefined, (readonly [number, boolean, boolean])[] | undefined])[]> => {
      const oz = (l: readonly Satir[]) => l.filter((x) => x.uretimEmriId === e.id && x.malzemeId === e.malzeme).map((x) => {
        const f = x.sonrakiAdim?.fason;
        return [f?.birakilabilir, f?.birakmalar?.map((b) => [b.adet, b.geriCekilir, b.alinir] as const)] as const;
      });
      const tek = oz(tamam(await istek<IstasyonSepetiCevabi>(kim, 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`)).satirlar);
      const iki = oz(tamam(await istek<IstasyonSepetleriCevabi>(kim, 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(e.ist.id)}&uretimEmriId=${String(e.id)}`)).cikan);
      assert.deepEqual(iki, tek, 'terminalin iki okuması aynıdır');
      return tek;
    };
    assert.deepEqual(await satirlar('operator'), [[undefined, undefined]]);
    const { birakmaId } = tamam(await birak(e, 4, 7));
    assert.deepEqual(await satirlar('operator'), [[3, [[4, true, false]]]]);
    tamam(await birak(e, 3, 3));
    assert.deepEqual(await satirlar('operator'), [[0, [[4, true, false], [3, true, false]]]]);
    tamam(await geriCek(birakmaId!, 4));
    assert.deepEqual(await satirlar('operator'), [[4, [[3, true, false]]]]);
  });
  test('Test Ek E3: depo taşımasıyla öteki alana geçmiş, fasonu kalkmış parça o alanda geri alınacak görünür', async () => {
    const [a, b] = [await alanAc(), await alanAc()];
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 5, 0);
    tamam(await gotur(e, a, 5, 5, 'yonetici'));
    const c = await istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, miktar: '5', partiId: e.parti, kaynakKonumId: a, hedefKonumId: b });
    tamam(c);
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
    const y = tamam(await istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(b)}`));
    assert.deepEqual((y.fasonlar ?? []).map((f) => [Number(f.miktar), f.kapali]), [[5, true]]);
  });
  test('kabul 22: okutulan parçanın fason satırı Depo işlerindekinin aynısıdır; başka işin satırı, dönüş ve yetkisiz düğme gelmez', async () => {
    const alan = await alanAc();
    const [e, baska] = [await uretilen({ firma: await firma() }, 7, 0), await uretilen({ firma: await firma() }, 3, 0)];
    tamam(await gotur(e, alan, 4, 7, 'yonetici'));
    tamam(await birak(e, 3, 3));
    const k = (islemler: string[]): Kullanici => ({ id: kisiler.get('yonetici')!, islemler }) as unknown as Kullanici;
    const satir = (islemler: string[], adimlar = [e.op20]) => o().vt.okumaTx((db) => fasonGidisSatirlari(db, k(islemler), adimlar));
    const hepsi = ['stok.oku', 'stok.transfer', 'stok.cikis'];
    const [s, ...fazlasi] = (await satir(hepsi))!;
    assert.equal(fazlasi.length, 0);
    assert.deepEqual([s!.miktar, s!.durum, s!.birakilan?.adet, s!.eylemler.map((x) => x.anahtar)], ['7', 'Teslim alınacak', 3, ['fason-teslim-al', 'fasona-gonder']]);
    assert.ok(s!.nereye !== null && s!.emir?.opNo === 20);
    const depo = (await istek<{ satirlar: IsSatiri[] }>('yonetici', 'GET', '/stok/isler')).govde.satirlar.find((x) => x.emir?.id === e.id)!;
    assert.deepEqual([s!.nereden, s!.neden, s!.nereye, s!.zaman], [depo.nereden, depo.neden, depo.nereye, depo.zaman]);
    // 5695: teslim alınmayı bekleyen parça da hazırdır; yarısı alanda yarısı istasyonda, ikisi de gönderilebilir.
    assert.deepEqual([depo.adetler?.hazir, depo.adetler?.firmada, depo.eylemler.map((x) => x.anahtar)], [7, 0, ['fason-teslim-al', 'fasona-gonder']]);
    assert.deepEqual((await satir(['stok.oku']))!.map((x) => x.eylemler), [[]]);
    assert.equal((await satir(hepsi, [e.op20, baska.op20]))!.length, 2);
    // Hepsi gönderilince okutmada fason satırı kalmaz; firmadaki parçanın dönüşü bu satır değildir.
    assert.equal((await gonder(e, 7))[0], 0);
    assert.deepEqual(await satir(hepsi), []);
  });
  test('kabul 22: üretim etiketi, malzeme kartı ve malzeme etiketi okutulunca parçanın fason işi yazar; eski operasyonun etiketinde ve işi bitende yazmaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const kagit = `CM1/MLZ:${String(e.malzeme)}/UE:${String(e.id)}/ADT:7/OP:`;
    const okut = async (kod: string, kim = 'yonetici') => {
      const c = tamam(await istek<{ tur: string; fasonIsleri?: FasonIsi[] }>(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`));
      return [c.tur, c.fasonIsleri?.map((x) => [x.isEmriId, x.miktar, x.durum, x.eylemler[0]?.anahtar ?? null])];
    };
    tamam(await birak(e, 7, 7));
    assert.deepEqual(await okut(`${kagit}20`), ['malzeme', [[e.op20, '7', 'Teslim alınacak', 'fason-teslim-al']]]);
    assert.deepEqual(await okut(`${kagit}10`), ['malzeme', undefined]);
    assert.deepEqual(await okut(`MLZ:${String(e.malzeme)}`), ['malzeme', undefined], 'kart kodu hangi işin parçası olduğunu söylemez');
    const f = await uretilen({ firma: await firma() }, 7, 0);
    const kart = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, parti_id) VALUES ($1, 1, $2, $3, $4) RETURNING id', [f.id, f.malzeme, kisiler.get('yonetici'), f.parti]);
    const [t] = tamam(await gotur(f, alan, 7, 7, 'yonetici')).teslimler;
    const beklenen = [[f.op20, '7', 'Gidecek', 'fasona-gonder']];
    assert.deepEqual([await okut(`RP:${String(kart)}`), await okut(`TS:${String(t!.id)}`)], [['malzeme', beklenen], ['teslim', beklenen]]);
    assert.equal((await gonder(e, 7))[0], 0);
    assert.deepEqual(await okut(`${kagit}20`), ['malzeme', undefined]);
  });
  test('hiç bulunamayan parça sıfır alınır: neden yazılır, bırakma açık kalır, stok oynamaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 5, 0);
    const { birakmaId } = tamam(await birak(e, 5, 5));
    assert.deepEqual(tamam(await teslimAl(birakmaId!, 0, 5, alan, { neden: 'Yerinde yok' })).teslimler, []);
    assert.deepEqual([(await ozet(e)).acik, (await birakmalar(e))[0]!.eksikNedeni, await istasyonda(e)], [[5], 'Yerinde yok', { serbest: 5 * e.birim }]);
  });
  test('22, 51: sayım 7 bırakılmışı 5 yapar, sonra 9 olur: açık 5, 4 bırakılmadı; depo 5 alınca eski kayıt geri canlanmaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 10, 0);
    const { birakmaId } = tamam(await birak(e, 7, 10));
    await say(e, -5);
    assert.deepEqual((await ozet(e)).acik, [5]);
    await say(e, 4);
    assert.deepEqual(await ozet(e), { kalan: [9], bosta: [4], acik: [5], alanda: 0 });
    tamam(await teslimAl(birakmaId!, 5, 5, alan));
    assert.deepEqual(await ozet(e), { kalan: [4], bosta: [4], acik: [], alanda: 5 });
  });
  test('23, 38: karantinaya düşen parça açık adetten düşer, yerinde serbest kalınca geri gelir', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    tamam(await birak(e, 7, 7));
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 4);
    assert.deepEqual(await ozet(e), { kalan: [3], bosta: [0], acik: [3], alanda: 0 });
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 4);
    assert.deepEqual(await ozet(e), { kalan: [7], bosta: [0], acik: [7], alanda: 0 });
  });
  test('24, 45: fason adımı kalkınca açık iş kalmaz; bırakma rota değişimini durdurmaz, kaydı durur', async () => {
    const e = await uretilen({ firma: await firma() }, 4, 0);
    const { birakmaId } = tamam(await birak(e, 4, 4));
    await o().sahip.sorgu("DELETE FROM uretim_emirleri_is_emri WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
    assert.equal((await geriCek(birakmaId!, 4)).durum, 404);
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_fason_devri WHERE uretim_emri_id = $1', [e.id]))!.n, 1);
  });
  test('25: iki lottan 4 bırakılır: lot başına kayıt ve etiket, tek bırakma; depo tek seferde alır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma(), ikiLot: true }, 5, 0);
    const c = tamam(await birak(e, 4, 5));
    assert.equal(c.etiketler.length, 2);
    assert.equal(c.etiketler.reduce((t, x) => t + Number(x.miktar), 0), 4 * e.birim);
    const b = (await oku(e)).birakmalar;
    assert.deepEqual([b.length, b[0]!.adet, b[0]!.etiketler.length], [1, 4, 2]);
    // Depo etiketi okutunca bırakma lotundan bulunur: etikette yazan lot, bırakmanın lotlarıdır.
    const basilan = await o().vt.okumaTx((db) => uretimEtiketleri(db, c.etiketler.map((x) => x.id)));
    assert.deepEqual([b[0]!.lotlar.length, [...b[0]!.lotlar].sort()], [2, basilan.map((x) => x.lotNo).sort()]);
    assert.equal(tamam(await teslimAl(b[0]!.id, 4, 4, alan)).teslimler.length, 2);
    assert.deepEqual(await ozet(e), { kalan: [1], bosta: [1], acik: [], alanda: 4 });
    await denge();
  });
  test('27: aynı istek ikinci kez gelirse ikinci bırakma, etiket, alma ve geri çekme doğmaz', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const kaynakKimligi = randomUUID();
    const [ilk, yine] = [tamam(await birak(e, 5, 7, 'operator', { kaynakKimligi })), tamam(await birak(e, 5, 7, 'operator', { kaynakKimligi }))];
    assert.deepEqual(yine, ilk);
    const al = { kaynakKimligi: randomUUID(), neden: 'Yerinde eksik' };
    const [a1, a2] = [tamam(await teslimAl(ilk.birakmaId!, 3, 5, alan, al)), tamam(await teslimAl(ilk.birakmaId!, 3, 5, alan, al))];
    assert.deepEqual(a2.teslimler.map((t) => t.id), a1.teslimler.map((t) => t.id));
    const cek = { kaynakKimligi: randomUUID() };
    assert.deepEqual([tamam(await geriCek(ilk.birakmaId!, 2, 'operator', cek)).adet, tamam(await geriCek(ilk.birakmaId!, 2, 'operator', cek)).adet], [2, 2]);
    assert.deepEqual([await ozet(e), await etiketler(e), (await olaylar(e)).length], [{ kalan: [4], bosta: [4], acik: [], alanda: 3 }, [5], 2]);
  });
  test('28: alma ile geri çekme, iki bırakma aynı anda: biri yazılır, öteki kalanı öğrenir', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const { birakmaId } = tamam(await birak(e, 4, 7));
    const yaris = await Promise.all([teslimAl(birakmaId!, 4, 4, alan), geriCek(birakmaId!, 4)]);
    assert.deepEqual(yaris.map((c) => c.durum).sort(), [200, 409], JSON.stringify(yaris.map((c) => c.govde.mesaj)));
    const kalan = (await ozet(e)).bosta[0]!;
    const iki = await Promise.all([birak(e, kalan, kalan), birak(e, kalan, kalan)]);
    assert.deepEqual(iki.map((c) => c.durum).sort(), [200, 409]);
    assert.match(iki.find((c) => c.durum === 409)!.govde.mesaj ?? '', /şimdi 0 adet var/);
    await denge();
  });
  test('39: sayım tek işlemde geri alınıp yeniden yazılırsa ara değer açık adedi düşürmez', async () => {
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
    tamam(await birak(e, 7, 7));
    await say(e, -7, 6);
    assert.deepEqual((await ozet(e)).acik, [6]);
  });
  test('53: 4 bırakılmış, 3 bırakılmamış; depo listeden 7 alır: bırakma kapanır, 3 bırakılmadan alındı yazılır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    tamam(await birak(e, 4, 7));
    tamam(await gotur(e, alan, 7, 7, 'alan', { birakilmislar: true }));
    assert.deepEqual(await ozet(e), { kalan: [], bosta: [], acik: [], alanda: 7 });
    assert.deepEqual(await olaylar(e), [['alindi', 4, null, null, true, 'alan'], ['alindi', 3, null, null, true, 'alan']]);
    await denge();
  });
  test('geri çekilen parçanın etiketi elde kalır: yeniden bırakılınca yalnız eksiği basılır', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const { birakmaId } = tamam(await birak(e, 4, 7));
    tamam(await geriCek(birakmaId!, 4));
    assert.deepEqual(tamam(await birak(e, 4, 7)).etiketler, []);
    assert.deepEqual(tamam(await birak(e, 3, 3)).etiketler.map((x) => Number(x.miktar) / e.birim), [3]);
    assert.deepEqual([await etiketler(e), (await birakmalar(e)).map((b) => b.etiketler.length)], [[4, 3], [1, 1]]);
  });
  test('kapsam dışındaki istasyondan bırakılmaz; bırakan kişi kapsamı değişse de kendi bıraktığını geri çeker', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const { birakmaId } = tamam(await birak(e, 3, 7));
    const baska = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNFD', 'ORN') RETURNING id");
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator'), baska]);
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kisiler.get('operator')]);
    try {
      assert.equal((await birak(e, 1, 4)).durum, 403);
      assert.equal((await geriCek(birakmaId!, 3)).durum, 200);
      const oteki = tamam(await birak(e, 2, 7, 'yonetici'));
      assert.equal((await geriCek(oteki.birakmaId!, 2)).durum, 403);
    } finally { await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [kisiler.get('operator')]); }
  });
  test('etiket fason işi, firmayı ve bırakılan yeri yazar; firma sonradan değişince yeniden basılan etiket yenisini yazar', async () => {
    const alan = await alanAc();
    const [f, g] = [await firma(), await firma()];
    const firmaAdi = async (id: number): Promise<string> => (await o().vt.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [id]))!.ad;
    const e = await uretilen({ firma: f }, 7, 0);
    const uclari = async (id: number) => { const [x] = await o().vt.okumaTx((db) => uretimEtiketleri(db, [id])); return [x!.kaynak.birakildi, x!.hedef.fason, x!.hedef.opNo, x!.hedef.firma]; };
    const cikis = tamam(await birak(e, 3, 7)).etiketler[0]!;
    const ist = (await oku(e)).kaynaklar[0]!.ad;
    assert.deepEqual(await uclari(cikis.id), [`Çıkış alanı: ${ist}`, true, 20, await firmaAdi(f)]);
    const goturulen = tamam(await gotur(e, alan, 4, 4)).etiketler[0]!;
    assert.match(String((await uclari(goturulen.id))[0]), /^Sevkiyat alanı: ORN-FD-\d+, ORN-FD A2-C2$/);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [e.op20, g]);
    assert.equal((await uclari(cikis.id))[3], await firmaAdi(g));
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [e.op20]);
    assert.equal((await uclari(cikis.id))[3], null, 'firma seçilmemişse bilinmiyor değil, seçilmedi');
  });
  test('kabul 4, 5: depo yetkilisinin götürdüğü parçanın etiketi Basılacaklar\'a düşer; bırakılmış parçadan alınanın ikinci etiketi düşmez', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const bekleyen = async (idler: number[]): Promise<number[]> => (await o().vt.tx((db) => etiketTeslimleri(db, '2000-01-01T00:00:00Z'))).map((t) => t.id).filter((id) => idler.includes(id));
    const [t] = tamam(await gotur(e, alan, 3, 7, 'yonetici')).teslimler;
    assert.deepEqual(await bekleyen([t!.id]), [t!.id]);
    const [x] = await o().vt.okumaTx((db) => teslimEtiketleri(db, [t!.id]));
    assert.match(x!.kaynak.birakildi ?? '', /^Sevkiyat alanı: /);
    assert.equal(typeof x!.hedef.firma, 'string');
    const { birakmaId } = tamam(await birak(e, 4, 4));
    const alinan = tamam(await teslimAl(birakmaId!, 4, 4, alan)).teslimler;
    assert.deepEqual(await bekleyen(alinan.map((y) => y.id)), []);
  });
  test('şartlı parça da bırakılır ve alınır; etiketi teslim alınınca basılır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 3, 2);
    const c = tamam(await birak(e, 5, 5));
    assert.deepEqual(c.etiketler.map((x) => Number(x.miktar) / e.birim), [3]);
    tamam(await teslimAl(c.birakmaId!, 5, 5, alan));
    assert.deepEqual(await yerde(e, { konum: alan }), { serbest: 3 * e.birim, sartli: 2 * e.birim });
    assert.deepEqual((await ozet(e)).acik, []);
    await denge();
  });
  test('teslim alınmadan depodan gönderilen parça aynı kayıtta alınmış olur, bırakmadan düşer (5416 penceresi); çıkışı geri alınan parça yazılmış gidişinde bekler, bırakmaya dönmez', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    tamam(await birak(e, 7, 7));
    const c = await depodanGonder(e, 5);
    assert.deepEqual(await ozet(e), { kalan: [2], bosta: [0], acik: [2], alanda: 0 });
    tamam(await istek('yonetici', 'POST', `/stok/depo-sevk/${String(c.kalemId)}/geri-al`));
    assert.deepEqual(await ozet(e), { kalan: [2], bosta: [0], acik: [2], alanda: 0 });
    await denge();
  });
  test('alandaki parça gönderilince istasyondaki bırakmaya dokunulmaz', async () => {
    const alan = await alanAc();
    const f = await firma();
    const e = await uretilen({ firma: f }, 7, 0);
    tamam(await gotur(e, alan, 4, 7, 'yonetici'));
    tamam(await birak(e, 3, 3));
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual(await ozet(e), { kalan: [3], bosta: [0], acik: [3], alanda: 0 });
  });
  test('Test G1: aynı lottan iki işin parçası aynı istasyonda bırakılmışken biri gönderilir: yalnız onun bırakması düşer, öteki teslim alınır', async () => {
    const alan = await alanAc();
    for (const [once, yol] of [['a', 'depo'], ['b', 'depo'], ['a', 'akis']] as const) {
      const a = await uretilen({ firma: await firma() }, 5, 0);
      const b = await uretilen({ firma: await firma(), parti: a.parti, ist: a.ist }, 5, 0);
      const idler = new Map<Emir, number>();
      for (const e of once === 'a' ? [a, b] : [b, a]) idler.set(e, tamam(await birak(e, 5, 5)).birakmaId!);
      if (yol === 'depo') await depodanGonder(a, 5);
      else assert.equal((await gonder(a, 5))[0], 0);
      assert.deepEqual([(await ozet(a)).acik, (await ozet(b)).acik], [[], [5]], `${once} önce, ${yol}`);
      tamam(await teslimAl(idler.get(b)!, 5, 5, alan));
      await denge();
    }
  });
  test('Test G3: bıraktığı parçası gönderilen iş yeniden üretince yeni parça bırakılmamıştır; ortak lottaki komşu iş değişmez', async () => {
    const uret = (e: Emir, adet: number) => o().vt.tx(async (db) => emirSayim(db, await kisi('operator'), e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
    for (const [komsuBirakir, yol] of [[false, 'depo'], [false, 'akis'], [true, 'depo']] as const) {
      const b = await uretilen({ firma: await firma() }, 5, 0);
      const a = await emir({ firma: await firma(), parti: b.parti, ist: b.ist });
      await o().vt.tx(async (db) => emirBaslat(db, await kisi('operator'), a.id));
      await uret(a, 5);
      tamam(await birak(a, 5, 5));
      if (komsuBirakir) tamam(await birak(b, 5, 5));
      if (yol === 'depo') await depodanGonder(a, 5); else assert.equal((await gonder(a, 5))[0], 0);
      await uret(a, 3);
      assert.deepEqual([await ozet(a), await ozet(b)], [{ kalan: [3], bosta: [3], acik: [], alanda: 0 }, { kalan: [5], bosta: [komsuBirakir ? 0 : 5], acik: komsuBirakir ? [5] : [], alanda: 0 }], `${String(komsuBirakir)} ${yol}`);
      tamam(await birak(a, 3, 3));
      assert.deepEqual([(await ozet(a)).acik, await etiketler(a)], [[3], [5, 3]]);
      await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), a.id, undefined));
      await denge();
    }
  });
  test('Test E10: ortak lotta bir işin tamamı, ötekinden 3 adet gönderilir: yalnız o işin bırakması 3 küçülür', async () => {
    const alan = await alanAc();
    for (const once of ['a', 'b'] as const) {
      const a = await uretilen({ firma: await firma() }, 8, 0);
      const b = await uretilen({ firma: await firma(), parti: a.parti, ist: a.ist }, 8, 0);
      const idler = new Map<Emir, number>();
      for (const e of once === 'a' ? [a, b] : [b, a]) idler.set(e, tamam(await birak(e, 5, 8)).birakmaId!);
      await depodanGonder(a, 8);
      await depodanGonder(b, 3);
      assert.deepEqual([(await ozet(a)).acik, await ozet(b)], [[], { kalan: [5], bosta: [3], acik: [2], alanda: 0 }], once);
      tamam(await teslimAl(idler.get(b)!, 2, 2, alan));
      await denge();
    }
  });
  test('karar bekleyen parça varken bırakılan işte, parça serbest kaldıktan sonra gönderim açık adedi olduğundan çok düşürmez', async () => {
    const e = await uretilen({ firma: await firma() }, 7, 0);
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 2);
    tamam(await birak(e, 5, 5));
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 2);
    await depodanGonder(e, 2);
    assert.deepEqual(await ozet(e), { kalan: [5], bosta: [2], acik: [3], alanda: 0 });
  });
  test('Test G2: iki lotlu bırakmadan eksik alınınca okutulan etiketin lotu gider; okutulmazsa ilk lot, yabancı kod sırayı değiştirmez', async () => {
    const alan = await alanAc();
    const lotlu = async (kod: 'lot' | 'no' | 'yok') => {
      const e = await uretilen({ firma: await firma(), ikiLot: true }, 5, 0);
      const c = tamam(await birak(e, 4, 5));
      const b = (await birakmalar(e))[0]! as FasonTasimaCevabi['birakmalar'][number];
      const okutulanlar = kod === 'yok' ? ['ORN-BASKA'] : [kod === 'lot' ? b.lotlar[1]! : c.etiketler[1]!.no];
      const t = tamam(await teslimAl(b.id, 2, 4, alan, { neden: 'Yerinde eksik', okutulanlar })).teslimler;
      const alinan = await o().vt.sorgu<{ parti: number; m: number }>('SELECT parti_id::int AS parti, miktar::float8 AS m FROM stok_teslim WHERE id = ANY($1::int[]) ORDER BY id', [t.map((x) => x.id)]);
      const lotlari = await o().vt.sorgu<{ parti: number }>('SELECT parti_id::int AS parti FROM stok_fason_devri WHERE uretim_emri_id = $1 ORDER BY id', [e.id]);
      assert.equal((await birakmalar(e))[0]!.adet, 2);
      await denge();
      return [alinan.map((x) => [lotlari.findIndex((k) => k.parti === x.parti), x.m / e.birim]), (await oku(e)).birakmalar[0]!.lotlar.map((l) => b.lotlar.indexOf(l))];
    };
    assert.deepEqual([await lotlu('lot'), await lotlu('no'), await lotlu('yok')], [[[[1, 2]], [0]], [[[1, 2]], [0]], [[[0, 2]], [1]]]);
  });
  test('plan 46: açık bırakma hiçbir gidişi durdurmaz: üretim girişi tablosu (bugün, geçmiş gün), firmasız, doğrudan sevk, fasondan fasona', async () => {
    const tablodan = async (e: Emir, adet: number, ek: object = {}, tarih: string | null = null) => tamam(await istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      operasyonlar: [{ isEmriId: e.op20, giden: { eski: null, yeni: adet }, ...ek }], operatorId: null, tarih, neden: 'ORN deneme', hurdaNedeniId: null, onaylanan: [],
    }));
    const dun = (await o().vt.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)::text AS g"))!.g;
    for (const [ek, tarih] of [[{}, null], [{}, dun], [{ firmasiz: true }, null]] as const) {
      const e = await uretilen({ firma: await firma() }, 7, 0);
      tamam(await birak(e, 7, 7));
      if ('firmasiz' in ek) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [e.op20]);
      await tablodan(e, 5, ek, tarih);
      assert.deepEqual(await ozet(e), { kalan: [2], bosta: [0], acik: [2], alanda: 0 }, JSON.stringify([ek, tarih]));
      await denge();
    }
    for (const dogrudanSevk of [true, false]) {
      const e = await uretilen({ firma: await firma(), ikinciFirma: await firma(), gkksiz: true, model: 'rota' }, 7, 0);
      tamam(await birak(e, 7, 7));
      await gonder(e, 5);
      tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: e.malzeme, miktar: '5', siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId: e.op20, dogrudanSevk } }] }));
      if (!dogrudanSevk) await gonder(e, 5, {}, e.op30);
      assert.deepEqual((await ozet(e)).acik, [2], `doğrudan sevk: ${String(dogrudanSevk)}`);
      await denge();
    }
  });
  test('aynı istek iki kez aynı anda gelirse tek bırakma, tek teslim, tek geri çekme yazılır', async () => {
    const alan = await alanAc();
    const e = await uretilen({ firma: await firma() }, 7, 0);
    const kaynakKimligi = randomUUID();
    const iki = (await kilitteBeklet(e, () => [0, 1].map(() => birak(e, 4, 7, 'operator', { kaynakKimligi })))).map((c) => tamam(c));
    assert.equal(iki[0]!.birakmaId, iki[1]!.birakmaId);
    const al = { kaynakKimligi: randomUUID() };
    const alinan = (await kilitteBeklet(e, () => [0, 1].map(() => teslimAl(iki[0]!.birakmaId!, 4, 4, alan, al)))).map((c) => tamam(c).teslimler.map((t) => t.id));
    assert.deepEqual(alinan[0], alinan[1]);
    assert.deepEqual(await ozet(e), { kalan: [3], bosta: [3], acik: [], alanda: 4 });
    const { birakmaId } = tamam(await birak(e, 3, 3));
    const cek = { kaynakKimligi: randomUUID() };
    assert.deepEqual((await kilitteBeklet(e, () => [0, 1].map(() => geriCek(birakmaId!, 3, 'operator', cek)))).map((c) => tamam(c).adet), [3, 3]);
    assert.deepEqual([(await ozet(e)).bosta, (await olaylar(e)).length], [[3], 2]);
  });
  test('iki lotlu bırakmada bir lotun parçası karantinaya düşerse yalnız o lotun adedi düşer', async () => {
    const e = await uretilen({ firma: await firma(), ikiLot: true }, 5, 0);
    tamam(await birak(e, 4, 5));
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 1);
    const [b] = (await oku(e)).birakmalar;
    assert.deepEqual([b!.adet, b!.lotlar.length, (await ozet(e)).bosta], [3, 2, [1]]);
  });
  test('istasyonda işin adedinden fazla parça dururken bir kısmı gönderilirse bırakma fasona gidecek kalanı aşmaz', async () => {
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 7, 0);
    await urunGir(e, 3);
    tamam(await birak(e, 7, 7));
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual([await ozet(e), await istasyonda(e)], [{ kalan: [4], bosta: [0], acik: [4], alanda: 0 }, { serbest: 7 }]);
  });
  test('sonradan üretilen parça eski bırakmaya eklenmez', async () => {
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz', stoksuz: 3 }, 4, 0);
    tamam(await birak(e, 4, 4));
    await urunGir(e, 3);
    assert.deepEqual(await ozet(e), { kalan: [7], bosta: [3], acik: [4], alanda: 0 });
    assert.equal(d.urun, e.malzeme);
  });
});
