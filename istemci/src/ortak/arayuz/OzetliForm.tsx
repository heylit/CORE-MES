import { useId, type ClipboardEventHandler, type ReactNode } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Girdi } from './Alan.tsx';
import { Dugme } from './Dugme.tsx';
import { formTuslari } from './form-tuslari.ts';
import { Simge } from './Simge.tsx';
import './ozetli-form.css';

// Özetli form (kart 5502): solda konu konu alanlar, sağda sonuç, eksikler ve kaydetme düğmesi. Özet formla birlikte kaymaz; dar
// kapta alt çubuğa iner ve yalnız sonuç ile düğmeler kalır. `<Pencere formlu>` içinde durur.

export interface FormOzetSatiri {
  ad: string;
  // null: yazılmadı.
  deger: string | null;
  zorunlu?: boolean;
  // Kişi yazmadı, form getirdi: tik almaz, yanında yazar.
  varsayilan?: boolean;
  // Bilgi satırı: doldurulacak alan değildir, tik almaz; yön rengini verir.
  yon?: 'artis' | 'azalis' | 'ayni';
  // Satıra basınca odaklanacak kabın `data-git` değeri.
  git?: string;
}
export interface FormOzeti { baslik: string; sonuc: string; not?: string; satirlar: readonly FormOzetSatiri[] }

const satirDurumu = (x: FormOzetSatiri): string => (x.yon !== undefined ? 'bilgi' : x.deger === null ? (x.zorunlu ? 'eksik' : 'bos') : x.varsayilan ? 'varsayilan' : 'tamam');

export function OzetliForm({ ozet, gonder, vazgec, suruyor = false, kapali = false, kaydetAdi = 'Kaydet', onPaste, children }: {
  ozet: FormOzeti;
  gonder: () => void;
  vazgec: () => void;
  suruyor?: boolean;
  // Kaydedilemez; nedeni formun üstünde yazar.
  kapali?: boolean;
  kaydetAdi?: string;
  onPaste?: ClipboardEventHandler<HTMLFormElement>;
  children: ReactNode;
}) {
  const eksik = kapali ? 0 : ozet.satirlar.filter((x) => satirDurumu(x) === 'eksik').length;
  return (
    <form className="tc-ozf" noValidate onSubmit={(o) => { o.preventDefault(); if (!suruyor && !kapali) gonder(); }} onKeyDown={formTuslari} onPaste={onPaste}>
      <div className="tc-ozf-ana">{children}</div>
      <aside className="tc-ozf-ozet" aria-label="Özet">
        <div className="tc-ozf-sonuc" role="status"><small>{ozet.baslik}</small><b>{ozet.sonuc}</b>{ozet.not !== undefined && <span>{ozet.not}</span>}</div>
        <ul>{ozet.satirlar.map((x) => {
          const durum = satirDurumu(x);
          return (
            <li key={x.ad} data-durum={durum} data-yon={x.yon}>
              <button type="button" tabIndex={-1} onClick={(o) => { o.currentTarget.form?.querySelector<HTMLElement>(`[data-git="${x.git ?? ''}"] :is(input, select, textarea)`)?.focus(); }}>
                <i>{durum === 'tamam' && <Simge ad="check" boyut="k" />}</i>
                <span>{x.ad}{durum === 'varsayilan' && <small>varsayılan</small>}</span>
                <b>{x.deger ?? (durum === 'eksik' ? 'eksik' : '–')}</b>
              </button>
            </li>
          );
        })}</ul>
        <div className="tc-ozf-dugmeler">
          <Dugme tur="birincil" boyut="ana" type="submit" yukleniyor={suruyor} disabled={kapali} title="Ctrl+Enter de kaydeder">{eksik > 0 ? `${kaydetAdi} (${String(eksik)} eksik)` : kaydetAdi}</Dugme>
          <Dugme onClick={vazgec}>Vazgeç</Dugme>
        </div>
      </aside>
    </form>
  );
}

/** Formun bir konusu. `eylem`: konuyu tek dokunuşla dolduran düğme; başlığın sağında, telefonda altındadır. */
export function FormKarti({ simge, baslik, not, eylem, children }: { simge: SimgeAdi; baslik: string; not?: ReactNode; eylem?: ReactNode; children: ReactNode }) {
  const kimlik = useId();
  return (
    <section className="tc-ozf-kart" aria-labelledby={kimlik}>
      <header><span className="tc-ozf-rozet"><Simge ad={simge} /></span><h3 id={kimlik}>{baslik}</h3>{not !== undefined && <small>{not}</small>}{eylem !== undefined && <span className="tc-ozf-eylem">{eylem}</span>}</header>
      {children}
    </section>
  );
}

/** Az kullanılan alanlar kapalı durur; dolu olanlar kapalıyken de özette yazar, gizli kalmaz. */
export function FormBolmesi({ baslik, ozet, dolu, acik, acikYaz, children }: { baslik: string; ozet: string; dolu: boolean; acik: boolean; acikYaz: (acik: boolean) => void; children: ReactNode }) {
  return (
    <details className="tc-ozf-bolme" open={acik} onToggle={(o) => { acikYaz(o.currentTarget.open); }}>
      <summary><Simge ad="chev-right" boyut="k" /><b>{baslik}</b><small data-dolu={dolu ? '' : undefined}>{ozet}</small></summary>
      {children}
    </details>
  );
}

/** Kutu ve yanında sık değerleri. Sekme durağı yalnız kutudur: düğme aynı kutuyu tek dokunuşla doldurur, klavyede yazmak daha kısadır. */
export function HizliGirdi({ etiket, birim, deger, yaz, hazir, hata, ipucu, okunur = false }: {
  etiket: string;
  birim?: string;
  deger: string;
  yaz: (metin: string) => void;
  hazir: readonly { deger: string; ad: string }[];
  hata?: string;
  ipucu?: string;
  okunur?: boolean;
}) {
  return (
    <div className="tc-ozf-hizli">
      <Girdi etiket={etiket} birim={birim} inputMode="decimal" autoComplete="off" value={deger} readOnly={okunur} hata={hata} ipucu={ipucu} onChange={(o) => { yaz(o.target.value); }} />
      <div className="tc-ozf-hazir" role="group" aria-label={`${etiket}: sık kullanılanlar`}>
        {hazir.map((x) => <button key={x.deger} type="button" tabIndex={-1} disabled={okunur} aria-pressed={deger.trim() === x.deger} onClick={() => { yaz(x.deger); }}>{x.ad}</button>)}
      </div>
    </div>
  );
}

/** Az seçenek açılır liste değil yan yana düğmedir: hepsi görünür, tek dokunuşla seçilir. Klavyede tek duraktır, ok tuşu gezer. */
export function ParcaliSecim({ etiket, deger, yaz, secenekler, kapali = false }: { etiket: string; deger: string; yaz: (deger: string) => void; secenekler: readonly { deger: string; baslik: string }[]; kapali?: boolean }) {
  const ad = useId();
  return (
    <fieldset className="tc-ozf-parcali" disabled={kapali}>
      <legend>{etiket}</legend>
      <div>{secenekler.map((x) => <label key={x.deger}><input type="radio" name={ad} checked={deger === x.deger} onChange={() => { yaz(x.deger); }} /><span>{x.baslik}</span></label>)}</div>
    </fieldset>
  );
}
