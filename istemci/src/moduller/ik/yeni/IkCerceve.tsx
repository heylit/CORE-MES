import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { useSayfaKomutlari } from '../../../ortak/rota/sayfa-komutlari.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { YardimGorunumu } from './analiz/YardimGorunumu.tsx';
import { AramaPenceresi } from './arama/AramaPenceresi.tsx';
import type { AramaSayfasi } from './arama/kurallar.ts';
import { GORUNUMLER, gorunumAdresi, type IkEkranOzellikleri, type IkGorunum, type IkKoku } from './gorunumler.ts';
import { IkGezinme } from './IkGezinme.tsx';
import { maddeAcik, menuMaddeleri, SAYFA_DISI } from './menu.ts';
import { motorKur } from './motor.ts';
import type { Personel } from './tipler.ts';
import { useIkDeposu, type IkDeposu } from './veri.ts';
import { useIkYetkisi } from './yetki.ts';
import './ik-yeni.css';

// Ekranların ortak özellikleri; kayıtlar okunmadan null'dır.
export function useIkOzellikleri(depo: IkDeposu | undefined, kimlik: string | null): IkEkranOzellikleri | null {
  const git = useNavigate();
  const yetki = useIkYetkisi({ saltOkunur: depo?.ben.saltOkunur ?? true });
  const motor = useMemo(() => (depo ? motorKur([...depo.kayitlar.values()], depo.ayarlar) : null), [depo]);
  const gezin = useCallback((g: IkGorunum, k?: string, bolum?: string) => { void git(gorunumAdresi(g, k, bolum)); }, [git]);
  if (!depo) return null;
  const ben = (depo.al(depo.ben.personelKimlik)?.kind === 'emp' ? depo.al(depo.ben.personelKimlik) : null) as Personel | null;
  return { depo, yetki, rol: depo.ben.rol, ben, kimlik, git: gezin, motor };
}

// İK sayfalarının çatısı: alan gezinmesi, Ara, Yardım (F1) ve kılavuz paneli. Kılavuz içeriğin yanında paneldir (1617 a): sayfa
// açık ve kullanılır kalır; dar ekranda içeriğin üstüne tam genişlikte açılır. `o` yokken (kayıtlar okunmadı) yalnız gezinme çizilir.
export function IkCerceve({ kok, secili, gorunum, o, children }: {
  kok: IkKoku; secili: string | null; gorunum: string; o: IkEkranOzellikleri | null; children: ReactNode;
}) {
  const genel = useYetki();
  const [pencere, pencereYaz] = useState(false);
  const [kilavuz, kilavuzYaz] = useState<{ konu: string | null; vurgu: string } | null>(null);
  const gun = tesisGunu(Date.now());

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key !== 'F1') return;
      e.preventDefault();
      kilavuzYaz((k) => (k ? null : { konu: null, vurgu: '' }));
    };
    window.addEventListener('keydown', tus);
    return () => { window.removeEventListener('keydown', tus); };
  }, []);
  // Ctrl K kabuğun paletidir (102 a); İK'nın araması paletin "Bu sayfa" grubundan da açılır.
  useSayfaKomutlari('ik-ara', o ? [{
    anahtar: 'ik-ara', baslik: 'İK\'da ara', simge: 'search', aciklama: 'Personel, aday, departman, işlem, sayfa ve kılavuz',
    sozcukler: ['personel', 'izin', 'bordro', 'aday', 'kılavuz'], calistir: () => { pencereYaz(true); },
  }] : null);

  const oku = genel.var('ik.oku');
  const aramaSayfalari: AramaSayfasi[] = (['/ik', '/ik-islemlerim'] as const).flatMap((k) => menuMaddeleri(k))
    .filter((m) => !Object.hasOwn(SAYFA_DISI, m.anahtar) && Object.hasOwn(GORUNUMLER, m.anahtar) && genel.var(m.islem) && maddeAcik(m, genel, oku))
    .map((m) => ({ gorunum: m.anahtar as IkGorunum, baslik: m.baslik }));


  return (
    <div className="tc-ik-cerceve" data-kilavuz={o && kilavuz ? '' : undefined}>
      <div className="tc-ik-yeni">
        <IkGezinme kok={kok} secili={secili}>
          {o && (
            <>
              <Dugme simge="search" onClick={() => { pencereYaz(true); }}>Ara</Dugme>
              <Dugme
                simge="help" aria-keyshortcuts="F1" aria-label="Yardım ve kullanım kılavuzu (F1)" aria-expanded={kilavuz !== null}
                onClick={() => { kilavuzYaz((k) => (k ? null : { konu: null, vurgu: '' })); }}
              >Yardım</Dugme>
            </>
          )}
        </IkGezinme>
        {o?.depo.ben.saltOkunur && <div className="tc-ik-serit" role="status">Bu kayıtları yalnızca görüntüleyebilirsiniz.</div>}
        {children}
        {o && (
          <AramaPenceresi
            acik={pencere} kapat={() => { pencereYaz(false); }} o={o} sayfalar={aramaSayfalari} gun={gun}
            kilavuzAc={(konu, vurgu) => { kilavuzYaz({ konu, vurgu }); }}
          />
        )}
      </div>
      {o && kilavuz && (
        <div className="tc-ik-kilavuz" onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) kilavuzYaz(null); }}>
          <YardimGorunumu
            key={`${kilavuz.konu ?? ''}|${kilavuz.vurgu}`} gorunum={gorunum} konu={kilavuz.konu} vurgu={kilavuz.vurgu}
            kapat={() => { kilavuzYaz(null); }} git={(g, sekme) => { o.git(g as IkGorunum, g === 'hesap' || g === 'ayarlar' ? sekme : undefined); }}
          />
        </div>
      )}
    </div>
  );
}

// Başka modülün ekranı İK'nın adresinde bu çatıyla açılır; içerik ve yetki sahibinindir. İK kayıtlarını okuyamayan kişi
// ekranı yine görür, yalnız Ara ve Yardım çizilmez.
export function IkDisSayfa({ madde, children }: { madde: keyof typeof SAYFA_DISI; children: ReactNode }) {
  const oku = useYetki().var('ik.oku');
  const depo = useIkDeposu({ acik: oku });
  const o = useIkOzellikleri(depo.data, null);
  return <IkCerceve kok="/ik" secili={madde} gorunum={madde} o={o}>{children}</IkCerceve>;
}
