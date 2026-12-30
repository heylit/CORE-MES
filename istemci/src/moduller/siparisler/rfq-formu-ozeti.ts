// Yeni satış RFQ formunun özeti (5502): yazılması gerekenler, kalem sayısı ve eksik olanın yeri.
import type { FormOzeti } from '../../ortak/arayuz/index.ts';
import { kisaFirmaAdi } from '../../ortak/veri/firma-adi.ts';
import type { AlanHatalari } from '../../ortak/veri/form.ts';
import { tarihMetni } from './gorunum.ts';

interface Girdiler {
  d: { firma: { ad: string } | null; musteriRfqNo: string; konu: string; istenenTarih: string; sonTarih: string };
  kalemSayisi: number;
  // Formun kendi denetimi; kalem alanları `kalemler.<sıra>.` ile başlar.
  hatalar: AlanHatalari;
}

const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());
const tarih = (t: string): string | null => (t === '' ? null : tarihMetni(t));

export function rfqFormuOzeti({ d, kalemSayisi, hatalar }: Girdiler): FormOzeti {
  const eksik = new Set(Object.keys(hatalar).flatMap((a) => /^kalemler\.(\d+)\./.exec(a)?.[1] ?? [])).size;
  const kalem = `${String(kalemSayisi)} kalem`;
  return {
    baslik: 'Yeni satış RFQ',
    sonuc: kalem,
    satirlar: [
      { ad: 'Müşteri', deger: d.firma === null ? null : kisaFirmaAdi(d.firma.ad), zorunlu: true, git: 'musteri' },
      { ad: 'Müşteri RFQ no', deger: bosNull(d.musteriRfqNo), zorunlu: true, git: 'musteri-no' },
      { ad: 'Konu', deger: bosNull(d.konu), zorunlu: true, git: 'konu' },
      { ad: eksik > 0 && kalemSayisi > 1 ? `Kalemler (${String(kalemSayisi - eksik)}/${String(kalemSayisi)} tamam)` : 'Kalemler', deger: eksik > 0 ? null : kalem, zorunlu: true, git: 'kalemler' },
      { ad: 'İstenen teslim', deger: tarih(d.istenenTarih), git: 'istenen-tarih' },
      { ad: 'Teklif son tarihi', deger: tarih(d.sonTarih), git: 'son-tarih' },
    ],
  };
}
