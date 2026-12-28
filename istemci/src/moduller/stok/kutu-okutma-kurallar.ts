import type { Komut } from '#paylasilan/kod-sozlugu.ts';
import type { OkutCozCevabi, OkutYeri, TeslimYeri } from '#paylasilan/sozlesme/stok.ts';
import type { KontrolSatiri } from './kontrol-kurallar.ts';
import { DEPO_RAFA_KOYSUN } from './son-adim-yeri.ts';

// Onay kutusu açıkken okutulan kod (4868). Onay ikinci okutmadır ama aynı etiketin tekrarı değil, malzemenin gideceği yerin etiketidir: kamera
// aynı kodu yeniden okur, tetik çift basılır; tekrar onay sayılsa istemeden kayıt olurdu. Saf: ne yazar ne okur.
export type OnaySatiri = Pick<KontrolSatiri, 'anahtar' | 'ad' | 'nereye' | 'hedefYer'>;
export type YerKarari = { tur: 'onayla'; anahtarlar: ReadonlySet<string> } | { tur: 'yanlis'; ileti: string };

export const yerEtiketi = (y: OkutYeri): string => y.ad ?? y.kod;
export const ayniYer = (h: TeslimYeri | null | undefined, y: Pick<OkutYeri, 'istasyonId' | 'konumId'>): boolean =>
  h == null ? false : 'istasyonId' in h ? h.istasyonId === y.istasyonId : h.konumId === y.konumId;
const YER_SECILMEDI = 'Kaydedilmedi: önce nereye gideceğini seç.';
const tekil = (l: readonly string[]): string => [...new Set(l)].join(', ');

// Yer etiketi yalnız hedefi o yer olan satırları onaylar; hiçbiri değilse doğru yer söylenir.
export function yerKarari(yer: OkutYeri, satirlar: readonly OnaySatiri[]): YerKarari {
  const uyan = satirlar.filter((x) => ayniYer(x.hedefYer, yer));
  if (uyan.length > 0) return { tur: 'onayla', anahtarlar: new Set(uyan.map((x) => x.anahtar)) };
  const yerli = satirlar.filter((x) => x.hedefYer != null);
  if (yerli.length === 0) return { tur: 'yanlis', ileti: YER_SECILMEDI };
  return { tur: 'yanlis', ileti: `Kaydedilmedi: ${yerEtiketi(yer)} yanlış yer. Gideceği yer: ${tekil(yerli.map((x) => x.nereye))}.` };
}

// EVET kartı yeri göstermez; malzeme zaten bu istasyona geliyorsa onaylar, başka yere gidiyorsa o yerin etiketi okutulur.
export type KomutKarari = 'onayla' | 'kapat' | { ileti: string };
export function kutuKomutu(k: Komut, satirlar: readonly OnaySatiri[], istasyonId: number | null): KomutKarari {
  if (k.ad === 'VAZGEC') return 'kapat';
  if (k.ad !== 'EVET') return { ileti: 'Bu kutuda bu komut yok; EVET ya da VAZGEÇ okut.' };
  if (satirlar.some((x) => x.hedefYer == null)) return { ileti: YER_SECILMEDI };
  const baska = satirlar.filter((x) => istasyonId === null || !ayniYer(x.hedefYer, { istasyonId, konumId: 0 }));
  return baska.length === 0 ? 'onayla' : { ileti: `Kaydedilmedi: EVET kartı yeri göstermez. ${tekil(baska.map((x) => x.nereye))} etiketini okut ya da düğmeye bas.` };
}

// Kutunun altındaki tek satırlık yol: hangi etiket onaylar.
export function onayIpucu(satirlar: readonly OnaySatiri[]): string | null {
  const yerler = [...new Set(satirlar.filter((x) => x.hedefYer != null).map((x) => x.nereye))];
  if (yerler.length === 0) return null;
  // Depo girişinin çalışana gösterilen bir etiketi yok; yerini depocu seçer.
  if (yerler.length === 1 && yerler[0] === DEPO_RAFA_KOYSUN) return 'Onay: düğmeye bas.';
  return yerler.length === 1 ? `Onay: düğmeye bas ya da ${yerler[0]!} yer etiketini okut.` : 'Onay: düğmeye bas ya da gideceği yerin etiketini okut; yalnız oraya gidenler kaydedilir.';
}

// Kutu kapalıyken yer etiketi ya da komut kartı tek başına bir şey yapmaz.
export const ONCE_MALZEME = 'Önce malzeme etiketini okut; bu etiket yalnız onaylar.';

// Yer ve malzeme dışındaki kod kutuya girmez; neden girmediği yazılır.
export function kutuyaGirmez(c: OkutCozCevabi): string {
  if (c.tur === 'raf') return 'Kaydedilmedi: raf değil, gözün etiketini okut.';
  return c.tur === 'bilinmiyor' ? 'Bu kod tanınmadı; işlenmedi.' : 'Kaydedilmedi: bu etiket bu kutuya ait değil.';
}
