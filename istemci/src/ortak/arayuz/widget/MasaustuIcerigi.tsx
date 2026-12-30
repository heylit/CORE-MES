import './widget.css';
import './masaustu.css';
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import { MasaustuBaglami, OneGetirBaglami } from '../grafik/kucuk.tsx';
import { Simge } from '../Simge.tsx';
import { AkisKarti, AkisKucuk, AkisListesi, AkisSaatleri, BolumSecici, rayHarfi, useAkisVerileri, useBolum } from './akis.tsx';
import { useCam, useCamAyari } from './cam.ts';
import { DIKKAT, masaustuWidgetlari, seritWidgetlari } from './dizilim.ts';
import { Galeri, HazirDizilim, useDuzenleme, type DuzenlemeGirdisi } from './duzenleme.tsx';
import { AkisYeri, GizliKaynaklar, akisAnahtari, enEski, enYeni, useKaynakDurumlari, useKaynakVerileri, widgetDurumu } from './kaynak-verisi.tsx';
import { ALT_TUS_BOYU, ALT_TUS_ENI, KISA_BOY, KUCUK_SINIRI, KUCUK_YUKSEKLIK, buyukBoy, ogeSayisi, pencereyiBoyutla, sayfalaraBol, type PencereBoyu } from './masaustu-boyu.ts';
import type { PanelAyari } from './panel-ayari.ts';
import { SiradakiKart, SiradakiKucuk, siradakiTonu, useSiradaki } from './SiradakiIs.tsx';
import { SeritOgesi, Tuslar, Widget, saatMetni } from './WidgetIcerik.tsx';
import { ESKI_MS } from './yenileme.ts';
import './masaustu.css';

// Açılışın ve düğmelerin boyutlandırması da olay verir: bu süre içinde gelen, kişinin kenardan çekmesi sayılmaz.
const BIZDEN_MS = 700;

function useBoy(pencere: Window) {
  const oku = useCallback(() => ({ en: pencere.innerWidth, boy: pencere.innerHeight }), [pencere]);
  const [boy, boyYaz] = useState(oku);
  const bizden = useRef(Date.now() + BIZDEN_MS);
  const elle = useRef(false);
  useEffect(() => {
    const olc = () => { if (Date.now() >= bizden.current) elle.current = true; boyYaz(oku()); };
    boyYaz(oku());
    pencere.addEventListener('resize', olc);
    return () => { pencere.removeEventListener('resize', olc); };
  }, [pencere, oku]);
  const boyutla = (yeni: PencereBoyu) => { bizden.current = Date.now() + BIZDEN_MS; elle.current = false; pencereyiBoyutla(pencere, yeni); };
  return { boy, elle, boyutla };
}

// Yenileme durunca yeni veri gelmez, ekran da kendiliğinden çizilmez: eskidiği saate bakarak anlaşılır.
const SAATE_BAKMA_MS = 30_000;
function useSimdi(pencere: Window): number {
  const [simdi, simdiYaz] = useState(Date.now);
  useEffect(() => {
    const zaman = pencere.setInterval(() => { simdiYaz(Date.now()); }, SAATE_BAKMA_MS);
    return () => { pencere.clearInterval(zaman); };
  }, [pencere]);
  return simdi;
}

const BLOK = '[data-wg-blok], .tc-wg-kutu';
const SATIR = '.tc-wg-ak-satir, .tc-wg-kutu > *, .tc-wg-kutu li, .tc-mp-kutu, .tc-wg-tuslar > *';
// Sayfa geçince içerik kaydırılmış durur; yer, kaydırmadan etkilenmesin diye içeriğin kendi başına göre ölçülür.
function yeri(ic: HTMLElement, e: Element) {
  const [k, bas] = [e.getBoundingClientRect(), ic.getBoundingClientRect().top];
  return { ust: Math.round(k.top - bas), alt: Math.round(k.bottom - bas) };
}

