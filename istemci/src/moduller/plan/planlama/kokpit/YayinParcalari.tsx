import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KapaliSaatIsi } from '#paylasilan/sozlesme/plan.ts';
import type { TaslakCatismasi } from '#paylasilan/sozlesme/planlama.ts';
import { Dugme, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { gunSaat } from '../motor/atolye/canli-onizleme.ts';
import { baskasiVarMi, degisenOzeti, kaynakYazisi, SECENEKLER, type YayinSatiri, type YayinYeri } from './yayin.ts';

export const NOT_EN_COK = 500;
const ILK_SATIR = 8;
export const yerYazisi = (y: YayinYeri): string => (y.ad === null ? gunSaat(y.baslangic) : `${y.ad} ${gunSaat(y.baslangic)}`);

// Bir işin eski ve yeni yeri. Satıra basınca Kokpit o işi gösterir. ilk: canlı plan yok, eski yer hiç olmadı. rozet yalnız geciken işte yazar.
export function IsSatirlari({ l, gosterilen, goster, en, ilk = false, gec }: {
  l: readonly YayinSatiri[]; gosterilen: string | null; goster: (x: YayinSatiri) => void; en: number; ilk?: boolean; gec?: (x: YayinSatiri) => string | null;
}) {
  const [tumu, setTumu] = useState(false);
  return (
    <>
      <ul className="ypn-liste">
        {(tumu ? l : l.slice(0, en)).map((x) => {
          const rozet = gec?.(x) ?? null;
          return (
            <li key={x.anahtar} data-tur={x.tur}>
              <button type="button" title="Planda göster" aria-current={gosterilen === x.anahtar || undefined} onClick={() => { goster(x); }}>
                <b className="mono">{x.emirNo}</b> <span>{`OP ${String(x.opNo)}`}</span>
                <small>
                  {x.tur === 'yeni' ? <>{ilk ? 'İlk kez: ' : 'Yeni yerleşti: '}<b>{x.yeni === null ? '—' : yerYazisi(x.yeni)}</b></>
                    : x.tur === 'cikti' ? <>{'Plandan çıktı: '}{x.eski === null ? '—' : yerYazisi(x.eski)}</>
                      : <><s>{x.eski === null ? '—' : yerYazisi(x.eski)}</s><span className="ypn-yeni-yer"><Simge ad="chev-right" boyut="k" /><span className="tc-gizli-etiket">yeni yeri</span><b>{x.yeni === null ? '—' : yerYazisi(x.yeni)}</b></span></>}
                </small>
                {rozet !== null && <Rozet ton="hata" gorunum="cizgi">{rozet}</Rozet>}
              </button>
            </li>
          );
        })}
      </ul>
      {!tumu && l.length > en && <button type="button" className="ypn-bag" onClick={() => { setTumu(true); }}>{`${String(l.length - en)} tane daha`}</button>}
    </>
  );
}
export function Degisenler({ l, gosterilen, goster, bos }: { l: readonly YayinSatiri[]; gosterilen: string | null; goster: (x: YayinSatiri) => void; bos: string }) {
  if (l.length === 0) return <p className="ypn-sessiz">{bos}</p>;
  return (
    <>
      <p className="ypn-sessiz">{degisenOzeti(l)}</p>
      <IsSatirlari l={l} gosterilen={gosterilen} goster={goster} en={ILK_SATIR} />
    </>
  );
}

// Bakılacak ya da çözülecek tek iş: ne oldu, neden, yapılacak iş.
export interface BakilacakIs { anahtar: string; ne: string; neden?: string; engel?: true; dugme?: ReactNode }
const ILK_BAKILACAK = 5;
export function BakilacakIsler({ l, en = ILK_BAKILACAK }: { l: readonly BakilacakIs[]; en?: number }) {
  const [tumu, setTumu] = useState(false);
  return (
    <>
      <ul className="ypn-bakilacak">
        {(tumu ? l : l.slice(0, en)).map((x) => (
          <li key={x.anahtar} data-engel={x.engel}>
            <div {...(x.engel ? { role: 'alert' } : {})}><Simge ad="alert" boyut="k" /><span><b>{x.ne}</b>{x.neden !== undefined && <small>{x.neden}</small>}</span>{x.dugme}</div>
          </li>
        ))}
      </ul>
      {!tumu && l.length > en && <button type="button" className="ypn-bag" onClick={() => { setTumu(true); }}>{`${String(l.length - en)} tane daha`}</button>}
    </>
  );
}

// Az satırla açılır: yanındaki değişenler listesi ve karar düğmeleri telefonda da yakın kalır.
const ILK_KAPALI = 4;
// Aynı günde biten işte ikinci tarih yazılmaz.
const aralikYazisi = (bas: string, bit: string): string => {
  const [b, z] = [gunSaat(bas), gunSaat(bit)], gun = b.slice(0, b.lastIndexOf(' ') + 1);
  return `${b} → ${z.startsWith(gun) ? z.slice(gun.length) : z}`;
};
// 4931: kapalı saate düşen işler. Önerilen yol planı yeniden kurmaktır; canlıya alınırsa saatler aynen yayınlanır. odakla: liste kararın
// reddiyle geldi; kişi ikinci kez basmadan görsün diye sayfa ona kayar ve odak ona geçer.
export function KapaliSaatUyarisi({ isler, odakla = false, children }: { isler: readonly KapaliSaatIsi[]; odakla?: boolean; children: ReactNode }) {
  const [tumu, setTumu] = useState(false);
  const kutu = useRef<HTMLElement>(null);
  useEffect(() => { if (odakla) { kutu.current?.scrollIntoView?.({ block: 'start' }); kutu.current?.focus({ preventScroll: true }); } }, [odakla, isler]);
  return (
    <section ref={kutu} tabIndex={-1} className="ypn-tam ypn-kapali" role="alert" aria-label="Kapalı saate düşen işler">
      <h3><Simge ad="clock" boyut="k" />Kapalı saate düşen iş <span>{isler.length}</span></h3>
      <p>Bu işler makinenin ya da kişinin çalışmadığı saate düşüyor. {children}</p>
      <ul>
        {(tumu ? isler : isler.slice(0, ILK_KAPALI)).map((x) => (
          <li key={`${String(x.isEmriId)}-${x.kaynak}-${x.baslangic}`}><b className="mono">{x.emirNo}</b><span>{`OP ${String(x.opNo)}`}</span><span>{x.kaynak}</span><span>{aralikYazisi(x.baslangic, x.bitis)}</span></li>
        ))}
      </ul>
      {!tumu && isler.length > ILK_KAPALI && <button type="button" className="ypn-bag" onClick={() => { setTumu(true); }}>{`${String(isler.length - ILK_KAPALI)} tane daha`}</button>}
    </section>
  );
}
// Karar düğmesinin üstünde: telefonda liste ekranın dışında kalır.
export const KapaliSaatSayisi = ({ adet, yer = 'yukarıda' }: { adet: number; yer?: 'yukarıda' | 'aşağıda' }) => <p className="ypn-kapali-sayi"><Simge ad="clock" boyut="k" />{`${String(adet)} iş kapalı saate düşüyor; liste ${yer}.`}</p>;
export const KAPALI_SAAT_SONUCU = 'Yine de canlıya alırsanız saatler aynen yayınlanır ve işler onay kaydına yazılır.';

export function MetinAlani({ etiket, deger, yaz, zorunlu, odakla = false }: { etiket: string; deger: string; yaz: (v: string) => void; zorunlu: boolean; odakla?: boolean }) {
  const alan = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (odakla) alan.current?.focus(); }, [odakla]);
  return (
    <label className="tc-alan">
      <span className="tc-alan-etiket">{etiket}</span>
      <textarea ref={alan} className="tc-alan-kutu" rows={2} maxLength={NOT_EN_COK} value={deger} required={zorunlu} aria-invalid={(zorunlu && deger.trim() === '') || undefined} onChange={(e) => { yaz(e.target.value); }} />
    </label>
  );
}

