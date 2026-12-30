import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { Raf } from '#paylasilan/sozlesme/atolye.ts';
import { Dugme, DurumKutusu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useRafOzetleri } from './depo-ozeti.ts';
import { RAF_TURU_ADI, type GozMalzemeleri } from './kurallar.ts';
import { rafDugmesi, type DonulenRaf } from './depo-secimi.ts';
import { kayanKap } from './kayan-kap.ts';
import { RAF_KENARI, dizilim, doluMetni, gozAdi, gozAnahtari, gozIcerigi, gozKutulari, gozSayisi, rafIcerigi, sigacakHucre, type Bolum, type GozYeri, type HucreBoyu } from './raf-toplu.ts';

// Bütün raflar tek ekranda (5454): her raf önden, her göz bir kutu; dolu göz boyalı, boş göz çerçeve. Üstüne gelince gözün ve
// rafın içi, basınca raf ayrıntısı. Dokunmatikte ilk dokunuş içini gösterir; ayrıntı aynı yere ikinci dokunuşla ya da karttaki düğmeyle açılır.

type Icerik = ReadonlyMap<string, GozMalzemeleri>;
interface Bakilan { salonId: number; raf: Raf; yer: GozYeri | null; kutu: HTMLElement; dokunma: boolean; klavye?: true }
interface Ozellikler {
  bolumler: readonly Bolum[];
  // Rafa ya da göze basılınca o rafın ayrıntısı açılır; göz verilmişse gözün içi de açık gelir.
  ac: (salonId: number, rafId: number, yer: GozYeri | null) => void;
  // Bölüm başlığının sağı (raf ekleme düğmesi).
  bolumEylemi?: (salonId: number) => ReactNode;
  // Stok Merkezi'nde rafsız depo bölümü de başlığıyla görünür: ilk raf oradan eklenir. Haritada yalnız rafı olan bölümler.
  bosBolumler?: boolean;
  // Ayrıntıdan dönülen raf: liste ekranda aynı yerde kalır, odak o rafın düğmesine döner.
  donulen?: DonulenRaf | null;
}

// Dokununca açılan kart ekranın yarısını geçmesin diye daha az satır yazar.
const KARTTA_EN_COK = { fare: 6, dokunma: 3 };
// Fare komşu rafa geçerken kart yanıp sönmesin; boşlukta kalınca kapansın (ms).
const BIRAKMA_SURESI = 200;
// Özet satırı ve alt boşluk (px).
const OZET_BOYU = 56;

