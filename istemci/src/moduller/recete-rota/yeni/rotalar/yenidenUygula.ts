import { ayniAdimlar, parcayaYaz, type AdimYeri, type Metinler, type ParcaHali, type SatirHedefi, type TabloYazisi } from './rotaTablosu.ts';
import type { Bekleyen } from './bekleyen.ts';
import type { Adim } from './kurallar.ts';
import type { TabloKatalogu } from './tabloCozum.ts';

// Kayıt sürüm çakışmasıyla düştükten sonra tabloya yazılanlar güncel rotaya yeniden uygulanır. Hangi satıra yazılacağı kesin değilse yazılmaz, listelenir.
export interface UygulanmaSatiri { baslik: string; hucreler: Metinler; neden: string | null }
export interface YenidenUygulama { adimlar: Adim[]; bekleyen: Bekleyen; yazilar: TabloYazisi[]; satirlar: UygulanmaSatiri[] }

export function yenidenUygula(k: TabloKatalogu, urunId: string, hal: ParcaHali, yazilar: readonly TabloYazisi[]): YenidenUygulama {
  let suan: ParcaHali = hal;
  const yeniler = new Set<string>();
  // Aynı adımın ardına giren yeni satırlar yazıldıkları sırayla dizilir.
  const sonGiren = new Map<string, string>();
  const satirlar: UygulanmaSatiri[] = [];
  const yazilanlar: TabloYazisi[] = [];
  const bul = (adimId: string, yer: AdimYeri): { adimId: string } | { neden: string } => {
    if (yeniler.has(adimId)) return { adimId };
    if (!yer.tek) return { neden: 'aynı operasyon rotada birden çok; hangisi olduğu belli değil' };
    const l = ayniAdimlar(suan.adimlar, yer.opId, yer.ad).filter((a) => !yeniler.has(a.id));
    return l.length === 1 ? { adimId: l[0]!.id } : { neden: l.length === 0 ? 'adım güncel rotada yok ya da operasyonu değişmiş' : 'aynı operasyon güncel rotada birden çok' };
  };
  const hedefi = (y: TabloYazisi): SatirHedefi | { neden: string } => {
    if (y.tur === 'yeni') {
      if (yeniler.has(y.adimId)) return { tur: 'bekleyen', kimlik: y.adimId };
      const c = y.capa === null ? { adimId: null } : bul(y.capa.adimId, y.capa.yer);
      if ('neden' in c) return { neden: `ardına gireceği ${y.capa?.yer.baslik ?? 'adım'} bulunamadı: ${c.neden}` };
      const capa = c.adimId ?? '';
      const sonraId = sonGiren.get(capa) ?? c.adimId;
      sonGiren.set(capa, y.adimId);
      yeniler.add(y.adimId);
      return { tur: 'yeni', kimlik: y.adimId, sonraId };
    }
    const a = bul(y.adimId, y.yer);
    if ('neden' in a || y.tur === 'adim') return 'neden' in a ? a : { tur: 'adim', adimId: a.adimId };
    if (y.girenSatiri !== null) return suan.bekleyen.satirlar.some((s) => s.kimlik === y.girenSatiri) ? { tur: 'bekleyen', kimlik: y.girenSatiri } : { tur: 'yeniGiren', kimlik: y.girenSatiri, adimId: a.adimId };
    const giren = y.giren ?? '';
    const adim = suan.adimlar.find((x) => x.id === a.adimId);
    return adim?.ins.some((g) => g.itemId === giren) ? { tur: 'giren', adimId: a.adimId, giren } : { neden: `${k.malzeme.get(giren.split('~')[0] ?? '')?.code ?? 'giren'} artık bu adımın gireni değil` };
  };
  for (const y of yazilar) {
    const h = hedefi(y);
    const baslik = y.tur === 'giren' ? `${y.yer.baslik}, giren` : y.yer.baslik;
    if ('neden' in h) { satirlar.push({ baslik, hucreler: y.hucreler, neden: h.neden }); continue; }
    const s = parcayaYaz(k, urunId, suan, [{ hedef: h, hucreler: y.hucreler }], { elle: y.elle, silme: y.silme === true });
    suan = { adimlar: s.adimlar, bekleyen: s.bekleyen };
    yazilanlar.push(...s.yazilar);
    satirlar.push({ baslik, hucreler: y.hucreler, neden: null });
  }
  return { adimlar: [...suan.adimlar], bekleyen: suan.bekleyen, yazilar: yazilanlar, satirlar };
}
