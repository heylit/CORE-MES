import type { ReactNode } from 'react';
import { sayi } from '../bicim.ts';
import type { RrDurumu } from '../veri.ts';
import { disKontrolMu, fasonMu, hazirlikBolumu, type Adim } from './kurallar.ts';
import { OpCipi } from './OpSeridi.tsx';
import { bagMetni, fasonAdi, renkSinifi } from './ortak.tsx';

// Dosyada ya da şablonda boş bırakılıp operasyon kataloğundan dolan alanlar (5089).
export type KatalogAlani = 'istasyon' | 'hazirlik' | 'islem';
export type KatalogAlanlari = ReadonlySet<KatalogAlani>;
export const KATALOGDAN_YOK: KatalogAlanlari = new Set();

// Adımın dolu her değeri kendi adıyla; boş olan yazılmaz. Sayı ile birim satır sonunda ayrılmaz.
export interface AdimDegeri { ad: string; metin: string; katalogdan: boolean }
export function adimDegerleri(a: Adim, k: KatalogAlanlari = KATALOGDAN_YOK): AdimDegeri[] {
  const l: AdimDegeri[] = [];
  const ekle = (ad: string, n: number | null | undefined, birim: string, katalogdan = false) => {
    if (n !== null && n !== undefined) l.push({ ad, metin: birim === '%' ? `%${sayi(n)}` : `${sayi(n)}\u00a0${birim}`, katalogdan });
  };
  if (fasonMu(a) || disKontrolMu(a)) ekle('termin', a.terminGun, 'gün');
  else {
    const h = hazirlikBolumu(a);
    // Katalog hazırlığı ayrı tutmaz, yalnız toplamı bilir: hazırlığa sıfır yazılmaz.
    ekle('hazırlık', k.has('hazirlik') && h.hazirlik === 0 ? null : h.hazirlik, 'dk', k.has('hazirlik'));
    ekle('ayar', h.ayarDk, 'dk', k.has('hazirlik'));
    ekle('işlem', a.proc, 'dk', k.has('islem'));
    ekle('değişim', a.chg, 'dk');
    if ((a.cevrimdeParca ?? 1) !== 1) ekle('çevrimde', a.cevrimdeParca, 'parça');
  }
  ekle('bekleme', a.beklemeDk, 'dk');
  if (a.rejectPct > 0) ekle('fire', a.rejectPct, '%');
  return l;
}

export function AdimDegerleri({ a, katalogdan }: { a: Adim; katalogdan: KatalogAlanlari }) {
  const l = adimDegerleri(a, katalogdan);
  if (l.length === 0) return <small>{fasonMu(a) || disKontrolMu(a) ? 'termin yok' : 'süre yok'}</small>;
  return (
    <small className="tc-rr1-ao-degerler">
      {l.map((x) => <span key={x.ad} className="tc-rr1-ao-deger">{x.ad} <b>{x.metin}</b>{x.katalogdan && <i> katalogdan</i>}</span>)}
    </small>
  );
}

// Dosya önizlemesinde ve değer taşıyan şablonda aynı satır: OP, operasyon, ad, yer ve bağımlılık, değerler, giren malzemeler.
export function AdimOzetSatiri({ durum, a, katalogdan, ek }: { durum: RrDurumu; a: Adim; katalogdan: KatalogAlanlari; ek?: ReactNode }) {
  const op = (durum.opdefs ?? []).find((x) => x.id === a.opId);
  const ist = (durum.stations ?? []).find((x) => x.id === a.stationId);
  const mak = (durum.machines ?? []).find((x) => x.id === a.machineId);
  const giren = a.ins.map((x) => {
    const m = (durum.items ?? []).find((y) => y.id === x.itemId);
    return `${m?.code ?? '?'} ${sayi(x.qty)}\u00a0${m?.unit ?? ''}${x.scrap > 0 ? ` (fire %${sayi(x.scrap)})` : ''}`;
  });
  return (
    <li className="tc-rr1-ao-satir">
      <span className="tc-rr1-sb-opno">{`OP ${String(a.seq)}`}</span>
      <OpCipi kod={op?.abbr ?? op?.code ?? '?'} renk={renkSinifi(a.stationId)} />
      <span className="tc-rr1-sb-adimad">{a.name}
        <small>
          {fasonMu(a) ? `fason: ${fasonAdi(durum.fasonFirms, a.fasonId)}` : ist ? `${ist.code} ${ist.name}` : 'istasyon yok'}
          {!fasonMu(a) && ist && katalogdan.has('istasyon') && <i> katalogdan</i>}
          {mak ? ` · ${mak.code}` : ''}{` · ${bagMetni(a)}`}
        </small>
        <AdimDegerleri a={a} katalogdan={katalogdan} />
        {giren.length > 0 && <small>giren: <b>{giren.join(', ')}</b></small>}
        {ek}
      </span>
    </li>
  );
}
