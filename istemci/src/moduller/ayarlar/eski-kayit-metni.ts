import type { EskiKayitSatiri, EskiKayitTuru } from '#paylasilan/sozlesme/stok-eski-kayit.ts';

export const TUR_ADI: Readonly<Record<EskiKayitTuru, string>> = { fason: 'Fason teslimi', urun: 'Erken çıkan ürün' };
export const TUR_ACIKLAMASI: Readonly<Record<EskiKayitTuru, string>> = {
  fason: 'Fasondan dönen parça siparişe adet yerine stok miktarıyla (kg) yazılmış.',
  urun: 'Emir bitmeden çıkan ürün siparişe bütün adediyle yazılmış; kalan parça sevke bırakılamıyor.',
};
const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 4 });
const birimli = (m: string, birim: string | null): string => (birim === null ? m : `${m} ${birim}`);
export const miktarMetni = (m: string, birim: string | null): string => birimli(SAYI.format(Number(m)), birim);

// Miktar en çok dört ondalıktır; tam sayıyla toplanır.
const onBinde = (m: string): number => Math.round(Number(m) * 10_000);
const metin = (n: number): string => SAYI.format(n / 10_000);

// Düzeltmenin sipariş ve sevk sonucu. Aynı sipariş kaleminden seçilen satırlar birlikte sayılır: tek tek yazılan sonuçlar toplamı tutmaz.
export function duzelinceNe(satir: EskiKayitSatiri, secim: readonly EskiKayitSatiri[] = [satir]): string {
  if (satir.siparis === null) {
    const cikan = `Çıkan ${miktarMetni(satir.dogru ?? satir.simdi, null)} olur`;
    return satir.kalan === null ? `${cikan}.` : `${cikan}, kalan ${miktarMetni(satir.kalan, satir.birim)} sevke bırakılabilir.`;
  }
  const { satirId, miktar, teslim } = satir.siparis;
  const once = onBinde(teslim), siparis = onBinde(miktar);
  const sonra = secim.reduce((t, k) => (k.siparis?.satirId === satirId && k.dogru !== null ? t - onBinde(k.simdi) + onBinde(k.dogru) : t), once);
  const durum = satir.kapali || (once >= siparis) === (sonra >= siparis) ? '' : sonra >= siparis ? ', sipariş tamamlanır' : ', sipariş yeniden açılır';
  return `Siparişte teslim ${metin(once)} yerine ${metin(sonra)} / ${metin(siparis)} olur${durum}.`;
}

export function paraEtkisi(satir: EskiKayitSatiri): string | null {
  if (satir.siparis === null) return null;
  const parcalar = [
    ...(satir.kapali ? ['Siparişin kalanı kapatılmış: ödeme planı ve tedarikçi alacağı yeni teslime göre değişir.'] : []),
    ...(satir.faturali ? ['Tedarikçi faturası bağlı: fatura değişmez, teslimle farkı kalabilir.'] : []),
  ];
  return parcalar.length === 0 ? null : parcalar.join(' ');
}
