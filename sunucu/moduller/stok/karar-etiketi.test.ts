// 5678: karar cevabı, kararla durumu değişen parçanın basılacak etiketini söyler. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('karardan doğan etiketler (5678; gerçek PostgreSQL)', () => {
  const { basla, dogru, emirAc, isEmriNo, istek, karar, kisi, o, olc, olur, say, tx, yeniFreze } = olcumAyirmasiOrtami('karar_etiketi');
  const sayilan = async (adet: number): Promise<Emir> => { await yeniFreze(); const e = await emirAc(35); await basla(e.id); if (adet > 0) await say(e.id, adet); return e; };
  // Etiketin bugün basacağı: durum ve adet.
  const kagitlar = async (l: readonly KararEtiketi[] | undefined): Promise<string[]> => {
    const sonuc: string[] = [];
    for (const e of l ?? []) {
      if (e.tur !== 'kalite-durum') { sonuc.push(e.tur); continue; }
      const b = (await o().vt.tek<{ k: string; m: string }>('SELECT kalite_durumu AS k, miktar::float::text AS m FROM stok_bakiye WHERE id = $1', [e.id]))!;
      sonuc.push(`${b.k}=${b.m}`);
    }
    return sonuc;
  };
  const bekleyenler = async (tur: string): Promise<number[]> =>
    (await olur(istek<{ bekleyenler: { tur: string; id: number }[] }>('yonetici', 'GET', '/etiket-merkezi/bekleyenler'))).bekleyenler.filter((b) => b.tur === tur).map((b) => b.id);

  test('ayrılan parça: bir kısmı sağlam denince sağlamın ve azalan kalanın etiketi; son kararda yalnız sağlamınki', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    const ilk = (await olur(karar(a.id, { karar: 'saglam', adet: 5 }))).etiketler;
    assert.deepEqual(await kagitlar(ilk), ['serbest=5', 'karar_bekliyor=3']);
    assert.match(ilk![0]!.ad, /^\S+ \S+/, 'ad lotu ve yeri söyler');
    assert.ok((await bekleyenler('kalite-durum')).includes(ilk![0]!.id), 'basılmazsa Basılacaklar listesindedir');
    assert.deepEqual(await kagitlar((await olur(karar(a.id, { karar: 'saglam', adet: 3 }))).etiketler), ['serbest=8']);
  });

  test('ayrılan parça hatalı denince hatalı parça etiketi ve azalan kalanın etiketi; stoğa dokunmayan "incelendi" kararında etiket yok', async () => {
    const e = await sayilan(8);
    const a = await dogru(await olc(e, false));
    const once = await bekleyenler('kalite-durum');
    const c = await olur(karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    const kayit = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [e.id]))!.id;
    assert.equal(c.etiketler?.[0]?.id, kayit);
    assert.deepEqual(await kagitlar(c.etiketler), ['hatali-parca', 'karar_bekliyor=6']);
    assert.deepEqual(await bekleyenler('kalite-durum'), once, 'önceki operasyona dönen parça ayrıca listelenmez');
    const son = await olur(karar(a.id, { karar: 'hatali', adet: 6, hurdaNedeniKodu: 'ORN-HN' }));
    assert.deepEqual(await kagitlar(son.etiketler), ['hatali-parca'], 'kalan yoksa yalnız hatalı etiketi');
    assert.ok((await bekleyenler('hatali-parca')).includes(kayit));
    const bos = await sayilan(0);
    const b = await dogru(await olc(bos, false));
    assert.equal((await olur(karar(b.id, { karar: 'incelendi', gerekce: 'ORN gerekçe' }))).etiketler, undefined);
  });

  test('ilk parça kararı: onayda serbest, rette red etiketi; başka işin parçası ve önceki karar girmez', async () => {
    const komsu = await sayilan(6);
    await olur(karar((await dogru(await olc(komsu, false))).id, { karar: 'saglam', adet: 6 }));
    for (const [ne, beklenen] of [['onay', ['serbest=5']], ['ret', ['red=5']]] as const) {
      const e = await sayilan(0);
      const op = await kisi('operator');
      await tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { kararBekliyor: true }));
      const c = await olur(istek<{ etiketler?: KararEtiketi[] }>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: ne, isEmriId: await isEmriNo(e.id, 10), gerekce: 'ORN gerekçe' }));
      assert.deepEqual(await kagitlar(c.etiketler), beklenen);
    }
  });
});
