// Bitmiş işten artan işlenmiş parça testlerinin (artan-parca, artan-devri) ortak kurulumu. Rota: OP 10 torna, OP 20 freze, OP 30. Veriler uydurmadır.
import assert from 'node:assert/strict';
import type { ArtanHedefleriCevabi, ArtanParcalarCevabi, ArtanVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Yer } from './karar-eksisi-ortak.test.ts';

export const ARTAN_ILETISI = /^Bu parça bitmiş \S+ işinden arttı; Planlama onayı gerekir\.$/u;
// describe içinde bir kez çağrılır.
export function artanOrtami(onek: string) {
  const ortak = kapaliEmirOrtami(onek);
  const { yer, alindi, durumYaz, gecti, isAc, istasyon, istek, lotAc, o, olur, statu, yolla } = ortak;

  // Bitmiş A'nın `artan` parçası tornada ya da frezede durur; B açıktır ve OP 10'dan hiç parça üretmemiştir (uretilen verilmedikçe).
  const artanli = async (g: { artan?: number; b?: number; uretilen?: number; nerede?: 'torna' | 'freze'; durum?: 'bitti' | 'iptal' } = {}) => {
    const artan = g.artan ?? 3;
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, artan + 3), await lotAc(ist.konum, 40)];
    const a = await isAc(artan, ist, l1);
    const b = await isAc(g.b ?? 3, ist, l2, g.uretilen === undefined ? [] : [g.uretilen]);
    if (g.nerede === 'freze') await alindi(await gecti(yolla(a.id, artan, l1, { istasyonId: ist.id })), artan);
    await durumYaz(a.id, g.durum ?? 'bitti');
    return { a, b, ist, l1, l2, yeri: g.nerede === 'freze' ? yer.freze : ist };
  };
  const liste = async (): Promise<ArtanParcalarCevabi> => olur(istek<ArtanParcalarCevabi>('depo', 'GET', '/stok/artan-parcalar'));
  // [eski iş, konum, lot, miktar]
  const artanlar = async (op = 10): Promise<[number, number, number | null, number][]> =>
    (await liste()).satirlar.filter((x) => x.malzemeId === yer.hm && x.statuId === statu.get(op)).map((x) => [x.eskiEmirId, x.konumId, x.partiId, Number(x.miktar)]);
  const ver = (eski: number, yeni: number, miktar: number, y: { konum: number; parti: number | null }, g: { kim?: string; op?: number; kalite?: 'serbest' | 'sartli' } = {}) =>
    istek<ArtanVerCevabi>(g.kim ?? 'planlama_proje', 'POST', '/stok/artan-parcalar/ver', {
      malzemeId: yer.hm, konumId: y.konum, partiId: y.parti, statuId: statu.get(g.op ?? 10), kaliteDurumu: g.kalite ?? 'serbest', eskiEmirId: eski, uretimEmriId: yeni, miktar: String(miktar),
    });
  const geriAl = (id: number, kim = 'planlama_proje') => istek<ArtanVerCevabi>(kim, 'POST', `/stok/artan-devirleri/${String(id)}/geri-al`, {});
  const hedefler = async (eski: number): Promise<ArtanHedefleriCevabi['isler']> => (await olur(istek<ArtanHedefleriCevabi>('planlama_proje', 'GET', `/stok/artan-parcalar/hedefler?eskiEmirId=${String(eski)}`))).isler;
  const reddedildi = async (c: Promise<{ durum: number; govde: { mesaj?: string } }>, durum: number, ileti: RegExp): Promise<void> => {
    const r = await c;
    assert.equal(r.durum, durum, JSON.stringify(r.govde));
    assert.match(r.govde.mesaj ?? '', ileti);
  };
  const hareketSayisi = async (): Promise<number> => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n);
  const freze = (): Yer => yer.freze;
  return { ...ortak, artanlar, artanli, freze, geriAl, hareketSayisi, hedefler, liste, reddedildi, ver };
}
