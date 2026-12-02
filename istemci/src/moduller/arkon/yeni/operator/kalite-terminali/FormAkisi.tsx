import { useEffect, useRef, useState } from 'react';
import { Dugme, Simge } from '../../../../../ortak/arayuz/index.ts';
import type { FormAdimi, FormIcerigi } from '../../../../kalite-merkezi/disari.ts';
import { Alan, Madde, TabloAdimi } from './FormAdimlari.tsx';
import { akisEksikleri, formBolumleri, tusKaydirmasi, type AkisEksigi } from './kurallar.ts';

// 4060-3 a: terminal formu Kalite Merkezi'ndeki gibi tek sayfa akar; bütün bölümler açık, yan listeden bölüme gidilir.
// Zorunlu alan denetimi tek tek kiptekiyle aynıdır; eksik kaldıkça "Özete geç" kapalıdır ve ilk eksiğe götüren düğme görünür.
export function FormAkisi({ adimlar, icerik, degistir, bitir }: {
  adimlar: readonly FormAdimi[]; icerik: FormIcerigi; degistir: (ic: FormIcerigi) => void; bitir: () => void;
}) {
  const bolumler = formBolumleri(adimlar);
  const eksikler = akisEksikleri(bolumler, icerik);
  const [etkin, etkinYaz] = useState(0);
  // Eldivenle tek tuş takımı: dokunulan sayı alanının altında açılır. Baştan açık değildir; açık olsaydı dar ekranda alttaki yapışık
  // çubuk ilk açılışta tuşların alt satırlarını örterdi.
  const [sayi, sayiYaz] = useState<string | null>(null);
  const kutular = useRef<(HTMLElement | null)[]>([]);
  const ogeler = useRef(new Map<string, HTMLElement | null>());
  const cubuk = useRef<HTMLDivElement | null>(null);
  // Aynı tuş takımı yeniden görünür kılınsın diye (Eksiğe git o alana dönerken) sayaç.
  const [yeniden, yenidenYaz] = useState(0);
  const [gidilecek, gidilecekYaz] = useState<{ n: number; sayac: number } | null>(null);
  // Açılan tuş takımı görünür yere kayar; alttaki yapışık çubuğun örttüğü satırlar da görünsün diye ek kaydırma kurallardadır (tusKaydirmasi).
  useEffect(() => {
    const tuslar = sayi ? ogeler.current.get(sayi)?.querySelector<HTMLElement>('.tc-kt-tuslar') : null;
    if (!tuslar) return;
    tuslar.scrollIntoView?.({ block: 'nearest' });
    const alt = cubuk.current;
    if (!alt) return;
    const kap = kaydirilanKap(tuslar);
    const tus = tuslar.getBoundingClientRect();
    const kapUst = kap === document.scrollingElement || kap === document.documentElement ? 0 : kap.getBoundingClientRect().top;
    const fark = tusKaydirmasi(tus.top, tus.bottom, alt.getBoundingClientRect().top, parseFloat(getComputedStyle(alt).paddingBlockStart) || 0, kapUst);
    if (fark !== 0) kap.scrollBy?.({ top: fark });
  }, [sayi, yeniden]);
  const kaydir = (n: number) => {
    etkinYaz(n);
    kutular.current[n]?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  // Bölüme gitmek açık tuş takımını kapatır; çubuk iki satıra döner, kaydırma yerleşim güncellendikten sonra yapılır (aşağıdaki etki).
  const git = (n: number) => {
    if (sayi === null) { kaydir(n); return; }
    etkinYaz(n);
    sayiYaz(null);
    gidilecekYaz({ n, sayac: Date.now() });
  };
  const ilkEksik: AkisEksigi | undefined = eksikler[0];
  // Eksiğe git: ilk eksik bir sayı alanıysa onun tuş takımı açılır ve görünür kılınır; değilse bölüme gidilir.
  const eksigeGit = (e: AkisEksigi) => {
    if (e.adim.tur === 'alan' && e.adim.alan.tur === 'sayi') {
      etkinYaz(e.bolumSira);
      sayiYaz(e.adim.anahtar);
      yenidenYaz((n) => n + 1);
      return;
    }
    git(e.bolumSira);
  };
  useEffect(() => {
    if (gidilecek) kaydir(gidilecek.n);
  }, [gidilecek]);
  return (
    <div className="tc-kt-akis">
      <nav className="tc-kt-akis-yan" aria-label="Form bölümleri">
        <ol>
          {bolumler.map((b, i) => {
            const eksik = eksikler.filter((e) => e.bolumSira === i).length;
            const hayir = b.adimlar.some((a) => a.tur === 'madde' && icerik.liste[a.anahtar] === 'Hayır');
            const durum = eksik ? undefined : hayir ? 'nok' : 'ok';
            return (
              <li key={b.bolum}>
                <button type="button" aria-current={i === etkin ? 'step' : undefined} data-durum={durum} onClick={() => git(i)}>
                  <span className="tc-kt-akis-no">{durum === 'ok' ? <Simge ad="check" boyut="k" /> : i + 1}</span>
                  <span className="tc-kt-akis-ad">{b.baslik}</span>
                  {eksik ? <small className="tc-kt-akis-eksik">{eksik} eksik</small> : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="tc-kt-akis-govde">
        {bolumler.map((b, i) => (
          <section key={b.bolum} className="tc-kt-akis-bolum" aria-label={b.baslik} data-etkin={i === etkin || undefined}
            ref={(el) => { kutular.current[i] = el; }} onPointerDownCapture={() => etkinYaz(i)} onFocusCapture={() => etkinYaz(i)}>
            <h3 className="tc-kt-akis-baslik"><span className="tc-kt-akis-no">{i + 1}</span>{b.baslik}</h3>
            {b.adimlar.map((a) => (
              <div key={a.tur === 'tablo' ? `t${String(a.bolum)}` : a.anahtar} className="tc-kt-akis-oge" data-tur={a.tur}
                ref={a.tur === 'tablo' ? undefined : (el) => { ogeler.current.set(a.anahtar, el); }}>
                {a.tur === 'madde' ? <Madde a={a} icerik={icerik} degistir={degistir} />
                  : a.tur === 'alan' ? <Alan a={a} icerik={icerik} degistir={degistir} sayiSec={{ secili: sayi === a.anahtar, sec: () => { sayiYaz(a.anahtar); yenidenYaz((k) => k + 1); } }} />
                    : <TabloAdimi a={a} icerik={icerik} degistir={degistir} />}
              </div>
            ))}
          </section>
        ))}
        {/* Tuş takımı açıkken çubuk tek satırda iki eşit düğmedir ("N eksik", "Özete geç"): kısa ve dar ekranda tuş takımıyla birlikte sığsın.
            Uzun eksik açıklaması o sırada yalnız ekran okuyucuya kalır. */}
        <div className="tc-kt-onay tc-kt-akis-alt" ref={cubuk} data-sikisik={sayi ? '' : undefined}>
          {ilkEksik ? (
            <>
              <small className={sayi ? 'tc-gizli-etiket' : 'tc-kt-akis-eksik'} role="status">
                {eksikler.length} eksik · {ilkEksik.adim.baslik}: {ilkEksik.adim.tur === 'madde' ? `${ilkEksik.adim.metin} · ` : ''}{ilkEksik.metin}
              </small>
              {sayi ? (
                <Dugme simge="alert" className="tc-kt-eksik-tus" aria-label={`Eksiğe git: ${String(eksikler.length)} eksik`} onClick={() => eksigeGit(ilkEksik)}>{eksikler.length} eksik</Dugme>
              ) : <Dugme simge="alert" onClick={() => eksigeGit(ilkEksik)}>Eksiğe git</Dugme>}
            </>
          ) : null}
          {sayi ? null : <span className="tc-kt-bosluk" />}
          <Dugme tur="birincil" {...(sayi ? {} : { boyut: 'ana' as const })} simge="check" disabled={!!ilkEksik} onClick={bitir}><span className="tc-kt-kisalir">Özete geç</span></Dugme>
        </div>
      </div>
    </div>
  );
}

// Tuş takımını taşıyan en yakın kaydırılan kap; yoksa sayfa. Gövde sayılmaz: yatay taşmayı gizlediği için dikeyde "auto" görünür ama
// sayfayı kaydıran o değil, belgenin kaydırma ögesidir.
function kaydirilanKap(el: HTMLElement): Element {
  for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    const y = getComputedStyle(e).overflowY;
    if ((y === 'auto' || y === 'scroll') && e.scrollHeight > e.clientHeight) return e;
  }
  return document.scrollingElement ?? document.documentElement;
}
