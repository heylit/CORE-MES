import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KmKarantinaPartileriCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliLotOrtami, type Karar, type Kurulum } from './hatali-lot-ortak.test.ts';
import { hataliKaydi, tutmaHareketiniYaz } from './servis/tutan.ts';
import { lotaDevret, lotPartisiSagla } from './servis/uretim-lotu.ts';
import { tutanGeceIsi, tutanKaydiKarti } from './tutan-gece.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// 5563 3b-1b: hatalı ayrılan parçayı kaydı tutar; karar, bölme, iptal ve uygunsuzlukla birlikte. Lot akışı açıktır (kapalıyken hatalı parça stokta ayrılmaz).
describe('5563 hatalı kaydının tuttuğu parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { basla, hatali, istek, karar, kayitIptal, kur, o, tamam } = hataliLotOrtami('stok_tutan_hatali');
  const ozet = (x: Kurulum): Promise<string[]> => dilimOzeti(o(), x.hm);
  // Hatalı kaydının bıraktığı parça, uygunsuzluğun öteki parçasıyla birdir: kapanan tutan yazılmaz, adetler toplanır.
  const suren = async (x: Kurulum): Promise<string[]> => {
    const l = new Map<string, number>();
    for (const [, kalite, adet, tutan] of (await ozet(x)).map((s) => /^(\S+) (\S+) \[(.*)\]$/.exec(s)!)) {
      const no = `${kalite!} [${tutan!.split(',').filter((t) => t !== 'hatali:birakan').join(',')}]`;
      l.set(no, (l.get(no) ?? 0) + Number(adet));
    }
    return [...l].map(([no, m]) => no.replace(' ', ` ${String(m)} `)).sort();
  };
  const tutar = (ne?: string): Promise<void> => tutanlarTamam(o(), ne);
  const basli = async (): Promise<Kurulum> => { const x = await kur({ adet: 10, statulu: true }); await basla(x.e, x.lot.id); return x; };
  let sira = 0;
  interface Kayit { kimlik: string; govde: Record<string, unknown>; surum: number }
  const ac = async (x: Kurulum): Promise<Kayit> => {
    const kimlik = `ORN-TH-${String(sira += 1)}`, govde = { no: kimlik, durum: 'Açık', lot: x.lot.lotNo, emir: '' };
    const { surum } = await tamam(istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null }));
    return { kimlik, govde, surum };
  };
  const kapat = async ({ kimlik, govde, surum }: Kayit, mrb = 'Olduğu gibi kullan (müşteri onaylı)', birak = true): Promise<void> => {
    const { partiler } = await tamam(istek<KmKarantinaPartileriCevabi>('yonetici', 'GET', `/kalite-merkezi/ncr/${kimlik}/karantina-partileri`));
    await tamam(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN' }, surum, serbestMiktarlar: partiler.map((p) => ({ partiId: p.partiId, miktar: birak ? p.redMiktar : '0' })),
    }));
  };

  // Ret bırakmaz: parça kırmızı ve hatalı kaydının tutmasındadır.
  const SON: Record<Karar, string[]> = { kabul: [], sartli_kabul: [], hurda: [], rework: [], red: ['red 2 [hatali:acik]'] };
  for (const k of Object.keys(SON) as Karar[]) {
    test(`2 hatalı ayrılır, ${k} (1, 6)`, async () => {
      const x = await basli(), h = await hatali(x.e, 2, x.lot);
      assert.deepEqual(await ozet(x), ['karar_bekliyor 2 [hatali:acik]']);
      await tutar('ayrıldı');
      await karar(h.kayit, k);
      assert.deepEqual((await ozet(x)).filter((s) => !s.startsWith('sartli')), SON[k]);
      await tutar(k);
    });
    test(`uygunsuzluktaki lottan 2 hatalı ayrılır, ${k}: uygunsuzluğun tutması sürer (2, 3)`, async () => {
      const x = await basli(), u = await ac(x), h = await hatali(x.e, 2, x.lot);
      assert.deepEqual(await ozet(x), [`karar_bekliyor 2 [hatali:acik,uygunsuzluk ${u.kimlik}:acik]`, `red 8 [uygunsuzluk ${u.kimlik}:acik]`]);
      await tutar('ayrıldı');
      await karar(h.kayit, k);
      // Hurda edilen stoktan çıkar, ötekiler uygunsuzluğa döner.
      const kalan = k === 'red' ? [`red 2 [hatali:acik,uygunsuzluk ${u.kimlik}:acik]`, `red 8 [uygunsuzluk ${u.kimlik}:acik]`] : [`red ${k === 'hurda' ? '8' : '10'} [uygunsuzluk ${u.kimlik}:acik]`];
      assert.deepEqual(await suren(x), kalan);
      await tutar(k);
      await kapat(u);
      assert.deepEqual((await ozet(x)).filter((d) => !d.startsWith('sartli')), k === 'red' ? [`red 2 [hatali:acik,uygunsuzluk ${u.kimlik}:birakan]`] : []);
      await tutar(`${k}, uygunsuzluk kapandı`);
    });
  }

  test('5 hatalı 2 ve 3 diye bölünür: ayrılan kısım eski kayıtta kalmaz, kalan kısım tutulu durur (5)', async () => {
    for (const uygunsuz of [false, true]) {
      const x = await basli(), u = uygunsuz ? await ac(x) : null, h = await hatali(x.e, 5, x.lot), ek = u === null ? '' : `,uygunsuzluk ${u.kimlik}:acik`;
      await karar(h.kayit, 'kabul', { adet: 2, beklenenAdet: 5 });
      const s = await ozet(x);
      assert.ok(s.includes(`karar_bekliyor 3 [hatali:acik${ek}]`), JSON.stringify(s));
      if (u !== null) assert.ok(s.includes(`red 2 [hatali:birakan${ek}]`), JSON.stringify(s));
      await tutar(`kısmi karar${ek}`);
      await karar(h.kayit, 'red', { adet: 3, beklenenAdet: 3 });
      await tutar(`kalan reddedildi${ek}`);
      assert.ok((await ozet(x)).includes(`red 3 [hatali:acik${ek}]`));
    }
  });

  test('ayırma iptal edilir, aynı parça yeniden ayrılır: yeni kayıt tutar, eskisi geri gelmez (3, 30)', async () => {
    const x = await basli(), h = await hatali(x.e, 2, x.lot);
    await tamam(kayitIptal(x.e, h.kayit));
    assert.deepEqual(await ozet(x), []);
    await tutar('iptal');
    await hatali(x.e, 2, h.lot);
    assert.deepEqual(await ozet(x), ['karar_bekliyor 2 [hatali:acik]']);
    await tutar('ikinci ayırma');
  });

  test('"yeniden işle" ile kapanmış uygunsuzluğun parçası hatalı ayrılıp bölünür ve döner: hüküm kaldırılmaz (4, 31)', async () => {
    const x = await basli(), u = await ac(x);
    await kapat(u, 'Yeniden işle', false);
    const h = await hatali(x.e, 4, x.lot);
    await tutar('ayrıldı');
    await karar(h.kayit, 'kabul', { adet: 1, beklenenAdet: 4 });
    await tutar('kısmi karar');
    assert.deepEqual(await suren(x), [`karar_bekliyor 3 [hatali:acik,uygunsuzluk ${u.kimlik}:yeniden_isle]`, `red 7 [uygunsuzluk ${u.kimlik}:yeniden_isle]`]);
  });

  test('kararı verilmiş hatalı kaydının adedi gecede sınanmaz, kararsızınki sınanır (3b-1c)', async () => {
    const x = await basli(), h = await hatali(x.e, 3, x.lot), kos = async (karsilastirmadanOnce?: () => Promise<void>): Promise<unknown> => {
      await o().sahip.sorgu("UPDATE stok_tutan_gece SET gun = gun - 1");
      await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.gece-is-karsilastirmasi', 'true', min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = 'true'");
      await tutanGeceIsi(o().vt, undefined, { surecBasi: 0, ...(karsilastirmadanOnce === undefined ? {} : { karsilastirmadanOnce }) });
      return (await o().vt.okumaTx((db) => tutanKaydiKarti(db)))!.sonuc!.turler.map((y) => [y.tur, Number(y.miktar)]);
    };
    await kos();
    assert.deepEqual(await kos(async () => { await o().sahip.sorgu("UPDATE stok_tutan_dilim SET miktar = miktar - 1 WHERE tutanlar @> '[{\"tur\": \"hatali\", \"hukum\": null}]' AND malzeme_id = $1", [x.hm]); }), [['kayitsiz', 1], ['hatali-adedi', 1]]);
    await o().sahip.sorgu("UPDATE stok_tutan_dilim SET miktar = miktar + 1 WHERE tutanlar @> '[{\"tur\": \"hatali\", \"hukum\": null}]' AND malzeme_id = $1", [x.hm]);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await kos(), []);
  });
  // Aynı gün ikinci koşu yazmaz: önceki geceler sırası bozulmadan bir gün geriye alınır.
  const gece = async (bozma?: () => Promise<void>): Promise<unknown> => {
    await o().sahip.sorgu("UPDATE stok_tutan_gece SET gun = gun - 1000"); await o().sahip.sorgu("UPDATE stok_tutan_gece SET gun = gun + 999");
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.gece-is-karsilastirmasi', 'true', min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = 'true'");
    await tutanGeceIsi(o().vt, undefined, { surecBasi: 0, ...(bozma === undefined ? {} : { karsilastirmadanOnce: bozma }) });
    return (await o().vt.okumaTx((db) => tutanKaydiKarti(db)))!.sonuc!.turler.map((y) => [y.tur, Number(y.miktar)]);
  };
  const dilimDegistir = async (hm: number, m: string): Promise<void> => { await o().sahip.sorgu("UPDATE stok_tutan_dilim SET miktar = miktar + $2 WHERE tutanlar @> '[{\"tur\": \"hatali\", \"hukum\": null}]' AND malzeme_id = $1", [hm, m]); };
  for (const girdi of ['1', '5', '0.2']) test(`parça başına ${girdi} birim ham madde giden işte kararını bekleyen hatalı parça her gece fark olmaz, eksiği olur`, async () => {
    const x = await kur({ adet: 10, statulu: true, girdiler: [girdi] });
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 3, x.lot);
    assert.deepEqual([await gece(), await gece()], [[], []]);
    assert.deepEqual(await gece(() => dilimDegistir(x.hm, '-0.1')), [['kayitsiz', 0.1], ['hatali-adedi', 0.1]]);
    await dilimDegistir(x.hm, '0.1');
    // Bölünen kaydın iki yarısı kendi payıyla kıyaslanır.
    await karar(h.kayit, 'kabul', { adet: 1, beklenenAdet: 3 });
    assert.deepEqual(await gece(), []);
    await karar(h.kayit, 'kabul', { adet: 2, beklenenAdet: 2 });
    assert.deepEqual(await gece(), []);
  });
  test('iki malzemeli parçada her malzeme kendi payıyla kıyaslanır; lota girmeyen malzeme fark olmaz', async () => {
    for (const lotta of [false, true]) {
      const x = await kur({ adet: 10, statulu: true, girdiler: ['5', '0.2'] });
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 3, x.lot), hm2 = x.hmler[1]!;
      // Bugün ayrı lota yalnız lotun kendi malzemesi geçer; ikincisi aynı yoldan elle geçirilir.
      if (lotta) await o().vt.tx(async (db) => {
        const lot = h.hLot!, { kisiId } = (await db.tek<{ kisiId: number }>('SELECT min(id) AS "kisiId" FROM kisi'))!;
        const b = (await db.tek<{ konum: number; parti: number }>('SELECT b.konum_id AS konum, b.parti_id::int AS parti FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.miktar > 0', [hm2, x.e]))!;
        const hedefParti = await lotPartisiSagla(db, kisiId, { ...lot, uretimEmriId: x.e, malzemeId: x.hm }, hm2);
        const hareketId = await lotaDevret(db, kisiId, { malzemeId: hm2, konumId: b.konum, kaynakParti: b.parti, hedefParti, miktar: '0.6', uretimEmriId: x.e, lotNo: lot.lotNo, statuId: null, kalite: 'serbest', hedefKalite: 'karar_bekliyor' });
        await tutmaHareketiniYaz(db, { ...hataliKaydi(h.kayit), olay: 'tut', hareketId, kisiId });
      });
      assert.equal((await ozet(x)).join(), 'karar_bekliyor 15 [hatali:acik]');
      assert.equal((await dilimOzeti(o(), hm2)).join(), lotta ? 'karar_bekliyor 0.6 [hatali:acik]' : '');
      assert.deepEqual([await gece(), await gece()], [[], []]);
      // Birinin eksiği ötekinin fazlasıyla kapanmaz.
      if (lotta) {
        assert.deepEqual((await gece(async () => { await dilimDegistir(x.hm, '-0.1'); await dilimDegistir(hm2, '0.1'); }) as unknown[]).at(-1), ['hatali-adedi', 0.2]);
        await dilimDegistir(x.hm, '0.1'); await dilimDegistir(hm2, '-0.1');
      }
      await karar(h.kayit, 'kabul');
    }
    assert.deepEqual(await gece(), []);
  });
});