export function TopluRaflar({ bolumler, ac, bolumEylemi, bosBolumler = false, donulen = null }: Ozellikler) {
  const istemci = useQueryClient();
  const gruplar = useMemo(() => bolumler.filter((b) => bosBolumler || b.raflar.length > 0).map((b) => ({ salon: b.salon, raflar: [...b.raflar].sort((x, y) => x.kod.localeCompare(y.kod, 'tr', { numeric: true })) })), [bolumler, bosBolumler]);
  const rafIdler = useMemo(() => gruplar.flatMap((g) => g.raflar.map((r) => r.id)), [gruplar]);
  const stok = useRafOzetleri(rafIdler);
  const kok = useRef<HTMLDivElement>(null);
  const [olcu, olcuYaz] = useState<{ hucre: HucreBoyu; en: number; olculdu: boolean }>({ hucre: { en: 20, boy: 15 }, en: 1200, olculdu: false });
  useLayoutEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const olc = () => {
      const ust = Math.max(0, k.getBoundingClientRect().top + (kayanKap(k)?.scrollTop ?? 0)), en = k.clientWidth;
      const parmak = window.matchMedia?.('(pointer: coarse)').matches === true;
      const hucre = sigacakHucre(gruplar.map((g) => g.raflar), { en, kalan: window.innerHeight - ust - OZET_BOYU, ekran: window.innerHeight - OZET_BOYU * 2, parmak });
      olcuYaz((o) => (o.en === en && o.hucre === hucre ? o : { hucre, en, olculdu: true }));
    };
    olc();
    const g = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(olc);
    g?.observe(k);
    window.addEventListener('resize', olc);
    return () => { g?.disconnect(); window.removeEventListener('resize', olc); };
  }, [gruplar]);
  const [bakilan, bakilanYaz] = useState<Bakilan | null>(null);
  const birakma = useRef<number | undefined>(undefined);
  const kapat = useCallback(() => { window.clearTimeout(birakma.current); bakilanYaz(null); }, []);
  const bak = useCallback((b: Bakilan) => { window.clearTimeout(birakma.current); bakilanYaz(b); }, []);
  const birak = useCallback(() => { window.clearTimeout(birakma.current); birakma.current = window.setTimeout(() => bakilanYaz(null), BIRAKMA_SURESI); }, []);
  useEffect(() => () => window.clearTimeout(birakma.current), []);
  const dokunulan = bakilan?.dokunma === true;
  useEffect(() => {
    if (!dokunulan) return undefined;
    const disari = (o: Event) => { if (!(o.target instanceof Element && o.target.closest('.tc-atolye-ic, .tc-atolye-toplu-raf'))) kapat(); };
    document.addEventListener('pointerdown', disari);
    return () => document.removeEventListener('pointerdown', disari);
  }, [dokunulan, kapat]);
  // Fare gezerken yalnız bakılan raf yeniden çizilsin: raflara verilen işlev hep aynıdır.
  const acSon = useRef(ac);
  useEffect(() => { acSon.current = ac; });
  const acSabit = useCallback((salonId: number, rafId: number, yer: GozYeri | null) => acSon.current(salonId, rafId, yer), []);
  // Göz boyu ölçülmeden önceki yükseklik gerçek değildir: yer ondan sonra bulunur.
  useLayoutEffect(() => {
    const d = donulen && olcu.olculdu && rafDugmesi(donulen.rafId);
    if (!d) return;
    const kap = kayanKap(d);
    if (donulen.ust === null) d.scrollIntoView?.({ block: 'center' });
    else if (kap) kap.scrollTop += d.getBoundingClientRect().top - donulen.ust;
    d.focus({ preventScroll: true });
  }, [donulen, olcu.olculdu]);
  const icerik = (id: number): Icerik | null => (stok.okur ? stok.bakiyeler.get(id) ?? null : null);

  if (gruplar.length === 0) return <DurumKutusu durum="bos" mesaj={`${bolumler.length === 1 ? 'Bu bölümde' : 'Haritada'} raf yok. Rafı yerleşim düzenleyicisinde ekleyin.`} />;
  const toplam = gruplar.reduce((t, g) => t + g.raflar.reduce((a, r) => a + gozSayisi(r), 0), 0);
  const dolu = !stok.okur || stok.okunuyor || stok.hata ? null : gruplar.reduce((t, g) => t + g.raflar.reduce((a, r) => a + (icerik(r.id)?.size ?? 0), 0), 0);
  return (
    <div ref={kok} className="tc-atolye-toplu" data-dokunma={dokunulan || undefined}>
      <div className="tc-atolye-toplu-ozet">
        <span><b>{rafIdler.length} raf</b> · {doluMetni(dolu, toplam)}</span>
        {stok.okur
          ? <p className="tc-atolye-toplu-anahtar" aria-hidden="true"><i />boş göz <i data-dolu />dolu göz{dolu === null && <><i data-bilinmez />stoğu okunmayan göz</>}</p>
          : <span className="tc-atolye-ipucu">Gözlerin doluluğu Stok'tan gelir; görmek için stok görme yetkisi gerekir.</span>}
      </div>
      {stok.hata && <DurumKutusu durum="hata" mesaj="Bazı rafların stoğu okunamadı." yenile={() => { void istemci.refetchQueries({ queryKey: anahtarlar.rafOzetleri }); }} />}
      {gruplar.map((g) => (
        <section key={g.salon.id} className="tc-atolye-toplu-bolum" aria-label={`${g.salon.kod} rafları`}>
          <header><h3><span className="mono">{g.salon.kod}</span> · {g.salon.ad}</h3>{bolumEylemi?.(g.salon.id)}</header>
          {g.raflar.length === 0 && <p className="tc-atolye-ipucu">Bu bölümde raf yok.</p>}
          <ul className="tc-atolye-toplu-raflar">
            {g.raflar.map((r) => (
              <TopluRaf key={r.id} salonId={g.salon.id} raf={r} icerik={icerik(r.id)} okunamadi={stok.okur && stok.hata && !stok.okunuyor && !stok.bakiyeler.has(r.id)} hucre={olcu.hucre} enCok={olcu.en - RAF_KENARI} bakilan={bakilan?.raf.id === r.id ? bakilan : null} bak={bak} birak={birak} kapat={kapat} ac={acSabit} />
            ))}
          </ul>
        </section>
      ))}
      {bakilan && <IcerikKarti b={bakilan} icerik={icerik(bakilan.raf.id)} okur={stok.okur} okunuyor={stok.okunuyor} kapat={kapat} ac={() => ac(bakilan.salonId, bakilan.raf.id, bakilan.yer)} />}
    </div>
  );
}

