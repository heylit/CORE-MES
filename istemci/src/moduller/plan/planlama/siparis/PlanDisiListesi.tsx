import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dugme, Kart, Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { EMIR_SAYFASI, uretimEmriKimligi } from '../kokpit/hazirlik.ts';
import type { EmirNo } from '../ortak/emir-no.ts';
import type { PlanVerisi } from '../tipler.ts';
import { gunYaz, sayi, urunAdi } from './kurallar.ts';
import { planDisiOzeti, planDisiTerminYazisi, YAKIN_GUN, type PlanDisiSiparis } from './plan-disi.ts';

const ILK = 5;

// Plana alınmamış siparişler (4948): termin riskinin önünde ayrı durur, plandaki sayılara karışmaz. Emir kendi sayfasında plana alınır.
export function PlanDisiListesi({ D, simdi, emirNo, acabilir }: { D: PlanVerisi; simdi: number; emirNo: EmirNo; acabilir: (islem: string) => boolean }) {
  const [hepsi, setHepsi] = useState(false);
  const o = useMemo(() => planDisiOzeti(D, simdi), [D, simdi]);
  if (o.siparisler.length === 0) return null;
  const not = planDisiTerminYazisi(o);
  const ac = acabilir(EMIR_SAYFASI.islem);
  const sutunlar: Sutun<PlanDisiSiparis>[] = [
    { anahtar: 'emir', baslik: 'Emir', hucre: ({ s }) => {
      const id = ac ? uretimEmriKimligi(s.id) : null;
      return id === null ? <b className="mono">{emirNo(s.id)}</b> : <Link className="mono" to={EMIR_SAYFASI.yol(id)}>{emirNo(s.id)}</Link>;
    } },
    { anahtar: 'urun', baslik: 'Ürün', hucre: ({ s }) => urunAdi(D, s.urun) },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: ({ s }) => <span className="mono">{sayi(s.adet, 0)}</span> },
    { anahtar: 'termin', baslik: 'Termin', hucre: (x) => (
      <>{x.due === null ? 'yok' : gunYaz(D, x.due)}{x.durum === 'gecti' && <> <Rozet ton="hata">geçti</Rozet></>}{x.durum === 'yakin' && <> <Rozet ton="uyari">{YAKIN_GUN} gün içinde</Rozet></>}</>
    ) },
  ];
  return (
    <Kart baslik={`Planda olmayan siparişler (${String(o.siparisler.length)})`} simge="alert">
      <p className="tc-pys-kucuk">{not ? `${not}. ` : ''}Plan bunları hesaba katmaz; gecikip gecikmeyeceği emir plana alınınca görünür.{ac ? ' Emri açıp "Plana al"a basın.' : ''}</p>
      <Tablo etiket="Planda olmayan siparişler" sutunlar={sutunlar} satirlar={hepsi ? o.siparisler : o.siparisler.slice(0, ILK)} satirAnahtari={(x) => x.s.id} bosMesaj="" />
      {!hepsi && o.siparisler.length > ILK && <Dugme onClick={() => { setHepsi(true); }}>Hepsini göster ({o.siparisler.length})</Dugme>}
    </Kart>
  );
}
