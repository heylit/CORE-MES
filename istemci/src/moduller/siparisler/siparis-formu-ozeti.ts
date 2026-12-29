// Sipariş formunun özeti (5502): yazılması gerekenler, tutar ve eksik olanın yeri. Tutar ön hesaptır; kesin tutarı sunucu kayıtta
// hesaplar. Fiyat yetkisi olmayan tutar görmez.
import type { FormOzeti, FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import type { AlanHatalari } from '../../ortak/veri/form.ts';
import { paraMetni, tarihMetni } from './gorunum.ts';
import type { SiparisOzeti } from './siparis-ozeti.ts';

interface Girdiler {
  d: { firma: { ad: string } | null; musteriSiparisNo: string; termin: string; kdvOrani: string; gerekce: string };
  // Formun kendi denetimi; kalem alanları `satirlar.<sıra>.` ile başlar.
  hatalar: AlanHatalari;
  tutar: SiparisOzeti;
  paraBirimi: string;
  odeme: string | null;
  fiyatGorur: boolean;
  yeniSurum: boolean;
  yeni: boolean;
}

// Doluyken özette yazmayan alanlar: yalnız hatalıyken satır olur, düğmedeki sayıya girer.
const YALNIZ_HATADA = [
  ['siparisTarihi', 'Sipariş tarihi', 'siparis-tarihi'], ['paraBirimi', 'Para birimi', 'para-birimi'],
  ['cezaOraniGun', 'Gecikme cezası', 'ceza'], ['cezaTavaniOrani', 'Ceza tavanı', 'ceza-tavani'], ['odemeVadesiGun', 'Ödeme vadesi', 'vade'],
] as const;

const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());

export function siparisFormuOzeti({ d, hatalar, tutar, paraBirimi, odeme, fiyatGorur, yeniSurum, yeni }: Girdiler): FormOzeti {
  const kalem = tutar.kalemSayisi;
  const eksikKalem = new Set(Object.keys(hatalar).flatMap((a) => /^satirlar\.(\d+)\./.exec(a)?.[1] ?? [])).size;
  const kdv = bosNull(d.kdvOrani);
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Müşteri', deger: d.firma === null ? null : kisaFirmaAdi(d.firma.ad), zorunlu: true, git: 'musteri' },
    { ad: 'Müşteri sipariş no', deger: bosNull(d.musteriSiparisNo), git: 'musteri-no' },
    { ad: 'Termin', deger: d.termin === '' ? null : tarihMetni(d.termin), zorunlu: true, git: 'termin' },
    { ad: eksikKalem > 0 && kalem > 1 ? `Kalemler (${String(kalem - eksikKalem)}/${String(kalem)} tamam)` : 'Kalemler', deger: eksikKalem > 0 ? null : `${String(kalem)} kalem`, zorunlu: true, git: 'kalemler' },
    { ad: 'Ödeme', deger: odeme, git: 'odeme' },
    ...(yeniSurum ? [{ ad: 'Değişiklik nedeni', deger: hatalar['gerekce'] === undefined ? 'yazıldı' : null, zorunlu: true, git: 'neden' }] : []),
    ...(kdv === null ? [{ ad: 'KDV', deger: null, zorunlu: true, git: 'kdv' }] : []),
    ...YALNIZ_HATADA.filter(([alan]) => hatalar[alan] !== undefined).map(([, ad, git]) => ({ ad, deger: null, zorunlu: true, git })),
    ...(fiyatGorur && tutar.araToplam !== null ? [
      { ad: 'Ara toplam', deger: paraMetni(tutar.araToplam, paraBirimi), yon: 'ayni' as const },
      ...(kdv === null ? [] : [{ ad: `KDV %${kdv}`, deger: paraMetni(tutar.kdvTutari, paraBirimi), yon: 'ayni' as const, git: 'kdv' }]),
    ] : []),
  ];
  if (!fiyatGorur) return { baslik: yeni ? 'Yeni sipariş' : 'Sipariş', sonuc: `${String(kalem)} kalem`, satirlar };
  return {
    baslik: 'Genel toplam',
    sonuc: tutar.genelToplam === null ? 'Tutar yok' : paraMetni(tutar.genelToplam, paraBirimi),
    not: tutar.fiyatsiz > 0 ? `${String(tutar.fiyatsiz)} kalem fiyatsız; onaylanmaz` : 'Ön hesap; kesin tutar kayıtta hesaplanır.',
    satirlar,
  };
}