const ayniYer = (a: GozYeri | null, b: GozYeri | null): boolean => (a === null || b === null ? a === b : gozAnahtari(a) === gozAnahtari(b));

const TopluRaf = memo(function TopluRaf({ salonId, raf, icerik, okunamadi, hucre, enCok, bakilan, bak, birak, kapat, ac }: {
  salonId: number; raf: Raf; icerik: Icerik | null; okunamadi: boolean; hucre: HucreBoyu; enCok: number; bakilan: Bakilan | null;
  bak: (b: Bakilan) => void; birak: () => void; kapat: () => void; ac: Ozellikler['ac'];
}) {
  const kutu = useRef<HTMLLIElement>(null);
  const basis = useRef<string>('mouse');
  // Göz tek tek düğme değildir (yüzlerce durak olurdu): klavyeyle raf düğmesine gelinir, içi açılır, Enter ayrıntıya gider.
  const yerOku = (o: { target: EventTarget }): GozYeri | null => {
    const a = (o.target as Element).getAttribute('data-hucre');
    if (a === null) return null;
    const [bolme, kat, goz] = a.split('-').map(Number);
    return bolme && kat && goz ? { bolme, kat, goz } : null;
  };
  const gez = (o: PointerEvent) => {
    if (o.pointerType !== 'mouse' || !kutu.current) return;
    const yer = yerOku(o);
    if (!bakilan || !ayniYer(bakilan.yer, yer)) bak({ salonId, raf, yer, kutu: kutu.current, dokunma: false });
  };
  const toplam = gozSayisi(raf);
  const secili = bakilan?.yer ? gozAnahtari(bakilan.yer) : null;
  const d = dizilim(raf, hucre, enCok);
  const doluluk = `${doluMetni(icerik?.size ?? null, toplam)}${okunamadi ? ', stoğu okunamadı' : ''}`;
  return (
    <li ref={kutu} className="tc-atolye-toplu-raf" data-bakilan={bakilan !== null || undefined} data-pasif={!raf.aktif || undefined}
      onPointerDown={(o) => { basis.current = o.pointerType; }} onPointerMove={gez} onPointerLeave={(o) => { if (o.pointerType === 'mouse') birak(); }}
      onClick={(o) => {
        const yer = yerOku(o);
        if (basis.current !== 'mouse' && o.detail !== 0 && kutu.current && !(bakilan && ayniYer(bakilan.yer, yer))) { bak({ salonId, raf, yer, kutu: kutu.current, dokunma: true }); return; }
        ac(salonId, raf.id, yer);
      }}>
      <button type="button" className="tc-atolye-toplu-bas" data-raf={raf.id} aria-label={`Raf ${raf.kod}, ${raf.ad}, ${doluluk}, ayrıntıyı aç`}
        onFocus={(o) => { if (o.currentTarget.matches(':focus-visible') && kutu.current) bak({ salonId, raf, yer: null, kutu: kutu.current, dokunma: false, klavye: true }); }} onBlur={() => { if (!bakilan?.dokunma) kapat(); }}
        onKeyDown={(o) => { if (o.key === 'Escape') kapat(); }}>
        <b className="mono">{raf.kod}</b>
        <span>{icerik !== null ? `${icerik.size}/${toplam} dolu` : okunamadi ? 'okunamadı' : doluMetni(null, toplam)}</span>
        {!raf.aktif && <Rozet ton="pasif">Pasif</Rozet>}
      </button>
      <svg width={d.en} height={d.boy} viewBox={`0 0 ${String(d.en)} ${String(d.boy)}`} className="tc-atolye-toplu-cizim" aria-hidden="true">
        {gozKutulari(raf, hucre, d).map((k) => {
          const a = gozAnahtari(k);
          return (
            <rect key={a} data-hucre={a} data-dolu={icerik === null ? undefined : icerik.has(a)} data-secili={a === secili || undefined}
              x={k.x + 1} y={k.y + 1} width={hucre.en - 2} height={hucre.boy - 2} rx={2} />
          );
        })}
      </svg>
    </li>
  );
});

