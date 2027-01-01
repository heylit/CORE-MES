// 5839'un ortak kurulumu: alt işin son operasyonu fasondur, 10 parçası döner ve giriş kontrolünün kararını bekler. Üst iş parçayı taşımadan sayar.
// g10 gidiş, d10 dönüş, k6,1,3 karar (serbest, şartlı, red); ötekiler alt-parca-karari-ortak'ın yazımıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before } from 'node:test';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import type { Cift, UstIs } from './alt-parca-ortak.test.ts';

export interface FasonCevabi { bekleyenAdet: number; uyari?: string }
export function fasonAltParcaOrtami(onek: string) {
  const t = kararliAltParcaOrtami(onek);
  let firma = 0;
  // Kontrolü ayrı adımda olan işte fasondan dönen, işlenmiş ham maddedir.
  const donenler = new Map<number, number>();
  before(async () => { testAcilisKontrolModeli('karantina'); await t.yeniFreze(); firma = await t.fasonFirma(); });
  // model: emrin kontrol modeli; kontrolAdimi: fasonun ardındaki ayrı kontrol adımı.
  // ic: iç operasyonun parçası ilk parça kararını bekler. sayilmamis: alt iş başlamamıştır.
  const altKur = async (g: { ic?: true; yalnizHasar?: true; sayilmamis?: true; model?: 'eski' | 'rota'; kontrolAdimi?: 'GKK' | 'KYM' } = {}): Promise<Cift['alt']> => {
    testAcilisKontrolModeli(g.model ?? 'karantina');
    const hm = await t.kart('hammadde'), adet = 10;
    const { is, mamul } = await t.ustAc(hm, adet, { opler: 2, fason: firma, ...(g.yalnizHasar === undefined ? {} : { yalnizHasar: true }), ...(g.kontrolAdimi === undefined ? {} : { kontrolAdimi: g.kontrolAdimi }) });
    testAcilisKontrolModeli('karantina');
    if (g.model !== undefined) donenler.set(is.id, hm);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '40', konumId: is.ist.konum }] }));
    if (g.sayilmamis !== true) {
      await t.adimaBasla(is, 10);
      await t.adimaSay(is, 10, adet, g.ic === true);
    }
    return { is, urun: mamul, parti: 0, konum: 0 };
  };
  const ustKur = async (alt: Cift['alt'], g: { opler?: number; tur?: 'yarimamul'; yer?: UstIs['yer'] } = {}): Promise<UstIs> => {
    const ust = await t.ustAc(alt.urun, 10, { opler: 2, ...g });
    await t.bagla(alt.is, ust);
    // Üç operasyonlu üst iş bölünür: sonrakiler bölmeden sonra başlar.
    for (const op of g.opler === 3 ? [10] : [10, 20]) await t.adimaBasla(ust.is, op);
    return ust;
  };
  const kur = async (lotlu: boolean, g: Parameters<typeof altKur>[0] & { opler?: number } = {}): Promise<Cift> => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const alt = await altKur(g);
    return { alt, ust: await ustKur(alt, g.opler === undefined ? {} : { opler: g.opler }) };
  };
  const karar = async (is: number, serbest: number, sartli: number, red: number): Promise<FasonCevabi> =>
    t.olur(t.istek<FasonCevabi>('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(await t.isEmriNo(is, 20))}/karar`, { serbest, sartli, red, not: null }));
  const adim = async (c: Cift, o: string): Promise<FasonCevabi | null> => {
    const sayilar = o.slice(1).split(',').map(Number);
    if (o[0] === 'g') await t.fasonaGonder(c.alt.is.id, sayilar[0]!);
    else if (o[0] === 'd') await t.olur(t.fasondanDondu(c.alt.is.id, sayilar[0]!, donenler.get(c.alt.is.id) ?? c.alt.urun));
    else if (o[0] === 'k') return karar(c.alt.is.id, sayilar[0]!, sayilar[1]!, sayilar[2]!);
    else if (o[0] === 's') for (const op of [10, 20]) await t.adim(c, `u${String(op)}+${String(sayilar[0])}`);
    else await t.adim(c, o);
    return null;
  };
  const kos = async (c: Cift, dizi: string): Promise<FasonCevabi | null> => { let son: FasonCevabi | null = null; for (const o of dizi.split(' ')) son = (await adim(c, o)) ?? son; return son; };
  const urunu = async (malzemeId: number): Promise<string> => {
    const l = await t.sql<{ kalite: string; adet: number }>('SELECT kalite_durumu AS kalite, sum(miktar)::float AS adet FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1', [malzemeId]);
    return ['serbest', 'sartli', 'karar_bekliyor', 'red'].map((q) => String(l.find((x) => x.kalite === q)?.adet ?? 0)).join('/');
  };
  const sonuc = async (c: Cift, beklenen: string, ad = ''): Promise<void> => { assert.equal(await urunu(c.ust.mamul), beklenen, `${ad} ${await t.hal(c)}`); await t.defter(); };
  return { ...t, adim, altKur, karar, kos, kur, sonuc, urunu, ustKur };
}
