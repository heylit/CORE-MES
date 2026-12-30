// Yeni teklifin ve teklif düzenlemenin özeti (5502). Tutar ön hesaptır ve KDV hariçtir; fiyat yetkisi olmayan tutar görmez.
import type { FormOzeti, FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import type { AlanHatalari } from '../../ortak/veri/form.ts';
import { miktarMetni, paraMetni, sayiGirdisi } from './gorunum.ts';

interface Girdiler {
  d: { firma: { ad: string } | null; baslik: string; iskontoOrani: string };
  kalemSayisi: number;
  fiyatsiz: number;
  // Formun kendi denetimi; kalem alanları `satirlar.<sıra>.` ile başlar, kalanı koşullarındır.
  hatalar: AlanHatalari;
  tutar: { toplam: string | null; iskontolu: string | null };
  paraBirimi: string;
  fiyatli: boolean;
  // Verilmiş teklif düzenlenirken son sürümün numarası ve ona göre değişenler.
  duzenleme: { surumNo: string; degisen: readonly string[] } | null;
}

const ILK_ALANLAR = ['firma', 'baslik'];
const KOSUL_ADI: Record<string, string> = { paraBirimi: 'Para birimi', iskontoOrani: 'İskonto', kdvOrani: 'KDV', teslimGun: 'Teslim süresi', terminTarihi: 'Termin', gecerlilik: 'Geçerlilik', gerekce: 'Gerekçe' };
const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());

export function teklifFormuOzeti({ d, kalemSayisi, fiyatsiz, hatalar, tutar, paraBirimi, fiyatli, duzenleme }: Girdiler): FormOzeti {
  const eksik = new Set(Object.keys(hatalar).flatMap((a) => /^satirlar\.(\d+)\./.exec(a)?.[1] ?? [])).size;
  const kalem = `${String(kalemSayisi)} kalem`;
  const kosullar = [...new Set(Object.keys(hatalar).filter((a) => !a.startsWith('satirlar.') && !ILK_ALANLAR.includes(a)).map((a) => KOSUL_ADI[a] ?? 'Ödeme'))];
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Müşteri', deger: d.firma === null ? null : kisaFirmaAdi(d.firma.ad), zorunlu: true, git: 'firma' },
    { ad: 'Konu', deger: bosNull(d.baslik), zorunlu: true, git: 'konu' },
    { ad: eksik > 0 && kalemSayisi > 1 ? `Kalemler (${String(kalemSayisi - eksik)}/${String(kalemSayisi)} tamam)` : 'Kalemler', deger: eksik > 0 ? null : kalem, zorunlu: true, git: 'kalemler' },
    ...kosullar.map((ad) => ({ ad, deger: null, zorunlu: true, git: ad === 'Para birimi' ? 'para-birimi' : 'kosullar' })),
    ...(fiyatli && tutar.toplam !== null && tutar.toplam !== tutar.iskontolu ? [{ ad: 'İskontosuz tutar', deger: paraMetni(tutar.toplam, paraBirimi), yon: 'ayni' as const }] : []),
  ];
  if (!fiyatli) return { baslik: 'Yeni teklif talebi', sonuc: kalem, satirlar };
  const fiyatNotu = fiyatsiz === 0 ? null
    : duzenleme === null ? `${String(fiyatsiz)} kalem fiyatsız: yalnız talep açılır.` : `${String(fiyatsiz)} kalemin birim fiyatı yok; fiyat girilince sürüm verilir.`;
  const iskonto = miktarMetni(sayiGirdisi(d.iskontoOrani) || '0');
  const degisen = duzenleme === null ? null : duzenleme.degisen.length === 0 ? `Sürüm ${duzenleme.surumNo} ile aynı.` : `${duzenleme.degisen.join(', ')}.`;
  return {
    baslik: 'Teklif tutarı',
    sonuc: tutar.iskontolu === null ? 'Tutar yok' : paraMetni(tutar.iskontolu, paraBirimi),
    // Fark penceresi KDV dahil toplamı yazar; hangi tutar olduğu okunmazsa iki sayı çelişiyor görünür.
    not: [...(tutar.iskontolu === null ? [] : [iskonto === '0' ? 'KDV hariç.' : `%${iskonto} iskontolu, KDV hariç.`]), fiyatNotu, degisen].filter((x) => x !== null).join(' '),
    satirlar,
  };
}
