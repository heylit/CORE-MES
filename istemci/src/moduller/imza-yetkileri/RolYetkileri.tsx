import { useState } from 'react';
import { GOREVLI_ADLARI, isAramayaUyarMi, yetkiGruplari, type ImzaGorevlisi, type YetkiSatiri } from '#paylasilan/imza-yetkisi-hesap.ts';
import type { ImzaIsi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { AramaKutusu, DurumKutusu, Kart, Secim } from '../../ortak/arayuz/index.ts';

// Belgedeki altı rol ve yalnız vekil olarak imzalayan Muhasebe Müdürü.
const GOREVLILER = [
  'birim-sefi', 'birim-muduru', 'finans-muduru', 'muhasebe-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yonetim-kurulu',
] as const satisfies readonly ImzaGorevlisi[];

function Grup({ baslik, satirlar, isAc }: { baslik: string; satirlar: readonly YetkiSatiri<ImzaIsi>[]; isAc: (id: number) => void }) {
  if (satirlar.length === 0) return null;
  return (
    <section className="iy-grup">
      <h3>{baslik} ({satirlar.length})</h3>
      <ul>
        {satirlar.map((s) => (
          <li key={`${String(s.is.id)}-${s.aciklama}`}>
            <button type="button" onClick={() => { isAc(s.is.id); }}>
              <span><b>{s.is.ad}</b><small>{s.is.bolum}</small></span><span>{s.sinir}</span><small>{s.aciklama}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function RolYetkileri({ isler, isAc }: { isler: readonly ImzaIsi[]; isAc: (id: number) => void }) {
  // Belgedeki görev uygulama rolüne bağlı değildir; kişi görevini kendi seçer.
  const [gorevli, gorevliYaz] = useState<ImzaGorevlisi>('birim-muduru');
  const [ara, araYaz] = useState('');
  const g = yetkiGruplari(isler.filter((i) => isAramayaUyarMi(i, ara)), gorevli);
  const duz = (l: readonly ImzaIsi[]): YetkiSatiri<ImzaIsi>[] => l.map((is) => ({ is, sinir: '', aciklama: '' }));
  const gruplar: [string, YetkiSatiri<ImzaIsi>[]][] = [
    ['Onaylar', g.onaylar], ['İkinci imzayı atar', g.ikinciImza], ['Asıl yokken vekil olarak', g.vekil], ['Hazırlar, onaylayamaz', duz(g.hazirlar)], ['Görüş verir', duz(g.gorus)],
  ];
  return (
    <Kart>
      <div className="iy-suz">
        <Secim
          etiket="Göreviniz" value={gorevli} secenekler={GOREVLILER.map((r) => ({ deger: r, baslik: GOREVLI_ADLARI[r] }))}
          onChange={(o) => { const r = GOREVLILER.find((x) => x === o.target.value); if (r) gorevliYaz(r); }}
        />
        <AramaKutusu etiket="İş ara" deger={ara} degistir={araYaz} />
      </div>
      {gruplar.every(([, l]) => l.length === 0)
        ? <DurumKutusu durum="bos" mesaj={ara.trim() === '' ? 'Bu görevin yetkili olduğu iş yok.' : 'Bu aramaya uyan iş yok.'} />
        : gruplar.map(([baslik, l]) => <Grup key={baslik} baslik={baslik} satirlar={l} isAc={isAc} />)}
    </Kart>
  );
}
