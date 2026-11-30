import { useEffect, useState, type PointerEvent, type ReactNode } from 'react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { ADIM_STATUSU } from '../../../uretim-emirleri/disari.ts';
import { KucukResimKutusu, useKucukResimler } from '../../../belge-merkezi/disari.ts';
import { IS_DURUMLARI } from '../cekirdek/sabitler.ts';
import { IsAlanlari, type TerminalUyarisi } from './Parcalar.tsx';
import type { Is, IsDurumu } from './tipler.ts';
import './bilgi-paneli.css';

// 3883 A3 (kullanıcı onayı 29.11): terminalin üstü tek panel, dört satır: Bildirimler, Sıradaki işler, Rota, Proje bilgileri. Her satırda
// yalnız ekrandaki öğe ortada durur; komşuları fareyle üstüne gelince (dokunmatikte satıra dokununca) iki yanda açılır. Oklar yalnız o
// satırı kaydırır. Bildirimin, işin ya da adımın kendi eylemi değişmez: bildirime dokunmak onu açar, işe dokunmak önizler, rotaya dokunmak
// adımları açar.
type Yon = -1 | 1;

function Gezinme({ i, n, git, ad, sayac = true }: { i: number; n: number; git: (y: Yon) => void; ad: string; sayac?: boolean }) {
  if (n <= 1) return <span className="tc-ay1-bp-gez" />;
  return (
    <span className="tc-ay1-bp-gez">
      <button type="button" className="tc-ay1-bp-ok" disabled={i <= 0} aria-label={`Önceki ${ad}`} onClick={(e) => { e.stopPropagation(); git(-1); }}><Simge ad="chev-left" boyut="k" /></button>
      {sayac ? <small className="tc-ay1-mono">{i + 1}/{n}</small> : null}
      <button type="button" className="tc-ay1-bp-ok" disabled={i >= n - 1} aria-label={`Sonraki ${ad}`} onClick={(e) => { e.stopPropagation(); git(1); }}><Simge ad="chev-right" boyut="k" /></button>
    </span>
  );
}

// Satır: başlık, ortada öğeler, sağda gezinme. Dokunmatik dokunuş satırı açar ya da kapatır (fare üstüne gelmesi CSS'tedir).
function Satir({ ad, etiket = ad, simge, sinif, gezinme, alt, bos = false, children }: { ad: string; etiket?: string; simge: SimgeAdi; sinif?: string; gezinme: ReactNode; alt?: ReactNode; bos?: boolean; children: ReactNode }) {
  const [acik, acikYaz] = useState(false);
  const dokun = (e: PointerEvent<HTMLElement>) => { if (e.pointerType === 'touch' && e.target === e.currentTarget) acikYaz((x) => !x); };
  return (
    <section className={['tc-ay1-bp-satir', sinif].filter(Boolean).join(' ')} data-acik={acik || undefined} data-bos={bos || undefined} aria-label={etiket} onPointerUp={dokun}>
      <span className="tc-ay1-bp-bas"><Simge ad={simge} boyut="k" /><b>{ad}</b>{alt ? <span className="tc-ay1-bp-alt">{alt}</span> : null}</span>
      <div className="tc-ay1-bp-orta" onPointerUp={dokun}>{children}</div>
      {gezinme}
    </section>
  );
}

// Ortadaki öğe ve iki yanındaki birer komşu; komşu yoksa yeri boş kalır, ortadaki kaymaz.
function uclu<T>(l: readonly T[], i: number): [T | null, T | null, T | null] {
  return [l[i - 1] ?? null, l[i] ?? null, l[i + 1] ?? null];
}

