// 4839, 4726: yanlış yazılmış eski kayıtların tanınması. Saf; veritabanı ve saat yok. Ölçütte tarih yoktur: kayıtta hatanın düzeldiği günden
// öncesini ayıran iz bulunmaz.
import type { EskiKayitDuzeltGovdesi, EskiKayitSatiri } from '#paylasilan/sozlesme/stok-eski-kayit.ts';

export const ESKI_KAYIT_DEGISTI = 'Seçilen kayıtlardan bazıları bu arada değişti; hiçbiri düzeltilmedi. Listeye yeniden bakın.';
export const ELLE = {
  esBelirsiz: 'Dönen adet bu mal kabulle kesin eşleşmiyor.',
  birimYok: 'Dönen parçanın birimi siparişin birimine çevrilemiyor.',
  degistirilmis: 'Teslim sonradan değiştirilmiş.',
  siparisDurumu: 'Siparişin durumu teslim değişikliğine kapalı.',
  ayriliyor: 'Sipariş grubundan ayrılıyor.',
  hareketYok: 'Çıkışın stok hareketi yok; kaç adet çıktığı bilinmiyor.',
  faturali: (nolar: readonly string[]): string => `Sevk faturalanmış (${nolar.join(', ')}); önce faturayı iptal edin ya da iade kesin.`,
  emirAcik: 'Emir yeniden açılmış; bitince kendiliğinden düzelir.',
  saglamYok: 'Emrin sağlam adedi yazılmamış.',
} as const;

const ayniBirim = (a: string, b: string | null): boolean => a.trim().toLocaleLowerCase('tr-TR') === (b ?? '').trim().toLocaleLowerCase('tr-TR');
// Miktarlar en çok dört hanelidir (numeric(18,4)); metin biçimi ("5" ile "5.0000") karşılaştırmayı etkilemez.
export function onBinde(m: string): bigint {
  const [tam = '0', kesir = ''] = m.split('.');
  return BigInt(tam) * 10000n + BigInt(kesir.padEnd(4, '0').slice(0, 4));
}
export const ayniMiktar = (a: string, b: string): boolean => onBinde(a) === onBinde(b);
export const sadeMiktar = (m: string): string => (m.includes('.') ? m.replace(/\.?0+$/, '') : m);

// Fason teslimi: siparişe yazılan, stok miktarının kendisiyse ve sipariş başka birimdeyse yanlıştır. Doğrusu bilinmeyen satır da gelir (elle).
export interface FasonTeslimi {
  siparisBirimi: string; stokBirimi: string | null; stokMiktari: string; net: string; stokNet: string; kayitSayisi: number;
  adetBiliniyor: boolean; dogru: string | null; talepDurumu: string; ayriliyor: boolean;
}
export function fasonTeslimiKarari(t: FasonTeslimi): { dogru: string | null; elleNedeni: string | null } | null {
  if (ayniBirim(t.siparisBirimi, t.stokBirimi) || !ayniMiktar(t.net, t.stokNet)) return null;
  if (t.adetBiliniyor && t.dogru !== null && ayniMiktar(t.net, t.dogru)) return null;
  const elle = !t.adetBiliniyor ? ELLE.esBelirsiz : t.dogru === null ? ELLE.birimYok
    : t.kayitSayisi !== 1 || !ayniMiktar(t.stokNet, t.stokMiktari) ? ELLE.degistirilmis
    : t.talepDurumu !== 'siparis_verildi' ? ELLE.siparisDurumu : t.ayriliyor ? ELLE.ayriliyor : null;
  return { dogru: t.adetBiliniyor ? t.dogru : null, elleNedeni: elle };
}

// Dönüş kaydı ile mal kabul aynı işlemde yazılır: dönüşün anı belgeninkinden az sonradır. Yazan işlemin izi satır sonradan değişince (siparişe
// bağlanınca) kaybolur; o zaman aynı işin bu aralıktaki dönüşleri belgedeki satırlarıyla birebir sayıdaysa sırayla eşlenir, değilse null.
const AYNI_ISLEM_MS = 60_000;
export function donusunAdediZamanla(
  satir: { zaman: string; isSirasi: number; isSatirSayisi: number }, belgeZamanlari: readonly string[], donusler: readonly { zaman: string; adet: number }[],
): number | null {
  const bas = Date.parse(satir.zaman);
  const sonraki = Math.min(bas + AYNI_ISLEM_MS, ...belgeZamanlari.map((z) => Date.parse(z)).filter((z) => z > bas));
  const l = donusler.filter((d) => { const z = Date.parse(d.zaman); return z >= bas && z < sonraki; });
  return l.length === satir.isSatirSayisi ? l[satir.isSirasi]?.adet ?? null : null;
}

// Erken çıkan ürün: kalemin adedi stoktan çıkandan büyükse yanlıştır. Hareketi olmayan çıkış yalnız erken çıkışsa şüphelidir: olağan çıkış
// emrin bütün sağlamını taşır.
export interface CikanKalem { adet: string; cikan: string | null; erken: boolean; stokIzlenir: boolean; emirBitti: boolean; saglam: number | null; faturaNolari: readonly string[] }
export function cikanKalemKarari(k: CikanKalem): { dogru: string | null; elleNedeni: string | null } | null {
  if (k.cikan === null) return k.erken && k.stokIzlenir ? { dogru: null, elleNedeni: ELLE.hareketYok } : null;
  if (onBinde(k.adet) <= onBinde(k.cikan)) return null;
  const elle = k.faturaNolari.length > 0 ? ELLE.faturali(k.faturaNolari) : !k.emirBitti ? ELLE.emirAcik : k.saglam === null ? ELLE.saglamYok : null;
  return { dogru: k.cikan, elleNedeni: elle };
}

// Seçilen satırlardan, sunucunun şimdi kurduğu listeyle uyuşmayanlar.
export function degisenKayitlar(secim: EskiKayitDuzeltGovdesi['satirlar'], simdiki: ReadonlyMap<string, EskiKayitSatiri>): EskiKayitDuzeltGovdesi['satirlar'] {
  return secim.filter((s) => {
    const k = simdiki.get(`${s.tur}:${String(s.kimlik)}`);
    return k === undefined || k.elleNedeni !== null || k.dogru === null || !ayniMiktar(k.simdi, s.simdi) || !ayniMiktar(k.dogru, s.dogru);
  });
}
