// 5385: uygunsuzluğu kendi işinin içinden yazan yer (giriş kontrolü, iade, numune) soramaz; formdan yazan sorulur. Servis doğrudan çağrılır.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import * as servis from './moduller/kalite-merkezi/servis.ts';
import { lotuBagla } from './moduller/stok/karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './moduller/stok/uygunsuzluk-karari-ortak.test.ts';

describe('Etkilenen parça: soracak yeri olmayan yazma ve sorgu sayısı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { baslayan, bekler, ekle, emirAc, emirNo, ham, ilkParca, istek, kisi, lotNo, lotun, malKabul, o, olur, say, tx, yer, yeniFreze } = uygunsuzlukKarariOrtami('uygunsuzluk_etkilenen_sistem');
  const govdesi = async (kimlik: string): Promise<{ govde: Record<string, unknown>; surum: number }> =>
    (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
  const sayilan = async (kimlik: string): Promise<[number, string][]> =>
    (((await govdesi(kimlik)).govde.kirmiziSayilan ?? []) as { partiId: number; miktar: string }[]).map((x) => [x.partiId, x.miktar]);
  const sistem = async (kimlik: string, alanlar: Record<string, unknown>): Promise<unknown> => {
    const y = await kisi('yonetici');
    return tx((db) => servis.sistemNcrYaz(db, y, { kimlik, govde: { no: kimlik, durum: 'Açık', ...alanlar }, surum: null }));
  };
  // 40'lık lot: ilk parçada reddedilen 2 ve onaylı 5 OP 10 parçası, kalanı işlenmemiş.
  const reddedilmis = async () => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 2);
    await ilkParca(e, 'ret');
    await say(e.id, 5);
    return { e, parti: e.parti, lot: await lotNo(e.parti) };
  };
  const hal = async (parti: number) => [await ham(parti), await lotun(parti)];

  test('G14, T5: sistemin yazdığı kayıt sormaz; miktarı boşsa kırmızıyı sayar. Kişi aynı kaydı düzeltince sorulur', async () => {
    const { parti, lot } = await reddedilmis();
    await sistem('orn-g14', { lot, miktar: '2' });
    assert.deepEqual([await hal(parti), await sayilan('orn-g14')], [[[31, 0, 2], [5, 0, 2]], []], 'miktarı yazılıysa stok sırasıyla');
    const { govde, surum } = await govdesi('orn-g14');
    const c = await istek<{ kod?: string }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-g14/yaz', { govde: { ...govde, miktar: '4' }, surum });
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI']);
    await sistem('orn-g14-bos', { lot, miktar: '' });
    assert.deepEqual([await hal(parti), await sayilan('orn-g14-bos')], [[[0, 0, 33], [0, 0, 7]], [[parti, '2'], [parti, '2']]]);
  });

  test('miktarı boş kayıt silinip aynı kimlikle yeniden açılınca sonradan gelen parçayı da ayırır (5411)', async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 }), emir = await emirNo(e.id);
    await lotuBagla(o().sahip, e.parti, e.id);
    await sistem('orn-yeniden', { emir, miktar: '' });
    await olur(istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-yeniden/sil', { surum: (await govdesi('orn-yeniden')).surum }));
    // Bir emrin iki lotu ancak malzemeleri ayrıysa olur.
    await yeniFreze();
    const y = await malKabul(await emirAc(20, { adimlar: 2 }), '8');
    await lotuBagla(o().sahip, y, e.id);
    await sistem('orn-yeniden', { emir, miktar: '' });
    assert.deepEqual([await ham(e.parti), await ham(y)], [[0, 0, 40], [0, 0, 8]]);
  });

  test('sistemin yazdığı kayıt iş emriyle üretimdeki parçayı aramaz: parçasını açan iş zaten bilir', async () => {
    const { e, parti } = await reddedilmis(), once = await hal(parti);
    await sistem('orn-sistem-emir', { emir: await emirNo(e.id), miktar: '2' });
    assert.deepEqual([await hal(parti), await sayilan('orn-sistem-emir')], [once, []]);
  });

  test('sorgu sayısı lottaki satır sayısıyla artmaz', async () => {
    const { e, parti, lot } = await reddedilmis(), y = await kisi('yonetici');
    const sayisi = async (): Promise<number> => {
      let n = 0;
      await tx(async (db) => {
        const sayan = new Proxy(db, {
          get: (h, ad, alici) => {
            const d = Reflect.get(h, ad, alici) as unknown;
            if (typeof d !== 'function') return d;
            return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
          },
        }) as Db;
        await assert.rejects(servis.yaz(sayan, y, 'ncr', 'orn-sorgu', { no: 'orn-sorgu', durum: 'Açık', lot, miktar: 3 }, null, { cevap: undefined }), /farklı durumda parçalar/);
      });
      return n;
    };
    const az = await sayisi();
    for (let i = 0; i < 20; i += 1) {
      const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $2, 'depo_zemini' FROM stok_konum WHERE id = $1 RETURNING id", [e.ist.konum, `ORN-RAF-${String(i)}`]);
      await olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId: yer.hm, partiId: parti, kaynakKonumId: e.ist.konum, hedefKonumId: konum, miktar: '1' }));
    }
    assert.equal(await sayisi(), az);
  });
});
