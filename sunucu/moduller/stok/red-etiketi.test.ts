// 5678: reddedilen hatalı parçanın Basılacaklar'daki kâğıdı tektir; reddi bozulunca kalite etiketi istenir. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BekleyenlerCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { KmHataliBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliKaydinEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { hataliParcaEtiketHalleri } from '../etiket-merkezi/disari.ts';
import { hataliKayitlari } from '../uretim-emirleri/disari.ts';
import { islemdeKalitesiDegisenler, partiKaliteDurumuYap } from './disari.ts';
import { hataliLotOrtami } from './hatali-lot-ortak.test.ts';
import { payGeriKoy } from './servis/hatali-pay.ts';

describe('reddedilen hatalı parçanın etiketi (5678; gerçek PostgreSQL)', () => {
  const y = hataliLotOrtami('red_etiketi');
  // İşin hatalı ve kalite etiketleri: "tür DURUM"; kalite etiketinde adet bakiyeden okunur.
  const bekleyen = async (hLotlar: readonly string[], kayitlar: readonly number[]): Promise<string[]> => {
    const { bekleyenler } = await y.tamam(y.istek<BekleyenlerCevabi>('yonetici', 'GET', '/etiket-merkezi/bekleyenler'));
    const sonuc: string[] = [];
    for (const b of bekleyenler) {
      if (b.tur === 'hatali-parca' && kayitlar.includes(b.id)) sonuc.push(`hatalı ${b.ayrinti.split(' · ').slice(0, 2).join(' ')}`);
      if (b.tur === 'kalite-durum' && hLotlar.some((l) => b.baslik.startsWith(`${l} `))) {
        const m = (await y.o().vt.tek<{ m: number }>('SELECT miktar::float AS m FROM stok_bakiye WHERE id = $1', [b.id]))!.m;
        sonuc.push(`kalite ${b.ayrinti.split(' · ')[0]!} ${String(m)}`);
      }
    }
    return sonuc.sort();
  };
  const simge = async (kayit: number): Promise<string | undefined> => {
    const { kayitlar } = await y.tamam(y.istek<KmHataliBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/hatali/kararlilar'));
    return hataliKaydinEtiketi(kayitlar.find((k) => k.id === kayit)!)?.tur;
  };
  // Uygunsuzluk kararının stoğa yaptığı: partinin kalitesi bütünüyle ya da verilen adet kadar çevrilir. Döner: değişen satırların reddi duran kaydı.
  const cevir = async (lot: number, hedef: 'red' | 'serbest', enCok?: string): Promise<(number | null)[]> => {
    const partiId = await y.ekle('SELECT id::int AS id FROM stok_parti WHERE refakat_partisi_id = $1', [lot]);
    return y.o().vt.tx(async (db) => {
      await partiKaliteDurumuYap(db, y.kisiler.get('yonetici')!, { partiId, hedef, aciklama: 'ORN uygunsuzluk', ...(enCok === undefined ? {} : { enCok }) });
      return (await islemdeKalitesiDegisenler(db)).map((x) => x.reddedilenKayitId);
    });
  };
  const ayrilan = async (adet: number) => {
    const x = await y.kur({ statulu: true });
    await y.basla(x.e, x.lot.id);
    return y.hatali(x.e, adet, x.lot);
  };

  test('ret: tek kâğıt hatalı parça etiketidir', async () => {
    const h = await ayrilan(5);
    await y.karar(h.kayit, 'red');
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], [h.kayit]), ['hatalı RED 5 adet']);
    assert.equal(await simge(h.kayit), 'hatali-parca');
  });

  test('T1, T2: reddedilen serbest kalınca hatalı etiketi susar, kalite etiketi istenir; yeniden kırmızı olunca da öyledir', async () => {
    const h = await ayrilan(5);
    await y.karar(h.kayit, 'red');
    assert.deepEqual(await cevir(h.hLot!.id, 'serbest'), [null], 'kararın etiketi hatalı parçanınki değil, satırın kalite etiketidir');
    assert.deepEqual([await bekleyen([h.hLot!.lotNo], [h.kayit]), await simge(h.kayit)], [['kalite SERBEST 5'], undefined]);
    await cevir(h.hLot!.id, 'red');
    assert.deepEqual([await bekleyen([h.hLot!.lotNo], [h.kayit]), await simge(h.kayit)], [['kalite RED 5'], undefined]);
  });

  test('T3: beş kırmızının ikisi bırakılınca iki ayrı kalite etiketi istenir, "5 adet" yazan hatalı etiketi susar', async () => {
    const h = await ayrilan(5);
    await y.karar(h.kayit, 'red');
    await cevir(h.hLot!.id, 'serbest', '2');
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], [h.kayit]), ['kalite RED 3', 'kalite SERBEST 2']);
  });

  test('T1: kararı verilmemiş hatalı lot uygunsuzlukla kırmızı olursa kalite etiketi istenir', async () => {
    const h = await ayrilan(5);
    await cevir(h.hLot!.id, 'red');
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], [h.kayit]), ['hatalı KARAR BEKLİYOR 5 adet', 'kalite RED 5']);
  });

  test('Test ek 6: on hatalının dördü ret, altısı bekler: tam iki satır; kalan altı kabul edilince yalnız ret durur, tablo teslim etiketini basar', async () => {
    const h = await ayrilan(10);
    const c = await y.karar(h.kayit, 'red', { adet: 4, beklenenAdet: 10 });
    const lotlar = [h.hLot!.lotNo.replace(/-H.*$/, '-H')];
    const hepsi = async () => {
      const { bekleyenler } = await y.tamam(y.istek<BekleyenlerCevabi>('yonetici', 'GET', '/etiket-merkezi/bekleyenler'));
      return bekleyenler.filter((b) => (b.tur === 'hatali-parca' && [h.kayit, c.kayit.id].includes(b.id)) || (b.tur === 'kalite-durum' && b.baslik.startsWith(lotlar[0]!))).map((b) => b.ayrinti.split(' · ').slice(0, 2).join(' ')).sort();
    };
    assert.deepEqual(await hepsi(), ['KARAR BEKLİYOR 6 adet', 'RED 4 adet']);
    await y.karar(h.kayit, 'kabul', { beklenenAdet: 6 });
    assert.deepEqual(await hepsi(), ['RED 4 adet']);
    assert.deepEqual([await simge(c.kayit.id), await simge(h.kayit)], ['hatali-parca', 'teslim']);
  });

  test('reddi bozulan kaydın terminaldeki etiket hâli de okunmaz: "basılacak" denmez', async () => {
    const h = await ayrilan(5);
    await y.karar(h.kayit, 'red');
    const hal = () => y.o().vt.tx(async (db) => (await hataliParcaEtiketHalleri(db, (await hataliKayitlari(db, { acik: false, emirId: null })).filter((k) => k.id === h.kayit))).get(h.kayit));
    assert.equal(await hal(), 'bekliyor');
    await cevir(h.hLot!.id, 'serbest');
    assert.equal(await hal(), undefined);
  });

  test('karardan geçen satırın etiketi istenir; aynı yerde ve aynı kalitede başka hâlde duran parçanınki istenmez', async () => {
    const h = await ayrilan(5);
    await cevir(h.hLot!.id, 'red');
    const once = await bekleyen([h.hLot!.lotNo], []);
    assert.deepEqual(once, ['kalite RED 5']);
    const eklenen = await y.o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris)
      SELECT b.malzeme_id, b.konum_id, b.parti_id, (SELECT min(s.id) FROM recete_rota_statu s WHERE s.id IS DISTINCT FROM b.statu_id), b.kalite_durumu, '3', now()
        FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar > 0 RETURNING id`, [h.hLot!.id]);
    assert.equal(eklenen.length, 1);
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], []), once);
  });

  test('parça kararla başka lota geçerse etiket geçtiği lotun satırınındır', async () => {
    const x = await y.kur({ statulu: true });
    await y.basla(x.e, x.lot.id);
    const h = await y.hatali(x.e, 5, x.lot);
    const satirlar = await y.o().vt.tx(async (db) => {
      // Karar, parçayı lotun bugünkü numarasına döndürür.
      await payGeriKoy(db, y.kisiler.get('yonetici')!, h.hLot!.id, { ...h.lot, uretimEmriId: x.e, malzemeId: x.mm });
      return islemdeKalitesiDegisenler(db);
    });
    assert.deepEqual(satirlar.map((s) => [s.lotNo, s.kaliteDurumu]), [[h.lot.lotNo, 'serbest']]);
  });

  // Listenin sınırı 500 kayıttır (uretim-emirleri HATALI_LISTE_SINIRI); test listeyi doldurduğu için sondadır.
  test('T4: hatalı listesine sığmayan eski kaydın reddinde kalite etiketi istenir, parça kâğıtsız kalmaz', async () => {
    const h = await ayrilan(5);
    await y.karar(h.kayit, 'red');
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], [h.kayit]), ['hatalı RED 5 adet']);
    // Her kaydın kendi kalite adımı vardır (kalite_is_emri_id tekil).
    await y.o().sahip.sorgu(`INSERT INTO uretim_emirleri_is_emri OVERRIDING SYSTEM VALUE
      SELECT (jsonb_populate_record(i, jsonb_build_object('id', 900000 + n, 'sira', 1000 + n, 'op_no', 1000 + n))).*
        FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.kalite_is_emri_id, generate_series(1, $2::int) n WHERE h.id = $1`, [h.kayit, 500]);
    await y.o().sahip.sorgu(`INSERT INTO uretim_emirleri_hatali_kaydi OVERRIDING SYSTEM VALUE
      SELECT (jsonb_populate_record(h, jsonb_build_object('id', 900000 + n, 'kalite_is_emri_id', 900000 + n, 'zaman', now() + interval '1 minute'))).*
        FROM uretim_emirleri_hatali_kaydi h, generate_series(1, $2::int) n WHERE h.id = $1`, [h.kayit, 500]);
    assert.deepEqual(await bekleyen([h.hLot!.lotNo], [h.kayit]), ['kalite RED 5']);
  });
});
