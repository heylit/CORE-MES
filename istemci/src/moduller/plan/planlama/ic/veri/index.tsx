import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Simge, useBildirim } from '../../../../../ortak/arayuz/index.ts';
import '../../../../../ortak/arayuz/tablo.css';
import { altEkranAdresi, type PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import { bitenler, derle, girdiKur, planOku, plandanBitenler } from '../../motor/kurallar.ts';
import { AyarMatrisi } from './Ayar.tsx';
import { DegisiklikDefteri } from '../gecmis/Defter.tsx';
import { DegisiklikIzi } from '../gecmis/index.tsx';
import type { GecmisBolumu } from '../gecmis/kurallar.ts';
import { Denetim, denetimBulgulari, hataMetni } from './Denetim.tsx';
import { Kisitlar } from './Kisitlar.tsx';
import { FasonListesi, MalzemeListesi, PersonelListesi, TezgahListesi, type ListeOzellikleri } from './Listeler.tsx';
import type { VeriBolumu, VeriYeri } from './kurallar.ts';
import { Rotalar } from './Rotalar.tsx';
import { Takvim } from './Takvim.tsx';
import './veri.css';
import { useAn } from '../../motor/saat.ts';

// Plan verisi: Ayarlar ve raporlar'ın (5121) veri ve geçmiş yerleri; hangisinin açık olduğunu sayfa söyler. Veri çalışmanın verisinden
// okunur; yazma yalnız planlama çalışmasının alanlarına ve çalışma komutuyla (221 c, 222 a).
export function VeriVeKisitlar({ bolum, ...o }: PlanlamaEkranOzellikleri & { bolum: VeriYeri | GecmisBolumu }) {
  const { calisma: c, komut, yetki } = o;
  const yonlen = useNavigate();
  const sec = (b: VeriBolumu) => { void yonlen(altEkranAdresi({ ekran: 'veri', bolum: b })); };
  const { bildir } = useBildirim();
  const uyar = (ileti: string) => { bildir('hata', ileti); };
  const emirler = o.depo.durum?.emirler ?? null;
  const p = useMemo(() => (c ? planOku(c) : null), [c]);
  const an = useAn();
  const derleme = useMemo(() => {
    if (!c) return null;
    try { return { cx: derle(girdiKur(c, emirler ? bitenler(emirler, c.D) : plandanBitenler(c, p), an)), hata: null }; } catch (e) { return { cx: null, hata: hataMetni(e) }; }
  }, [c, p, emirler, an]);
  const cx = derleme?.cx ?? null;
  const bulgular = useMemo(() => (!c || !derleme ? [] : derleme.cx ? denetimBulgulari(c, derleme.cx) : [{ k: 'hata', t: `Veri derlenemedi: ${derleme.hata ?? ''}` }]), [c, derleme]);

  return (
    <div className="tc-pyi" data-parca="veri" data-bolum={bolum}>
      {bolum === 'defter' ? <section className="tc-pyi-icerik"><DegisiklikDefteri siparisler={c?.D.siparisler} /></section> : !c ? (
        <div className="tc-pyi-bos"><Simge ad="layers" /><strong>Planlama çalışması yok</strong><span>Çalışma açılınca plan verisi burada görünür.</span></div>
      ) : (
        <section className="tc-pyi-icerik">
          {(() => {
            const l: ListeOzellikleri = {
              c, p, cx, komut, planYaz: yetki.planYaz, maliyet: yetki.maliyetOku, uyar,
            };
            switch (bolum) {
              case 'iz': return <DegisiklikIzi c={c} />;
              case 'kisitlar': return <Kisitlar c={c} komut={komut} planYaz={yetki.planYaz} git={sec} uyar={uyar} />;
              case 'tezgahlar': return <TezgahListesi {...l} />;
              case 'rotalar': return <Rotalar c={c} />;
              case 'takvim': return <Takvim c={c} komut={komut} planYaz={yetki.planYaz} />;
              case 'personel': return <PersonelListesi {...l} />;
              case 'malzeme': return <MalzemeListesi {...l} />;
              case 'fason': return <FasonListesi {...l} />;
              case 'ayar': return <AyarMatrisi c={c} komut={komut} planYaz={yetki.planYaz} uyar={uyar} />;
              case 'denetim': return <Denetim bulgular={bulgular} git={sec} />;
            }
          })()}
        </section>
      )}
    </div>
  );
}
