import { useContext, useState, type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Aciliyet, GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { islerSirala, type IsSatiri } from '../../rota/ana-sayfa.ts';
import type { Komut } from '../../rota/komutlar.ts';
import type { SimgeAdi } from '../../tasarim/simgeler.ts';
import { Egilim, Halka, KucukCubuklar, KucukDurum, MasaustuBaglami, SeritSayisi, type SayiTonu } from '../grafik/kucuk.tsx';
import { birimli, kiyasYonu } from '../olcu-bicimi.ts';
import type { KaynakVerisi } from '../pano-baglami.ts';
import { Simge } from '../Simge.tsx';
import { DIKKAT, TUS_SINIRI, masaustuKalemleri, tusSayisi, type WidgetTanimi } from './dizilim.ts';
import { KaynakYeri, MiniPanoYeri, type KaynakDurumu, type KaynakVerileri } from './kaynak-verisi.tsx';

const saatMetni = (zaman: number): string => new Date(zaman).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const EN_COK_IS = 4;
export const ACIL_ADI: Readonly<Record<Aciliyet, string>> = { gecikmis: 'Gecikmiş', bekliyor: 'Bekliyor', bugun: 'Bugün', hafta: 'Bu hafta' };
type Veriler = KaynakVerileri['veriler'];

export const isSatirlari = (tanim: WidgetTanimi, veriler: Veriler, masaustu: boolean): IsSatiri[] =>
  islerSirala(tanim.kaynaklar.flatMap((kaynak) => {
    const kalemler = (veriler.get(kaynak.anahtar) ?? []) as readonly IsKalemi[];
    return (masaustu ? masaustuKalemleri(kaynak, kalemler) : kalemler).map((kalem) => ({ kalem, kaynak }));
  }));
// Hepsi gelmeden "iş yok" denmez; hepsi düştüyse alınamadı.
export function isDurumu(tanim: WidgetTanimi, veriler: Veriler): null | undefined | true {
  const gelen = tanim.kaynaklar.map((k) => veriler.get(k.anahtar));
  return gelen.includes(undefined) ? undefined : gelen.every((v) => v === null) ? null : true;
}

function Isler({ tanim, veriler }: { tanim: WidgetTanimi; veriler: Veriler }) {
  const satirlar = isSatirlari(tanim, veriler, useContext(MasaustuBaglami));
  const durum = isDurumu(tanim, veriler);
  if (satirlar.length === 0) return durum === true ? <p className="tc-kg-durum">Şu an dikkat isteyen iş yok.</p> : <KucukDurum durum={durum} kip="widget" />;
  const kalan = satirlar.length - EN_COK_IS;
  return (
    <>
      <ul className="tc-wg-isler">
        {satirlar.slice(0, EN_COK_IS).map(({ kalem: k, kaynak }) => (
          <li key={`${kaynak.anahtar}-${k.anahtar}`} data-acil={k.aciliyet}>
            <Link to={k.yol}>
              <span><b>{k.baslik}</b><small title={k.ayrinti ?? undefined}>{ACIL_ADI[k.aciliyet]}{k.ayrinti === null ? '' : ` · ${k.ayrinti}`}</small></span>
              <em>{k.eylem}<Simge ad="chev-right" boyut="k" /></em>
            </Link>
          </li>
        ))}
      </ul>
      {kalan > 0 && <Link className="tc-wg-kalan" to="/">{kalan} iş daha</Link>}
    </>
  );
}

function OlcuSatiri({ olcu, ad }: { olcu: GidisatOlcusu; ad: string }) {
  const { deger, kiyas, birim, plan } = olcu;
  const yon = kiyasYonu(olcu);
  if (deger === null) return <div className="tc-kg-sayi"><span className="tc-kg-deger"><b>—</b><small>veri yok</small></span><Egilim seri={olcu.seri} /></div>;
  if (birim === '%' && olcu.seri.length < 2) return <div className="tc-wg-halka"><Halka oran={deger / 100}>{birimli(deger, birim)}</Halka>{olcu.ad !== ad && <small>{olcu.ad}</small>}</div>;
  return (
    <div className="tc-kg-sayi">
      <span className="tc-kg-deger"><b className="mono">{birimli(deger, birim === '%' ? birim : '')}</b>{birim !== '%' && <small>{birim}</small>}</span>
      <Egilim seri={olcu.seri} />
      {kiyas !== null && kiyas.deger !== null && (
        <small className="tc-wg-kiyas" data-yon={yon}>{yon !== 'notr' && <Simge ad={deger > kiyas.deger ? 'up' : 'down'} boyut="k" />}{kiyas.etiket}: {birimli(kiyas.deger, birim)}</small>
      )}
      {kiyas === null && (plan !== null ? <small>plan {birimli(plan, birim)}</small> : olcu.ad !== ad && <small>{olcu.ad}</small>)}
    </div>
  );
}

// İlk ölçü büyük; ötekiler tek satır, dağılım yalnız geniş yerde.
function Olculer({ olculer, ad, genis }: { olculer: readonly GidisatOlcusu[]; ad: string; genis: boolean }) {
  const [ilk, ...oteki] = olculer;
  if (ilk === undefined) return <KucukDurum durum={false} kip="widget" />;
  const dagilim = (o: GidisatOlcusu) => <KucukCubuklar satirlar={o.dagilim} bicim={(n) => birimli(n, o.birim)} tavan={o.birim === '%' ? 100 : undefined} />;
  if (ilk.deger === null && ilk.dagilim.length > 0) return <div className="tc-wg-dagilim">{dagilim(ilk)}{ilk.ad !== ad && <small>{ilk.ad}</small>}</div>;
  const satir = oteki.filter((o) => o.deger !== null);
  const dagilimli = genis ? oteki.find((o) => o.dagilim.length > 0) : undefined;
  return (
    <>
      <OlcuSatiri olcu={ilk} ad={ad} />
      {satir.length > 0 && <ul className="tc-wg-oteki">{satir.map((o) => <li key={o.anahtar}><span>{o.ad}</span><b className="mono">{birimli(o.deger ?? 0, o.birim)}</b></li>)}</ul>}
      {dagilimli !== undefined && <div className="tc-wg-dagilim"><small>{dagilimli.ad}</small>{dagilim(dagilimli)}</div>}
    </>
  );
}

function Govde({ tanim, genis, veri }: { tanim: WidgetTanimi; genis: boolean; veri: KaynakVerileri }) {
  if (tanim.mini !== undefined) return <MiniPanoYeri tanim={tanim} kip="widget" />;
  if (tanim.anahtar === DIKKAT) return <Isler tanim={tanim} veriler={veri.veriler} />;
  const [kaynak] = tanim.kaynaklar;
  if (kaynak === undefined) return null;
  if (kaynak.tur === 'grafik') return <KaynakYeri kaynak={kaynak} kip="widget" bildir={veri.bildir} />;
  const gelen = veri.veriler.get(kaynak.anahtar) as Exclude<KaynakVerisi, readonly IsKalemi[]>;
  if (gelen === undefined || gelen === null) return <KucukDurum durum={gelen} kip="widget" />;
  return <Olculer olculer={gelen} ad={tanim.ad} genis={genis} />;
}

const TONU: Readonly<Partial<Record<Aciliyet, SayiTonu>>> = { gecikmis: 'dikkat', bekliyor: 'uyari' };
// Şeritteki tek sayı.
export function SeritOgesi({ tanim, veri }: { tanim: WidgetTanimi; veri: KaynakVerileri }) {
  const masaustu = useContext(MasaustuBaglami);
  const [kaynak] = tanim.kaynaklar;
  let ic: ReactNode;
  if (tanim.anahtar === DIKKAT) {
    const satirlar = isSatirlari(tanim, veri.veriler, masaustu);
    const durum = isDurumu(tanim, veri.veriler);
    const [enAcil] = satirlar;
    ic = durum === true || enAcil !== undefined ? <SeritSayisi deger={String(satirlar.length)} birim="iş" ton={enAcil && TONU[enAcil.kalem.aciliyet]} /> : <KucukDurum durum={durum} kip="serit" />;
  } else if (tanim.mini !== undefined) {
    ic = <MiniPanoYeri tanim={tanim} kip="serit" />;
  } else if (kaynak?.tur === 'grafik') {
    ic = <KaynakYeri kaynak={kaynak} kip="serit" bildir={veri.bildir} />;
  } else {
    const gelen = kaynak && (veri.veriler.get(kaynak.anahtar) as Exclude<KaynakVerisi, readonly IsKalemi[]>);
    const [ilk] = gelen ?? [];
    const [enBuyuk] = ilk?.dagilim ?? [];
    if (ilk !== undefined && ilk.deger !== null) ic = <SeritSayisi deger={birimli(ilk.deger, ilk.birim === '%' ? '%' : '')} birim={ilk.birim === '%' ? '' : ilk.birim} />;
    else if (ilk !== undefined && enBuyuk !== undefined) ic = <SeritSayisi deger={birimli(enBuyuk.deger, ilk.birim)} birim={enBuyuk.etiket.toLocaleLowerCase('tr-TR')} />;
    else ic = <KucukDurum durum={ilk !== undefined ? false : gelen === undefined ? undefined : null} kip="serit" />;
  }
  return <span className="tc-wg-oge" title={tanim.ad}><Simge ad={tanim.simge} boyut="k" /><span className="tc-wg-okunur">{tanim.ad}: </span>{ic}</span>;
}

export interface WidgetEylemleri {
  tasi: (anahtar: string, yon: -1 | 1) => void;
  birak: (anahtar: string, hedef: string) => void;
  boy: (anahtar: string) => void;
  cikar: (anahtar: string) => void;
}

const WIDGET_TURU = 'application/x-tmi-widget';

export function Widget({ tanim, genis, veri, durum, eylem }: {
  tanim: WidgetTanimi; genis: boolean; veri: KaynakVerileri; durum: KaynakDurumu | undefined;
  // Verilirse düzenleme kipidir.
  eylem?: WidgetEylemleri;
}) {
  const [uc, ucYaz] = useState(false);
  const duzenle = eylem !== undefined;
  const dugme = (simge: SimgeAdi, ad: string, yap: () => void) => (
    <button type="button" aria-label={`${tanim.ad}: ${ad}`} title={ad} onClick={yap}><Simge ad={simge} boyut="k" /></button>
  );
  const surukle = eylem === undefined ? {} : {
    draggable: true,
    onDragStart: (o: DragEvent) => { o.dataTransfer.setData(WIDGET_TURU, tanim.anahtar); o.dataTransfer.effectAllowed = 'move'; },
    onDragOver: (o: DragEvent) => { if (o.dataTransfer.types.includes(WIDGET_TURU)) o.preventDefault(); },
    onDrop: (o: DragEvent) => { const gelen = o.dataTransfer.getData(WIDGET_TURU); if (gelen !== '') { o.preventDefault(); eylem.birak(gelen, tanim.anahtar); } },
  };
  return (
    <section className="tc-wg-kutu" data-genis={genis || undefined} data-duzen={duzenle || undefined} aria-label={tanim.ad} {...surukle}>
      <header>
        <Simge ad={tanim.simge} boyut="k" /><h3 title={tanim.ad}>{tanim.ad}</h3>
        {eylem === undefined ? <Link className="tc-wg-ac" to={tanim.yol} aria-label={`${tanim.ad}: sayfayı aç`} title="Sayfayı aç"><Simge ad="chev-right" boyut="k" /></Link> : (
          <span className="tc-wg-duz" data-acik={uc || undefined}>
            <button type="button" className="tc-wg-uc" aria-label={`${tanim.ad}: düzenleme düğmeleri`} aria-expanded={uc} onClick={() => { ucYaz(!uc); }}><Simge ad="more" boyut="k" /></button>
            {dugme(genis ? 'up' : 'chev-left', 'öne al', () => { eylem.tasi(tanim.anahtar, -1); })}
            {dugme(genis ? 'down' : 'chev-right', 'geriye al', () => { eylem.tasi(tanim.anahtar, 1); })}
            {dugme(genis ? 'fit' : 'expand', genis ? 'daralt' : 'genişlet', () => { eylem.boy(tanim.anahtar); })}
            {dugme('x', 'çıkar', () => { eylem.cikar(tanim.anahtar); })}
          </span>
        )}
      </header>
      <Govde tanim={tanim} genis={genis} veri={veri} />
      {durum?.hata === true && <p className="tc-wg-hata" role="status"><Simge ad="alert" boyut="k" />Yenilenemedi{durum.saat > 0 && `, son değer ${saatMetni(durum.saat)}`}</p>}
    </section>
  );
}

export interface TusEylemleri { cikar: (anahtar: string) => void; ekle: (anahtar: string) => void }

// Pratik tuş kayıt yapmaz: programın var olan formunu ya da listesini açar.
export function Tuslar({ tuslar, veriler, eklenebilir = [], eylem, gidince }: {
  tuslar: readonly Komut[]; veriler: Veriler; eklenebilir?: readonly Komut[]; eylem?: TusEylemleri; gidince?: () => void;
}) {
  if (tuslar.length === 0 && eylem === undefined) return null;
  return (
    <div className="tc-wg-tuslar" role="group" aria-label="Pratik tuşlar">
      {tuslar.map((k) => {
        const sayi = tusSayisi(k.sayac, veriler);
        if (eylem !== undefined) {
          return <button key={k.anahtar} type="button" data-duzen="" aria-label={`${k.kisa ?? k.baslik}: çıkar`} onClick={() => { eylem.cikar(k.anahtar); }}><span><Simge ad={k.simge} /><i><Simge ad="x" boyut="k" /></i></span>{k.kisa}</button>;
        }
        // Okunan ad görünen yazıyla başlar: sesle kullanan kişi gördüğünü söyler. Rozetin sayısı bu yüzden css'ten yazılır, ada sonda girer.
        const ad = k.kisa === undefined || k.kisa === k.baslik ? k.baslik : `${k.kisa}: ${k.baslik}`;
        return (
          <Link key={k.anahtar} to={k.yol} title={k.baslik} aria-label={sayi === null ? ad : `${ad}, ${String(sayi)} bekliyor`} onClick={gidince}>
            <span><Simge ad={k.simge} />{sayi !== null && <i className="mono" data-sayi={sayi > 99 ? '99+' : sayi} />}</span>{k.kisa}
          </Link>
        );
      })}
      {eylem !== undefined && tuslar.length < TUS_SINIRI && eklenebilir.map((k) => (
        <button key={k.anahtar} type="button" data-ekle="" aria-label={`${k.kisa ?? k.baslik}: tuş ekle`} onClick={() => { eylem.ekle(k.anahtar); }}><span><Simge ad="plus" /></span>{k.kisa}</button>
      ))}
    </div>
  );
}

export { saatMetni };