const KAYNAK_SIMGESI = { ben: 'user', diger: 'users', ayar: 'gear', eksen: 'cpu' } as const;
type Secim = Record<string, 'benim' | 'onun'>;

// Araya giren değişiklik aynı emre, tezgâha ya da plan ayarına dokunduysa her biri için hangisinin kalacağı seçilir (3733): satır kimin, ne
// zaman, neyi değiştirdiğini yazar. Seçim taslağa yazılır ve plan yeniden dizilir; kişi göndereceği planı görür.
export function SecimListesi({ l, bekle, yaz }: { l: readonly TaslakCatismasi[]; bekle: boolean; yaz: (s: Secim) => void }) {
  const [secim, setSecim] = useState<Secim>({});
  if (l.length === 0) return null;
  const tamam = l.every((c) => secim[c.anahtar] !== undefined);
  return (
    <section className="ypn-tam ypn-secim" aria-label="Seçim gereken değişiklikler">
      <h3>{baskasiVarMi(l) ? 'Başkası da değiştirdi' : 'Siz başladıktan sonra plan değişti'} <span>{l.length}</span></h3>
      <p className="ypn-sessiz">Her biri için hangisinin kalacağını seçin. Henüz hiçbir şey gönderilmedi.</p>
      <ul className="tc-pyq-catisma">
        {l.map((c) => (
          <li key={c.anahtar}>
            <fieldset>
              <legend>{c.ad}</legend>
              {c.kaynaklar !== undefined && c.kaynaklar.length > 0 && (
                <ul className="tc-pyq-catisma-kaynak">
                  {c.kaynaklar.map((k) => (
                    <li key={`${k.sinif}-${k.kim}-${k.zaman ?? ''}-${k.ne}`}><Simge ad={KAYNAK_SIMGESI[k.sinif]} boyut="k" /><span>{kaynakYazisi(k)}</span></li>
                  ))}
                </ul>
              )}
              <small>{`Taslağınızdaki: ${c.komutlar.join(', ')}`}</small>
              <span className="tc-pyq-seg">
                {SECENEKLER.map((x) => (
                  <button key={x.deger} type="button" title={x.ipucu} aria-pressed={secim[c.anahtar] === x.deger} onClick={() => { setSecim({ ...secim, [c.anahtar]: x.deger }); }}>{x.ad}</button>
                ))}
              </span>
            </fieldset>
          </li>
        ))}
      </ul>
      <span className="ypn-dugmeler"><Dugme tur="birincil" simge="check" yukleniyor={bekle} disabled={!tamam || bekle} onClick={() => { yaz(Object.fromEntries(l.map((c) => [c.anahtar, secim[c.anahtar]!]))); }}>Seçimi uygula</Dugme></span>
    </section>
  );
}
