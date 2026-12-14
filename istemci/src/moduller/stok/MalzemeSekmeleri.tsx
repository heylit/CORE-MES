import { useNavigate } from 'react-router-dom';
import { FiltreCipleri, type FiltreCipi } from '../../ortak/arayuz/index.ts';

// 2896: Malzemeler ve türe göre listeler (2099-6 a) tek sayfanın sekmeleridir. Yollar Malzemeler'in altında durur ki ikinci
// menüde Malzemeler maddesi dördünde de etkin görünsün.
export type MalzemeSekmesi = 'malzemeler' | 'kimyasallar' | 'kesici-takimlar' | 'aparatlar';
export const MALZEME_SEKME_YOLLARI: Record<MalzemeSekmesi, string> = {
  malzemeler: '/stok/malzemeler',
  kimyasallar: '/stok/malzemeler/kimyasallar',
  'kesici-takimlar': '/stok/malzemeler/kesici-takimlar',
  aparatlar: '/stok/malzemeler/aparatlar',
};
// 4470: tur ayri sekme degil, tablonun ustunde tek secimli cip.
const SEKMELER: readonly FiltreCipi<MalzemeSekmesi>[] = [
  { deger: 'malzemeler', baslik: 'Bütün türler', simge: 'layers' },
  { deger: 'kimyasallar', baslik: 'Kimyasal', simge: 'drop' },
  { deger: 'kesici-takimlar', baslik: 'Kesici takım', simge: 'tool' },
  { deger: 'aparatlar', baslik: 'Aparat', simge: 'cube' },
];

// Sekme değişince arama metni yeni sekmeye taşınır, sıfırlanmaz. Durum süzgeçleri sekmeye özgüdür, taşınmaz.
export function MalzemeSekmeleri({ secili, metin = '' }: { secili: MalzemeSekmesi; metin?: string }) {
  const yonlendir = useNavigate();
  const git = (s: MalzemeSekmesi) => {
    const m = metin.trim();
    void yonlendir(MALZEME_SEKME_YOLLARI[s] + (m ? `?metin=${encodeURIComponent(m)}` : ''));
  };
  return (
    <div className="tc-stok-sekmeler-sar">
      <FiltreCipleri etiket="Malzeme türü" secenekler={SEKMELER} secili={secili} sec={(s) => { if (s !== secili) git(s); }} />
    </div>
  );
}
