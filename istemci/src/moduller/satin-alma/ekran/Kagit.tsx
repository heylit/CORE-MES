import { useEffect, useState, type ReactNode } from 'react';
import type { FormGorunumu, FormKagidi, GorunumOgesi } from '#paylasilan/satin-alma-form-pdf.ts';
import { DurumKutusu } from '../../../ortak/arayuz/index.ts';
import './kagit.css';

// 4441 D8: PDF'in yerleşiminden çizilen kâğıt (A4, mm). Ekrandaki kâğıt indirilen ve e-postayla giden PDF'le aynıdır: konumlar ve
// metin genişlikleri çiziciden gelir, tarayıcı yalnız boyar. Renkler belgenindir (baskı), ekran teması uygulanmaz.
const YAZI_TIPI = "'CoreMesBelge', Carlito, Calibri, sans-serif";
const ES_YAZI = "'Courier New', Courier, monospace";
const PT = 25.4 / 72;
// PDF'teki kesik çizgi 0,6 / 0,9 pt.
const KESIK = `${String(0.6 * PT)} ${String(0.9 * PT)}`;

function Oge({ o, logo }: { o: GorunumOgesi; logo: string | null }): ReactNode {
  switch (o.tur) {
    case 'metin':
      return (
        <text x={o.x} y={o.taban} fontSize={o.boyut * PT} fontFamily={o.yazi === 'es' ? ES_YAZI : YAZI_TIPI} fontWeight={o.yazi === 'kalin' ? 700 : 400}
          fill={o.renk} {...(o.genislik > 0 ? { textLength: o.genislik, lengthAdjust: 'spacingAndGlyphs' } : {})}>{o.metin}</text>
      );
    case 'cizgi':
      return <line x1={o.x1} y1={o.y1} x2={o.x2} y2={o.y2} stroke={o.renk} strokeWidth={o.kalinlik} {...(o.kesik ? { strokeDasharray: KESIK } : {})} />;
    case 'kutu':
      return <rect x={o.x} y={o.ust} width={o.g} height={o.h} fill={o.zemin ?? 'none'} {...(o.cerceve ? { stroke: o.cerceve, strokeWidth: o.kalinlik } : {})} />;
    case 'resim':
      return logo ? <image href={logo} x={o.x} y={o.ust} width={o.g} height={o.h} preserveAspectRatio="none" /> : null;
  }
}

/** Kâğıdın sayfaları alt alta; her sayfa kutunun genişliğine ölçeklenir. */
export function KagitSayfalari({ gorunum, logo, etiket }: { gorunum: FormGorunumu; logo: string | null; etiket: string }) {
  const n = gorunum.sayfalar.length;
  return (
    <div className="sa-belge-kutu sa-kok sa-kagit" aria-label={etiket} data-sayfa={n}>
      {gorunum.sayfalar.map((s, i) => (
        <svg key={i} className="sa-kagit-sayfa" viewBox="0 0 210 297" role="group" aria-label={`Sayfa ${String(i + 1)} / ${String(n)}`}>
          <rect className="sa-kagit-zemin" x={0} y={0} width={210} height={297} />
          {s.map((o, j) => <Oge key={j} o={o} logo={logo} />)}
        </svg>
      ))}
    </div>
  );
}

type Durum = { tur: 'bekliyor' } | { tur: 'hazir'; gorunum: FormGorunumu } | { tur: 'hata'; hata: unknown };

/**
 * Kâğıdı yerleştirir ve çizer. Çizilemezse (kâğıt alınamadı, yazı tipi inmedi) yedek, basılmayan bir notla gösterilir: ekrandaki HTML
 * kâğıt. Yerleşim çizicisi (pdf-lib, yazı tipi) ilk kâğıtta yüklenir. kagit null iken bekler.
 */
// ek (4581): arkasına eklenen belge (Sipariş Emri'nin şartnamesi); kendi sayfa numarasıyla, aynı sayfa dizisinde çizilir (PDF'teki gibi).
export function Kagit({ kagit, ek = null, logo, etiket, yedek, hata: disHata = null }: {
  kagit: Omit<FormKagidi, 'logo'> | null; ek?: Omit<FormKagidi, 'logo'> | null; logo: string | null; etiket: string; yedek: ReactNode; hata?: unknown;
}) {
  const [durum, durumYaz] = useState<Durum>({ tur: 'bekliyor' });
  useEffect(() => {
    if (kagit === null) return undefined;
    let canli = true;
    durumYaz({ tur: 'bekliyor' });
    import('./kagit-cizimi.ts')
      .then(async (m) => {
        const g = await m.kagitGorunumu(kagit, logo);
        return ek === null ? g : { sayfalar: [...g.sayfalar, ...(await m.kagitGorunumu(ek, logo)).sayfalar] };
      })
      .then((gorunum) => { if (canli) durumYaz({ tur: 'hazir', gorunum }); })
      .catch((h: unknown) => { if (canli) durumYaz({ tur: 'hata', hata: h }); });
    return () => { canli = false; };
  }, [kagit, ek, logo]);
  if (disHata !== null || (kagit !== null && durum.tur === 'hata')) {
    return (
      <>
        <p className="sa-ekran-not sa-belge-uyari sa-kagit-yedek" role="note">
          Kâğıt PDF çizimiyle gösterilemedi; aşağıdaki ön izleme tarayıcı çizimidir, PDF'ten az farklı olabilir. Yazdır / PDF yine e-postaya eklenen belgeyi indirir.
        </p>
        {yedek}
      </>
    );
  }
  if (kagit === null || durum.tur !== 'hazir') return <DurumKutusu durum="yukleniyor" mesaj="Kâğıt hazırlanıyor" />;
  return <KagitSayfalari gorunum={durum.gorunum} logo={logo} etiket={etiket} />;
}
