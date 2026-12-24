// 4889: işlerin dışarıdaki malzemesi: fasonda, fasona yolda ve fasondan dönüp karantinada duran, serbestte sayılmayan ama alınmış malzeme.
// Hareketler akışın yazdığı biçimde defterden yazılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { islerinDisaridakiMalzemesi, malzemeStokDurumlari, urunSevkiYansit } from './disari.ts';
import { disaridakiMalzeme, SERBEST_YERLER, type DisaridakiSatiri } from './kurallar.ts';
import { tersCevir } from './servis/hareket.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';
import * as sorgular from './sorgular.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';

describe('işlerin dışarıdaki malzemesi: kural (4889)', () => {
  const satir = (g: Partial<DisaridakiSatiri> = {}): DisaridakiSatiri =>
    ({ malzemeId: 1, konumId: 5, partiId: 7, revizyon: null, uretimEmriId: 100, net: '10', bakiye: '10', kabuldeBekleyen: '0', ...g });
  // 100 ve 101 açık; 102 kol, 100'e katılmış; 103 kapalı; 104'ün ürünü malzemenin kendisi.
  const isler = new Map([[100, { id: 100, urun: 9 }], [101, { id: 101, urun: 9 }], [102, { id: 100, urun: 9 }], [104, { id: 104, urun: 1 }]]);
  const toplam = (l: DisaridakiSatiri[], haric = false): number =>
    Number([...disaridakiMalzeme(l, (id) => isler.get(id) ?? null, haric).values()].flat().reduce((t, x) => t + x.miktar, 0n)) / 1000;

  test('F12, F19, F22: sahipsiz, kapalı ve kendi ürünü girmez; bir lotun toplamı duranı aşmaz; kol katıldığı işle netleşir', () => {
    assert.equal(toplam([satir()]), 10);
    assert.deepEqual([satir({ uretimEmriId: null }), satir({ uretimEmriId: 103 }), satir({ uretimEmriId: 104 })].map((x) => toplam([x])), [0, 0, 0]);
    assert.equal(toplam([satir(), satir({ uretimEmriId: 101 }), satir({ uretimEmriId: null, net: '-10' })]), 10, 'A ve B 10ar gönderdi, 10u iş adı olmadan düştü');
    assert.equal(toplam([satir({ net: '-4', bakiye: '6' }), satir({ uretimEmriId: 102, net: '10', bakiye: '6' })]), 6, 'kolun gönderdiğini katıldığı iş aldı');
    assert.equal(toplam([satir({ net: '-4' }), satir({ uretimEmriId: 101, net: '3' })]), 3, 'bir işin eksisi ötekinden düşmez');
    assert.equal(toplam([satir({ net: '2.5' }), satir({ partiId: null, net: '3' }), satir({ konumId: 6, net: '4' })]), 9.5, 'her yer ve lot ayrı toplanır');
  });

  test('F29: girişte karar bekleyeni ayrıca sayan çağırana yalnız kalanı verilir', () => {
    assert.deepEqual([toplam([satir({ kabuldeBekleyen: '10' })]), toplam([satir({ kabuldeBekleyen: '10' })], true), toplam([satir({ net: '8', kabuldeBekleyen: '6' })], true)], [10, 0, 4]);
  });
});

