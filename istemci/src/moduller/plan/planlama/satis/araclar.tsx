import { Pencere } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { sevkListesi } from '../sevkiyat/kurallar.ts';
import { Akis } from '../sevkiyat/Sevkiyat.tsx';
import { EmirTerminKarti, PartiBolmeKarti, PlanSecenekleriKarti, TerminUzatmaKarti, useGorunumDegerlendiricisi } from '../siparis/Degerlendirme.tsx';
import { DengeCubugu } from '../siparis/TerminVeKar.tsx';
import { dengeEtkin, kayitliPlan, planDengesi } from '../siparis/kurallar.ts';
import type { SatisVerisi } from './kanca.ts';
import '../siparis/siparis.css';

// Ayrıntının ve üç nokta menüsünün pencereleri: planı deneyen hesaplar sunucudadır, yalnız açılınca yüklenir.
export type Arac = { tur: 'termin' | 'bol'; id: string } | { tur: 'secenek' } | { tur: 'akis' };

export default function AracPenceresi({ arac, v, o, kapat }: { arac: Arac; v: SatisVerisi; o: PlanlamaEkranOzellikleri; kapat: () => void }) {
  const degerlendir = useGorunumDegerlendiricisi(o.depo, o.komut); const p = kayitliPlan(v.c); const ortak = { degerlendir, yenile: o.yenile };
  if (arac.tur === 'akis') {
    const l = sevkListesi(v.c);
    return <Pencere acik kapat={kapat} baslik="Bitiş günleri nasıl değişti" tur="yan"><div className="tc-pyv">{l === null ? <p>Plan yok; kurulunca iş emirlerinin bitiş günleri burada izlenir.</p> : <Akis satirlar={l.satirlar} taban={l.taban} emirNo={v.emirNo} />}</div></Pencere>;
  }
  if (arac.tur === 'secenek') {
    return (
      <Pencere acik kapat={kapat} baslik="Plan seçenekleri" tur="yan">
        <div className="tc-pys">
          <PlanSecenekleriKarti {...ortak} komut={o.komut} alabilir={o.yetki.planYaz} kim={o.depo.ben.kisi.ad} simdikiDenge={planDengesi(v.c)} />
          <TerminUzatmaKarti {...ortak} planVar={p !== null} emirNo={v.emirNo} />
          {dengeEtkin(v.D) && <DengeCubugu c={v.c} komut={o.komut} yazabilir={o.yetki.planYaz} />}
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
