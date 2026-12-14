import { useNavigate } from 'react-router-dom';
import type { StokTurListesi } from '#paylasilan/sozlesme/stok.ts';
import { FiltreCipleri, type FiltreCipi } from '../../ortak/arayuz/index.ts';

// 4470: tür ayrı sayfa değil, Malzemeler tablosunun üstünde tek seçimli cip; seçim adreste (`?tur=`) durur.
export type MalzemeTuru = '' | StokTurListesi;
export const MALZEME_TURLERI = ['kimyasal', 'takim', 'aparat'] as const satisfies readonly StokTurListesi[];
export const malzemeTuruOku = (d: string | null): MalzemeTuru => (MALZEME_TURLERI as readonly string[]).includes(d ?? '') ? d as StokTurListesi : '';
const SEKMELER: readonly FiltreCipi<MalzemeTuru>[] = [
  { deger: '', baslik: 'Bütün türler', simge: 'layers' },
  { deger: 'kimyasal', baslik: 'Kimyasal', simge: 'drop' },
  { deger: 'takim', baslik: 'Kesici takım', simge: 'tool' },
  { deger: 'aparat', baslik: 'Aparat', simge: 'cube' },
];

// Tür değişince arama metni yeni türe taşınır, sıfırlanmaz. Durum görünümleri türe özgüdür, taşınmaz.
export function MalzemeSekmeleri({ secili, metin = '' }: { secili: MalzemeTuru; metin?: string }) {
  const yonlendir = useNavigate();
  const git = (t: MalzemeTuru) => {
    const q = new URLSearchParams();
    if (t) q.set('tur', t);
    if (metin.trim()) q.set('metin', metin.trim());
    const s = q.toString();
    void yonlendir(`/stok/malzemeler${s ? `?${s}` : ''}`);
  };
  return (
    <div className="tc-stok-sekmeler-sar">
      <FiltreCipleri etiket="Malzeme türü" secenekler={SEKMELER} secili={secili} sec={(s) => { if (s !== secili) git(s); }} />
    </div>
  );
}