function IcerikKarti({ b, icerik, okur, okunuyor, kapat, ac }: { b: Bakilan; icerik: Icerik | null; okur: boolean; okunuyor: boolean; kapat: () => void; ac: () => void }) {
  const kart = useRef<HTMLDivElement>(null);
  const { raf, yer } = b;
  const kod = yer ? gozAdi(raf, yer) : raf.kod;
  const anahtar = `${String(raf.id)}:${yer ? gozAnahtari(yer) : ''}`;
  const [sigdir, sigdirYaz] = useState({ yer: '', satir: 0 });
  const enCok = sigdir.yer === anahtar ? sigdir.satir : b.dokunma ? KARTTA_EN_COK.dokunma : KARTTA_EN_COK.fare;
  const gozde = yer && icerik ? icerik.get(gozAnahtari(yer)) ?? [] : null;
  const satirlar = gozde ? gozIcerigi(gozde) : icerik ? rafIcerigi(icerik) : [];
  const cizilen = Math.min(enCok, satirlar.length);
  // Kart rafın yanında durur, bakılan rafı örtmez; fare gözler arasında gezerken yeri değişmez.
  useLayoutEffect(() => {
    const k = kart.current;
    if (!k) return undefined;
    if (b.dokunma) return undefined;
    const yerlestir = () => {
      const r = b.kutu.getBoundingClientRect(), pay = 8, en = document.documentElement.clientWidth, boy = window.innerHeight;
      // Fareyle açılan kart kaydırılamaz: ekrana sığmayan satır "+n malzeme daha"ya katılır.
      if (k.offsetHeight > boy - 2 * pay && cizilen > 1) { sigdirYaz({ yer: anahtar, satir: cizilen - 1 }); return; }
      const sagda = r.right + pay + k.offsetWidth <= en - pay, solda = r.left - pay - k.offsetWidth >= pay;
      const x = sagda ? r.right + pay : solda ? r.left - pay - k.offsetWidth : Math.max(pay, Math.min(r.left, en - k.offsetWidth - pay));
      const y = sagda || solda ? Math.max(pay, Math.min(r.top, boy - k.offsetHeight - pay)) : r.bottom + pay + k.offsetHeight <= boy ? r.bottom + pay : Math.max(pay, r.top - pay - k.offsetHeight);
      k.style.setProperty('--tc-atolye-ic-x', `${x}px`);
      k.style.setProperty('--tc-atolye-ic-y', `${y}px`);
    };
    yerlestir();
    // Tab yeni rafı görünür yere kaydırır: kart onunla gider, kapanmaz.
    const kayinca = b.klavye ? yerlestir : kapat;
    window.addEventListener('scroll', kayinca, true);
    return () => { window.removeEventListener('scroll', kayinca, true); };
  });
  // Dokunulan raf alttaki kartın üstünde kalan yere kayar; raf oraya sığmıyorsa dokunulan göz görünür.
  useLayoutEffect(() => {
    const k = kart.current;
    if (!k || !b.dokunma) return;
    const altinda = (e: Element) => e.getBoundingClientRect().bottom > k.getBoundingClientRect().top;
    if (altinda(b.kutu)) b.kutu.scrollIntoView?.({ block: 'start' });
    const goz = b.yer && b.kutu.querySelector(`[data-hucre="${gozAnahtari(b.yer)}"]`);
    if (goz && altinda(goz)) goz.scrollIntoView?.({ block: 'start' });
  }, [b]);
  const toplam = gozSayisi(raf);
  return createPortal(
    <div ref={kart} className="tc-atolye-ic" data-dokunma={b.dokunma || undefined} role="status">
      <header>
        <div><b className="mono">{kod}</b><span>{yer ? `Raf ${raf.kod} · Kat ${String(yer.kat)}` : raf.ad === RAF_TURU_ADI[raf.tur] ? raf.ad : `${raf.ad} · ${RAF_TURU_ADI[raf.tur]}`}</span></div>
        {b.dokunma ? <Dugme simge="x" aria-label="Kapat" onClick={kapat} /> : <small>{doluMetni(icerik?.size ?? null, toplam)}</small>}
      </header>
      {!okur ? <p>İçeriği görmek için stok görme yetkisi gerekir.</p>
        : icerik === null ? <p>{okunuyor ? 'Stok okunuyor…' : 'Bu rafın stoğu okunamadı.'}</p>
          : satirlar.length === 0 ? <p>{yer ? 'Bu göz boş.' : 'Bu raf boş.'}</p> : (
            <ul>
              {satirlar.slice(0, enCok).map((s) => <li key={s.anahtar}><span>{s.ad}{s.kod && <small className="mono">{s.kod}</small>}</span><span><b>{s.miktar}</b>{!yer && s.goz > 1 && <small>{s.goz} gözde</small>}</span></li>)}
              {satirlar.length > enCok && <li className="tc-atolye-ic-fazla">+{satirlar.length - enCok} malzeme daha</li>}
            </ul>
          )}
      {b.dokunma ? <Dugme tur="birincil" onClick={ac}>Raf ayrıntısını aç</Dugme> : <footer><Simge ad="target" boyut="k" /> Tıklayınca raf ayrıntısı açılır</footer>}
    </div>,
    document.body,
  );
}
