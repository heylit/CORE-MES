import { useLayoutEffect, useId, useRef, type ClipboardEventHandler, type ReactNode } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { useHataOdagi } from '../veri/form.ts';
import { Girdi } from './Alan.tsx';
import { Dugme } from './Dugme.tsx';
import { formTuslari } from './form-tuslari.ts';
import { Simge } from './Simge.tsx';
import './ozetli-form.css';

// Özetli form (kart 5502): solda konu konu alanlar, sağda sonuç, eksikler ve kaydetme düğmesi. Özet formla birlikte kaymaz; dar
// kapta alt çubuğa iner ve yalnız sonuç ile düğmeler kalır. `<Pencere formlu>` içinde ya da `sayfada` ile sayfanın kendisinde durur.

export interface FormOzetSatiri {
  ad: string;
  // null: yazılmadı.
  deger: string | null;
  zorunlu?: boolean;
  // Kişi yazmadı, form getirdi: tik almaz, yanında yazar. Metin, nereden geldiğidir ("siparişten").
  varsayilan?: boolean | string;
  // Bilgi satırı: doldurulacak alan değildir, tik almaz; yön rengini verir.
  yon?: 'artis' | 'azalis' | 'ayni';
  // Satıra basınca odaklanacak kabın `data-git` değeri.
  git?: string;
}
// `ek`: sonucun altında kaydın görünümü (adres etiketi); dar kapta özet alt çubuğa inince çizilmez.
export interface FormOzeti { baslik: string; sonuc: string; not?: string; ek?: ReactNode; satirlar: readonly FormOzetSatiri[] }

const satirDurumu = (x: FormOzetSatiri): string => (x.yon !== undefined ? 'bilgi' : x.deger === null ? (x.zorunlu ? 'eksik' : 'bos') : x.varsayilan ? 'varsayilan' : 'tamam');

