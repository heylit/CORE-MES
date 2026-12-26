import { useState } from 'react';
import { GOREVLI_ADLARI, isAramayaUyarMi, type ImzaGorevlisi, type YetkiSatiri } from '#paylasilan/imza-yetkisi-hesap.ts';
import type { ImzaIsi } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { AramaKutusu, DurumKutusu, Kart, Secim } from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { PdfDugmesi } from './PdfDugmesi.tsx';
import { rolPdfi, yetkiGrupListesi, type PdfKaynagi } from './cikti.ts';

// Belgedeki altı rol ve yalnız vekil olarak imzalayan Muhasebe Müdürü.
const GOREVLILER = [
  'birim-sefi', 'birim-muduru', 'finans-muduru', 'muhasebe-muduru', 'genel-mudur-yardimcisi', 'genel-mudur', 'yonetim-kurulu',
] as const satisfies readonly ImzaGorevlisi[];

function Grup({ baslik, satirlar, isAc }: { baslik: string; satirlar: readonly YetkiSatiri<ImzaIsi>[]; isAc: (id: number) => void }) {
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

export function RolYetkileri({ kaynak, isAc }: { kaynak: PdfKaynagi; isAc: (id: number) => void }) {
  // Belgedeki görev uygulama rolüne bağlı değildir; kişi görevini kendi seçer.
  const [gorevli, gorevliYaz] = useState<ImzaGorevlisi>('birim-muduru');
  const [ara, araYaz] = useAdresAramasi('gorev-ara');
  const gruplar = yetkiGrupListesi(kaynak.r.isler.filter((i) => isAramayaUyarMi(i, ara)), gorevli);
  // Kart görevin bütün işlerini basar; aramaya uymaz.
  const belge = rolPdfi(kaynak, gorevli);
  return (
    <Kart>
      <div className="iy-suz">
        <Secim
          etiket="Göreviniz" value={gorevli} secenekler={GOREVLILER.map((r) => ({ deger: r, baslik: GOREVLI_ADLARI[r] }))}
          onChange={(o) => { const r = GOREVLILER.find((x) => x === o.target.value); if (r) gorevliYaz(r); }}
        />
        <AramaKutusu etiket="İş ara" deger={ara} degistir={araYaz} />
        {belge !== null && <PdfDugmesi baslik="Yetki kartını PDF indir" belge={belge} />}
      </div>
      {gruplar.length === 0
        ? <DurumKutusu durum="bos" mesaj={ara.trim() === '' ? 'Bu görevin yetkili olduğu iş yok.' : 'Bu aramaya uyan iş yok.'} />
        : gruplar.map((g) => <Grup key={g.baslik} baslik={g.baslik} satirlar={g.satirlar} isAc={isAc} />)}
    </Kart>
  );
}
