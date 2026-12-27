import { useEffect, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { Simge, useAcilirKonum, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { useKatman } from '../../../../ortak/arayuz/katman.ts';
import { adimAdi, adimGuncelle, girenTekrari, girenTekrarIletisi, turKisa, type Adim, type Dugum, type Malzeme } from './kurallar.ts';
import { HizliEkle } from './MalzemeSecici.tsx';
import { SayiAlani, type RotaEkrani } from './ortak.tsx';

export type KalemTuru = 'giren' | 'yan';

const dusukMu = (m: Malzeme): boolean => (m.min ?? 0) > 0 && m.stock !== null && m.stock < (m.min ?? 0);

// Hattaki adımın girenleri ya da yan ürünleri: kartın üstündeki tek düğmeyle açılır. Miktar burada yazılır, satır burada silinir ve
// eklenir; adımın kartı sıkışmaz. Ada dokununca kalemin kendi ayrıntısı (fire, kart, listeden değiştirme) açılır.
export function KalemPenceresi({ r, kok, a, tur, capaBul, acikYm, ymDegistir, kapat }: {
  r: RotaEkrani; kok: Dugum; a: Adim; tur: KalemTuru; capaBul: () => HTMLElement | null; acikYm: ReadonlySet<string>; ymDegistir: (nid: string) => void; kapat: () => void;
}) {
  const { h } = r.duzen;
  const { bildir } = useBildirim();
  const { capa, katman } = useAcilirKonum<HTMLElement, HTMLDivElement>(true);
  const odak = useKatman<HTMLDivElement>(true, kapat);
  // Çapa, kayıtta numarası değişen adımın yeniden çizilen düğmesidir: her çizimde güncel olanı bulunur.
  (capa as MutableRefObject<HTMLElement | null>).current = capaBul();
  useEffect(() => {
    const disari = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (katman.current?.contains(t) || capaBul()?.contains(t)) return;
      kapat();
    };
    document.addEventListener('pointerdown', disari);
    return () => { document.removeEventListener('pointerdown', disari); };
  });
  const giren = tur === 'giren';
  const duzen = r.duzen.duzenlenebilir(kok.id);
  const sahip = h.malzeme.get(kok.id);
  const dugum = kok.adimlar.find((x) => x.a.id === a.id);
  const alan = giren ? 'ins' : 'outs';
  const yaz = (f: (x: Adim) => Adim, metin: string) => { r.duzen.degistir(kok.id, (l) => adimGuncelle(l, a.id, f), metin); };
  const ad = giren ? 'Giren' : 'Yan ürün';
  const ekle = (m: Malzeme, n: number) => {
    if (giren && girenTekrari(a, m.id) !== null) { bildir('hata', girenTekrarIletisi(m.code)); return; }
    yaz((x) => (giren ? { ...x, ins: [...x.ins, { itemId: m.id, qty: n, scrap: 0 }] } : { ...x, outs: [...x.outs, { itemId: m.id, qty: n, kind: 'yan' as const }] }),
      `${m.code} ${giren ? 'giren' : 'yan ürün'} eklendi`);
  };
  const kalemler = giren ? a.ins : a.outs;
  const miktarYaz = (sira: number, v: number) => {
    yaz((x) => ({ ...x, [alan]: x[alan].map((g, i) => (i === sira ? { ...g, qty: v } : g)) }), `${ad} miktarı değişti`);
  };
  return createPortal(
    <div ref={(el) => { (katman as MutableRefObject<HTMLDivElement | null>).current = el; (odak as MutableRefObject<HTMLDivElement | null>).current = el; }}
      className="tc-acilir-katman tc-rr1-kpen" role="dialog" tabIndex={-1} aria-label={`${adimAdi(a)} ${giren ? 'girenleri' : 'yan ürünleri'}`}
      onKeyDown={(e) => { if (e.key === 'Delete') e.stopPropagation(); }}>
      <div className="tc-rr1-cekmece-bas">
        <b>{adimAdi(a)} {giren ? 'girenleri' : 'yan ürünleri'} <small className="tc-rr1-ipucu">1 {sahip?.unit ?? 'adet'} için</small></b>
        <button type="button" className="tc-rr1-ib" onClick={kapat} aria-label="Pencereyi kapat" title="Kapat (Esc)"><Simge ad="x" boyut="k" /></button>
      </div>
      {kalemler.map((x, sira) => {
        const m = h.malzeme.get(x.itemId);
        const alt = giren ? dugum?.girenler.find((g) => g.sira === sira)?.dugum : undefined;
        const akisli = alt !== undefined && alt.adimlar.length > 0 && !alt.dongu;
        const kod = m?.code ?? 'Silinmiş kart';
        return (
          <div key={`${x.itemId}-${String(sira)}`} className="tc-rr1-kpen-satir">
            <span className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${m?.type ?? 'yok'}`}>{m ? turKisa(m.type) : '?'}</span>
            <button type="button" className="tc-rr1-kpen-ad" title={`${kod} ${m?.name ?? ''}: ayrıntısını aç`}
              onClick={() => { r.sec({ tur, urunId: kok.id, adimId: a.id, sira, nid: alt?.nid ?? kok.nid, miktar: alt?.miktar ?? kok.miktar * x.qty }); kapat(); }}>
              <b>{kod}</b><small>{m?.name ?? ''}</small>
            </button>
            {m && dusukMu(m) && <span className="tc-rr1-kpen-stok" title={`Stok minimumun altında: ${String(m.stock)} ${m.unit ?? ''}, en az ${String(m.min)}`}><Simge ad="alert" boyut="k" /><span className="tc-gizli-etiket">Stok düşük</span></span>}
            <SayiAlani etiket={`${kod} miktarı`} kisa="" deger={x.qty} birim={m?.unit ?? ''} kapali={!duzen} pozitif yaz={(v) => { if (v !== null) miktarYaz(sira, v); }} />
            {akisli && (
              <button type="button" className="tc-rr1-exp" aria-expanded={acikYm.has(alt.nid)} title={`${kod} akışını hattın üstünde ${acikYm.has(alt.nid) ? 'gizle' : 'göster'}`}
                onClick={() => { ymDegistir(alt.nid); kapat(); }}>
                <Simge ad="layers" boyut="k" /> {String(alt.adimlar.length)} adım
              </button>
            )}
            {duzen && (
              <button type="button" className="tc-rr1-ib" aria-label={`${kod} kalemini kaldır`} title="Kaldır"
                onClick={() => { yaz((y) => ({ ...y, [alan]: y[alan].filter((_, i) => i !== sira) }), `${ad} kaldırıldı`); }}>
                <Simge ad="x" boyut="k" />
              </button>
            )}
          </div>
        );
      })}
      {duzen && (
        <div className="tc-rr1-kpen-alt">
          <HizliEkle liste={[...h.malzeme.values()]} girdi={giren} haricId={giren ? kok.id : null} ekle={ekle} etiket={giren ? 'Giren malzeme' : 'Yan ürün'} />
          <button type="button" className="tc-rr1-linkbtn" onClick={() => { r.sec({ tur: giren ? 'girenEkle' : 'yanEkle', urunId: kok.id, adimId: a.id, yerine: null }); kapat(); }}>
            Listeden seç (tür süzgeci ve Logo)
          </button>
        </div>
      )}
    </div>, document.body);
}
