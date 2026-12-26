import { Pencere } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { bitisAkisi } from './bitis-gecmisi.ts';
import { BitisGecmisi } from './BitisGecmisi.tsx';
import { EmirTerminKarti, PartiBolmeKarti, PlanSecenekleriKarti, TeklifKarti, TerminUzatmaKarti, useGorunumDegerlendiricisi } from '../siparis/Degerlendirme.tsx';
import { kayitliPlan, planDengesi } from '../siparis/kurallar.ts';
import type { SatisVerisi } from './kanca.ts';
import '../siparis/siparis.css';

// Ayrıntının ve üç nokta menüsünün pencereleri: planı deneyen hesaplar sunucudadır, yalnız açılınca yüklenir.
export type Arac = { tur: 'termin' | 'bol'; id: string } | { tur: 'secenek' } | { tur: 'akis' };

export default function AracPenceresi({ arac, v, o, kapat }: { arac: Arac; v: SatisVerisi; o: PlanlamaEkranOzellikleri; kapat: () => void }) {
  const degerlendir = useGorunumDegerlendiricisi(o.depo, o.komut); const p = kayitliPlan(v.c); const ortak = { degerlendir, yenile: o.yenile };
  if (arac.tur === 'akis') {
    const l = bitisAkisi(v.c);
    return <Pencere acik kapat={kapat} baslik="Bitiş günleri nasıl değişti" tur="yan">{l === null ? <p>Plan yok; kurulunca iş emirlerinin bitiş günleri burada izlenir.</p> : <BitisGecmisi satirlar={l.satirlar} taban={l.taban} emirNo={v.emirNo} />}</Pencere>;
  }
  if (arac.tur === 'secenek') {
    return (
      <Pencere acik kapat={kapat} baslik="Plan seçenekleri" tur="yan">
        <div className="tc-pys">
          <PlanSecenekleriKarti {...ortak} komut={o.komut} alabilir={o.yetki.planYaz} kim={o.depo.ben.kisi.ad} simdikiDenge={planDengesi(v.c)} />
          <TerminUzatmaKarti {...ortak} planVar={p !== null} emirNo={v.emirNo} />
          <TeklifKarti {...ortak} siparisler={v.D.siparisler} emirNo={v.emirNo} />
        </div>
      </Pencere>
    );
  }
  const no = v.emirNo(arac.id);
  return (
    <Pencere acik kapat={kapat} baslik={arac.tur === 'bol' ? `${no}: partiye böl` : `${no}: termin seçenekleri`} tur="yan">
      <div className="tc-pys">
        {arac.tur === 'bol' ? <PartiBolmeKarti {...ortak} c={v.c} p={p} emirNo={v.emirNo} sabit={arac.id} yer={v.yer} /> : <EmirTerminKarti {...ortak} id={arac.id} />}
      </div>
    </Pencere>
  );
}
