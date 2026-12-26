import type { DenetciVt } from '../denetci/kural.ts';
import { durumOku } from './durum.ts';
import type { Durum, Emir, Is } from './durum.ts';
import { eksikBitenler, islemBul } from './islemler.ts';
import type { Istek } from './islemler.ts';

// Karışıklıktan sonra iş düzgünce sona götürülür: her emrin sıradaki adımı yayınlanır, başlatılır, kalanı sayılır, bitirilir; ürün sevk edilir.
// Biten işe, sevke ve kapanması gereken satıra bakan kurallar ancak böyle kayıt görür.
const TUR_SINIRI = 14;
const SEVK_ADAYI = 3;

// Çalışan emirler ve yalnız sıradaki işi açık görünen kayıt; var olan işlemler bununla o işe yönelir.
const yalniz = (d: Durum, e: Emir, i: Is): Durum => ({ ...d, emirler: [{ ...e, isler: e.isler.filter((x) => x.sira <= i.sira) }, ...d.emirler.filter((x) => x.id !== e.id).map((x) => (x.durum === 'iptal' ? x : { ...x, durum: 'gizli' }))] });
const siradaki = (e: Emir): Is | undefined => e.isler.find((i) => i.durum !== 'tamam' && i.durum !== 'iptal');
const URETIM = ['terminale-yayinla', 'baslat', 'ilk-parca-karari', 'say-saglam', 'bitir'] as const;
const FASON = ['fasona-gonder', 'fason-donus', 'fason-gkk', 'fason-tamamla'] as const;
const SEVK = ['sevke-birak', 'sevk-isi-ac', 'depo-cikisi', 'sevk-et'] as const;

export interface Bitirme { yapilan: number; bitmeyen: string[] }

export async function isiBitir(a: { vt: DenetciVt; bugun: string; kimlik: (ad: string) => string; yap: (i: Istek) => Promise<{ kabul: boolean; ileti: string }>; durul: () => Promise<void>; planla: (isler: readonly { emirId: number; opNo: number }[]) => Promise<number>; sevksiz?: true }): Promise<Bitirme> {
  const s: Bitirme = { yapilan: 0, bitmeyen: [] };
  const sonRet = new Map<number, string>();
  const dene = async (d: Durum, ad: string, sira = 0): Promise<boolean> => {
    const istek = islemBul(ad).istek({ d, kimlik: a.kimlik, bugun: a.bugun }, [sira, 0, 0, 0]);
    if (istek === null) return false;
    const c = await a.yap(istek);
    if (c.kabul) s.yapilan += 1;
    const emir = d.emirler[0]?.id;
    if (!c.kabul && emir !== undefined) sonRet.set(emir, `${sonRet.get(emir)?.slice(-150) ?? ''} | ${ad}: ${c.ileti}`);
    return c.kabul;
  };
  for (let tur = 0; tur < TUR_SINIRI; tur += 1) {
    let ilerledi = false;
    // Yarım bitirilen iş geri açılır: yoksa sonraki adımlar gelmeyecek parçayı bekler ve hiçbir emir bitmez. Her turda bakılır: parçası gelmeden
    // bitirilen adımın eksiği önceki adım sayılınca belli olur.
    const d0 = await durumOku(a.vt);
    for (const x of eksikBitenler(d0)) if (await dene({ ...d0, emirler: [{ ...x.e, isler: [x.i] }] }, 'bitisi-geri-al')) ilerledi = true;
    const plansiz = (await durumOku(a.vt)).emirler.filter((e) => e.durum !== 'iptal').flatMap((e) => e.isler.filter((i) => i.durum === 'bekliyor' && !i.yayinda && i.fasonFirmaId === null).map((i) => ({ emirId: e.id, opNo: i.opNo })));
    if (plansiz.length > 0 && await a.planla(plansiz) > 0) ilerledi = true;
    // Her emir turda bir adım ilerler; parçası sonraki istasyona gitmeden sonraki adım sayılmaz.
    for (const { id, adim } of (await durumOku(a.vt)).emirler.flatMap((e) => (e.durum === 'iptal' ? [] : [{ id: e.id, adim: siradaki(e)?.id }]))) {
      for (const ad of [...URETIM, ...FASON]) {
        const d = await durumOku(a.vt);
        const e = d.emirler.find((x) => x.id === id);
        const i = e === undefined || e.durum === 'iptal' ? undefined : siradaki(e);
        if (e === undefined || i === undefined || i.id !== adim) break;
        if (i.fasonFirmaId === null !== (URETIM as readonly string[]).includes(ad)) continue;
        // Sayılacak parça kaldıysa iş bitirilmez.
        if (ad === 'bitir' && islemBul('say-saglam').istek({ d: yalniz(d, e, i), kimlik: a.kimlik, bugun: a.bugun }, [0, 0, 0, 0]) !== null) continue;
        if (await dene(yalniz(d, e, i), ad) && ad !== 'ilk-parca-karari') ilerledi = true;
      }
    }
    await a.durul();
    if (a.sevksiz !== true) for (const ad of SEVK) for (let k = 0; k < SEVK_ADAYI; k += 1) if (await dene(await durumOku(a.vt), ad, k)) ilerledi = true;
    if (!ilerledi) break;
  }
  s.bitmeyen = (await durumOku(a.vt)).emirler.filter((e) => e.durum !== 'iptal' && e.durum !== 'bitti').map((e) => `${e.no} (${sonRet.get(e.id) ?? 'işlem bulunamadı'})`);
  return s;
}
