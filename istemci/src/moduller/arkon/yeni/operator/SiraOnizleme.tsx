import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';

// Telefonda İşler'den başka işe dokununca tam ekranın üstünde önizleme grubu: ekrandaki iş değişmez; Dön ya da Bu işe geç.
export function SiraOnizleme({ don, gec, sayac }: { don: () => void; gec: () => void; sayac: { acik: number; sira: string } }) {
  return (
    <span className="tc-ay1-sira-eylem" role="group" aria-label="Önizleme · ekrandaki iş değişmez" title="Önizleme · ekrandaki iş değişmez">
      <Dugme simge="back" onClick={don} aria-label="Ekrandakine dön" title="Ekrandakine dön">
        <span className="tc-ay1-sira-eylem-yazi">Ekrandakine dön</span><span className="tc-ay1-sira-eylem-kisa" aria-hidden="true">Dön</span>
      </Dugme>
      <Dugme tur="birincil" simge="next" onClick={gec}>Bu işe geç</Dugme>
      <small className="tc-ay1-sira-eylem-not"><Simge ad="eye" boyut="k" /><span>Önizleme</span><span className="tc-ay1-mono tc-ay1-sira-eylem-sayac"><span className="tc-ay1-sira-eylem-yazi">{sayac.acik} iş · </span>{sayac.sira}</span></small>
    </span>
  );
}
