// 5385'in stok denemelerinin ortak kurulumu: pencerenin satırını seçme, kayıtta sayılan, lottan çıkış ve örnek lotlar. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// describe içinde bir kez çağrılır.
export function etkilenenOrtami(onek: string) {
  const t = uygunsuzlukKarariOrtami(onek);
  const { baslayan, bekler, ham, ilkParca, istek, kisi, lotNo, lotun, o, olur, say, tx, yeniFreze, yer } = t;
  type Hal = EtkilenenSoru['satirlar'][number]['hal'];
  const satiri = (s: EtkilenenSoru | null, hal: Hal, parca = '') => {
    const x = s?.satirlar.find((y) => y.hal === hal && y.parca.startsWith(parca));
    assert.ok(x, `${hal} ${parca}: ${JSON.stringify(s)}`);
    return x;
  };
  const sec = (...l: [Hal, number | string, string?][]) => (s: EtkilenenSoru | null): EtkilenenSecim => l.map(([hal, miktar, parca]) => ({ anahtar: satiri(s, hal, parca).anahtar, miktar: String(miktar) }));
  const govdesi = async (kimlik: string): Promise<{ govde: Record<string, unknown>; surum: number }> =>
    (await o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
  const sayilan = async (kimlik: string): Promise<[number, string][]> =>
    (((await govdesi(kimlik)).govde.kirmiziSayilan ?? []) as { partiId: number; miktar: string }[]).map((x) => [x.partiId, x.miktar]);
  // Parça işin adı yazılmadan lottan çıkar.
  const cikis = async (parti: number, konumId: number, adet: number, kaliteDurumu: 'red' | 'serbest', statuId: number | null): Promise<void> => {
    const { id: kisiId } = await kisi('yonetici'), yeri = { malzemeId: yer.hm, konumId, partiId: parti, statuId };
    await tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'cikis', cikisNedeni: 'diger', aciklama: 'ORN', malzemeId: yer.hm, partiId: parti, partiSecimi: 'kisi', miktar: String(adet), kisiId, kaynakKonumId: konumId, kaynakStatuId: statuId, kaynakKaliteDurumu: kaliteDurumu }));
      await bakiyeDegistir(db, { ...yeri, kaliteDurumu, fark: BigInt(adet) * -1000n });
    });
  };
  // 40'lık lot: ilk parçada reddedilen 2 ve onaylı 5 OP 10 parçası, kalanı işlenmemiş.
  const reddedilmis = async (saglam = 5) => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 2);
    await ilkParca(e, 'ret');
    if (saglam > 0) await say(e.id, saglam);
    return { e, parti: e.parti, lot: await lotNo(e.parti) };
  };
  const hal = async (parti: number) => [await ham(parti), await lotun(parti)];
  const sil = (kimlik: string) => govdesi(kimlik).then(({ surum }) => olur(istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/sil`, { surum })));
  return { ...t, cikis, govdesi, hal, reddedilmis, satiri, sayilan, sec, sil };
}
