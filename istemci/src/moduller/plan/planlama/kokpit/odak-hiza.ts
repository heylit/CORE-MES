import { adimKimligi, bagAdimda, type AdimBagi, type KokpitIsi } from './kurallar.ts';

// 4344: üstüne gelinen ya da seçili adımın hizası. Tahta boyunca başlangıç ve bitişte iki dikey çizgi, saat ekseninde iki tarih;
// adımın önceki ve sonraki adımına giden ve gelen oklar ile o adımların çubukları vurgulanır. Yalnız gösterimdir: taşıma, seçim ve plan
// bu dosyanın dışındadır.
export interface OdakHizasi { id: string; S: number; C: number; bas: string; bit: string }
export type KomsuYonu = 'onceki' | 'sonraki';

// Odak: üstüne gelinen çubuk, yoksa seçili adımın basılan payı (bölünmüş adımda), yoksa seçili adım. Taşırken odak yoktur
// (sürükleme kendi hiza çizgilerini çizer).
export function odakCubugu(isler: Readonly<Record<string, KokpitIsi>>, ustteki: string | null, secIs: string | null, tiklananPay: string | null, tasiniyor: boolean): string | null {
  if (tasiniyor) return null;
  if (ustteki !== null && isler[ustteki]) return ustteki;
  if (secIs === null) return null;
  const pay = tiklananPay !== null && isler[tiklananPay] && adimKimligi(isler[tiklananPay]) === secIs ? tiklananPay : null;
  return pay ?? (isler[secIs] ? secIs : null);
}

// Odak yalnız saatli ölçekte ve adım kademesinde çizilir: Ay ve Yıl'da (uzak, yük hücresi), önce / sonra açıkken (işler onaylı yerinde) ve
// bölme önizlemesinde (taslak paylar) çizilmez.
export const odakCizilir = (d: { once: boolean; uzak: boolean; yukHucresi: boolean; bolmeOnizlemesi: boolean; kademe: string }): boolean =>
  !d.once && !d.uzak && !d.yukHucresi && !d.bolmeOnizlemesi && d.kademe === 'adim';

// Eksende yazılacak tarih ve saatler. Bitiş başlangıçla aynı gündeyse yalnız saat yazılır. Çizgiler modelin saatindedir: kısa iş okunur
// genişlikte çizilse de bitiş çizgisi gerçek bitiştedir.
export function odakHizasi(x: Pick<KokpitIsi, 'id' | 'S' | 'C'> | undefined, zaman: (t: number) => string): OdakHizasi | null {
  if (!x || !Number.isFinite(x.S) || !Number.isFinite(x.C) || x.C < x.S) return null;
  const bas = zaman(x.S), bit = zaman(x.C);
  return { id: x.id, S: x.S, C: x.C, bas, bit: bas.slice(0, 5) === bit.slice(0, 5) ? bit.slice(-5) : bit };
}

// Odaktaki adımın bağlarının öteki ucu: oku odağa gelen çubuk "önceki", odaktan giden "sonraki". Aynı adımın kardeş payları komşu sayılmaz.
export function komsuCubuklar(baglar: readonly AdimBagi[], isler: Readonly<Record<string, KokpitIsi>>, odak: string | null): ReadonlyMap<string, KomsuYonu> {
  const l = new Map<string, KomsuYonu>();
  const x = odak === null ? undefined : isler[odak];
  if (!x) return l;
  const adim = adimKimligi(x);
  for (const b of baglar) {
    if (!bagAdimda(b, isler, adim)) continue;
    const gelen = isler[b.kime] !== undefined && adimKimligi(isler[b.kime]!) === adim;
    const oteki = gelen ? b.kimden : b.kime;
    const y = isler[oteki];
    if (y && adimKimligi(y) !== adim) l.set(oteki, gelen ? 'onceki' : 'sonraki');
  }
  return l;
}

// Okun odaktaki adıma değip değmediği (sipariş kipinde bütün oklar çizilir; odağınkiler öne çıkar).
export const odakOkuMu = (b: AdimBagi, isler: Readonly<Record<string, KokpitIsi>>, odak: string | null): boolean => {
  const x = odak === null ? undefined : isler[odak];
  return x !== undefined && bagAdimda(b, isler, adimKimligi(x));
};