// Sığmayan widget'lar kaydırılmaz, sayfa sayfa gösterilir: pencerede kaydırma çubuğu çıkmaz. Widget ancak pencereden uzunsa bölünür.
function useSayfalar(pencere: Window, kap: RefObject<HTMLDivElement | null>, ic: RefObject<HTMLDivElement | null>, etkin: boolean) {
  const [sayfalar, sayfalarYaz] = useState<readonly number[]>([0]);
  const [secili, seciliYaz] = useState(0);
  const sayfa = Math.min(secili, sayfalar.length - 1);
  const [akanUst, akanUstYaz] = useState(0);
  useLayoutEffect(() => {
    const [k, i] = [kap.current, ic.current];
    if (!etkin || k === null || i === null) return undefined;
    const olc = () => {
      const yeni = sayfalaraBol([...i.querySelectorAll(BLOK)].map((e) => ({ ...yeri(i, e), akar: e.hasAttribute('data-wg-akar'), satirlar: [...e.querySelectorAll(SATIR)].map((s) => yeri(i, s).ust) })), k.clientHeight);
      const akan = i.querySelector('[data-wg-akar]');
      akanUstYaz(akan === null ? 0 : yeri(i, akan).ust);
      sayfalarYaz((onceki) => (onceki.join() === yeni.join() ? onceki : yeni));
    };
    olc();
    // Ana sayfanın gözlemcisi değil pencereninki: ana sayfa arka plandayken onunki haber vermez.
    const Gozlemci = (pencere as Window & Partial<typeof globalThis>).ResizeObserver;
    if (Gozlemci === undefined) return undefined;
    const g = new Gozlemci(olc);
    g.observe(k);
    g.observe(i);
    return () => { g.disconnect(); };
  }, [pencere, kap, ic, etkin]);
  // Öteki sayfanın widget'ları klavyeyle de ulaşılmaz; yoksa odak görünmeyen bağlantıya gider.
  useLayoutEffect(() => {
    const i = ic.current;
    if (i === null) return;
    const [bas, son] = [sayfalar[sayfa] ?? 0, sayfalar[sayfa + 1] ?? Infinity];
    i.style.transform = etkin && bas > 0 ? `translateY(${String(-bas)}px)` : '';
    for (const e of i.querySelectorAll<HTMLElement>(`${BLOK}, ${SATIR}`)) {
      const { ust, alt } = yeri(i, e);
      e.style.visibility = !etkin || (ust < son && (ust >= bas || alt > bas)) ? '' : 'hidden';
    }
  });
  return { sayfa, adet: etkin ? sayfalar.length : 1, git: seciliYaz, saatsiz: (sayfalar[sayfa] ?? 0) > akanUst };
}

function Arac({ simge, ad, basili, kapali, yap }: { simge: SimgeAdi; ad: string; basili?: boolean; kapali?: boolean; yap: () => void }) {
  return <button type="button" className="tc-wg-arac" aria-label={ad} title={ad} aria-pressed={basili} aria-disabled={kapali} onClick={() => { if (kapali !== true) yap(); }}><Simge ad={simge} boyut="k" /></button>;
}

interface Ozellikler extends DuzenlemeGirdisi {
  pencere: Window;
  kisiId: number;
  // Masaüstü resminin seçildiği sayfa.
  ayarYolu: string;
  masa: PanelAyari['masa'];
  masaYaz: (masa: PanelAyari['masa']) => void;
  kayitHatasi: string | null;
}
const BOY_YAZMA_MS = 300;