function Bildirimler({ uyarilar, ac }: { uyarilar: readonly TerminalUyarisi[]; ac: () => void }) {
  const [i, iYaz] = useState(0);
  const n = uyarilar.length;
  const k = Math.min(i, Math.max(0, n - 1));
  const oge = (u: TerminalUyarisi | null, yer: 'yan' | 'bu', anahtar: string) => (u === null
    ? <span key={anahtar} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />
    : (
      <button key={anahtar} type="button" className="tc-ay1-bp-oge tc-ay1-bp-bildirim" data-yer={yer} data-durum={u.ton} onClick={u.ac ?? ac} title={u.metin} aria-label={u.aria ?? u.metin}>
        <Simge ad={u.simge} boyut="k" /><span>{u.metin}</span>
      </button>
    ));
  const [once, bu, sonra] = uclu(uyarilar, k);
  return (
    <Satir ad="Bildirimler" etiket="İşin bildirimleri" simge="bell" sinif="tc-ay1-bp-bildirimler" gezinme={<Gezinme i={k} n={n} ad="bildirim" git={(y) => iYaz(Math.min(n - 1, Math.max(0, k + y)))} />}>
      {n === 0 ? <p className="tc-ay1-soluk tc-ay1-bp-yok">Bildirim yok</p> : <>{oge(once, 'yan', 'o')}{oge(bu, 'bu', 'b')}{oge(sonra, 'yan', 's')}</>}
    </Satir>
  );
}

const durumRengi = (s: string) => IS_DURUMLARI[s as IsDurumu]?.durum ?? 'sirada';

function Siradakiler({ isler, ekranda, bakilan, siradakiMi, sec, onizleme }: {
  isler: readonly Is[]; ekranda: number; bakilan: number; siradakiMi: (i: number) => boolean; sec: (i: number) => void; onizleme: { don: () => void; gec: () => void } | null;
}) {
  const resimler = useKucukResimler('malzemeler', isler.map((x) => x.pkg?.malzemeNo).filter((n): n is number => typeof n === 'number'));
  const odak = bakilan >= 0 ? bakilan : ekranda;
  const dolu = isler.some((x) => !x.empty);
  const kart = (i: number, yer: 'yan' | 'bu') => {
    const x = isler[i];
    if (!x) return <li key={`${yer}${String(i)}`} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />;
    // Paketteki değer "Rev 01" gibi önekli gelebilir; önek iki kez yazılmaz (3940).
    const rev = x.pkg?.rev ? (/^rev\b/i.test(x.pkg.rev.trim()) ? x.pkg.rev.trim() : `Rev ${x.pkg.rev}`) : null;
    const siradaki = i !== ekranda && siradakiMi(i);
    return (
      <li key={`${x.no}:${String(i)}`} className="tc-ay1-bp-oge tc-ay1-bp-is" data-yer={yer} data-durum={durumRengi(x.state)} data-bitti={x.state === 'done' || undefined}
        data-ekranda={i === ekranda || undefined}>
      <button type="button" aria-pressed={i === odak} onClick={() => sec(i)} title={`${x.part || ''}${rev ? ` · ${rev}` : ''} · ${x.no} · ${x.op}`}
        aria-label={`${x.no}${i === ekranda ? ' · ekranda' : ''}`}>
        <span className="tc-ay1-bp-resim" aria-hidden="true">
          {x.pkg?.malzemeNo != null ? <KucukResimKutusu resim={resimler.get(x.pkg.malzemeNo)} ad={x.part || x.no} /> : <Simge ad="camera" />}
        </span>
        <span className="tc-ay1-bp-is-yazi">
          <span className="tc-ay1-bp-is-ust"><b title={x.part}>{x.part || '—'}</b>{rev ? <em>{rev}</em> : null}</span>
          <small title={`${x.no} · ${x.op}`}><span className="tc-ay1-mono">{x.no}</span>{x.op ? ` · ${x.op}` : ''}</small>
        </span>
        {i === ekranda ? <span className="tc-ay1-etiket">Ekranda</span> : siradaki ? <span className="tc-ay1-etiket">Sıradaki</span> : null}
      </button>
      </li>
    );
  };
  return (
    // Sıra sayacı (3714 b) başlığın altındadır; önizlemede kısa "Önizleme" ibaresi de orada görünür.
    <Satir ad="Sıradaki işler" simge="list" sinif="tc-ay1-bp-isler" bos={!dolu} alt={dolu ? <><small className="tc-ay1-mono">{isler.length} iş · {ekranda + 1}/{isler.length}</small>{onizleme ? <small className="tc-ay1-bp-onizleme-yazi">Önizleme</small> : null}</> : null} gezinme={onizleme ? (
      <span className="tc-ay1-bp-gez tc-ay1-bp-onizleme" role="group" aria-label="Önizleme · ekrandaki iş değişmez">
        <Dugme simge="back" onClick={onizleme.don} aria-label="Ekrandakine dön" title="Ekrandakine dön" />
        <Dugme tur="birincil" simge="next" onClick={onizleme.gec}>Bu işe geç</Dugme>
      </span>
    ) : <Gezinme i={odak} n={isler.length} ad="iş" sayac={false} git={(y) => sec(Math.min(isler.length - 1, Math.max(0, odak + y)))} />}>
      {dolu ? <ol className="tc-ay1-bp-liste">{kart(odak - 1, 'yan')}{kart(odak, 'bu')}{kart(odak + 1, 'yan')}</ol> : <p className="tc-ay1-soluk tc-ay1-bp-yok">Sırada iş yok</p>}
    </Satir>
  );
}

