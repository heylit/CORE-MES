import { Dugme, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import type { FoySatiri, KuralBaglami } from '../kurallar/index.ts';
import { KartKesiti } from '../olcu-modeli/OlcuModeli.tsx';
import { KiminMalzemesi } from '../ortak/musteri-mali.tsx';
import { TurluKod } from '../ortak/TurKunyesi.tsx';
import type { StokMiktarlari } from '../stok-miktari.tsx';
import type { KatalogKarti, KartKaydi } from '../tipler.ts';
import { ELDE_BASLIGI, eldeDokumu, EldeMiktari, type DokumSatiri } from './elde.tsx';
import { erpKodu, turAdi, turKisa, turOf } from './kategori.ts';
import { OnayRozeti } from './paneller.tsx';

const EN_COK = 10;
// Özet karta girmeden karar verdiren bilgidir; teknik özellikler, eşdeğerler ve kod açıklamaları kartın kendisindedir.
const KARTTA_KALAN = new Set(['Eşdeğerler ve diğer adlar', 'Teknik özellikler', 'Ek özellikler', 'Kod ve açıklamalar']);
export function ozetSatirlari(x: KartKaydi, b: KuralBaglami): FoySatiri[] {
  const l = K.foyVerisi(x, b).bolumler.filter((f) => !KARTTA_KALAN.has(f.baslik)).flatMap((f) => f.satirlar).filter((s) => s.ad !== 'ERP kodu');
  const erp = erpKodu(x);
  return [...l.slice(0, EN_COK - 1), ...(erp ? [{ ad: 'ERP kodu', deger: erp }] : [])];
}

const dokumSatiri = (d: DokumSatiri) => <div key={d.ad}><dt>{d.ad}</dt><dd>{d.miktar}</dd></div>;

// 4715: satıra basınca listenin yanında açılan özet; liste, arama ve seçim yerinde kalır.
export function YanOzet({ kart, b, stok, yazabilir, kapat, ac, duzenle, kopyala }: {
  kart: KatalogKarti; b: KuralBaglami; stok: StokMiktarlari; yazabilir: boolean; kapat: () => void; ac: () => void; duzenle: () => void; kopyala: () => void;
}) {
  const x = kart.kayit;
  const tur = turOf(x);
  const dokum = eldeDokumu(stok.miktar(kart.no));
  return (
    <aside className="tc-mk-ozet" aria-label="Kart özeti" onKeyDown={(o) => { if (o.key === 'Escape') { o.stopPropagation(); kapat(); } }}>
      <header>
        <TurluKod kod={x.com.kod} tur={tur} kisa={turKisa(tur, b)} ad={turAdi(tur, b)} />
        {yazabilir && <Dugme simge="kopya" aria-label="Kopyala" title="Kopyala" onClick={kopyala} />}
        <Dugme simge="x" aria-label="Özeti kapat" title="Özeti kapat (Esc)" onClick={kapat} />
      </header>
      <h2>{x.com.ad}</h2>
      <div className="tc-mk-ozet-durum">
        <OnayRozeti x={x} b={b} />
        {K.talepVar(x, b) && <Rozet ton="uyari">Değişiklik talebi</Rozet>}
        {stok.okur && <span className="tc-mk-ozet-stok"><small>{ELDE_BASLIGI}</small><EldeMiktari stok={stok} no={kart.no} yer="ozet" /></span>}
      </div>
      {dokum && (
        <>
          <dl aria-label="Eldeki miktarın yerleri">{dokum.yerler.map(dokumSatiri)}</dl>
          <dl className="tc-elde-hesap" aria-label="Boştaki miktarın hesabı">{dokum.hesap.map(dokumSatiri)}</dl>
        </>
      )}
      <div className="tc-mk-ozet-eylem">
        <Dugme tur="birincil" onClick={ac}>Kartı aç<Simge ad="chev-right" boyut="k" /></Dugme>
        {yazabilir && !K.pasifKilitli(x, b) && <Dugme simge="edit" onClick={duzenle}>Düzenle</Dugme>}
      </div>
      <KartKesiti x={x} b={b} />
      <dl>
        <KiminMalzemesi x={x} satir={(ad, deger) => <div><dt>{ad}</dt><dd>{deger}</dd></div>} />
        {ozetSatirlari(x, b).map((s) => <div key={s.ad}><dt>{s.ad}</dt><dd>{s.deger}</dd></div>)}
      </dl>
    </aside>
  );
}