// Masaüstü penceresinin içeriği: öteki programların üstünde, herkesin göreceği yerdedir. Tutar, firma ve kişi adı yazılmaz; neyin
// gizlendiği de sayılmaz, herkeste aynı sabit yazı durur.
export function MasaustuIcerigi({ pencere, kisiId, ayarYolu, masa, masaYaz, kayitHatasi, ...tam }: Ozellikler) {
  // Yalnız burada çizilebilenler düzenlenir; ötekiler kişinin kaydında kalır.
  const cizilen = masaustuWidgetlari(tam.dizilim.cizilen);
  const girdi = { ...tam, dizilim: { ...tam.dizilim, cizilen }, widgetlar: masaustuWidgetlari(tam.widgetlar) };
  const { genisler, tuslar } = girdi.dizilim;
  const duzenleme = useDuzenleme(girdi);
  const [duzenle, duzenleYaz] = useState(false);
  const { boy, elle, boyutla } = useBoy(pencere);
  const { akislar } = girdi.dizilim;
  const [secilenBolum, bolumYaz] = useBolum(kisiId, girdi.dizilim);
  const [seciliSatir, seciliSatirYaz] = useState<string | null>(null);
  const akisVerileri = useAkisVerileri();
  const [acilis] = useState(() => buyukBoy(girdi.dizilim, secilenBolum !== null));
  const kucuk = boy.boy <= KUCUK_SINIRI;
  const veri = useKaynakVerileri();
  const durumlar = useKaynakDurumlari();
  const simdi = useSimdi(pencere);
  const katman = useRef<HTMLDivElement>(null);
  const [cam] = useCamAyari(kisiId);
  useCam(pencere, katman, cam);
  const kap = useRef<HTMLDivElement>(null);
  const ic = useRef<HTMLDivElement>(null);
  const { sayfa, adet, git, saatsiz } = useSayfalar(pencere, kap, ic, !kucuk && !duzenle);
  // "Bugün dikkat" pencerede liste değil sıradaki iş kartıdır; düzenlerken öteki widget'lar gibi kutuda durur.
  const dikkat = cizilen.find((w) => w.anahtar === DIKKAT);
  const kartli = dikkat !== undefined && !duzenle;
  const serit = seritWidgetlari(cizilen, ogeSayisi(boy.en));
  // Kapalı bölüm okunmaz. Küçük hâl iş kartıdır; iş kartı olmayan kişide akışın ilk satırı onun yerini alır.
  const akis = duzenle || (kucuk && dikkat !== undefined) ? null : secilenBolum;
  const gorunen = akis === null && !kucuk ? cizilen : dikkat !== undefined ? [dikkat] : akis === null ? serit : [];
  const akisVerisi = akis === null ? undefined : akisVerileri.veriler.get(akis.anahtar);
  const akisOkumasi = akis === null ? undefined : durumlar.get(akisAnahtari(akis));
  const satir = akisVerisi?.satirlar.find((s) => s.anahtar === seciliSatir) ?? (dikkat === undefined ? akisVerisi?.satirlar[0] : undefined);
  const siradaki = useSiradaki(dikkat, veri.veriler, kisiId, simdi, kucuk ? 'kucuk' : duzenle ? 'duzen' : satir !== undefined ? 'satir' : 'kart');
  // Kart ilk sayfadadır: öteki sayfada basılan satır da görünür karta geçer, dönünce o sayfa açılır.
  const satirinSayfasi = useRef(0);
  const satirSec = (anahtar: string | null) => { if (satir === undefined) satirinSayfasi.current = sayfa; seciliSatirYaz(anahtar); if (anahtar !== null) git(0); };
  const bolumSec = (anahtar: string | null) => { seciliSatirYaz(null); git(0); bolumYaz(anahtar); };
  // Kalkan düğmenin odağı belgenin başına düşmez, basılan satıra döner.
  const iseDon = () => { flushSync(() => { git(satirinSayfasi.current); }); kap.current?.querySelector<HTMLElement>('.tc-wg-ak-satir[aria-pressed="true"]')?.focus(); seciliSatirYaz(null); };
  const dikkatOkumasi = dikkat && widgetDurumu(dikkat, durumlar);
  // Yazı büyütülmüşse kart da büyür: kısa pencerenin sınırı yazıyla birlikte ölçülür.
  const yaziOrani = Number.parseFloat(pencere.getComputedStyle(pencere.document.documentElement).fontSize) / 16 || 1;
  const altTuslar = !duzenle && boy.boy >= ALT_TUS_BOYU * yaziOrani && boy.en >= ALT_TUS_ENI * yaziOrani;
  const kisa = boy.boy < KISA_BOY * yaziOrani;

  // Yalnız kişinin çektiği boy hatırlanır; çekmediyse boy her açılışta dizilimden gelir. Küçükken kapanan pencere büyük açılır.
  const buyut = () => { boyutla(masa?.elle === true ? masa : buyukBoy(girdi.dizilim, secilenBolum !== null)); };
  useEffect(() => {
    const zaman = window.setTimeout(() => {
      const cekildi = elle.current && !kucuk;
      const yeni = cekildi ? { ...boy, elle: true, kucuk } : { ...(masa?.elle === true ? masa : { ...acilis, elle: false }), kucuk };
      if (yeni.en !== masa?.en || yeni.boy !== masa.boy || yeni.elle !== masa.elle || yeni.kucuk !== masa.kucuk) masaYaz(yeni);
    }, BOY_YAZMA_MS);
    return () => { window.clearTimeout(zaman); };
  });

  const sayfayiGetir = useContext(OneGetirBaglami);
  const oneGetir = (o: MouseEvent) => { if ((o.target as Element).closest('a') !== null) sayfayiGetir(); };
  const saat = enYeni(durumlar);
  const eski = enEski(gorunen, durumlar, akis === null ? undefined : akisAnahtari(akis));
  const eskidi = eski > 0 && simdi - eski >= ESKI_MS;
  // Küçükken sayılara yer kalsın diye yalnız saat görünür.
  const eskiYazisi = `Son yenileme ${saatMetni(eski)}. Yenilemek için basın.`;
  const eskiUyarisi = eskidi && (
    <p className="tc-wg-masa-eski" role="status" title={kucuk ? eskiYazisi : undefined}>
      <Simge ad="alert" boyut="k" />{kucuk ? <><span aria-hidden="true">{saatMetni(eski)}</span><span className="tc-wg-okunur">{eskiYazisi}</span></> : <span>{eskiYazisi}</span>}
    </p>
  );
  const kapat = (o: KeyboardEvent) => { if (o.key === 'Escape' && duzenle) { o.stopPropagation(); duzenleYaz(false); } };
  return (
    <MasaustuBaglami.Provider value>
      <div className="tc-wg-masa" data-kucuk={kucuk || undefined} data-kisa={kisa || undefined} data-ton={satir !== undefined ? satir.ton : kartli ? siradakiTonu(siradaki, simdi) : undefined} onClick={oneGetir} onKeyDown={kapat}>
        <div className="tc-wg-ms-zemin" aria-hidden="true"><div ref={katman} className="tc-wg-ms-cam" /></div>
        <GizliKaynaklar widgetlar={gorunen} bildir={veri.bildir} />
        {akis !== null && <AkisYeri key={akis.anahtar} akis={akis} saat={simdi} bildir={akisVerileri.bildir} />}
        {kucuk ? (
          <>
            {eskiUyarisi}
            {dikkat !== undefined ? <SiradakiKucuk durum={siradaki} okuma={dikkatOkumasi} simdi={simdi} /> : akis !== null ? <AkisKucuk akis={akis} veri={akisVerisi} okuma={akisOkumasi} /> : serit.map((w) => (
              <Link key={w.anahtar} className="tc-wg-masa-oge" to={w.yol}><small aria-hidden="true">{w.ad}</small><SeritOgesi tanim={w} veri={veri} /></Link>
            ))}
            {gorunen.length === 0 && akis === null && <span className="tc-wg-masa-oge">Widget’lar</span>}
            <Arac simge="expand" ad="Büyüt" yap={buyut} />
          </>
        ) : (
          <>
            <header className="tc-wg-masa-bas">
              {duzenle || akislar.length === 0 ? <h2>{duzenle ? 'Düzenle' : 'Bugün'}</h2> : <BolumSecici akislar={akislar} acik={akis} sec={bolumSec} />}
              <small className="mono" title="Son yenileme">{saat > 0 ? saatMetni(saat) : ''}</small>
              {akis === null && <Arac simge={duzenle ? 'check' : 'edit'} ad={duzenle ? 'Düzenlemeyi bitir' : 'Düzenle'} basili={duzenle} yap={() => { duzenleYaz(!duzenle); }} />}
              <Arac simge="minus" ad="Küçült" yap={() => { duzenleYaz(false); boyutla({ en: boy.en, boy: KUCUK_YUKSEKLIK }); }} />
            </header>
            {eskiUyarisi}
            {kayitHatasi !== null && <p className="tc-wg-masa-eski" role="alert"><Simge ad="alert" boyut="k" /><span>{kayitHatasi}</span></p>}
            <div ref={kap} className="tc-wg-masa-kap" data-duzen={duzenle || undefined}>
              <div ref={ic} className="tc-wg-masa-ic">
                {satir !== undefined ? <AkisKarti satir={satir} don={dikkat === undefined ? undefined : iseDon} /> : kartli && <SiradakiKart durum={siradaki} okuma={dikkatOkumasi} simdi={simdi} />}
                {!altTuslar && <div data-wg-blok=""><Tuslar tuslar={tuslar} veriler={veri.veriler} eklenebilir={duzenleme.eklenebilirTuslar} eylem={duzenle ? duzenleme.tus : undefined} /></div>}
                {akis !== null && <AkisListesi akis={akis} veri={akisVerisi} okuma={akisOkumasi} secili={satir?.anahtar} sec={satirSec} harf={rayHarfi(boy.en, 16 * yaziOrani)} />}
                {akis === null && cizilen.length === 0 && !duzenle && (
                  <p className="tc-wg-bos">Burada widget yok. <button type="button" onClick={() => { duzenleYaz(true); }}>Widget ekleyin</button></p>
                )}
                {akis === null && <div className="tc-wg-izgara">
                  {(kartli ? cizilen.filter((w) => w !== dikkat) : cizilen).map((w) => (
                    <Widget key={w.anahtar} tanim={w} genis={genisler.has(w.anahtar)} veri={veri} durum={widgetDurumu(w, durumlar)} eylem={duzenle ? duzenleme.widget : undefined} />
                  ))}
                </div>}
                {duzenle && <><Galeri duzenleme={duzenleme} />{duzenleme.sifirla !== null && <HazirDizilim sifirla={duzenleme.sifirla} />}<Link className="tc-wg-ms-ayar" to={ayarYolu}><Simge ad="eye" boyut="k" />Saydamlık ve masaüstü resmi</Link></>}
              </div>
            </div>
            {/* Süren sayfada satırların saatleri önceki sayfada kalmıştır; yeri her sayfada ayrılır, yoksa sayfa sayısı gidip gelir. */}
            {adet > 1 && !kisa && akisVerisi && akisVerisi.satirlar.length > 0 && <AkisSaatleri veri={akisVerisi} gizli={!saatsiz} />}
            {altTuslar && <Tuslar tuslar={tuslar} veriler={veri.veriler} />}
            <footer className="tc-wg-masa-alt">
              <span>Bazı işler yalnız programda görünür.</span>
              {adet > 1 && (
                <span className="tc-wg-masa-sayfa" role="group" aria-label="Widget sayfaları">
                  <Arac simge="chev-left" ad="Önceki" kapali={sayfa === 0} yap={() => { git(sayfa - 1); }} />
                  <span className="mono">{sayfa + 1}/{adet}</span>
                  <Arac simge="chev-right" ad="Sonraki" kapali={sayfa === adet - 1} yap={() => { git(sayfa + 1); }} />
                </span>
              )}
            </footer>
          </>
        )}
      </div>
    </MasaustuBaglami.Provider>
  );
}
