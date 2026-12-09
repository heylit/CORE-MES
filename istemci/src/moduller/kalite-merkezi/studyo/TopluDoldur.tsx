import { useState } from 'react';
import { Dugme, Girdi, Secim, type DuzenSutunu } from '../../../ortak/arayuz/index.ts';

// 4207-7b: seçilen satırlara tek sütunu tek değerle yazar (taslağa; kayıt Kaydet ile). Listeli sütunda değer listeden seçilir.
export function TopluDoldur({ sutunlar, secili, yaz, temizle, devreDisi }: {
  sutunlar: readonly DuzenSutunu[]; secili: number; devreDisi: boolean;
  yaz: (sutun: DuzenSutunu, deger: string) => void; temizle: () => void;
}) {
  const [anahtar, anahtarYaz] = useState(sutunlar[0]?.anahtar ?? '');
  const [deger, degerYaz] = useState('');
  const sutun = sutunlar.find((s) => s.anahtar === anahtar) ?? sutunlar[0];
  if (secili === 0 || sutun === undefined) return null;
  return (
    <div className="km-st-toplu" role="group" aria-label="Seçilenlere yaz">
      <span className="km-st-toplu-sayi">{`${String(secili)} satır seçili`}</span>
      <Secim etiket="Sütun" value={sutun.anahtar} secenekler={sutunlar.map((s) => ({ deger: s.anahtar, baslik: s.baslik }))}
        onChange={(o) => { anahtarYaz(o.target.value); degerYaz(''); }} />
      {sutun.tur === 'secim'
        ? <Secim etiket="Değer" bosSecenek="Boş" value={deger} secenekler={sutun.secenekler ?? []} onChange={(o) => { degerYaz(o.target.value); }} />
        : <Girdi etiket="Değer" value={deger} inputMode={sutun.tur === 'sayi' ? 'decimal' : undefined} onChange={(o) => { degerYaz(o.target.value); }} />}
      <Dugme simge="check" disabled={devreDisi} onClick={() => { yaz(sutun, deger); }}>Seçilenlere yaz</Dugme>
      <Dugme tur="ikincil" simge="x" onClick={temizle}>Seçimi kaldır</Dugme>
    </div>
  );
}