/** `altta` özetinde satırlar çizilmez: eksiklerin adı sonucun yanında yazar. Satır adının ayraç içi (sayaç, birim) yazılmaz. */
export function eksikNotu(satirlar: readonly FormOzetSatiri[], denendi: boolean): { not?: string } {
  const eksikler = satirlar.filter((x) => satirDurumu(x) === 'eksik').map((x) => x.ad.replace(/ \(.*$/, '').toLocaleLowerCase('tr-TR'));
  return eksikler.length === 0 ? {} : { not: `${denendi ? 'Gönderilmedi' : 'Eksik'}: ${eksikler.join(', ')}` };
}

// Alan kapalı bölümdeyse bölüm açılır; kapalı bölümdeki kutu odak almaz.
const gitAlana = (alan: HTMLElement | null | undefined): void => { alan?.closest('details')?.setAttribute('open', ''); alan?.focus(); };

export function OzetliForm({ ozet, gonder, vazgec, suruyor = false, kapali = false, kaydetAdi = 'Kaydet', ekDugme, hataNo = 0, sayfada = false, altta = false, onPaste, children }: {
  ozet: FormOzeti;
  gonder: () => void;
  // Yoksa düğme çizilmez: pencere çarpıyla kapanır, yazılan taslakta kalır.
  vazgec?: () => void;
  suruyor?: boolean;
  // Kaydedilemez; nedeni formun üstünde yazar.
  kapali?: boolean;
  kaydetAdi?: string;
  // Kaydet ile Vazgeç arasındaki ikinci kayıt yolu ("Kaydet, yenisini aç").
  ekDugme?: ReactNode;
  // Her başarısız denemede artar: ilk hatalı kutuya gidilir.
  hataNo?: number;
  // Form pencerede değil sayfadadır: sayfa kayar, özet yerinde durur. Kalem tablosuna yer kalsın diye özet yalnız geniş ekranda yandadır.
  sayfada?: boolean;
  // Penceredeki kalem tablosu yan özetin yanına sığmaz: özet her genişlikte alt çubuktadır.
  altta?: boolean;
  onPaste?: ClipboardEventHandler<HTMLFormElement>;
  children: ReactNode;
}) {
  const eksik = kapali ? 0 : ozet.satirlar.filter((x) => satirDurumu(x) === 'eksik').length;
  const kok = useRef<HTMLFormElement>(null), notKimlik = useId();
  // Kayıt sürerken yazılan cevapla birlikte silinirdi: alanlar cevaba kadar kapalıdır, odak dönünce yerine gelir.
  const odak = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!suruyor) return undefined;
    const form = kok.current, ana = form?.querySelector('.tc-ozf-ana');
    ana?.setAttribute('inert', '');
    return () => { ana?.removeAttribute('inert'); if (form?.isConnected && odak.current instanceof HTMLElement && !form.contains(document.activeElement)) odak.current.focus({ preventScroll: true }); };
  }, [suruyor]);
  // Kapalı bölümdeki hatalı kutu odak alamaz; kişi bölümü kapatmış olsa da açılır.
  useLayoutEffect(() => {
    if (hataNo > 0) for (const a of kok.current?.querySelectorAll('[aria-invalid="true"]') ?? []) a.closest('details')?.setAttribute('open', '');
  }, [hataNo]);
  useHataOdagi(hataNo, kok);
  // Başka formun içinden açılan pencerede gönderim React ağacından dıştaki forma da kabarırdı.
  const form = (
    <form ref={kok} className={altta ? 'tc-ozf tc-ozf-altta' : 'tc-ozf'} noValidate onSubmit={(o) => { o.preventDefault(); o.stopPropagation(); if (suruyor || kapali) return; odak.current = document.activeElement; gonder(); }} onKeyDown={formTuslari} onPaste={onPaste}>
      <div className="tc-ozf-ana">{children}</div>
      <aside className="tc-ozf-ozet" aria-label="Özet">
        <div className="tc-ozf-sonuc" role="status"><small>{ozet.baslik}</small><b>{ozet.sonuc}</b>{ozet.not !== undefined && <span id={notKimlik}>{ozet.not}</span>}</div>
        {ozet.ek}
        <ul>{ozet.satirlar.map((x) => {
          const durum = satirDurumu(x);
          return (
            <li key={x.ad} data-durum={durum} data-yon={x.yon}>
              <button type="button" tabIndex={-1} onClick={(o) => { gitAlana(o.currentTarget.form?.querySelector<HTMLElement>(`[data-git="${x.git ?? ''}"] :is(input, select, textarea, button)`)); }}>
                <i>{durum === 'tamam' && <Simge ad="check" boyut="k" />}</i>
                <span>{x.ad}{durum === 'varsayilan' && <small>{typeof x.varsayilan === 'string' ? x.varsayilan : 'varsayılan'}</small>}</span>
                <b>{x.deger ?? (durum === 'eksik' ? 'eksik' : '–')}</b>
              </button>
            </li>
          );
        })}</ul>
        <div className="tc-ozf-dugmeler">
          <Dugme tur="birincil" boyut="ana" type="submit" yukleniyor={suruyor} disabled={kapali} aria-describedby={kapali && ozet.not !== undefined ? notKimlik : undefined} title="Ctrl+Enter de kaydeder">{eksik > 0 ? <span>{kaydetAdi} <span className="tc-ozf-eksik">{`(${String(eksik)} eksik)`}</span></span> : kaydetAdi}</Dugme>
          {ekDugme}
          {vazgec !== undefined && <Dugme onClick={vazgec} disabled={suruyor}>Vazgeç</Dugme>}
        </div>
      </aside>
    </form>
  );
  return sayfada ? <div className="tc-ozf-sayfa">{form}</div> : form;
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
export function HizliGirdi({ etiket, tarih = false, zorunlu = false, enAz, birim, deger, yaz, hazir, hata, ipucu, okunur = false }: {
  etiket: string;
  // Değer GGGG-AA-GG tarihidir.
  tarih?: boolean;
  zorunlu?: boolean;
  // Takvimde bundan önceki günler seçilemez.
  enAz?: string;
  birim?: string;
  deger: string;
  yaz: (metin: string) => void;
  hazir: readonly { deger: string; ad: string }[];
  hata?: string;
  ipucu?: string;
  okunur?: boolean;
}) {
  const kutu = <Girdi etiket={etiket} required={zorunlu} birim={birim} type={tarih ? 'date' : undefined} min={enAz} inputMode={tarih ? undefined : 'decimal'} autoComplete="off" value={deger} readOnly={okunur} hata={hata} ipucu={ipucu} onChange={(o) => { yaz(o.target.value); }} />;
  if (hazir.length === 0) return kutu;
  return (
    <div className="tc-ozf-hizli" data-tarih={tarih ? '' : undefined}>
      {kutu}
      <div className="tc-ozf-hazir" role="group" aria-label={`${etiket}: sık kullanılanlar`}>
        {hazir.map((x) => <button key={x.ad} type="button" tabIndex={-1} disabled={okunur} aria-pressed={deger.trim() === x.deger} onClick={() => { yaz(x.deger); }}>{x.ad}</button>)}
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
