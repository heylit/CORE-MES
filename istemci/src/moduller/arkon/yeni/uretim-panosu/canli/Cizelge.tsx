import type { CizelgeHali, MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import type { PanoIsi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { saatMetni } from '../../../../../ortak/veri/zaman-metni.ts';
import { gecenSure } from '../kurallar.ts';
import { isAdi, kisaAn } from './kurallar.ts';
import { olcu } from './parcalar.tsx';

const HAL_ADI: Readonly<Record<CizelgeHali, string>> = { calisti: 'Çalıştı', 'planli-durus': 'Planlı duruş', durdu: 'Durdu', durakli: 'Duraklı', ariza: 'Arıza', bakim: 'Bakımda' };
const HEP_GORUNEN: readonly CizelgeHali[] = ['calisti', 'durdu', 'durakli', 'planli-durus'];
const SAAT = 3_600_000;
export interface CizelgeSatiri { anahtar: string; kod: string; c: MakineCizelgesi }
const saati = (ms: number): string => saatMetni(new Date(ms).toISOString());

// Makinenin günü: solda olan, şimdi çizgisi, sağda planlanan işler. Çizelge makineye aittir; kişinin günü çizilmez.
export function Cizelge({ satirlar, isler, suren, simdi, ac }: { satirlar: readonly CizelgeSatiri[]; isler: ReadonlyMap<number, PanoIsi>; suren: ReadonlySet<number>; simdi: number; ac: (anahtar: string) => void }) {
  const bas = Math.min(...satirlar.map((s) => Date.parse(s.c.bas)));
  const uzun = Math.max(simdi, ...satirlar.map((s) => Date.parse(s.c.bit))) - bas;
  const x = (ms: number): number => Math.max(0, Math.min(100, ((ms - bas) / uzun) * 100));
  // Bir dakikadan kısa duruş da görünsün diye şeridin en küçük genişliği vardır.
  const yer = (a: number, b: number) => olcu({ '--tc-cn-x': `${String(x(a))}%`, '--tc-cn-en': `${String(Math.max(0.6, x(b) - x(a)))}%` });
  const nokta = (ms: number) => olcu({ '--tc-cn-x': `${String(x(ms))}%` });
  const adim = (uzun > 14 * SAAT ? 4 : 2) * SAAT;
  const saatler = Array.from({ length: Math.floor(uzun / adim) + 1 }, (_, i) => bas + i * adim);
  const haller = new Set<CizelgeHali>([...HEP_GORUNEN, ...satirlar.flatMap((s) => s.c.seritler.map((g) => g.hal))]);
  const tek = satirlar.length === 1;
  return (
    <div className="tc-cn-cizelge">
      <div className="tc-cn-eksen" aria-hidden="true">{saatler.filter((s) => Math.abs(x(s) - x(simdi)) > 5).map((s) => <i key={s} ref={nokta(s)} data-yakin={Math.abs(x(s) - x(simdi)) < 13 || undefined}>{saati(s)}</i>)}</div>
      {satirlar.map(({ anahtar, kod, c }) => (
        <div key={anahtar} className="tc-cn-serit" data-tek={tek || undefined}>
          {tek ? null : <button type="button" className="tc-cn-serit-ad" onClick={() => ac(anahtar)}>{kod}</button>}
          <div className="tc-cn-zaman" role="img" aria-label={`${kod}: ${c.seritler.length === 0 ? 'bugün kayıt yok' : c.seritler.map((g) => `${saatMetni(g.bas)} ${HAL_ADI[g.hal]}`).join(', ')}`}>
            {saatler.map((s) => <i key={s} className="tc-cn-cizik" ref={nokta(s)} />)}
            {c.seritler.map((g) => <i key={g.bas} className="tc-cn-gecmis" data-hal={g.hal} ref={yer(Date.parse(g.bas), Date.parse(g.bit))} title={`${saatMetni(g.bas)}–${saatMetni(g.bit)} ${HAL_ADI[g.hal]}`} />)}
            {c.planlar.flatMap((p) => { const is = isler.get(p.isEmriId); return is === undefined ? [] : [
              <i key={p.isEmriId} className="tc-cn-plan" data-suren={suren.has(p.isEmriId) || undefined} ref={yer(Date.parse(p.bas), Date.parse(p.bit))} title={`${isAdi(is)}, ${saatMetni(p.bit)}`}>{isAdi(is)}</i>]; })}
            <i className="tc-cn-simdi" ref={nokta(simdi)}><b>{saati(simdi)}</b></i>
          </div>
        </div>
      ))}
      <div className="tc-cn-aciklama" aria-hidden="true">{[...haller].map((hal) => <span key={hal} data-hal={hal}><i />{HAL_ADI[hal]}</span>)}<span data-hal="plan"><i />Planlanan iş</span><span data-hal="yok"><i />Kayıt yok</span></div>
    </div>
  );
}

// Duruşlar gerçek saatleriyle, tek satırda.
export function DurusListesi({ c, simdi }: { c: MakineCizelgesi; simdi: number }) {
  if (c.duruslar.length === 0) return c.seritler.length === 0 ? <p className="tc-cn-soluk">Bugün kayıt yok.</p> : null;
  return (
    <ul className="tc-cn-duruslar">
      {c.duruslar.map((d) => (
        <li key={`${d.hal}${d.bas}`} data-hal={d.hal}><i /><b>{kisaAn(d.bas, simdi)}{d.bit === null ? ', sürüyor' : `–${saatMetni(d.bit)}`}</b>
          <span>{[d.neden ?? (d.hal === 'durdu' ? 'Neden yazılmamış' : HAL_ADI[d.hal]), gecenSure(d.bas, d.bit === null ? simdi : Date.parse(d.bit)), (d.planliDk ?? 0) > 0 ? `arasında planlı duruş ${String(d.planliDk)} dk` : null].filter(Boolean).join(' · ')}</span></li>
      ))}
    </ul>
  );
}
