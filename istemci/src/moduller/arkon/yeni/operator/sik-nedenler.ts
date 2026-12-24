import type { SikNedenlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Hatalı ve Durdur pencerelerinde istasyonun sık seçilen nedenleri öne gelir; kalanı "Diğer nedenler" altındadır, hiçbir neden kaybolmaz.
const SIK_NEDEN_SAYISI = 5;
// Birkaç kayıt sıklık göstermez: bu adedin altında liste bölünmez.
const EN_AZ_KAYIT = 5;

type NedenSayimi = SikNedenlerCevabi['durus'];
interface Neden { code: string; l: string; active?: boolean | undefined }

// sayim null: okunmadı ya da okunamadı. Bölünmeyecek listede null döner, pencere bütün nedenleri gösterir.
export function sikNedenleriAyir<T extends Neden>(nedenler: readonly T[], sayim: NedenSayimi | null): { sik: T[]; diger: T[] } | null {
  const kayit = new Map(sayim?.map((s) => [s.kod, s.kayit]));
  const adet = (n: T): number => kayit.get(n.code) ?? 0;
  const etkin = nedenler.filter((n) => n.active !== false);
  const secilen = etkin.filter((n) => adet(n) > 0);
  if (secilen.reduce((t, n) => t + adet(n), 0) < EN_AZ_KAYIT) return null;
  const sik = secilen.sort((a, b) => adet(b) - adet(a) || a.l.localeCompare(b.l, 'tr')).slice(0, SIK_NEDEN_SAYISI);
  const diger = etkin.filter((n) => !sik.includes(n));
  return diger.length === 0 ? null : { sik, diger };
}
