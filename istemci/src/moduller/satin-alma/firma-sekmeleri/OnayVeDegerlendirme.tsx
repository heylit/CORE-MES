import { SicilKarti } from '../tedarikciler/degerlendirme/Sicil.tsx';
import '../tedarikciler/degerlendirme/degerlendirme.css';
import './sutunlar.css';

// Firma kartında başlık ve geri dönüş kartın kendisidir; sicil kartı yalnız gövdesini çizer.
export function OnayVeDegerlendirme({ firmaId }: { firmaId: number }) {
  return <div className="sa-fs-sekme"><SicilKarti firmaId={firmaId} /></div>;
}
