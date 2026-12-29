import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dugme } from './Dugme.tsx';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Simge } from './Simge.tsx';
import { useKatman } from './katman.ts';
import { useYaziIzi } from './yazi-izi.ts';
import { useAyrilmaUyarisi } from '../rota/kaydedilmemis-is.ts';
import { etkiAcik, hareketliEtki } from '../veri/etki.ts';
import './pencere.css';

interface Ozellikler {
  acik: boolean;
  kapat: () => void;
  baslik: string;
  // orta: kısa form ve onay; yan: uzun form ve ayrıntı, ortada kenarı ince boşluklu büyük pencere. Telefonda ikisi de tam
  // genişliktir. tam: bütün görüntüyü kaplayan çalışma alanı (düzenleyici); Esc kapat'ı çağırır, kaydedilmemiş iş varsa önce
  // onay sormak kapat'ın işidir.
  tur?: 'orta' | 'yan' | 'tam';
  // Yalnız yan pencerede sınıf olarak kalır; yan pencere zaten büyük olduğundan genişliği değiştirmez.
  genis?: boolean;
  // Başlık satırının yerine çizilen araç çubuğu; verilince başlık görünmez, pencerenin adı olarak kalır ve kapatma düğmesi
  // çubuğun işidir.
  ust?: ReactNode;
  alt?: ReactNode;
  // Başlığın altındaki ikinci satır: kaydın kime ya da neye ait olduğu.
  altBaslik?: ReactNode;
  // Başlığın solunda formun konusu.
  simge?: SimgeAdi;
  // İçerik özetli formdur (OzetliForm): başlık kuşak rengindedir, form gövdeyi kenardan kenara kaplar ve kendi içinde kayar.
  formlu?: boolean;
  // Yazılıp kaydedilmeyen bir şey varken Esc, çarpı, perde, çekme ve tarayıcının Geri'si önce sorar; Üretim Terminali'nde sormaz.
  // Pencerenin kendi "Vazgeç" düğmesi açık karardır, sormaz. false: çağıran kendi sorusunu soruyor ya da yazılan kapanınca kaybolmuyor.
  yaziSorusu?: boolean;
  // Düğmeyle ya da toplu yapıştırmayla dolan alan yazı sayılmaz; değişikliği çağıran bildirir, çıkışta aynı soru sorulur.
  degisti?: boolean;
  children: ReactNode;
}

// Telefonda pencere tutamaktan ya da başlıktan aşağı çekilince kapanır; eşiği geçmeyen çekiş yerine döner.
const TELEFON = '(max-width: 767px)';
const CEKME_ESIGI_PX = 96;
const CEKME_HIZI_PX_MS = 0.6;
const ETKILESIMLI = 'button, a, input, select, textarea, [role="button"], [contenteditable="true"]';
// Çıkış animasyonu bitmezse (sekme arka planda, animasyon kesildi) pencere yine kalkar.
const CIKIS_EN_COK_MS = 600;

interface Cekis { y0: number; t0: number; dy: number; kimlik: number }

