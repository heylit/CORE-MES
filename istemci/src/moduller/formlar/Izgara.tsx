import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { hucreAdlari, hucreAnahtari, izgaraSatirlari, izgaraSutunPaylari } from '#paylasilan/sozlesme/formlar-izgara.ts';
import type { Oge } from '#paylasilan/sozlesme/formlar.ts';

// Birleşik hücreli kâğıt tablosu. Şablonda ve kapalı kayıtta düz yazı, açık kayıtta hücre başına bir kutu çizilir.
type IzgaraOgesi = Extract<Oge, { tur: 'izgara' }>;
type Hucreler = Readonly<Record<string, string>>;

// Büyük çizelgede tuşa basınca yalnız yazılan hücre yeniden çizilir.
const HucreKutusu = memo(function HucreKutusu({ yer, ad, deger, yaz }: { yer: string; ad: string; deger: string; yaz: (yer: string, d: string) => void }) {
  return <input className="tc-frm-izgara-kutu" data-yer={yer} aria-label={ad} title={deger === '' ? ad : `${ad}: ${deger}`} maxLength={500} value={deger} onChange={(e) => yaz(yer, e.target.value)} />;
});

// Aşağı, yukarı ok ve Enter aynı sütunun komşu kutusuna götürür; arada başlık varsa atlanır.
function okla(e: KeyboardEvent<HTMLTableElement>) {
  const yon = e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || e.key === 'Enter' ? -1 : 0;
  const yer = e.target instanceof HTMLElement ? e.target.dataset['yer'] : undefined;
  if (yon === 0 || yer === undefined) return;
  e.preventDefault();
  const [s, k] = yer.split('-').map(Number) as [number, number];
  for (let n = s + yon; n >= 0 && n < e.currentTarget.rows.length; n += yon) {
    const hedef = e.currentTarget.querySelector<HTMLInputElement>(`input[data-yer="${hucreAnahtari(n, k)}"]`);
    if (hedef !== null) { hedef.focus(); return; }
  }
}

export function Izgara({ oge, hucreler = {}, yaz, baslikId }: { oge: IzgaraOgesi; hucreler?: Hucreler; yaz?: ((h: Record<string, string>) => void) | undefined; baslikId?: string | undefined }) {
  const satirlar = useMemo(() => izgaraSatirlari(oge), [oge]);
  const paylar = useMemo(() => izgaraSutunPaylari(oge), [oge]);
  const adlar = useMemo(() => hucreAdlari(oge), [oge]);
  // Yazma işlevi değişmez kalır ki öbür hücreler yeniden çizilmesin; son değerler buradan okunur.
  const son = useRef({ hucreler, yaz });
  useLayoutEffect(() => { son.current = { hucreler, yaz }; });
  const yazHucre = useCallback((yer: string, d: string) => {
    const { [yer]: _, ...kalan } = son.current.hucreler;
    const yeni = d === '' ? kalan : { ...kalan, [yer]: d };
    son.current = { ...son.current, hucreler: yeni };
    son.current.yaz?.(yeni);
  }, []);
  // Sütun payları tablonun içeriğinden gelir; stil dosyası yalnız toplam payı bilir.
  const tablo = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const toplam = paylar.reduce((t, p) => t + p, 0);
    tablo.current?.style.setProperty('--frm-izgara-pay', String(toplam));
    tablo.current?.querySelectorAll('col').forEach((c, i) => { c.style.setProperty('width', `${String(((paylar[i] ?? 0) / toplam) * 100)}%`); });
  }, [paylar]);
  // Dar ekranda satır ve sütun başlığı görüş dışında kalır; yazılan hücrenin yeri tablonun üstünde yazar.
  const [odak, odakYaz] = useState<string | null>(null);
  return (
    <>
    {odak !== null && <p className="tc-frm-izgara-yer" aria-hidden="true">{adlar.get(odak) ?? ''}</p>}
    <div className="tc-frm-tablo-sar tc-frm-izgara-sar" onFocus={(e) => odakYaz(e.target instanceof HTMLElement ? e.target.dataset['yer'] ?? null : null)}>
      <table ref={tablo} className="tc-frm-izgara" aria-labelledby={baslikId} aria-label={baslikId === undefined ? oge.baslik : undefined}
        onKeyDown={yaz === undefined ? undefined : okla}>
        <colgroup>{paylar.map((_, i) => <col key={i} />)}</colgroup>
        <tbody>
          {satirlar.map((satir, s) => (
            <tr key={s}>
              {satir.map((h) => {
                const yer = hucreAnahtari(h.s, h.k);
                const ortak = { rowSpan: h.ss, colSpan: h.ks, className: `tc-frm-izgara-${h.rol}` };
                if (h.rol === 'baslik') return <th key={yer} {...ortak}>{h.metin}</th>;
                if (h.rol !== 'doldur') return <td key={yer} {...ortak}>{h.metin}</td>;
                const deger = hucreler[yer] ?? '';
                return <td key={yer} {...ortak}>{yaz === undefined ? deger : <HucreKutusu yer={yer} ad={adlar.get(yer) ?? ''} deger={deger} yaz={yazHucre} />}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

// Çok hücreli formda öğe görünüme yaklaşınca çizilir; o ana kadar yaklaşık yüksekliği kadar yer tutar.
export function Yaklasinca({ satir, children }: { satir: number; children: ReactNode }) {
  const [cizildi, cizildiYaz] = useState(() => typeof IntersectionObserver === 'undefined');
  const kap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    kap.current?.style.setProperty('--frm-satir', String(satir));
    if (cizildi || kap.current === null) return undefined;
    const g = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { cizildiYaz(true); g.disconnect(); } }, { rootMargin: '800px' });
    g.observe(kap.current);
    return () => g.disconnect();
  }, [cizildi, satir]);
  if (cizildi) return children;
  return <div ref={kap} className="tc-frm-bekleyen" />;
}

const COK_HUCRE = 2000;
export const cokHucreli = (ogeler: readonly Oge[]): boolean => ogeler.reduce((n, o) => n + (o.tur === 'izgara' ? o.satir * o.sutun : 0), 0) > COK_HUCRE;
