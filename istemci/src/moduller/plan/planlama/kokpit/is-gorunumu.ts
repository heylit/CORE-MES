import { adimPaylari, bugunBasi, fasonMu, type Cikarilma, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import type { SiraKarti } from './yerlestirme.ts';

// 4395: Kokpit'in istasyon ile makine ve kişi bakışları aynı iş satırlarından çizilir. Bir satır bir rota adımıdır (bölünmüş adımın
// her payı ayrı satır); aşama plandan ve sahadan gelir: plansız, sırada, 24 saat içinde başlayacak, üretimde, fasonda, bugün biten.
export type IsAsamasi = 'plansiz' | 'sirada' | 'yakin' | 'uretimde' | 'fason' | 'bitti';
// Yakında başlayacak sayılan pencere (saat): hazırlık çipi de yalnız bu pencerede okunur.
export const YAKIN_SAAT = 24;
// Tezgâh yükü penceresi (saat): önümüzdeki 7 günün açık saatine göre doluluk.
export const YUK_SAATI = 7 * 24;

export interface IsSatiri {
  anahtar: string; isId: string; adimId: string; job: string;
  emirNo: string; urun: string; adet: number; sayilan: number | null;
  siparisNo: string | null; musteri: string | null;
  adimNo: number; adimAd: string;
  tezgah: string | null; tezgahAdi: string | null;
  // Plan saati (Kokpit modelindeki birim); planda yeri yoksa null.
  S: number | null; C: number | null;
  termin: number | null; emirDurumu: EmirDurumu; cikarildi?: Cikarilma;
  asama: IsAsamasi; kilitli: boolean; fason: boolean;
  // Bölünmüş adımın payı: "2/3".
  pay: string | null;
  // 4766: aynı kişinin başka işiyle çakışan ya da izinli gününe düşen işin uyarısı.
  uyari?: string;
}

type Model = Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'simdi' | 'bas' | 'bugun'>;

// Kartlardaki (Kokpit araması ve süzgeçten geçmiş) emirlerin adımları. Planda yeri olmayan adım tek "plansız" satırdır; bölünmüş adımın
// her payı ayrı satırdır. Bugünden önce biten pay gösterilmez.
export function isSatirlari(m: Model, kartlar: readonly SiraKarti[]): IsSatiri[] {
  const tez = new Map(m.tezgahlar.map((t) => [t.id, t]));
  const bugun = bugunBasi(m);
  const l: IsSatiri[] = [];
  for (const k of kartlar) {
    for (const e of k.emirler) {
      e.adimlar.forEach((a, i) => {
        const paylar = adimPaylari(m, a.id);
        const ortak = {
          adimId: a.id, job: e.id, emirNo: e.no, urun: e.urun, adet: e.adet, siparisNo: k.siparis?.no ?? null, musteri: k.siparis?.musteri ?? null,
          adimNo: i + 1, adimAd: a.ad, termin: e.termin, emirDurumu: e.durum, ...(e.cikarildi === undefined ? {} : { cikarildi: e.cikarildi }),
        };
        if (paylar.length === 0) {
          const fason = a.adaylar.length > 0 && a.adaylar.every(fasonMu);
          l.push({ ...ortak, anahtar: a.id, isId: a.id, sayilan: null, tezgah: null, tezgahAdi: null, S: null, C: null, asama: 'plansiz', kilitli: false, fason, pay: null });
          return;
        }
        for (const x of paylar) {
          if (x.bitti === true && x.C < bugun) continue;
          const asama: IsAsamasi = x.bitti === true ? 'bitti' : x.fason ? 'fason' : x.basladi ? 'uretimde' : x.S < m.simdi + YAKIN_SAAT ? 'yakin' : 'sirada';
          const t = tez.get(x.m);
          const tezgahAdi = fasonMu(x.m) ? (t?.ad ? `Fason · ${t.ad}` : 'Fason') : t ? (t.ad && t.ad !== t.kod ? `${t.kod} · ${t.ad}` : t.kod) : x.m;
          l.push({
            ...ortak, anahtar: x.id, isId: x.id, sayilan: x.sayilan ?? null, tezgah: x.m, tezgahAdi, S: x.S, C: x.C, asama, kilitli: x.kilitli, fason: x.fason,
            pay: paylar.length > 1 && x.pay ? `${String(x.pay.no)}/${String(paylar.length)}` : null,
          });
        }
      });
    }
  }
  return l;
}

// Pencerelerin [a, b) ile kesişen açık saati; tezgâhın takvimi yoksa bütün aralık açıktır.
export function acikSaat(pencereler: readonly (readonly [number, number])[] | undefined, a: number, b: number): number {
  if (!pencereler) return b - a;
  return pencereler.reduce((t, [x, y]) => t + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
}