function Rota({ v, hata, isEmriId, ac }: { v: AdimDurumuTerminalCevabi | null; hata: boolean; isEmriId: number | null; ac: () => void }) {
  const adimlar = v?.adimlar ?? [];
  const buSira = Math.max(0, adimlar.findIndex((a) => a.isEmriId === isEmriId));
  const [i, iYaz] = useState(buSira);
  useEffect(() => { iYaz(buSira); }, [buSira, isEmriId]);
  const k = Math.min(i, Math.max(0, adimlar.length - 1));
  const oge = (yer: 'yan' | 'bu', j: number) => {
    const a = adimlar[j];
    if (!a) return <li key={`${yer}${String(j)}`} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />;
    const g = ADIM_STATUSU[a.statu];
    return (
      <li key={a.isEmriId} className="tc-ay1-bp-oge tc-ay1-bp-adim" data-yer={yer} data-ton={g.ton} aria-current={a.isEmriId === isEmriId ? 'step' : undefined}>
        <button type="button" onClick={ac} title={`Op ${String(a.opNo)} · ${a.ad} · ${g.ad}`}>
          <Simge ad={g.simge} boyut="k" /><b>Op {a.opNo}</b><span>{a.ad}</span><small>{g.ad}</small>
        </button>
      </li>
    );
  };
  return (
    <Satir ad="Rota" simge="route" sinif="tc-ay1-bp-rota" gezinme={<Gezinme i={k} n={adimlar.length} ad="adım" git={(y) => iYaz(Math.min(adimlar.length - 1, Math.max(0, k + y)))} />}>
      {hata ? <p className="tc-ay1-soluk tc-ay1-bp-yok" role="status"><Simge ad="alert" boyut="k" />Rota adımları okunamadı</p>
        : adimlar.length === 0 ? <p className="tc-ay1-soluk tc-ay1-bp-yok">Rota yok</p>
          : <ol className="tc-ay1-bp-liste">{oge('yan', k - 1)}{oge('bu', k)}{oge('yan', k + 1)}</ol>}
    </Satir>
  );
}

// Proje bilgileri terminalin önceki iş şeridiyle aynı alanlardır (IsAlanlari): değer kesilmez, sığmazsa küçülür, dokununca tam açılır.
function Proje({ is }: { is: Is }) {
  return (
    <Satir ad="Proje bilgileri" simge="clipboard-check" sinif="tc-ay1-bp-proje" gezinme={<span className="tc-ay1-bp-gez" />}>
      <IsAlanlari is={is} baslik />
    </Satir>
  );
}

export function BilgiPaneli({ uyarilar, bilgiAc, isler, ekranda, bakilan, siradakiMi, sec, onizleme, rota, is }: {
  uyarilar: readonly TerminalUyarisi[]; bilgiAc: () => void;
  isler: readonly Is[]; ekranda: number; bakilan: number; siradakiMi: (i: number) => boolean; sec: (i: number) => void; onizleme: { don: () => void; gec: () => void } | null;
  rota: { v: AdimDurumuTerminalCevabi | null; hata: boolean; isEmriId: number | null; ac: () => void } | null;
  is: Is;
}) {
  return (
    <section className="tc-ay1-bp" aria-label="Aktif iş emri" data-bos={is.empty || undefined}>
      <Bildirimler uyarilar={uyarilar} ac={bilgiAc} />
      <Siradakiler isler={isler} ekranda={ekranda} bakilan={bakilan} siradakiMi={siradakiMi} sec={sec} onizleme={onizleme} />
      {rota ? <Rota v={rota.v} hata={rota.hata} isEmriId={rota.isEmriId} ac={rota.ac} /> : null}
      <Proje is={is} />
    </section>
  );
}
