import type { SATIR_EN_COK as SOZLESME_SINIRI } from '#paylasilan/sozlesme/siparisler.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { sayiHatasi } from './gorunum.ts';

// Sözleşmedeki sınırla aynı; değer değişirse tip denetimi düşer.
const SATIR_EN_COK: typeof SOZLESME_SINIRI = 200;
export const YAPISTIRMA_IPUCU = 'Excel\'den satırları kod kutusuna yapıştırın: kod, miktar, birim fiyat.';

export interface YapistirilanKalem { kod: string; miktar: string; fiyat: string }

const PARA_IMLERI: Readonly<Record<string, readonly string[]>> = { TRY: ['₺', 'TL', 'TRY'], EUR: ['€', 'EUR'], USD: ['$', 'USD'], GBP: ['£', 'GBP'] };
const BOSLUK = /[\s\u00a0\u202f]+/g;

// Excel hücresi "₺1.250,50" biçiminde kopyalanır. Yalnız formun kendi para birimi silinir: başka birimle yapıştırılan fiyat
// sayı sayılmaz, kaydetmeden işaretlenir.
function fiyatMetni(hucre: string, paraBirimi: string | null): string {
  const t = hucre.replace(BOSLUK, '');
  const im = (paraBirimi === null ? [] : PARA_IMLERI[paraBirimi] ?? [paraBirimi]).find((x) => t.startsWith(x) || t.endsWith(x));
  return im === undefined ? t : t.startsWith(im) ? t.slice(im.length) : t.slice(0, -im.length);
}

// Başka para birimiyle yazılan fiyatta "yalnız rakam yazın" demek yetmez: birim silinip tutar formun biriminde kaydedilir.
export function fiyatHatasi(v: string, paraBirimi: string): string | undefined {
  const t = v.trim().toUpperCase();
  const yazilan = Object.keys(PARA_IMLERI).find((pb) => PARA_IMLERI[pb]?.some((im) => t.startsWith(im) || t.endsWith(im)));
  return yazilan === undefined || yazilan === paraBirimi ? sayiHatasi(v) : `Fiyat ${yazilan}, form ${paraBirimi}; tutarı ${paraBirimi} olarak yazın.`;
}

// "1,250" Türkçe Excel'de bir virgül yirmi beş, İngilizcede bin iki yüz ellidir. Tabloda virgülün ondalık olduğunu gösteren başka
// sayı yoksa noktalı yazılır: form belirsiz sayı diye sorar, bin kat yanlış miktar sessizce geçmez.
const BINLIK_OLABILIR = /^[1-9]\d{0,2}(,\d{3})+$/;
const ONDALIK_VIRGUL = /^0,\d|\.\d{3},\d|^\d+,(\d{1,2}|\d{4,})$/;
const sorulacakYaz = (v: string): string => (BINLIK_OLABILIR.test(v) ? v.replaceAll(',', '.') : v);

// Kod, miktar, birim fiyat sütunları; tek hücre olağan yapıştırmadır (null). Boş satır kalem açmaz.
export function yapistirilanKalemler(metin: string, paraBirimi: string | null): YapistirilanKalem[] | null {
  if (!/[\t\r\n]/.test(metin.trim())) return null;
  const kalemler = metin.split(/\r\n|\r|\n/)
    .map((satir) => satir.split('\t'))
    .map(([kod = '', miktar = '', fiyat = '']) => ({ kod: kod.trim(), miktar: miktar.replace(BOSLUK, ''), fiyat: fiyatMetni(fiyat, paraBirimi) }))
    .filter((k) => k.kod !== '' || k.miktar !== '' || k.fiyat !== '');
  if (kalemler.some((k) => ONDALIK_VIRGUL.test(k.miktar) || ONDALIK_VIRGUL.test(k.fiyat))) return kalemler;
  return kalemler.map((k) => ({ ...k, miktar: sorulacakYaz(k.miktar), fiyat: sorulacakYaz(k.fiyat) }));
}

interface Girdiler<S> {
  satirlar: S[];
  yaz: (satirlar: S[]) => void;
  bosMu: (i: number) => boolean;
  kur: (k: YapistirilanKalem) => S;
  paraBirimi: string | null;
  // Yerleşen ilk kalemin sırası: odak oraya geçer.
  yerlesti: (i: number) => void;
}

// Kod kutusuna yapıştırılan tablo kalem olur. Boş kalemin yerine, dolu kalemin altına girer; dolu kalem ezilmez. Sınırı aşan
// yapıştırma hiç işlenmez: yarısı alınan listede hangi satırın kaldığı fark edilmez.
export function useKalemYapistirma<S>({ satirlar, yaz, bosMu, kur, paraBirimi, yerlesti }: Girdiler<S>): (i: number) => (metin: string) => boolean {
  const { bildir } = useBildirim();
  return (i) => (metin) => {
    const yeni = yapistirilanKalemler(metin, paraBirimi);
    if (yeni === null) return false;
    if (yeni.length === 0) return true;
    const bas = bosMu(i) ? i : i + 1;
    const sonuc = [...satirlar.slice(0, bas), ...yeni.map(kur), ...satirlar.slice(i + 1)];
    if (sonuc.length > SATIR_EN_COK) {
      bildir('hata', `En çok ${String(SATIR_EN_COK)} kalem olabilir; yapıştırılan ${String(yeni.length)} satırla ${String(sonuc.length)} oluyor. Hiçbiri eklenmedi.`);
      return true;
    }
    yerlesti(bas);
    yaz(sonuc);
    bildir('tamam', `${String(yeni.length)} kalem yapıştırıldı.`);
    return true;
  };
}
