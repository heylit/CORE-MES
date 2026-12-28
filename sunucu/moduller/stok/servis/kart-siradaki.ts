import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import type { KartSiradaki } from '#paylasilan/sozlesme/stok.ts';
import { istasyonlar as tumIstasyonlar } from '../../istasyonlar/disari.ts';
import { adimliEmirAyrintisi, parcaninUgramadigiAdimlar } from '../../uretim-emirleri/disari.ts';
import { islenmemisinSiradakisi, siradakiAdimMetni, type SepetAdimi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { islenmislerinSonrakileri } from './islenmis-parca.ts';

// 5417: okutulan kartın her satırında sırada ne var. İşlem görmüş parçada bitirdiği adımın ardı, işlenmemişte emrin açık isteği, yoksa rotada
// onu alan adım. Rota, istek ve istasyonlar bir kez okunur; satır sayısı okuma sayısını artırmaz.
export interface KartYeri { istasyonId: number | null; statuId: number | null }
type HamAdim = Omit<KartSiradaki['adimlar'][number], 'istasyon'> & { istasyonId: number | null };
const fasonAdimi = (fason: boolean, isEmriId: number | undefined): Pick<HamAdim, 'fason' | 'isEmriId'> => ({ fason, ...(fason && isEmriId !== undefined ? { isEmriId } : {}) });
interface HamSiradaki { adimlar: HamAdim[]; neden: KartSiradaki['neden'] }

async function islenmemisOku(db: Db, r: Pick<RefakatPartisiHam, 'uretimEmriId' | 'malzemeId'>): Promise<(istasyonId: number | null) => HamSiradaki> {
  const belirsiz: HamSiradaki = { adimlar: [], neden: 'bilinmiyor' };
  const e = await adimliEmirAyrintisi(db, r.uretimEmriId).catch((h: unknown) => { if (h instanceof UygulamaHatasi) return null; throw h; });
  const istek = (await sorgular.emrinAcikIstekleri(db, r.uretimEmriId, false)).find((i) => i.malzemeId === r.malzemeId && i.istasyonId !== null)?.istasyonId ?? null;
  // Adımsız emirde rota yoktur; malzemeyi isteyen istasyon yine bellidir.
  if (e === null) return () => (istek === null ? belirsiz : { adimlar: [{ opNo: null, ad: null, istasyonId: istek, fason: false }], neden: null });
  const ugramaz = await parcaninUgramadigiAdimlar(db, [r.uretimEmriId]);
  const rota: SepetAdimi[] = e.isEmirleri.map((i) => ({ sira: i.sira, opNo: i.opNo, istasyonId: i.istasyon?.id ?? null, statuId: null, ugramaz: ugramaz.has(i.id) || i.durum === 'iptal' }));
  const alanlar = new Set(e.isEmirleri.filter((i) => i.bilesenler.some((b) => b.malzeme.id === r.malzemeId)).map((i) => i.opNo));
  const acik = new Set(e.isEmirleri.filter((i) => i.durum !== 'tamam').map((i) => i.opNo));
  return (istasyonId) => {
    const s = islenmemisinSiradakisi(rota, { istasyonId, istek, urunMu: r.malzemeId === e.urun.id, alanlar, acik });
    if (s === null) return belirsiz;
    if (s === 'artan') return { adimlar: [], neden: 'artan' };
    const i = s.opNo === null ? undefined : e.isEmirleri.find((x) => x.opNo === s.opNo);
    return { adimlar: [{ opNo: s.opNo, ad: i?.ad ?? null, istasyonId: s.istasyonId, ...fasonAdimi(i !== undefined && (i.kaynak?.tur === 'fason' || i.fasonFirmasiz === true), i?.id) }], neden: null };
  };
}

export async function kartSiradakileri(db: Db, r: Pick<RefakatPartisiHam, 'uretimEmriId' | 'malzemeId'>, yerler: readonly KartYeri[]): Promise<(y: KartYeri) => KartSiradaki> {
  const statuler = [...new Set(yerler.flatMap((y) => (y.statuId === null ? [] : [y.statuId])))];
  const islenmis = statuler.length === 0 ? null : await islenmislerinSonrakileri(db, r.uretimEmriId, statuler);
  const islenmemis = yerler.some((y) => y.statuId === null) ? await islenmemisOku(db, r) : null;
  const istasyonlar = new Map((await tumIstasyonlar(db, { pasiflerDahil: true })).map((i) => [i.id, { id: i.id, kod: i.kod, ad: i.ad }]));
  return (y) => {
    const s: HamSiradaki = y.statuId === null ? islenmemis!(y.istasyonId) : (() => {
      const a = islenmis!.get(y.statuId) ?? null;
      return a === null ? { adimlar: [], neden: 'bilinmiyor' as const }
        : { adimlar: a.map((x) => ({ opNo: x.opNo, ad: x.ad, istasyonId: x.istasyonId, ...fasonAdimi(x.fason === true, x.id) })), neden: a.length === 0 ? 'bitti' as const : null };
    })();
    return { neden: s.neden, adimlar: s.adimlar.map(({ istasyonId, ...a }) => ({ ...a, istasyon: istasyonId === null ? null : istasyonlar.get(istasyonId) ?? null })) };
  };
}

// 5418: okutulan lotta "Teslim et"in sıradaki yeri. Yerler ayrı adımı bekliyorsa, adım belli değilse ya da parça işleneceği istasyondaysa null.
export function lotunSiradakisi(yerler: readonly { istasyonId: number | null; siradaki: KartSiradaki }[]): string | null {
  const metinler = new Set(yerler.map(({ istasyonId, siradaki }) => {
    const [a, ...digerleri] = siradaki.adimlar;
    if (a === undefined || digerleri.length > 0 || (a.istasyon !== null && a.istasyon.id === istasyonId)) return null;
    if (a.istasyon !== null) return a.istasyon.ad;
    if (a.opNo === null || a.ad === null) return null;
    const metin = siradakiAdimMetni({ opNo: a.opNo, ad: a.ad, fason: a.fason });
    return a.fason ? `${metin}, Depo işleri'nden gönderilir` : metin;
  }));
  return metinler.size === 1 ? [...metinler][0]! : null;
}
