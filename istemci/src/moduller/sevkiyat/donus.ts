// Dönen aracın sonuç penceresi ve sefer kâğıdı (5104 D5): saf hesaplar. Sonucu sunucudaki iş durumu komutu yazar.
import { duraklaraAyir } from '#paylasilan/sevk-duragi.ts';
import type { GunPlaniCevabi, Is, IsDurumuGovdesi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { agirlikMetni, saatMetni } from './bicim.ts';
import { aracOnayliMi } from './arac-paneli.ts';
import { ilgiliNo, malsizMi, miktarOlcu, parcaAdi } from './isler.ts';

// Sonucu girilecek işler, durak sırasıyla. Yeni sefer açıldıktan sonra sonucu geri alınan eski iş de buradadır; yoksa girilecek yeri kalmazdı.
export function sonucBekleyenler(veri: GunPlaniCevabi, aracId: number, bugun: string): Is[] {
  if (veri.tarih > bugun) return [];
  const rota = veri.rotalar.find((r) => r.aracId === aracId), isler = new Map(veri.isler.map((i) => [i.id, i]));
  const girilen = new Set(veri.sonuclar.filter((s) => s.aracId === aracId).map((s) => s.isId));
  // Bütünü birlikte onaylanmış eski günde yola çıkış yazılmaz, sonuç hemen girilir.
  const simdiki = rota === undefined || (rota.yolaCikis === null && veri.onaylandi === null) ? [] : rota.ogeler.flatMap((o) => ('isId' in o && !girilen.has(o.isId) ? [o.isId] : []));
  const eski = veri.oncekiSeferler.filter((s) => s.aracId === aracId).flatMap((s) => s.isler.filter((i) => i.sonuc === null).map((i) => i.isId));
  return [...new Set([...eski, ...simdiki])].flatMap((id) => { const is = isler.get(id); return is?.durum === 'yolda' ? [is] : []; });
}

// 'tamam', 'bekle' (henüz belli değil, yazılmaz) ya da yapılamama nedeni; 'baska' nedeni elle yazdırır.
export const NEDENLER = ['Kapalıydı', 'Malzeme hazır değildi', 'Vakit yetmedi'] as const;
export interface Sonuc { secim: string; neden: string }
export const ILK_SONUC: Sonuc = { secim: 'tamam', neden: '' };
export const tamamAdi = (is: Pick<Is, 'tur'>, kalemler: readonly SevkiyatIsi[]): string =>
  (kalemler.some(malsizMi) || is.tur === 'aktarma' ? 'Yapıldı' : is.tur === 'alim' ? 'Alındı' : 'Teslim edildi');
export function sonucGovdesi(s: Sonuc, tarih: string): IsDurumuGovdesi | null {
  if (s.secim === 'bekle') return null;
  return s.secim === 'tamam' ? { durum: 'tamamlandi', tarih, not: null } : { durum: 'yapilamadi', tarih, not: s.secim === 'baska' ? s.neden.trim() || null : s.secim };
}
// Kaydedilince geriye kalan işin yeri: siparişsiz malzemenin kabulü kendiliğinden açılmaz, ötekiler Depo işleri'nde bekler.
export function gelenler(yazilan: readonly { is: Is; durum: IsDurumuGovdesi['durum'] }[], kalemleri: (isId: number) => readonly SevkiyatIsi[]): { siparissiz: string[]; kabulBekleyen: number } {
  const alinan = yazilan.filter((y) => y.durum === 'tamamlandi').flatMap((y) => kalemleri(y.is.id)).filter((k) => k.yon === 'gelis');
  return { siparissiz: alinan.filter((k) => k.elleTuru === 'malzeme').map(parcaAdi), kabulBekleyen: alinan.filter((k) => k.asama === 'depoda').length };
}

export interface KagitIsi { id: number; yap: string; mal: string; alt: string | null }
export interface KagitDuragi { anahtar: string; no: number | null; ad: string; adres: string | null; pencere: string | null; varis: string | null; isler: KagitIsi[] }
export interface Kagit { arac: string; sofor: string | null; seferNo: number; cikis: string | null; donus: string | null; onayli: boolean; duraklar: KagitDuragi[] }

const araligi = (bas: string | null, son: string | null): string | null => (bas !== null && son !== null ? `${bas}-${son}` : bas !== null ? `${bas} sonrası` : son !== null ? `${son} öncesi` : null);
// Şoförün elindeki kâğıt: maliyet ve kimlik no yazmaz.
export function seferKagidi(veri: GunPlaniCevabi, aracId: number, kalemleri: (isId: number) => readonly SevkiyatIsi[]): Kagit | null {
  const arac = veri.araclar.find((a) => a.id === aracId), rota = veri.rotalar.find((r) => r.aracId === aracId);
  if (arac === undefined || rota === undefined) return null;
  const isler = new Map(veri.isler.map((i) => [i.id, i])), noktalar = new Map(veri.noktalar.map((n) => [n.id, n])), hesap = rota.hesap;
  const varislar = new Map((hesap?.duraklar ?? []).flatMap((d) => (d.isId === null ? [] : [[`${String(d.isId)}:${String(d.alis)}`, d.varis] as const])));
  const donusler = (hesap?.duraklar ?? []).filter((d) => d.isId === null);
  const isSatirlari = (is: Is, alis: boolean): KagitIsi[] => {
    const kalemler = kalemleri(is.id), malsiz = kalemler.some(malsizMi);
    const ortak = [is.belgeNo === null ? null : `İrsaliye ${is.belgeNo}`, malsiz ? null : agirlikMetni(is.agirlikKilogram)];
    const yap = kalemler.some((k) => k.elleTuru === 'arac') ? 'Yap' : alis ? 'Al' : 'Bırak';
    if (kalemler.length === 0) return [{ id: is.id, yap, mal: is.aciklama ?? 'Açıklaması yazılmamış iş', alt: ortak.filter(Boolean).join(' · ') || null }];
    return kalemler.map((k, n) => ({
      id: is.id, yap, mal: [parcaAdi(k), k.malzemeAd === null ? null : k.aciklama, miktarOlcu(k)].filter(Boolean).join(' · '),
      alt: [ilgiliNo(k), ...(n === 0 ? ortak : [])].filter(Boolean).join(' · ') || null,
    }));
  };
  const duraklar = duraklaraAyir(rota.ogeler, isler).map((d, i) => {
    const ilk = d.siralar[0]!, [is] = d.isler, nokta = noktalar.get(d.noktaId ?? -1);
    const varis = rota.onaySaatleri?.[ilk]?.varis ?? (is === undefined ? undefined : varislar.get(`${String(is.id)}:${String(d.alis)}`));
    const pencereler = [...new Set(d.isler.flatMap((x) => (d.alis ? araligi(x.alisEnErken, x.alisEnGec) : araligi(x.birakisEnErken, x.birakisEnGec)) ?? []))];
    return { sira: ilk, durak: { anahtar: d.anahtar, no: i + 1, ad: nokta?.ad ?? '?', adres: nokta?.adres ?? null, pencere: pencereler.join(', ') || null, varis: varis === undefined ? null : saatMetni(varis), isler: d.isler.flatMap((x) => isSatirlari(x, d.alis)) } };
  });
  const araDonusler = rota.ogeler.flatMap((o, sira) => ('araDonus' in o ? [sira] : [])).map((sira, i) => ({
    sira, durak: { anahtar: `donus-${String(sira)}`, no: null, ad: 'Fabrikaya dönüş, yeniden yükleme', adres: null, pencere: null, varis: donusler[i] === undefined ? null : saatMetni(donusler[i].varis), isler: [] as KagitIsi[] },
  }));
  return {
    arac: [arac.ad, arac.plaka].filter(Boolean).join(' · '), sofor: rota.sofor?.ad ?? null, seferNo: rota.seferNo, onayli: aracOnayliMi(veri, aracId),
    cikis: rota.cikisSaati ?? (hesap?.seferler[0] === undefined ? null : saatMetni(hesap.seferler[0].cikis)), donus: hesap === null ? null : saatMetni(hesap.donus),
    duraklar: [...duraklar, ...araDonusler].sort((a, b) => a.sira - b.sira).map((x) => x.durak),
  };
}
