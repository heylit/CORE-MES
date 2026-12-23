import type { PiktogramAdi } from '#paylasilan/etiket-piktogramlari.ts';
import type { KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Simge } from './Onizleme.tsx';

// Listede tür ilk bakışta tanınır; basılı etiketin köşesindeki resimle aynıdır.
const KAYIT_SIMGESI: Record<KayitTuru, PiktogramAdi> = {
  konum: 'konum', raf: 'raf', lot: 'lot', istasyon: 'tezgah', 'refakat-partisi': 'refakat', malzeme: 'malzeme', 'mal-kabul': 'lot',
  'kalite-durum': 'kalite', 'hatali-parca': 'hatali', 'sevk-koli': 'koli', teslim: 'refakat', 'uretim-etiketi': 'refakat', 'acilis-satiri': 'lot', 'malzeme-karti': 'refakat',
};
export const TurSimgesi = ({ tur }: { tur: KayitTuru | null }) =>
  <svg className="tc-etk-tur-simge" viewBox="0 0 48 48" aria-hidden="true"><Simge ad={tur === null ? 'yazici' : KAYIT_SIMGESI[tur]} karo="siyah" /></svg>;
