import { AcilirBolum, Tablo } from '../../../ortak/arayuz/index.ts';
import type { KararOzeti as Ozet, OzetSiparisi } from '../merkez/karar-ozeti.ts';
import { hedefTutar, yuzdeMetni, type HedefPara } from './TeklifHucresi.tsx';

interface Kutu { ad: string; deger: string; alt: string; ton?: 'iyi' | 'kotu' }
/** Kararın dört sayısı: ne ödenecek, son alışa ve ihtiyaç tarihine göre nerede, kaç sipariş çıkacak. `oneriyle`: seçim yokken sistemin önerisi yazılır. */
export function OzetSeridi({ o, toplamKalem, hedef, oneriyle }: { o: Ozet; toplamKalem: number; hedef: HedefPara; oneriyle: boolean }) {
  const tutar = (n: number) => hedefTutar(n, hedef), fark = o.fark === null || Math.abs(o.fark) < 0.5 ? null : o.fark;
  const kutular: Kutu[] = [
    { ad: oneriyle ? 'Öneriyle ödenecek' : 'Ödenecek tutar', deger: tutar(o.odenecek), alt: ['KDV hariç', o.masraf ? `nakliye ve masraf ${tutar(o.masraf)} dahil` : '', ...o.notlar].filter(Boolean).join(', ') },
    { ad: 'Son alışa göre', deger: o.fark === null ? '–' : fark === null ? 'Aynı' : `${tutar(Math.abs(fark))} ${fark > 0 ? 'fazla' : 'az'}`,
      alt: o.fark === null ? 'Karşılaştırılacak alış yok' : [fark !== null && o.yuzde !== null && Math.abs(o.yuzde) >= 0.5 ? yuzdeMetni(o.yuzde) : '', `${String(o.kiyasli)} kalemde`, o.masraf ? 'nakliye hariç' : ''].filter(Boolean).join(', '), ...(fark === null ? {} : { ton: fark > 0 ? 'kotu' : 'iyi' }) },
    { ad: 'İhtiyaç tarihine göre', ...teslimKutusu(o) },
    { ad: 'Sipariş', deger: `${String(o.siparisler.length)} tedarikçi`, alt: oneriyle ? 'Henüz seçim yapılmadı' : `${String(o.kalem)}/${String(toplamKalem)} kalem` },
  ];
  return <dl className="tk-ozet" aria-label="Karar özeti" data-oneriyle={oneriyle ? '' : undefined}>{kutular.map((k) => <div key={k.ad}><dt>{k.ad}</dt><dd data-ton={k.ton}>{k.deger}</dd><dd>{k.alt}</dd></div>)}</dl>;
}
function teslimKutusu(o: Ozet): Omit<Kutu, 'ad'> {
  const eksik = o.terminsiz ? `${String(o.terminsiz)} kalemin termini yok` : '';
  if (o.ihtiyac === null) return { deger: '–', alt: 'İhtiyaç tarihi yazılmamış' };
  if (o.geciken) {
    const care = !o.caresiz ? '' : o.caresiz === o.geciken ? 'yetişen teklif yok' : `${String(o.caresiz)} kalemde yetişen teklif yok`;
    return { deger: `${String(o.geciken)} kalem geç`, alt: [`En çok ${String(o.enGec)} gün`, care, eksik].filter(Boolean).join(', '), ton: 'kotu' };
  }
  return o.terminsiz ? { deger: o.terminsiz === o.kalem ? 'Bilinmiyor' : 'Yazılanlar yetişiyor', alt: eksik } : { deger: 'Hepsi yetişiyor', alt: 'Bugün sipariş verilirse', ton: 'iyi' };
}

/** Karardan doğacak siparişler: tedarikçi başına tek satır. */
export function SiparisListesi({ l, baslik, hedef, acik }: { l: readonly OzetSiparisi[]; baslik: string; hedef: HedefPara; acik: boolean }) {
  if (!l.length) return null;
  return (
    <AcilirBolum baslik={baslik} sayi={l.length} simge="cart" ilkAcik={acik}>
      <Tablo etiket={baslik} sabitSira satirlar={l} satirAnahtari={(s) => s.teklifId} sutunlar={[
        { anahtar: 'ad', baslik: 'Tedarikçi', kartta: true, hucre: (s) => <b>{s.ad}</b> },
        { anahtar: 'adet', baslik: 'Kalem', hizala: 'sag', kartta: true, hucre: (s) => String(s.kalem) },
        { anahtar: 'teslim', baslik: 'Son teslim (bugün verilirse)', kartta: true, hucre: (s) => (s.sonTeslim === null ? 'Termin yok' : <>{s.sonTeslim}{s.gecikme > 0 && <span data-gec="">{` ${String(s.gecikme)} gün geç`}</span>}</>) },
        { anahtar: 'vade', baslik: 'Vade', kartta: true, hucre: (s) => s.vade },
        { anahtar: 'teslimat', baslik: 'Teslimat türü', kartta: true, hucre: (s) => s.teslimat || null },
        { anahtar: 'tutar', baslik: 'Ödenecek', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (s) => <span className="tk-dip"><b>{hedefTutar(s.odenecek, hedef)}</b>{s.masraf > 0 && <small>{`nakliye ve masraf ${hedefTutar(s.masraf, hedef)} dahil`}</small>}</span> },
      ]} />
    </AcilirBolum>
  );
}
