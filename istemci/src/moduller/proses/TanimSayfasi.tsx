import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sekmeler } from '../../ortak/arayuz/index.ts';
import { KESME_DEGERLERI_YOLU, OPERASYON_KURALLARI_YOLU, SARTNAMELER_YOLU } from './yollar.ts';
import './proses.css';

// Parça sayfaları şeritte kalsın diye üç kütüphane tek menü maddesinin (Tanımlar) sekmeleridir (4967). Şartnamelerin ekranı
// Reçete ve Rota'nındır; o da bu kabuğu kullanır.
const TANIMLAR = [
  { anahtar: 'kurallar', baslik: 'Operasyon kuralları', simge: 'bolt', yol: OPERASYON_KURALLARI_YOLU },
  { anahtar: 'kesme', baslik: 'Kesme değerleri', simge: 'gauge', yol: KESME_DEGERLERI_YOLU },
  { anahtar: 'sartnameler', baslik: 'Şartname ve talimatlar', simge: 'clipboard-check', yol: SARTNAMELER_YOLU },
] as const;
export type TanimAnahtari = (typeof TANIMLAR)[number]['anahtar'];

export function TanimSayfasi({ secili, children }: { secili: TanimAnahtari; children: ReactNode }) {
  const git = useNavigate();
  return (
    <div className="tc-proses-tanimlar">
      <Sekmeler<TanimAnahtari> etiket="Proses tanımları" secili={secili}
        sekmeler={TANIMLAR.map(({ anahtar, baslik, simge }) => ({ anahtar, baslik, simge }))}
        sec={(a) => { void git(TANIMLAR.find((t) => t.anahtar === a)!.yol); }} />
      {children}
    </div>
  );
}
