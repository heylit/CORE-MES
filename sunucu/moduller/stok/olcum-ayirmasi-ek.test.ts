import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adimSaglamlari, emirBaslat, emirBitir, emirSayim, hataliAdimToplamlari, uretimAkisiKayitlari } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('ayrılan parça: eşzamanlı çıkış, ortak satır, başlamış ardıl (4877 D3c; gerçek PostgreSQL)', () => {
  const {
    alindi, ayrinti, balonlar, basla, bitir, cevapla, dogru, emirAc, gonder, isEmriNo, istek, kalite, karar, kisi, kisiler, liste, o, olc, olur, onizle, ret, say, sayim, tx, yer, yeniFreze,
  } = olcumAyirmasiOrtami('olcum_ayirma_ek');
  const sayilan = async (adet: number): Promise<Emir> => { await yeniFreze(); const e = await emirAc(35); await basla(e.id); await say(e.id, adet); return e; };
  // İki işi, istasyondaki parçanın satır kilidi arkasında verilen sırayla bekletir: ikincisi, birincinin yazdığından önce okumuştur.
  async function sirayla<A, B>(e: Emir, bir: () => Promise<A>, iki: () => Promise<B>): Promise<[A, B]> {
    let ikisi: Promise<[A, B]> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL FOR UPDATE', [yer.hm, e.ist.konum]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const a = bir();
      await kilitteBekleyenler(o().sahip, pid, 1);
      const b = iki();
      await kilitteBekleyenler(o().sahip, pid, 2);
      ikisi = Promise.all([a, b]);
    });
    return ikisi!;
  }

  test('K22c: iki bağlantı: ayırma parçayı okuduktan sonra 1 parça yola çıkarsa eski adet ayrılmaz; yeniden bakılınca 7 ayrılır', async () => {
    const e = await sayilan(8);
    const olcum = await olc(e, false);
    const g = await onizle(olcum);
    const [, c] = await sirayla(e, () => gonder(e, 1), () => cevapla(olcum, g));
    assert.deepEqual([c.durum, await sayim(e), await kalite(), (await liste(e)).length], [409, [8, 0, 0, 0, 0], [8, 0, 0], 0]);
    const a = await dogru(olcum);
    assert.deepEqual([a.ayrilacak, a.kalan, await sayim(e), await kalite()], [7, [{ yer: 'yolda', adet: 1 }], [1, 0, 7, 0, 0], [1, 7, 0]]);
  });

  test('K37: iki bağlantı: ret kararı parçayı okuduktan sonra yola çıkan parça reddedilmez', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await bitir(e.id);
    const [, c] = await sirayla(e, () => gonder(e, 1, { kaliteDurumu: 'karar_bekliyor' }), () => karar(a.id, { karar: 'hatali', adet: 8, hurdaNedeniKodu: 'ORN-HN' }));
    assert.deepEqual([c.durum, await sayim(e), await kalite(), (await ayrinti(a.id)).kararlar], [409, [0, 0, 8, 0, 0], [0, 8, 0], []]);
  });

  test('K13b: adım sürerken ardılı başlamışsa hatalı karar kol açmaz, parça redde geçer', async () => {
    const e = await sayilan(8);
    await alindi(await gonder(e, 3), 3);
    const a = await dogru(await olc(e, false));
    const op = await kisi('operator');
    const ardil = await isEmriNo(e.id, 20);
    await tx((db) => emirBaslat(db, op, e.id, undefined, undefined, ardil));
    assert.equal((await ayrinti(a.id)).hataliYolu, 'red');
    const c = await olur(karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    assert.deepEqual([c.karar, c.hedefEmir, await sayim(e), await kalite()], ['red', null, [0, 0, 6, 2, 0], [0, 6, 2]]);
  });

  // Terminal sayacı: İyi + Hatalı + Kalan = Toplam (5339). Kalan, adımın hedefinden İyi'nin düşülmüşüdür.
  test('ayrılan parça kararı verilene dek terminalde İyi sayılır; hiçbir karar Kalan ile Toplam\'ı değiştirmez', async () => {
    for (const g of [{ karar: 'saglam', adet: 3 }, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }] as const) {
      const e = await sayilan(8);
      const isEmriId = await isEmriNo(e.id, 10);
      // [İyi, Hatalı, Kalan]
      const sayac = async (): Promise<[number, number, number]> => {
        const { ilerleme } = await olur(istek<{ ilerleme: { adimlar: { opNo: number; hedef: number }[] } }>('yonetici', 'GET', `/uretim-emirleri/${String(e.id)}`));
        const hedef = ilerleme.adimlar.find((x) => x.opNo === 10)!.hedef;
        return tx(async (db) => {
          const iyi = (await adimSaglamlari(db, [isEmriId])).get(isEmriId) ?? 0;
          return [iyi, (await hataliAdimToplamlari(db, [e.id])).get(e.id)?.get(isEmriId) ?? 0, hedef - iyi];
        });
      };
      assert.deepEqual(await sayac(), [8, 0, 27], g.karar);
      const a = await dogru(await olc(e, false));
      assert.deepEqual([await sayim(e), await sayac()], [[0, 0, 8, 0, 0], [8, 0, 27]], `${g.karar}: ayrıldı`);
      await olur(karar(a.id, g));
      assert.deepEqual(await sayac(), g.karar === 'saglam' ? [8, 0, 27] : [5, 3, 27], `${g.karar}: karardan sonra`);
    }
  });

  test('aynı istasyonda aynı lottan duran başka emrin parçası ayrılmaz', async () => {
    const e = await sayilan(8);
    const oteki = await emirAc(35, { ist: e.ist });
    await bitir(e.id);
    await basla(oteki.id);
    await say(oteki.id, 5);
    await alindi(await gonder(e, 3), 3);
    const a = await dogru(await olc(e, false));
    assert.deepEqual([a.ayrilacak, a.kalan, await kalite(e.ist.konum), await kalite(yer.freze.konum)], [8, [], [5, 5, 0], [0, 3, 0]]);
    assert.deepEqual(await sayim(oteki), [5, 0, 0, 0, 0]);
  });

  test('ölçüden kaldırılan balonun açık ayırması sonraki sayımı tutmaz', async () => {
    const e = await sayilan(8);
    await dogru(await olc(e, false, { balon: 2 }));
    await say(e.id, 1);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE id = $1', [balonlar[1]]);
    await say(e.id, 2);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = true WHERE id = $1', [balonlar[1]]);
    assert.deepEqual(await sayim(e), [2, 0, 9, 0, 0]);
  });

  test('K25: ayrılmayan parçayı yeniden ayırmak da onay yetkisi ister', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false, { makine: null }));
    const g = { isEmriId: await isEmriNo(e.id, 10), makineId: e.ist.makine, gorulen: { ayrilacak: 8, kalan: [] } };
    // Yalnız okuyan rol: ayrıntıyı görür, ayıramaz.
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'kalite-merkezi.oku' FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING");
    await olur(istek('planlama_proje', 'GET', `/kalite-merkezi/ayirmalar/${String(a.id)}`));
    await ret(istek('planlama_proje', 'POST', `/kalite-merkezi/ayirmalar/${String(a.id)}/yeniden-ayir`, g), 403, /yetki/);
    assert.deepEqual(await sayim(e), [8, 0, 0, 0, 0]);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/ayirmalar/${String(a.id)}/yeniden-ayir`, g));
    assert.deepEqual(await sayim(e), [0, 0, 8, 0, 0]);
  });

  test('açık aralıkta toplam yazma ekranında artırılan sayım da ayrılır', async () => {
    const e = await sayilan(8);
    await dogru(await olc(e, false));
    const g = { operasyonlar: [{ isEmriId: await isEmriNo(e.id, 10), saglam: { eski: 0, yeni: 3 } }], operatorId: kisiler.get('operator'), tarih: null, neden: 'ORN neden', hurdaNedeniId: null, onaylanan: [] };
    await olur(istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', g));
    assert.deepEqual([await sayim(e), await kalite()], [[0, 0, 11, 0, 0], [0, 11, 0]]);
  });

  test('K18, K43: ayrılan varken ilk parça bekleyeninden fazlası ne eksi sayımla ne hatalı kaydıyla düşülür; adım uyarıyla biter', async () => {
    const e = await sayilan(8);
    await dogru(await olc(e, false));
    const op = await kisi('operator');
    const ilkSay = (adet: number) => tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true }));
    const hatali = (adet: number) => istek<{ mesaj?: string }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet, saglamdan: true });
    await ilkSay(2);
    assert.deepEqual(await sayim(e), [0, 2, 8, 0, 0]);
    await assert.rejects(ilkSay(-3), /8 parça kalite kararı bekliyor/);
    await ret(hatali(3), 409, /8 parça kalite kararı bekliyor/);
    assert.deepEqual([await sayim(e), await kalite()], [[0, 2, 8, 0, 0], [0, 10, 0]]);
    await ilkSay(-2);
    const b = await tx((db) => emirBitir(db, op, e.id));
    assert.match(b.uyari ?? '', /8 parça/);
    assert.deepEqual(await sayim(e), [0, 0, 8, 0, 0]);
  });

  test('K41: üretim akışında ve son olaylarda ayırma "kaliteye ayrıldı" olur, eksi karar satırı görünmez', async () => {
    const e = await sayilan(8);
    await dogru(await olc(e, false));
    const akis = (await tx((db) => uretimAkisiKayitlari(db, { bas: null, bit: null, imlec: null, sinir: 5000 }))).filter((k) => k.emirId === e.id);
    const son = (await olur(istek<{ olaylar: { olay: string; adet: number | null; emir: { id: number } }[] }>('yonetici', 'GET', '/uretim-emirleri/son-olaylar'))).olaylar.filter((k) => k.emir.id === e.id);
    const kaliteli = [akis.map((k) => [k.tur, k.adet]), son.map((k) => [k.olay, k.adet])].map((l) => l.filter(([t]) => String(t).startsWith('kalite')));
    assert.deepEqual(kaliteli, [[['kalite_ayirma', -8]], [['kalite_ayirma', 8]]], 'akışta sağlam sütunundan düşer');
  });

  test("K22: SmartES satırına bağlı adımın sayımı da ayrılır ve kararı verilir", async () => {
    const e = await sayilan(8);
    await o().sahip.tx(async (db) => {
      for (const t of ['uretim_emri', 'uretim_emirleri_is_emri']) await db.sorgu(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      await db.sorgu("UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 'ORN-SMB' WHERE id = $1", [e.id]);
      await db.sorgu('UPDATE uretim_emirleri_is_emri SET smartes_id = 990000 + op_no WHERE uretim_emri_id = $1', [e.id]);
      for (const t of ['uretim_emri', 'uretim_emirleri_is_emri']) await db.sorgu(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
    });
    const a = await dogru(await olc(e, false));
    await olur(karar(a.id, { karar: 'hatali', adet: 1, hurdaNedeniKodu: 'ORN-HN' }));
    await olur(karar(a.id, { karar: 'saglam', adet: 7 }));
    assert.deepEqual([await sayim(e), await kalite()], [[7, 0, 0, 1, 0], [7, 0, 1]]);
  });

  test('açık aralıkta ofis düzeltmesiyle artan sayım da ayrılır', async () => {
    const e = await sayilan(3);
    await olc(e, true);
    await say(e.id, 5);
    await dogru(await olc(e, false));
    const satir = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id LIMIT 1', [e.id]))!;
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-duzeltme`, { sayimId: satir.id, adet: 5, hurdaNedeniId: null, neden: 'ORN düzeltme' }));
    assert.deepEqual([await sayim(e), await kalite()], [[3, 0, 7, 0, 0], [3, 7, 0]]);
  });

  test('K13b: ayrılandan reddedilen parçanın uygunsuzluğu "Olduğu gibi kullan" ile kapanınca kararı verilmemiş ayrılan açılmaz', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    await bitir(e.id);
    const { ncr } = await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    const b = (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [ncr!.kimlik]))!;
    const kapanis = await olur(istek<{ uyari?: string }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${ncr!.kimlik}/onayla`, { govde: { ...b.govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan (müşteri onaylı)', mrbGerekce: 'ORN' }, surum: b.surum }));
    assert.deepEqual([await kalite(), (await sayim(e))[2], (await ayrinti(a.id)).acik], [[3, 5, 0], 5, 5]);
    assert.match(kapanis.uyari ?? '', /kararı verilmemiş parça da var/);
    await olur(karar(a.id, { karar: 'saglam', adet: 5 }));
    assert.deepEqual([await kalite(), (await liste(e)).length], [[8, 0, 0], 0]);
  });
});
