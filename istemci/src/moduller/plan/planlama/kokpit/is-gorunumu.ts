import { adimPaylari, bugunBasi, fasonMu, type Cikarilma, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import { suAn, type SuAn } from './tablo.ts';
import type { SiraKarti } from './yerlestirme.ts';

// 4395: Kokpit'in Tablo · Gantt ve Tablo · Kanban modları aynı iş satırlarından çizilir. Bir satır bir rota adımıdır (bölünmüş adımın
// her payı ayrı satır); aşama plandan ve sahadan gelir: plansız, sırada, 24 saat içinde başlayacak, üretimde, fasonda, bugün biten.
export type IsAsamasi = 'plansiz' | 'sirada' | 'yakin' | 'uretimde' | 'fason' | 'bitti';
export const ASAMALAR: readonly IsAsamasi[] = ['plansiz', 'sirada', 'yakin', 'uretimde', 'fason', 'bitti'];
export const ASAMA_ADI: Readonly<Record<IsAsamasi, string>> = {
  plansiz: 'Plansız', sirada: 'Sırada', yakin: '24 saatte başlar', uretimde: 'Üretimde', fason: 'Fasonda', bitti: 'Bugün bitti',
};
// Yakında başlayacak sayılan pencere (saat): hazırlık çipi de yalnız bu pencerede okunur.
export const YAKIN_SAAT = 24;
// Tezgâh yükü penceresi (saat): önümüzdeki 7 günün açık saatine göre doluluk.
export const YUK_SAATI = 7 * 24;

// Satırın tablo kısmı: Tezgâhlar'da tezgâh, Siparişler'de emir. Satırın sağı iş şerididir: 'kart' plan ya da rota sırasıyla kartlar
// (Tablo · Kanban), 'zaman' zaman eksenli çubuklar (Tablo · Gantt).
export type KarmaTuru = 'tezgah' | 'siparis';
export type SeritTuru = 'kart' | 'zaman';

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

// Tablo satırı: Tezgâhlar'da tezgâh (ya da Plansız / Fason), Siparişler'de emir. Sağdaki şerit satırın işleridir.
export interface KarmaSatiri {
  anahtar: string; baslik: string; alt: string | null; isler: IsSatiri[];
  tezgah?: string; suan?: SuAn; yuk?: number | null; birakilir?: boolean; grup?: string | null;
  // Yük kişinin bütün istasyonlarının toplamı.
  yukToplam?: boolean;
  // Emir satırı (Siparişler): sipariş grubu, adet, termin ve planın bitişi, biten adım sayısı.
  job?: string; siparis?: string | null; musteri?: string | null; adet?: number; termin?: number | null; bitis?: number | null;
  durum?: EmirDurumu; cikarildi?: Cikarilma; biten?: number; toplam?: number;
}

const planSirasi = (a: IsSatiri, b: IsSatiri): number => (a.S ?? Infinity) - (b.S ?? Infinity);

// Tezgâh satırları: Plansız (iş varsa) en üstte, modeldeki tezgâh sırası, fason işler en altta tek "Fason" satırında. Yük: önümüzdeki
// 7 günün açık saatinin planlı işlerle dolu payı; açık saat yoksa bilinmez (null, 0 değil).
export function tezgahSatirlari(m: Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'simdi' | 'acik' | 'durus'>, isler: readonly IsSatiri[]): KarmaSatiri[] {
  const kova = new Map<string, IsSatiri[]>();
  for (const s of isler) {
    const k = s.tezgah === null ? '_plansiz' : fasonMu(s.tezgah) ? '_fason' : s.tezgah;
    const v = kova.get(k);
    if (v) v.push(s); else kova.set(k, [s]);
  }
  const tum = Object.values(m.isler);
  const ufuk = m.simdi + YUK_SAATI;
  const l: KarmaSatiri[] = [];
  const plansiz = kova.get('_plansiz');
  if (plansiz) l.push({ anahtar: '_plansiz', baslik: 'Plansız', alt: 'Planda yeri yok', isler: plansiz.sort(planSirasi), birakilir: false });
  for (const t of m.tezgahlar) {
    if (fasonMu(t.id)) continue;
    const ls = (kova.get(t.id) ?? []).sort(planSirasi);
    const durusta = (m.durus[t.id] ?? []).some((d) => d.a <= m.simdi && m.simdi < d.b);
    const acik = acikSaat(m.acik[t.id], m.simdi, ufuk);
    const dolu = ls.reduce((s, x) => s + (x.S === null || x.C === null ? 0 : acikSaat(m.acik[t.id], Math.max(x.S, m.simdi), Math.min(x.C, ufuk))), 0);
    l.push({
      anahtar: t.id, tezgah: t.id, baslik: t.kod, alt: t.ad && t.ad !== t.kod ? t.ad : null, isler: ls, suan: suAn(tum, t.id, durusta),
      yuk: acik > 0 ? dolu / acik : null, birakilir: true, grup: t.grupAdi ?? null,
    });
  }
  const fason = kova.get('_fason');
  if (fason) l.push({ anahtar: '_fason', baslik: 'Fason', alt: 'Firmada', isler: fason.sort(planSirasi), birakilir: false });
  return l;
}

// Tablo · Gantt penceresi: Gün, 3 gün (açılış) ya da Hafta; seçim bu tarayıcıda saklanır.
export const ARALIKLAR: readonly (readonly [number, string])[] = [[24, 'Gün'], [72, '3 gün'], [168, 'Hafta']];
export const ACILIS_ARALIGI = 72;
export const ARALIK_ANAHTARI = 'coremes.kokpit-zaman-aralik';
export function aralikCoz(ham: string | null): number {
  const v = Number(ham);
  return ARALIKLAR.some(([h]) => h === v) ? v : ACILIS_ARALIGI;
}
// Pencerenin başı: Gün penceresi şimdiden biraz önce (3 saatlik dilimin başı; geçmiş yarım gün boş kalmasın), 3 gün ve Hafta gün başından.
// Kayma aralık kadar ileri ya da geri götürür.
export function pencereBasi(simdi: number, aralik: number, kayma: number): number {
  const bas = aralik <= 24 ? Math.floor((simdi - 2) / 3) * 3 : Math.floor(simdi / 24) * 24;
  return bas + kayma * aralik;
}
// Çizgiler: Gün'de 3, 3 gün'de 6 saatte bir, Hafta'da yalnız gün başı.
export function cizgiler(a: number, b: number): number[] {
  const span = b - a;
  const adim = span <= 24 ? 3 : span <= 72 ? 6 : 24;
  const l: number[] = [];
  for (let t = Math.ceil(a / adim) * adim; t < b; t += adim) l.push(t);
  return l;
}
// Satırın işleri pencereye göre: görünenler ve pencere dışında kalan bitmemiş işlerin sayısı (önce, sonra).
export function penceredekiler(isler: readonly IsSatiri[], a: number, b: number): { gorunen: IsSatiri[]; once: number; sonra: number } {
  return {
    gorunen: isler.filter((x) => x.S !== null && x.C !== null && x.C > a && x.S < b),
    once: isler.filter((x) => x.C !== null && x.C <= a && x.asama !== 'bitti').length,
    sonra: isler.filter((x) => x.S !== null && x.S >= b).length,
  };
}

// Emir satırları (Siparişler): Kokpit'in kart sırasıyla; şeritte adımlar rota sırasıyla (bölünmüş adımın payları art arda). Plan bitişi
// emrin en geç biten işi; "N/M adım bitti" bugün biten adımları sayar (önceki gün bitenler satırda yok, sayıya da girmez).
export function emirSatirlari(kartlar: readonly SiraKarti[], isler: readonly IsSatiri[]): KarmaSatiri[] {
  const emre = new Map<string, IsSatiri[]>();
  for (const s of isler) { const v = emre.get(s.job); if (v) v.push(s); else emre.set(s.job, [s]); }
  const l: KarmaSatiri[] = [];
  for (const k of kartlar) {
    for (const e of k.emirler) {
      const ls = (emre.get(e.id) ?? []).sort((a, b) => a.adimNo - b.adimNo || (a.S ?? 0) - (b.S ?? 0));
      const biten = new Set(ls.filter((s) => s.asama === 'bitti').map((s) => s.adimId));
      const bitis = ls.reduce<number | null>((t, s) => (s.C === null ? t : Math.max(t ?? -Infinity, s.C)), null);
      l.push({
        anahtar: e.id, job: e.id, baslik: e.no, alt: e.urun, isler: ls, siparis: k.siparis?.no ?? null, musteri: k.siparis?.musteri ?? null,
        adet: e.adet, termin: e.termin, bitis, durum: e.durum, ...(e.cikarildi === undefined ? {} : { cikarildi: e.cikarildi }), biten: biten.size, toplam: e.adimlar.length,
      });
    }
  }
  return l;
}

// Taşınabilir iş: plansız, sırada ya da 24 saatte başlayacak; başlamış, biten, fason ve kilitli iş taşınmaz (kilitli işin yeri elle
// verilmiştir; önce kilit kaldırılır).
export function tasinirMi(s: Pick<IsSatiri, 'asama' | 'fason' | 'kilitli'>): boolean {
  return (s.asama === 'plansiz' || s.asama === 'sirada' || s.asama === 'yakin') && !s.fason && !s.kilitli;
}
// Kanban şeridine bırakılan işin başlangıcı: bırakılan yerden önceki işin bitişi; şeridin başına bırakılırsa ilk işin başı, boş şeritte
// şimdi; geçmişe düşmez. Çakışmayı plan çözer (tahtadaki taşımayla aynı yol).
export function birakmaSaati(isler: readonly Pick<IsSatiri, 'S' | 'C'>[], sira: number, simdi: number): number {
  const ust = isler[sira - 1];
  if (ust?.C != null) return Math.max(simdi, ust.C);
  return Math.max(simdi, isler[sira]?.S ?? simdi);
}
// Zaman şeridinde bırakılan saat: imlecin saati eksi çubuğun tutulan noktası, çeyrek saate yuvarlanır, şimdiden önce olmaz.
export const CEYREK = 0.25;
export function zamanBirakma(imlec: number, tut: number, simdi: number): number {
  return Math.max(simdi, Math.round((imlec - tut) / CEYREK) * CEYREK);
}
