import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import type { IstasyonSepetiCevabi, TeslimBekleyenHatalilarCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliLotOrtami, kaliteOrtami, type Hata, type Karar } from './hatali-lot-ortak.test.ts';
import { hataliArtanOrtami, type HataliArtan } from './hatali-artan-ortak.test.ts';
import { HALLI_CIKIS_ENGELI } from './kurallar.ts';

// 5427: kalite kararı geldikten sonra ve karar ile geri verme aynı ana geldiğinde. Veriler uydurmadır.
describe('5427 hatalı parça, karar ve geri verme (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_artan_kar');
  const { basla, bitir, defterTutar, eskiKayitYap, hatali, istek, karar, kisiler, kur, o, say, stok, tamam, teslim } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { artanKur, depo, gonder, oncedenVer, partisi } = hataliArtanOrtami(ortam, kalite);
  const geriVer = async (k: HataliArtan, m: string) => gonder('operator', k, m, { hedef: { konumId: await depo() } });
  const listede = async (k: HataliArtan) => (await tamam(istek<TeslimBekleyenHatalilarCevabi>('operator', 'GET', `/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${k.x.ist[1]!.id}&hepsi=1`))).hataliParcalar;
  const op = (statulu: boolean): string => (statulu ? '10' : '-');

  for (const statulu of [true, false]) {
    for (const eski of [true, false]) {
      test(`red, ${statulu ? 'hâl veren' : 'hâl vermeyen'} adım, payı ${eski ? 'ana lotta' : 'kendi lotunda'}: geri verilmez, kaliteye gider, karantinadan imha edilir`, async () => {
        const k = await artanKur({ statulu, eski });
        await karar(k.kayit, 'red');
        const r = await geriVer(k, '5');
        assert.equal(r.durum, 400);
        if (eski) assert.equal(r.govde.mesaj, `Burada 2 hatalı parça var (${k.hLot.lotNo}), red kararı verildi. En çok 3 gönderilir; hatalı için "Kaliteye teslim et"e basın.`);
        assert.deepEqual((await listede(k)).map((h) => [h.adet, h.karar]), [[2, 'red']]);
        const [t] = (await kalite.kaliteye(k.kayit)).teslimler;
        await kalite.al(t!);
        assert.deepEqual(await listede(k), []);
        assert.equal(await stok(k.x), `B/hm1/${op(statulu)}/serbest=3 karantina/hm1/${op(statulu)}/red=2`);
        const parti = (await partisi(k.hLot.id, k.x.hm))!;
        const konumId = (await o().vt.tek<{ id: number }>('SELECT konum_id AS id FROM stok_bakiye WHERE parti_id = $1', [parti]))!.id;
        const cik = (ek: object) => istek<Hata>('yonetici', 'POST', '/stok/cikis', { malzemeId: k.x.hm, konumId, partiId: parti, statuId: k.statu, miktar: '2', cikisNedeni: 'fire', kaliteDurumu: 'red', aciklama: 'ORN', ...ek });
        if (statulu) assert.equal((await cik({ cikisNedeni: 'numune' })).govde.mesaj, HALLI_CIKIS_ENGELI);
        assert.equal((await cik({})).durum, 200);
        assert.equal(await stok(k.x), `B/hm1/${op(statulu)}/serbest=3`);
        assert.equal((await geriVer(k, '3')).durum, 200, 'kalan 3 bütünüyle verilir');
        await defterTutar(k.x);
      });
    }
  }
  test('işlenmiş sağlam parça elle çıkmaz, hâli yazılsa da', async () => {
    const k = await artanKur({ statulu: true, eski: false });
    const once = await stok(k.x);
    const r = await istek<Hata>('yonetici', 'POST', '/stok/cikis', { malzemeId: k.x.hm, konumId: k.x.ist[1]!.konum, partiId: k.parti, statuId: k.statu, miktar: '1', cikisNedeni: 'fire', aciklama: 'ORN' });
    assert.equal(r.govde.mesaj, HALLI_CIKIS_ENGELI);
    assert.equal(await stok(k.x), once);
  });
  test('kabul ve şartlı kabul edilen parça sağlam yolundadır: bütünü verilir', async () => {
    for (const k1 of ['kabul', 'sartli_kabul'] as const) {
      for (const eski of [true, false]) {
        const k = await artanKur({ statulu: true, eski });
        await karar(k.kayit, k1);
        assert.deepEqual(await listede(k), []);
        const satirlar = (await tamam(istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${k.x.ist[1]!.id}`))).satirlar.filter((s) => s.malzemeId === k.x.hm);
        assert.equal(satirlar.reduce((t, s) => t + Number(s.miktar) + Number(s.yolda), 0), 5, k1);
        for (const s of satirlar.filter((y) => Number(y.miktar) > 0)) {
          const g = await gonder('operator', k, s.miktar, { hedef: { konumId: await depo() }, parti: s.partiId, kalite: s.kaliteDurumu ?? 'serbest', ek: { statuId: s.statuId } });
          assert.equal(g.durum, 200, `${k1} ${JSON.stringify(g.govde)}`);
        }
        await defterTutar(k.x);
      }
    }
  });
  test('sağlamlar ilerlemişse geride yalnız hatalı kalır; sonraki istasyon 3 sağlamı da gönderir', async () => {
    for (const statulu of [true, false]) {
      const k = await artanKur({ statulu, eski: true });
      const g = await gonder('depo', k, '3', { hedef: { istasyonId: k.x.ist[2]!.id }, ek: { uretimEmriId: k.x.e } });
      await teslim('operator', g.govde.teslim!, '3');
      assert.match((await geriVer(k, '1')).govde.mesaj, /Gönderilemez/u);
      const [s] = (await tamam(istek<YerdekiStokCevabi>('operator', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${k.x.ist[2]!.id}`))).satirlar.filter((y) => y.malzemeId === k.x.hm);
      assert.deepEqual([Number(s!.miktar), s!.hatali], [3, undefined]);
      const y = await gonder('operator', k, '3', { kaynak: { istasyonId: k.x.ist[2]!.id }, hedef: { konumId: await depo() }, parti: s!.partiId });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
  });
  test('iki operasyonun hatalısı depodaysa bir istasyona yalnız onun hatalısı fazladan döner', async () => {
    await kalite.kaliteIstasyonu();
    const x = await kur({ adim: 3, adet: 5 });
    const [a, b] = [x.ist[0]!, x.ist[1]!];
    await basla(x.e, x.lot.id);
    const h1 = await hatali(x.e, 1, x.lot);
    await eskiKayitYap(x, h1);
    await say(x.e, 4, h1.lot.id);
    await bitir(x.e);
    const yer = async (lotId: number) => ({ x, statu: null, parti: (await partisi(lotId, x.hm))! });
    await oncedenVer(await yer(h1.lot.id), '5', b.konum, a.konum);
    await basla(x.e, h1.lot.id);
    const h2 = await hatali(x.e, 1, h1.lot);
    await eskiKayitYap(x, h2);
    const k: HataliArtan = { x, statu: null, lot: h2.lot, hLot: h2.hLot!, kayit: h2.kayit, parti: (await partisi(h2.lot.id, x.hm))!, hParti: null };
    await oncedenVer(k, '5', await depo());
    const [s] = (await tamam(istek<YerdekiStokCevabi>('depo', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${await depo()}`))).satirlar.filter((y) => y.malzemeId === x.hm);
    assert.deepEqual([Number(s!.miktar), s!.hatali?.map((h) => [h.istasyonId, Number(h.miktar)]).sort()], [3, [[a.id, 1], [b.id, 1]].sort()]);
    const kaynak = { konumId: await depo() };
    for (const [ist, lotNo] of [[a, h2.hLot!.lotNo], [b, h1.hLot!.lotNo]] as const) {
      const r = await gonder('depo', k, '5', { kaynak, hedef: { istasyonId: ist.id } });
      assert.match(r.govde.mesaj, new RegExp(`^Burada 1 hatalı parça var \\(${lotNo}\\), kalite kararı bekliyor\\. En çok 4 gönderilir;`, 'u'));
    }
    assert.match((await gonder('depo', k, '4', { kaynak, hedef: { istasyonId: x.ist[2]!.id } })).govde.mesaj, /^Burada 2 hatalı parça var .* En çok 3 gönderilir;/u);
    assert.equal((await gonder('depo', k, '4', { kaynak, hedef: { istasyonId: b.id } })).durum, 200);
  });
  test('birleşen lotların hatalısı birleşen lottan da verilmez', async () => {
    for (const eski of [true, false]) {
      const k = await artanKur({ statulu: false, adet: 6, eski });
      const b = await tamam(istek<{ yeni: { id: number } }>('depo', 'POST', `/stok/uretim-lotlari/${k.lot.id}/bol`, { miktar: '2' }));
      const y = await tamam(istek<{ yeni: { id: number } }>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [k.lot.id, b.yeni.id] }));
      const birlesik = { ...k, parti: (await partisi(y.yeni.id, k.x.hm))! };
      const r = await geriVer(birlesik, '6');
      assert.equal(r.durum, 400);
      if (eski) assert.match(r.govde.mesaj, new RegExp(`${k.hLot.lotNo}.*En çok 4 `, 'u'));
      assert.equal((await geriVer(birlesik, '4')).durum, 200);
      await kalite.kaliteye(k.kayit);
      await defterTutar(k.x);
    }
  });
  const yarisKarar = async (k: HataliArtan, kr: Karar) => {
    const y = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
    return kilitlenmedeYinele(o().vt, (db) => hataliKarariVer(db, y, k.kayit, { karar: kr, not: null, ncrKimlik: null }));
  };
  test('karar ile geri verme aynı anda: hangisi önce gelirse gelsin hatalı depoya çıkmaz', async () => {
    for (const eski of [true, false]) {
      for (const kr of ['hurda', 'red', 'kabul'] as const) {
        for (const kararOnce of [true, false]) {
          const k = await artanKur({ statulu: true, eski });
          const isler = [() => yarisKarar(k, kr), () => geriVer(k, '5')];
          let sonuc: Promise<PromiseSettledResult<unknown>[]> | undefined;
          await o().vt.tx(async (db) => {
            await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [k.x.hm]);
            const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
            const ilk = kararOnce ? isler[0]!() : isler[1]!();
            await kilitteBekleyenler(o().sahip, pid, 1);
            const ikinci = kararOnce ? isler[1]!() : isler[0]!();
            sonuc = Promise.allSettled([ilk, ikinci]);
            await kilitteBekleyenler(o().sahip, pid, 2);
          });
          const [ilk, ikinci] = await sonuc!;
          const ad = `${eski ? 'eski' : 'yeni'} ${kr} ${kararOnce ? 'karar önce' : 'geri verme önce'}`;
          const [verilen, yazilan] = kararOnce ? [ikinci!, ilk!] : [ilk!, ikinci!];
          assert.equal(yazilan.status, 'fulfilled', ad);
          assert.equal(verilen.status === 'fulfilled' ? (verilen.value as { durum: number }).durum : 0, 400, ad);
          // Yolda parça yok; stok yalnız kararın yazdığıdır.
          const kalan = { hurda: 'B/hm1/10/serbest=3', red: eski ? 'B/hm1/10/serbest=5' : 'B/hm1/10/red=2 B/hm1/10/serbest=3', kabul: 'B/hm1/10/serbest=3 B/hm1/20/serbest=2' }[kr];
          assert.equal(await stok(k.x), kalan, ad);
          await defterTutar(k.x);
        }
      }
    }
  });
});
