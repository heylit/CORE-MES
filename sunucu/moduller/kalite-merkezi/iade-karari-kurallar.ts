import type { OnaySonucu } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import type { KmIadeKarari, KmIadeKararSatiri, KmGirisKarari } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { type GirisDurumu, girisDurumu, UYGUNSUZLUK_KAPALI } from './kurallar.ts';

// Müşteri iadesinin hatalı adedi (4892): karar adet adet verilir, kalan bekler. Yeniden işlenen adet yeniden kontrol edilene kadar iade
// kapanmaz; hatalı çıkanı yeniden karar bekler.
export type IadeKararSatiri = Pick<KmIadeKararSatiri, 'asama' | 'karar' | 'miktar' | 'saglam' | 'hatali' | 'not' | 'irsaliyeNo'>;
const binde = (m: string | null): bigint => {
  const p = /^(\d+)(?:\.(\d{1,3})\d*)?$/.exec((m ?? '0').trim());
  if (!p) throw new Error(`Miktar biçimi geçersiz: ${String(m)}`);
  return BigInt(p[1]!) * 1000n + BigInt((p[2] ?? '').padEnd(3, '0'));
};
export const miktarYaz = (b: bigint): string => {
  const kesir = (b % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${String(b / 1000n)}${kesir ? `.${kesir}` : ''}`;
};
const topla = (l: readonly (string | null)[]): bigint => l.reduce((t, x) => t + binde(x), 0n);
export const hataliToplami = (l: readonly (string | null)[]): string => miktarYaz(topla(l));

export function iadeKarariDurumu(hatali: string | null, satirlar: readonly IadeKararSatiri[]): { bekleyen: string; yenidenIslenen: string; bitti: boolean } {
  const kararlar = satirlar.filter((s) => s.asama === 'karar'), kontroller = satirlar.filter((s) => s.asama === 'yeniden_kontrol');
  const bekleyen = binde(hatali) + topla(kontroller.map((s) => s.hatali)) - topla(kararlar.map((s) => s.miktar));
  const islenen = topla(kararlar.filter((s) => s.karar === 'yeniden_isle').map((s) => s.miktar)) - topla(kontroller.flatMap((s) => [s.saglam, s.hatali]));
  return { bekleyen: miktarYaz(bekleyen), yenidenIslenen: miktarYaz(islenen), bitti: bekleyen === 0n && islenen === 0n };
}

export const iadeKarariAsimi = (miktarlar: readonly string[], bekleyen: string): string | null => {
  const toplam = topla(miktarlar);
  return toplam > binde(bekleyen) ? `Karar verilen ${miktarYaz(toplam)}, kararı bekleyen ${bekleyen} miktarı aşıyor.` : null;
};
export function yenidenKontrolEngeli(saglam: string, hatali: string, islenen: string): string | null {
  const toplam = binde(saglam) + binde(hatali);
  if (toplam <= 0n) return 'Sağlam ya da hatalı miktarı girin.';
  return toplam > binde(islenen) ? `Kontrol edilen ${miktarYaz(toplam)}, yeniden işlenen ${islenen} miktarı aşıyor.` : null;
}

export const IADE_KARARI_ADI: Readonly<Record<KmIadeKarari, string>> = {
  kabul: 'Olduğu gibi kabul', sartli_kabul: 'Şartlı kabul', yeniden_isle: 'Yeniden işle', hurda: 'Hurda', geri_gonder: 'Müşteriye geri gönder',
};
// Yeniden işlenip yine hatalı çıkan adet o karardan düşer: sonraki kararıyla sayılır.
const AGIRLIK: readonly KmIadeKarari[] = ['geri_gonder', 'hurda', 'yeniden_isle', 'sartli_kabul', 'kabul'];
export function iadeKararToplamlari(satirlar: readonly IadeKararSatiri[]): { karar: KmIadeKarari; miktar: string }[] {
  const donen = topla(satirlar.map((s) => s.hatali));
  return AGIRLIK.map((karar) => ({ karar, b: topla(satirlar.filter((s) => s.karar === karar).map((s) => s.miktar)) - (karar === 'yeniden_isle' ? donen : 0n) }))
    .filter((x) => x.b > 0n).map((x) => ({ karar: x.karar, miktar: miktarYaz(x.b) }));
}
export const iadeKararMetni = (satirlar: readonly IadeKararSatiri[], birim: string | null): string =>
  iadeKararToplamlari(satirlar).map((x) => `${x.miktar.replace('.', ',')} ${birim ?? 'adet'} ${IADE_KARARI_ADI[x.karar].toLocaleLowerCase('tr-TR')}`).join(', ');

// Uygunsuzluk kaydında tek karar alanı vardır: en çok adedin kararı yazılır, eşitlikte ağır olan; tümü gerekçede satır satır durur.
export function iadeMrbKarari(satirlar: readonly IadeKararSatiri[]): string {
  const [ilk, ...oteki] = iadeKararToplamlari(satirlar);
  if (ilk === undefined) return 'Karar bekliyor';
  return IADE_KARARI_ADI[oteki.reduce((en, x) => (binde(x.miktar) > binde(en.miktar) ? x : en), ilk).karar];
}

// Lotun etiketinde ve listede üç değerli karar okunur: depoda kalan parçanın kararı öndedir (şartlı, sonra olduğu gibi kabul ve yeniden
// işlenen), yoksa parça çıkmıştır.
export function iadeKararOzeti(satirlar: readonly IadeKararSatiri[]): { karar: KmGirisKarari; miktar: string; not: string | null } | null {
  const toplam = iadeKararToplamlari(satirlar);
  if (toplam.length === 0) return null;
  const notu = (k: readonly KmIadeKarari[]): string | null => [...new Set(satirlar.flatMap((s) => (s.karar !== null && k.includes(s.karar) && s.not !== null ? [s.not] : [])))].join(' · ') || null;
  const sec = (k: readonly KmIadeKarari[]) => toplam.filter((x) => k.includes(x.karar));
  for (const [karar, kapsam] of [['sartli_kabul', ['sartli_kabul']], ['kabul', ['kabul', 'yeniden_isle']], ['red', ['hurda', 'geri_gonder']]] as const) {
    const l = sec(kapsam);
    if (l.length > 0) return { karar, miktar: miktarYaz(topla(l.map((x) => x.miktar))), not: notu(kapsam) };
  }
  return null;
}

// Onay geçmişinin sonucu (4455). Yeniden işlenip sağlam çıkan adet depoda kalır, kabuldür; kabul ve ret birlikteyse tek söz yoktur.
export function iadeOnaySonucu(satirlar: readonly IadeKararSatiri[]): OnaySonucu {
  const redler = iadeKararToplamlari(satirlar).map((x) => x.karar === 'hurda' || x.karar === 'geri_gonder');
  if (redler.length === 0 || new Set(redler).size > 1) return 'kapandi';
  return redler[0] ? 'reddedildi' : 'onaylandi';
}

const metin = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const ekle = (onceki: unknown, ek: string): string => [metin(onceki), ek].filter((x) => x !== '').join('\n');
// Karar ve yeniden kontrol uygunsuzluk kaydını sürdürür. Bekleyen kalmayınca kayıt kapanır; kişi kayda lot ya da emir yazdıysa kayıt
// depodaki başka parçayı da tutuyordur, açık kalır.
export function iadeNcrSurdur(
  onceki: Record<string, unknown>, satirlar: readonly IadeKararSatiri[], g: { ek: string; ciddiyet: string | null; bitti: boolean; hatali: string },
): Record<string, unknown> {
  const kapanir = g.bitti && metin(onceki.lot) === '' && metin(onceki.emir) === '';
  return {
    ...onceki, ...(g.ciddiyet === null ? {} : { ciddiyet: g.ciddiyet }), mrb: iadeMrbKarari(satirlar), mrbGerekce: ekle(onceki.mrbGerekce, g.ek), miktar: Number(g.hatali),
    ...(kapanir ? { durum: UYGUNSUZLUK_KAPALI } : {}),
  };
}
export const kararSatiriMetni = (s: Pick<IadeKararSatiri, 'karar' | 'miktar' | 'irsaliyeNo' | 'not'>, birim: string | null): string =>
  `${(s.miktar ?? '0').replace('.', ',')} ${birim ?? 'adet'} ${IADE_KARARI_ADI[s.karar!].toLocaleLowerCase('tr-TR')}${s.irsaliyeNo === null ? '' : ` (irsaliye ${s.irsaliyeNo})`}: ${s.not ?? ''}`;

// Giriş kontrolünün hâli ve son kararı. Adetli karardan önce kapanmış iadenin tek kararı durur.
export function girisSonucu<K extends object, A extends IadeKararSatiri>(iade: boolean, gkk: { hataliMiktar: string | null } | null, tekKarar: K | null, adetli: readonly A[]): {
  durum: GirisDurumu; iadeDurumu: ReturnType<typeof iadeKarariDurumu> | null; adetliKarar: { ozet: NonNullable<ReturnType<typeof iadeKararOzeti>>; son: A } | null;
} {
  const iadeDurumu = iade && gkk !== null && tekKarar === null ? iadeKarariDurumu(gkk.hataliMiktar, adetli) : null;
  if (iadeDurumu === null) return { durum: girisDurumu(gkk, tekKarar), iadeDurumu, adetliKarar: null };
  const son = adetli.at(-1), ozet = iadeDurumu.bitti ? iadeKararOzeti(adetli) : null;
  return { durum: iadeDurumu.bitti ? 'kapandi' : 'karar_bekliyor', iadeDurumu, adetliKarar: ozet === null || son === undefined ? null : { ozet, son } };
}