describe('işlerin dışarıdaki malzemesi (4889; gerçek PostgreSQL)', () => {
  const { ekle, emirAc, kart, kisiler, kolAyir, o, op10, statu, tx, yeniFreze } = kararEksisiOrtami('stok_disaridaki');
  let sira = 0;
  const kisiId = () => kisiler.get('yonetici')!;
  const konum = async (tur: KonumTuru): Promise<number> => {
    const firma = tur === 'fason' || tur === 'yolda'
      ? await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN fason ${String(sira += 1)}`, kisiId()]) : null;
    return ekle(`INSERT INTO stok_konum (depo_id, kod, tur, firma_id, bolme_no, kat_no) SELECT id, $1, $2, $3, CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END
      FROM stok_depo WHERE kod = 'ANA' RETURNING id`, [`ORN-DS${String(sira += 1)}`, tur, firma]);
  };
  const parti = (malzemeId: number, g: { emir?: number; revizyon?: string } = {}) => ekle(
    `INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, lot_no, acan_kisi_id, uretim_emri_id, parca_revizyonu)
     VALUES ($1, CASE WHEN $4::int IS NULL THEN $2 END, $2, $3, $4, $5) RETURNING id::int AS id`, [malzemeId, `ORN-DS-${String(sira += 1)}`, kisiId(), g.emir ?? null, g.revizyon ?? null]);
  interface Yazim { kaynak?: number; hedef?: number; emir?: number | null; parti?: number | null; kalite?: KaliteDurumu; hedefKalite?: KaliteDurumu; hedefStatu?: number }
  // Taşıma, giriş (yalnız hedef: üretim) ya da çıkış (yalnız kaynak; işli üretime sarf, işsiz diğer).
  const yaz = (malzemeId: number, miktar: number, g: Yazim): Promise<number> => tx(async (db) => {
    const [p, emir, kalite] = [g.parti ?? null, g.emir ?? null, g.kalite ?? 'serbest' as const];
    const hedefKalite = g.hedefKalite ?? kalite;
    const tur = g.kaynak === undefined ? 'giris' as const : g.hedef === undefined ? 'cikis' as const : 'transfer' as const;
    const id = await sorgular.hareketYaz(db, hareket({
      tur, malzemeId, miktar: String(miktar), kisiId: kisiId(), partiId: p, partiSecimi: p === null ? null : 'kisi', uretimEmriId: emir,
      kaynakKonumId: g.kaynak ?? null, hedefKonumId: g.hedef ?? null, kaynakKaliteDurumu: g.kaynak === undefined ? null : kalite, hedefKaliteDurumu: g.hedef === undefined ? null : hedefKalite,
      hedefStatuId: g.hedefStatu ?? null, ...(tur === 'giris' ? { girisKaynagi: emir === null ? 'mal_kabul' as const : 'uretim' as const } : {}),
      ...(tur === 'cikis' ? { cikisNedeni: emir === null ? 'diger' as const : 'uretime_sarf' as const } : {}),
    }));
    const m = BigInt(Math.round(miktar * 1000));
    if (g.kaynak !== undefined) await bakiyeDegistir(db, { malzemeId, konumId: g.kaynak, partiId: p, kaliteDurumu: kalite, fark: -m });
    if (g.hedef !== undefined) await bakiyeDegistir(db, { malzemeId, konumId: g.hedef, partiId: p, statuId: g.hedefStatu ?? null, kaliteDurumu: hedefKalite, fark: m });
    return id;
  });
  const disarida = async (no: number, secenek: Parameters<typeof islerinDisaridakiMalzemesi>[2] = {}): Promise<number> =>
    Number((await islerinDisaridakiMalzemesi(o().vt, [no], secenek)).get(no) ?? '0');
  // [serbest, dışarıdaki, toplam]
  const say = async (no: number): Promise<number[]> => {
    const s = (await malzemeStokDurumlari(o().vt, [no])).get(no)!;
    return [Number(s.serbest), await disarida(no), Number(s.toplam)];
  };
  const kur = async (miktar = 10) => {
    await yeniFreze();
    const e = await emirAc(10);
    const [hm, raf, yolda, fason, karantina] = [await kart('hammadde'), await konum('raf_gozu'), await konum('yolda'), await konum('fason'), await konum('karantina')];
    const p = await parti(hm);
    await yaz(hm, miktar, { hedef: raf, parti: p });
    return { e, hm, raf, yolda, fason, karantina, p };
  };

  test('F1, F2, 5002: her yer türünün sayılıp sayılmadığı yazılıdır; bileme bekleyen ve bilemedeki takım da serbest değildir', async () => {
    const m = await kart('hammadde');
    const sayilan = Object.entries(SERBEST_YERLER).filter(([, s]) => s).map(([t]) => t);
    assert.equal(sayilan.length, 11);
    assert.deepEqual(Object.entries(SERBEST_YERLER).filter(([, s]) => !s).map(([t]) => t).sort(), ['bileme_bekler', 'bilemede', 'fason', 'hurda', 'karantina', 'sevkiyat', 'yolda']);
    const raf = await konum('raf_gozu');
    await yaz(m, 4, { hedef: raf });
    for (const tur of ['bileme_bekler', 'bilemede'] as const) {
      const yer = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE tur = $1 LIMIT 1', [tur]))?.id ?? await konum(tur);
      await yaz(m, 1, { kaynak: raf, hedef: yer });
    }
    assert.deepEqual(await say(m), [2, 0, 4]);
  });

  test('F7, F8, F9, F20: gidiş, aktarma, geri alma, dönüş, karar; her adımda malzeme ya serbest ya dışarıdadır, bir kez sayılır', async () => {
    const { e, hm, raf, yolda, fason, karantina, p } = await kur();
    const g = { emir: e.id, parti: p };
    assert.deepEqual(await say(hm), [10, 0, 10]);
    const gidis = await yaz(hm, 10, { ...g, kaynak: raf, hedef: yolda });
    assert.deepEqual(await say(hm), [0, 10, 10], 'yolda');
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ tur: 'geri_alma', malzemeId: hm, miktar: '10', kisiId: kisiId(), partiId: p, partiSecimi: 'kisi', uretimEmriId: e.id, geriAlinanId: gidis,
        kaynakKonumId: yolda, hedefKonumId: raf, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId: hm, konumId: yolda, partiId: p, fark: -10_000n });
      await bakiyeDegistir(db, { malzemeId: hm, konumId: raf, partiId: p, fark: 10_000n });
    });
    assert.deepEqual(await say(hm), [10, 0, 10], 'gidiş geri alındı');
    await yaz(hm, 10, { ...g, kaynak: raf, hedef: yolda });
    await yaz(hm, 10, { ...g, kaynak: yolda, hedef: fason });
    assert.deepEqual(await say(hm), [0, 10, 10], 'fasonda');
    const fason2 = await konum('fason');
    await yaz(hm, 10, { ...g, kaynak: fason, hedef: fason2 });
    assert.deepEqual(await say(hm), [0, 10, 10], 'öteki firmada');
    await yaz(hm, 2, { ...g, kaynak: fason2 });
    await yaz(hm, 8, { ...g, kaynak: fason2, hedef: karantina, hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await say(hm), [0, 8, 8], '2 firmada harcandı, 8 dönüp karar bekliyor');
    await yaz(hm, 5, { ...g, kaynak: karantina, hedef: raf, kalite: 'karar_bekliyor', hedefKalite: 'serbest' });
    assert.deepEqual(await say(hm), [5, 3, 8], 'kabul edilen rafta');
    await yaz(hm, 1, { ...g, kaynak: karantina, hedef: karantina, kalite: 'karar_bekliyor', hedefKalite: 'red' });
    assert.deepEqual(await say(hm), [5, 2, 8], 'red hiçbir yerde sayılmaz');
    await yaz(hm, 2, { ...g, kaynak: karantina, hedef: raf, kalite: 'karar_bekliyor', hedefKalite: 'serbest', hedefStatu: statu.get(10)! });
    assert.deepEqual(await say(hm), [5, 0, 8], 'hâl kazanan ne serbest ne dışarıdaki');
  });

  test('F12, F18, F19, F23: sahibi olmayan ve kapanan iş sayılmaz; iş adı yazılmadan dönen iki kez sayılmaz; iş yalnız lotta yazılı olabilir', async () => {
    const { e, hm, raf, fason, p } = await kur(30);
    await yaz(hm, 10, { kaynak: raf, hedef: fason, parti: p });
    assert.deepEqual(await say(hm), [20, 0, 30], 'iş adı yok');
    const diger = await emirAc(10);
    await yaz(hm, 10, { kaynak: raf, hedef: fason, parti: p, emir: e.id });
    await yaz(hm, 10, { kaynak: raf, hedef: fason, parti: p, emir: diger.id });
    assert.equal(await disarida(hm), 20, 'iki iş 10ar, duran 30');
    await yaz(hm, 20, { kaynak: fason, hedef: raf, parti: p });
    assert.deepEqual(await say(hm), [20, 10, 30], 'elle dönüş işi yazmaz: iki işin toplamı duranı aşmaz');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [diger.id]);
    assert.equal(await disarida(hm), 10);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e.id]);
    assert.deepEqual(await say(hm), [20, 0, 30], 'işi kapanan ihtiyacı karşılamaz');

    const lotun = await kur();
    const uretilen = await parti(lotun.hm, { emir: lotun.e.id });
    await yaz(lotun.hm, 5, { hedef: lotun.raf, parti: uretilen });
    await yaz(lotun.hm, 5, { kaynak: lotun.raf, hedef: lotun.fason, parti: uretilen });
    assert.deepEqual(await say(lotun.hm), [10, 5, 15]);
  });

  test('F22, N1: kolun adıyla giden, kol katılınca ana işin sayılır; işin kendi ürünü girmez', async () => {
    const { e, hm, raf, fason, p } = await kur();
    await op10(e, 10);
    const kol = await kolAyir(e.id, 4);
    await yaz(hm, 10, { kaynak: raf, hedef: fason, parti: p, emir: kol });
    assert.equal(await disarida(hm), 10);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kol]);
    assert.equal(await disarida(hm), 0, 'katılmadan kapanan kol');
    await o().sahip.sorgu('UPDATE uretim_emri SET birlestigi_emir_id = $2 WHERE id = $1', [kol, e.id]);
    assert.equal(await disarida(hm), 10, 'katıldığı iş açık');
    const urun = (await o().vt.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    const lot = await parti(urun, { emir: e.id });
    await yaz(urun, 3, { hedef: raf, parti: lot, emir: e.id });
    await yaz(urun, 3, { kaynak: raf, hedef: fason, parti: lot, emir: e.id });
    assert.equal(await disarida(urun), 0);
  });

  test('F24, F26: fasonda red sayılmaz, şartlı sayılır; içeride karantinaya ayrılan ya da üretilip karar bekleyen dışarıdaki değildir', async () => {
    const { e, hm, raf, fason, karantina, p } = await kur();
    const g = { emir: e.id, parti: p };
    await yaz(hm, 10, { ...g, kaynak: raf, hedef: fason });
    await yaz(hm, 3, { ...g, kaynak: fason, hedef: fason, hedefKalite: 'red' });
    await yaz(hm, 2, { ...g, kaynak: fason, hedef: fason, hedefKalite: 'sartli' });
    assert.deepEqual(await say(hm), [0, 7, 10]);
    const ic = await kur();
    await yaz(ic.hm, 6, { kaynak: ic.raf, hedef: karantina, parti: ic.p, emir: ic.e.id, hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await say(ic.hm), [4, 0, 10], 'istasyonda uygunsuz bulunup ayrılan');
    await yaz(ic.hm, 4, { kaynak: ic.raf, hedef: ic.fason, parti: ic.p, emir: ic.e.id });
    await yaz(ic.hm, 4, { kaynak: ic.fason, hedef: karantina, parti: ic.p, emir: ic.e.id, hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await say(ic.hm), [0, 4, 10], 'aynı lotta yalnız fasondan gelen 4');
    const uretilen = await kart('mamul');
    await yaz(uretilen, 5, { hedef: karantina, emir: ic.e.id, parti: await parti(uretilen, { emir: ic.e.id }), hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await say(uretilen), [0, 0, 5]);
    // Fasoncunun ürettiği ürün mal kabulden üretim girişiyle karantinaya girer: iş için dışarıdan gelmiştir.
    const fasonUrunu = await kart('mamul');
    const giris = await yaz(fasonUrunu, 5, { hedef: karantina, emir: ic.e.id, parti: await parti(fasonUrunu, { emir: ic.e.id }), hedefKalite: 'karar_bekliyor' });
    const belge = await ekle("INSERT INTO stok_mal_kabul (no, tur, kisi_id) VALUES ($1, 'diger', $2) RETURNING id", [`ORN-DS-MK${String(sira += 1)}`, kisiId()]);
    await o().sahip.sorgu('INSERT INTO stok_mal_kabul_satiri (mal_kabul_id, sira, malzeme_id, sayilan_miktar, konum_id, hareket_id) VALUES ($1, 1, $2, 5, $3, $4)', [belge, fasonUrunu, karantina, giris]);
    assert.deepEqual(await say(fasonUrunu), [0, 5, 5]);
  });

  test('F8: geri alınan gidiş, sonradan iş adı olmadan giden malzemeyi işin saymaz', async () => {
    const { e, hm, raf, fason, p } = await kur();
    const gidis = await yaz(hm, 4, { kaynak: raf, hedef: fason, parti: p, emir: e.id });
    await tx((db) => tersCevir(db, kisiId(), gidis, false, null));
    await yaz(hm, 10, { kaynak: raf, hedef: fason, parti: p });
    assert.deepEqual(await say(hm), [0, 0, 10]);
  });

  test('F7 ek, F9 ek: geri alınıp yeniden gönderilen gidiş; firmada hâl kazanıp dönen kısım; firmada lot devri; yoldan ve karantinalar arası taşıma', async () => {
    const { e, hm, raf, yolda, fason, karantina, p } = await kur();
    const g = { emir: e.id, parti: p };
    const gidis = await yaz(hm, 10, { ...g, kaynak: raf, hedef: yolda });
    await tx((db) => tersCevir(db, kisiId(), gidis, false, null));
    await yaz(hm, 10, { ...g, kaynak: raf, hedef: yolda });
    assert.deepEqual(await say(hm), [0, 10, 10], 'geri almanın eksisi yeni gidişten düşmez');
    await yaz(hm, 10, { ...g, kaynak: yolda, hedef: fason });
    const halli = statu.get(10)!;
    await yaz(hm, 6, { ...g, kaynak: fason, hedef: fason, hedefStatu: halli });
    await tx(async (db) => {
      await sorgular.hareketYaz(db, hareket({ tur: 'transfer', malzemeId: hm, miktar: '6', kisiId: kisiId(), partiId: p, partiSecimi: 'kisi', uretimEmriId: e.id,
        kaynakKonumId: fason, hedefKonumId: raf, kaynakStatuId: halli, hedefStatuId: halli, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId: hm, konumId: fason, partiId: p, statuId: halli, fark: -6000n });
      await bakiyeDegistir(db, { malzemeId: hm, konumId: raf, partiId: p, statuId: halli, fark: 6000n });
    });
    assert.deepEqual(await say(hm), [0, 4, 10], 'hâlli dönenin çıkışı hâlsizden düşmez');
    const yeniLot = await parti(hm);
    await tx((db) => lotaDevret(db, kisiId(), { aciklama: 'ORN devir', malzemeId: hm, konumId: fason, kaynakParti: p, hedefParti: yeniLot, miktar: '3', uretimEmriId: e.id }));
    assert.deepEqual(await say(hm), [0, 4, 10], 'lot değişince iki lotun toplamı aynı');

    const y = await kur();
    const h = { emir: y.e.id, parti: y.p };
    await yaz(y.hm, 10, { ...h, kaynak: y.raf, hedef: y.yolda });
    await yaz(y.hm, 10, { ...h, kaynak: y.yolda, hedef: karantina, hedefKalite: 'karar_bekliyor' });
    assert.deepEqual(await say(y.hm), [0, 10, 10], 'firma konumuna varmadan dönen');
    await yaz(y.hm, 4, { ...h, kaynak: karantina, hedef: y.karantina, kalite: 'karar_bekliyor' });
    assert.deepEqual(await say(y.hm), [0, 10, 10], 'öteki karantina yerine taşınan');
  });

  test('F23 ek, F22 ek: lotu üreten iş kapansa da hareketteki iş geçerlidir; kolun kolu en üstteki açık işe bağlanır', async () => {
    const { e, hm, raf, fason } = await kur();
    const isteyen = await emirAc(10);
    const lot = await parti(hm, { emir: e.id });
    await yaz(hm, 5, { hedef: raf, parti: lot });
    await yaz(hm, 5, { kaynak: raf, hedef: fason, parti: lot, emir: isteyen.id });
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e.id]);
    assert.equal(await disarida(hm), 5);

    const k = await kur();
    await op10(k.e, 10);
    const [ust, alt] = [await kolAyir(k.e.id, 5), await kolAyir(k.e.id, 2)];
    await yaz(k.hm, 10, { kaynak: k.raf, hedef: k.fason, parti: k.p, emir: alt });
    for (const [kol, hedef] of [[alt, ust], [ust, k.e.id]]) {
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kol, hedef]);
    }
    assert.equal(await disarida(k.hm), 10);
  });

  test('F4: sevk kutusundaki ve müşteriye yoldaki ürün ne serbest ne dışarıdakidir', async () => {
    const { e, raf } = await kur();
    const m = await kart('mamul');
    const lot = await parti(m, { emir: e.id });
    const urun = (await o().vt.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [e.id, m]);
    await yaz(m, 10, { hedef: raf, parti: lot, emir: e.id });
    const firmaId = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN musteri', 'musteri', $1) RETURNING id", [kisiId()]);
    const gecis = (onceki: 'planlandi' | 'yolda', yeni: 'planlandi' | 'yolda' | 'tamamlandi') =>
      tx((db) => urunSevkiYansit(db, { satirlar: [{ isId: 889_001, uretimEmriId: e.id, adet: '10', firmaId }], onceki, yeni, kisiId: kisiId() }));
    await gecis('planlandi', 'yolda');
    // İşin kendi ürünü zaten girmez; sevkin kendisinin de girmediği, ürünü başka olan işle görülür.
    await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [e.id, urun]);
    assert.deepEqual(await say(m), [0, 0, 10]);
  });

  test('F28: revizyonu ayrılan kartta eski revizyon sayılmaz, bilinmeyen sayılır; F17: sorgu sayısı kartla artmaz', async () => {
    const { e, raf, fason } = await kur();
    const m = await kart('mamul');
    for (const [rev, n] of [['B', 1], ['C', 2], [undefined, 4]] as const) {
      const p = await parti(m, rev === undefined ? {} : { revizyon: rev });
      await yaz(m, n, { hedef: raf, parti: p, emir: e.id });
      await yaz(m, n, { kaynak: raf, hedef: fason, parti: p, emir: e.id });
    }
    assert.deepEqual([await disarida(m), await disarida(m, { yururlukte: async () => new Map([[m, ' c']]) })], [7, 6]);
    const kartlar = [m];
    for (let i = 0; i < 4; i += 1) { const x = await kur(1); await yaz(x.hm, 1, { kaynak: x.raf, hedef: x.fason, parti: x.p, emir: x.e.id }); kartlar.push(x.hm); }
    const sorgu = async (l: number[]) => tx(async (db) => {
      let n = 0;
      const say2 = new Proxy(db, { get: (h, k) => { const f = Reflect.get(h, k) as unknown; return typeof f === 'function' ? (...a: unknown[]) => { n += 1; return (f as (...x: unknown[]) => unknown).apply(h, a); } : f; } });
      const r = await islerinDisaridakiMalzemesi(say2, l);
      return [n, r.size];
    });
    const [bir, hepsi] = [await sorgu([m]), await sorgu(kartlar)];
    assert.deepEqual([hepsi[0], hepsi[1]], [bir[0], 5]);
  });
});