export function Pencere({ acik, kapat: kapatmayiBitir, baslik, tur = 'orta', genis = false, ust, alt, altBaslik, simge, formlu = false, yaziSorusu = true, degisti = false, children }: Ozellikler) {
  const [soruyor, soruyorYaz] = useState(false);
  const kapatRef = useRef<() => void>(kapatmayiBitir);
  const kapat = () => { kapatRef.current(); };
  const kutu = useKatman<HTMLDivElement>(acik, kapat);
  const iz = useYaziIzi(kutu, acik, yaziSorusu);
  kapatRef.current = () => { if (iz.bak() || degisti) soruyorYaz(true); else kapatmayiBitir(); };
  useAyrilmaUyarisi(baslik, acik && (iz.yazildi || degisti));
  // Soru açıkken süren kayıt biterse sorulacak bir şey kalmaz.
  if (soruyor && (!acik || !(iz.yazildi || degisti))) soruyorYaz(false);
  const baslikKimlik = useId(), altBaslikKimlik = `${baslikKimlik}-alt`;
  // Kapanırken içerik son açık hâliyle kalır; çağıran veriyi hemen boşaltsa da çıkış yarım pencere göstermez.
  const son = useRef({ children, ust, alt });
  if (acik) son.current = { children, ust, alt };
  const [oncekiAcik, oncekiAcikYaz] = useState(acik);
  const [cikis, cikisYaz] = useState(false);
  if (acik !== oncekiAcik) {
    oncekiAcikYaz(acik);
    cikisYaz(!acik && tur !== 'tam' && hareketliEtki('pencere-kayma'));
  }
  const cekis = useRef<Cekis | null>(null);

  useEffect(() => {
    if (acik) kutu.current?.style.removeProperty('--pencere-cek');
  }, [acik, kutu]);

  useEffect(() => {
    if (!cikis) return undefined;
    const el = kutu.current;
    const bitir = () => { cikisYaz(false); };
    const bitti = (o: AnimationEvent) => { if (o.target === el) bitir(); };
    el?.addEventListener('animationend', bitti);
    const sure = setTimeout(bitir, CIKIS_EN_COK_MS);
    return () => { el?.removeEventListener('animationend', bitti); clearTimeout(sure); };
  }, [cikis, kutu]);

  if (!acik && !cikis) return null;
  const gorunen = acik ? { children, ust, alt } : son.current;

  const cekBasla = (o: ReactPointerEvent<HTMLDivElement>) => {
    if (tur === 'tam' || !acik || o.button !== 0 || !etkiAcik('pencere-cekme')) return;
    if (typeof window.matchMedia !== 'function' || !window.matchMedia(TELEFON).matches) return;
    const hedef = o.target instanceof Element ? o.target : null;
    if (!hedef?.closest('.tc-pencere-tutamak, .tc-pencere-ust') || hedef.closest(ETKILESIMLI)) return;
    // Bu pencereden açılan pencerenin olayı da buraya kabarır; çekilen odur, alttaki yerinde kalır.
    if (hedef.closest('.tc-pencere') !== o.currentTarget) return;
    cekis.current = { y0: o.clientY, t0: o.timeStamp, dy: 0, kimlik: o.pointerId };
    o.currentTarget.setPointerCapture?.(o.pointerId);
  };
  const cekSur = (o: ReactPointerEvent<HTMLDivElement>) => {
    const c = cekis.current;
    if (c?.kimlik !== o.pointerId) return;
    c.dy = Math.max(0, o.clientY - c.y0);
    o.currentTarget.setAttribute('data-cekiliyor', '');
    o.currentTarget.style.setProperty('--pencere-cek', `${String(c.dy)}px`);
  };
  const cekBirak = (o: ReactPointerEvent<HTMLDivElement>, iptal: boolean) => {
    const c = cekis.current;
    if (c?.kimlik !== o.pointerId) return;
    cekis.current = null;
    const el = o.currentTarget;
    el.removeAttribute('data-cekiliyor');
    const hiz = c.dy / Math.max(1, o.timeStamp - c.t0);
    // Kapanışta kayma çekilen yerde kalır; çıkış animasyonu oradan aşağı devam eder.
    if (!iptal && (c.dy > CEKME_ESIGI_PX || (c.dy > 24 && hiz > CEKME_HIZI_PX_MS))) {
      if (iz.bak() || degisti) el.style.setProperty('--pencere-cek', '0px');
      kapat();
    } else el.style.setProperty('--pencere-cek', '0px');
  };

  const pencere = createPortal(
    <div
      className="tc-perde"
      data-kapaniyor={cikis ? '' : undefined}
      onMouseDown={(o) => { if (acik && o.target === o.currentTarget) kapat(); }}
    >
      <div
        ref={kutu}
        className={`tc-pencere tc-pencere-${tur}${genis && tur === 'yan' ? ' tc-pencere-genis' : ''}${formlu ? ' tc-pencere-formlu' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={gorunen.ust !== undefined ? undefined : altBaslik === undefined ? baslikKimlik : `${baslikKimlik} ${altBaslikKimlik}`}
        aria-label={gorunen.ust === undefined ? undefined : baslik}
        tabIndex={-1}
        onPointerDown={cekBasla}
        onPointerMove={cekSur}
        onPointerUp={(o) => { cekBirak(o, false); }}
        onPointerCancel={(o) => { cekBirak(o, true); }}
      >
        {tur !== 'tam' && <span className="tc-pencere-tutamak" aria-hidden="true" />}
        {gorunen.ust === undefined
          ? (
            <header className="tc-pencere-ust">
              {simge && <span className="tc-pencere-simge"><Simge ad={simge} /></span>}
              {altBaslik === undefined
                ? <h2 id={baslikKimlik} className="tc-pencere-baslik">{baslik}</h2>
                : <div className="tc-pencere-ad"><h2 id={baslikKimlik} className="tc-pencere-baslik">{baslik}</h2><p id={altBaslikKimlik} className="tc-pencere-altbaslik">{altBaslik}</p></div>}
              <button type="button" className="tc-pencere-kapat" onClick={kapat} aria-label="Kapat">
                <Simge ad="x" />
              </button>
            </header>
          )
          : gorunen.ust}
        <div className="tc-pencere-govde">{gorunen.children}</div>
        {gorunen.alt && <footer className="tc-pencere-alt">{gorunen.alt}</footer>}
      </div>
    </div>,
    document.body,
  );
  return (
    <>
      {pencere}
      {soruyor && <YaziSorusu don={() => { soruyorYaz(false); }} cik={() => { soruyorYaz(false); kapatmayiBitir(); }} />}
    </>
  );
}

// Penceresini kendisi çizen ekran da (Satın Alma Merkezi) aynı soruyu sorar.
export function YaziSorusu({ don, cik }: { don: () => void; cik: () => void }) {
  return (
    <Pencere
      acik kapat={don} baslik="Yazdıklarınız kaydedilmedi" yaziSorusu={false}
      alt={<><Dugme onClick={don} data-ilk-odak>Yazmaya dön</Dugme><Dugme tur="tehlike" onClick={cik}>Kaydetmeden çık</Dugme></>}
    >
      <p>Çıkarsanız yazdıklarınız silinir.</p>
    </Pencere>
  );
}
