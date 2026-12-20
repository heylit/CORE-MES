import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { ADIM_STATUSU } from '../../../uretim-emirleri/disari.ts';
import { KucukResimKutusu, useKucukResimler } from '../../../belge-merkezi/disari.ts';
import { IS_DURUMLARI } from '../cekirdek/sabitler.ts';
import { IletiDugmeleri, IsAlanlari, type IsAlaniDugmeleri, type TerminalUyarisi } from './Parcalar.tsx';
import type { Is, IsDurumu } from './tipler.ts';
import { eksikleGonderildi } from '../hazirlik/kurallar.ts';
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
// 4152: satırın simgesi öğe sayısını rozetle gösterir (Bildirimler, Sıradaki işler, Rota); sayı yoksa ya da sıfırsa rozet çizilmez.
function Satir({ ad, etiket = ad, simge, sayi, sayiEtiketi, sinif, gezinme, alt, bos = false, basAc, basEtiketi, children }: {
  ad: string; etiket?: string; simge: SimgeAdi; sayi?: number; sayiEtiketi?: string; sinif?: string; gezinme: ReactNode; alt?: ReactNode; bos?: boolean;
  basAc?: () => void; basEtiketi?: string; children: ReactNode;
}) {
  const [acik, acikYaz] = useState(false);
  const dokun = (e: PointerEvent<HTMLElement>) => { if (e.pointerType === 'touch' && e.target === e.currentTarget) acikYaz((x) => !x); };
  const bas = <><span className="tc-ay1-bp-simge"><Simge ad={simge} boyut="k" />{sayi ? <em className="tc-ay1-bp-sayi" aria-label={`${String(sayi)} ${sayiEtiketi ?? ''}`.trim()}>{sayi > 99 ? '99+' : sayi}</em> : null}</span><b>{ad}</b>{alt ? <span className="tc-ay1-bp-alt">{alt}</span> : null}</>;
  return (
    <section className={['tc-ay1-bp-satir', sinif].filter(Boolean).join(' ')} data-acik={acik || undefined} data-bos={bos || undefined} aria-label={etiket} onPointerUp={dokun}>
      {basAc
        ? <button type="button" className="tc-ay1-bp-bas" onClick={basAc} aria-label={basEtiketi ?? ad} title={basEtiketi ?? ad}>{bas}</button>
        : <span className="tc-ay1-bp-bas">{bas}</span>}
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
  // 4485: yeni işlem iletisi en öndedir; gelince satır ona döner, operatör okumak için gezinmez.
  const ilk = uyarilar[0]?.kapat ? uyarilar[0].anahtar : null;
  useEffect(() => { if (ilk !== null) iYaz(0); }, [ilk]);
  const oge = (u: TerminalUyarisi | null, yer: 'yan' | 'bu', anahtar: string) => {
    if (u === null) return <span key={anahtar} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />;
    if (yer === 'bu' && (u.eylem || u.kapat)) {
      return (
        <span key={anahtar} className="tc-ay1-bp-oge tc-ay1-bp-bildirim tc-ay1-bp-ileti" data-ileti="" data-yer={yer} data-durum={u.ton} role={u.ton === 'durdu' ? 'alert' : 'status'} aria-label={u.aria ?? u.metin}>
          <button type="button" className="tc-ay1-bp-ileti-metin" onClick={u.ac ?? ac} title={u.metin}><Simge ad={u.simge} boyut="k" /><span>{u.metin}</span></button>
          <IletiDugmeleri u={u} />
        </span>
      );
    }
    return (
      <button key={anahtar} type="button" className="tc-ay1-bp-oge tc-ay1-bp-bildirim" data-ileti={u.kapat ? '' : undefined} data-yer={yer} data-durum={u.ton} onClick={u.ac ?? ac} title={u.metin} aria-label={u.aria ?? u.metin}>
        <Simge ad={u.simge} boyut="k" /><span>{u.metin}</span>
      </button>
    );
  };
  const [once, bu, sonra] = uclu(uyarilar, k);
  return (
    <Satir ad="Bildirimler" etiket="İşin bildirimleri" simge="bell" sayi={n} sayiEtiketi="bildirim" sinif="tc-ay1-bp-bildirimler" basAc={ac} basEtiketi="Bildirimler · bildirim tablosunu aç" gezinme={<Gezinme i={k} n={n} ad="bildirim" git={(y) => iYaz(Math.min(n - 1, Math.max(0, k + y)))} />}>
      {n === 0 ? <p className="tc-ay1-soluk tc-ay1-bp-yok">Bildirim yok</p> : <>{oge(once, 'yan', 'o')}{oge(bu, 'bu', 'b')}{oge(sonra, 'yan', 's')}</>}
    </Satir>
  );
}

const durumRengi = (s: string) => IS_DURUMLARI[s as IsDurumu]?.durum ?? 'sirada';
type RotaCevabi = AdimDurumuTerminalCevabi;
type RotaAdimi = RotaCevabi['adimlar'][number];
export const isEmriKimligi = (x: Is | undefined): number | null => {
  const t = x?.pkg && typeof x.pkg === 'object' ? (x.pkg as { tmi?: { isEmriId?: unknown } | null }).tmi : null;
  const id = t && typeof t === 'object' ? t.isEmriId : undefined;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
};
const emirKimligi = (x: Is | undefined): number | null => (x ? tmiEmirId(x.pkg) : null);

// 4152 E (kullanıcı onayı 02.12): sıradaki işlerin ve seçili işin rotası. Ekrandaki emrin rotası terminalden gelir; satırda görünen öteki
// işlerin emirleri aynı uçtan (adim-durumu/terminal) bir kez okunur ve oturum boyunca tutulur. Okunamayan emirde kart noktasız kalır.
export function useEmirRotalari(emirler: readonly (number | null)[], ekran: { emirId: number | null; v: RotaCevabi | null }): (emirId: number | null) => RotaCevabi | null | undefined {
  const onbellek = useRef(new Map<number, RotaCevabi | null>());
  const yolda = useRef(new Set<number>());
  const [, surumYaz] = useState(0);
  const eksik = [...new Set(emirler.filter((e): e is number => e !== null && e !== ekran.emirId && !onbellek.current.has(e) && !yolda.current.has(e)))];
  const anahtar = eksik.join(',');
  useEffect(() => {
    if (eksik.length === 0) return undefined;
    let canli = true;
    for (const e of eksik) {
      yolda.current.add(e);
      api.get<RotaCevabi>(`/adimli-emirler/${String(e)}/adim-durumu/terminal`)
        .then((c) => { onbellek.current.set(e, c); }, () => { onbellek.current.set(e, null); })
        .finally(() => { yolda.current.delete(e); if (canli) surumYaz((x) => x + 1); });
    }
    return () => { canli = false; };
  }, [anahtar]);
  return (e) => (e === null ? undefined : e === ekran.emirId ? ekran.v : onbellek.current.get(e));
}

// Rota noktaları: biten dolu, süren halkalı, bekleyen boş; işin kendi adımı çerçeveli.
function RotaNoktalari({ adimlar, isEmriId }: { adimlar: readonly RotaAdimi[]; isEmriId: number | null }) {
  const sira = adimlar.findIndex((a) => a.isEmriId === isEmriId);
  return (
    <span className="tc-ay1-bp-noktalar" role="img" aria-label={`Rota ${String(sira + 1)}/${String(adimlar.length)}`}>
      {adimlar.map((a) => <i key={a.isEmriId} data-ton={ADIM_STATUSU[a.statu].ton} data-bu={a.isEmriId === isEmriId || undefined} />)}
    </span>
  );
}

function Siradakiler({ isler, ekranda, bakilan, siradakiMi, sec, onizleme, durum, rotasi, ac }: {
  isler: readonly Is[]; ekranda: number; bakilan: number; siradakiMi: (i: number) => boolean; sec: (i: number) => void; onizleme: { don: () => void; gec: () => void } | null;
  durum: ReactNode; rotasi: (emirId: number | null) => RotaCevabi | null | undefined; ac: (() => void) | null;
}) {
  const resimler = useKucukResimler('malzemeler', isler.map((x) => x.pkg?.malzemeNo).filter((n): n is number => typeof n === 'number'));
  const odak = bakilan >= 0 ? bakilan : ekranda;
  const dolu = isler.some((x) => !x.empty);
  const ekranEmri = emirKimligi(isler[ekranda]);
  const kart = (i: number, yer: 'yan' | 'bu') => {
    const x = isler[i];
    if (!x) return <li key={`${yer}${String(i)}`} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />;
    // Paketteki değer "Rev 01" gibi önekli gelebilir; önek iki kez yazılmaz (3940).
    const rev = x.pkg?.rev ? (/^rev\b/i.test(x.pkg.rev.trim()) ? x.pkg.rev.trim() : `Rev ${x.pkg.rev}`) : null;
    const siradaki = i !== ekranda && siradakiMi(i);
    const emir = emirKimligi(x);
    const ayniRota = i !== ekranda && emir !== null && emir === ekranEmri;
    // Etiket kısa kalır (satır kuralı: kart daralınca ad görünür); aynı emrin işi kesikli çerçeveyle de ayrılır.
    const etiket = i === ekranda ? 'Ekranda' : ayniRota ? 'Aynı rota' : siradaki ? 'Sıradaki' : null;
    const r = rotasi(emir);
    return (
      <li key={`${x.no}:${String(i)}`} className="tc-ay1-bp-oge tc-ay1-bp-is" data-yer={yer} data-durum={durumRengi(x.state)} data-bitti={x.state === 'done' || undefined}
        data-ekranda={i === ekranda || undefined} data-ayni-rota={ayniRota || undefined}>
      <button type="button" aria-pressed={i === odak} onClick={() => sec(i)} title={`${x.part || ''}${rev ? ` · ${rev}` : ''} · ${x.no} · ${x.op}`}
        aria-label={`${x.no}${i === ekranda ? ' · ekranda' : ''}`}>
        <span className="tc-ay1-bp-resim" aria-hidden="true">
          {x.pkg?.malzemeNo != null ? <KucukResimKutusu resim={resimler.get(x.pkg.malzemeNo)} ad={x.part || x.no} /> : <Simge ad="camera" />}
        </span>
        <span className="tc-ay1-bp-is-yazi">
          <span className="tc-ay1-bp-is-ust"><b title={x.part}>{x.part || '—'}</b>{rev ? <em>{rev}</em> : null}</span>
          <span className="tc-ay1-bp-is-alt">
            {i === ekranda ? <span className="tc-ay1-bp-is-durum" data-ekranda="">{durum}</span>
              : <span className="tc-ay1-bp-is-durum" data-durum={durumRengi(x.state)}>{IS_DURUMLARI[x.state as IsDurumu]?.etiket ?? x.state}</span>}
            {/* 4212: genişte operatör işi bu şeritte görür; eksikle gönderim işareti burada da durur. */}
            {x.state !== 'done' && eksikleGonderildi(x.pkg) ? <span className="tc-ay1-cip" data-durum="ayar"><i aria-hidden="true" />Eksikle gönderildi</span> : null}
            {r && r.adimlar.length > 0 ? <RotaNoktalari adimlar={r.adimlar} isEmriId={isEmriKimligi(x)} /> : null}
            <small title={`${x.no} · ${x.op}`}><span className="tc-ay1-mono">{x.no}</span>{x.op ? ` · ${x.op}` : ''}</small>
          </span>
        </span>
        {etiket ? <span className="tc-ay1-etiket">{etiket}</span> : null}
      </button>
      </li>
    );
  };
  return (
    // Sıra sayacı (3714 b) başlığın altındadır; önizlemede kısa "Önizleme" ibaresi de orada görünür.
    <Satir ad="Sıradaki işler" simge="list" sayi={dolu ? isler.length : 0} sayiEtiketi="iş" sinif="tc-ay1-bp-isler" bos={!dolu}
      {...(ac ? { basAc: ac, basEtiketi: 'Sıradaki işler · iş tablosunu aç' } : {})} alt={dolu ? <><small className="tc-ay1-mono">{ekranda + 1}/{isler.length}</small>{onizleme ? <small className="tc-ay1-bp-onizleme-yazi">Önizleme</small> : null}</> : null} gezinme={onizleme ? (
      <span className="tc-ay1-bp-gez tc-ay1-bp-onizleme" role="group" aria-label="Önizleme · ekrandaki iş değişmez">
        <Dugme simge="back" onClick={onizleme.don} aria-label="Ekrandakine dön" title="Ekrandakine dön" />
        <Dugme tur="birincil" simge="next" onClick={onizleme.gec}>Bu işe geç</Dugme>
      </span>
    ) : <Gezinme i={odak} n={isler.length} ad="iş" sayac={false} git={(y) => sec(Math.min(isler.length - 1, Math.max(0, odak + y)))} />}>
      {dolu ? <ol className="tc-ay1-bp-liste">{kart(odak - 1, 'yan')}{kart(odak, 'bu')}{kart(odak + 1, 'yan')}</ol> : <p className="tc-ay1-soluk tc-ay1-bp-yok">Sırada iş yok</p>}
    </Satir>
  );
}

// 4152 E: Rota satırı seçili işin (önizlenen ya da ekrandaki) emrini gösterir; başlığın altında emir ve parça. Ekrandaki işin adımında
// büyük durum şeridinin yerine durum ve geçen süre durur; süren adımda yüzde yazar. Bu tezgâhın sırasındaki öteki adımlar "Sırada" der.
function Rota({ x, v, hata, isEmriId, ekrandaIsEmriId, durum, tezgahta, ac }: {
  x: Is | null; v: RotaCevabi | null | undefined; hata: boolean; isEmriId: number | null; ekrandaIsEmriId: number | null; durum: ReactNode;
  tezgahta: ReadonlySet<number>; ac: () => void;
}) {
  const adimlar = v?.adimlar ?? [];
  const buSira = Math.max(0, adimlar.findIndex((a) => a.isEmriId === isEmriId));
  const [i, iYaz] = useState(buSira);
  useEffect(() => { iYaz(buSira); }, [buSira, isEmriId]);
  const k = Math.min(i, Math.max(0, adimlar.length - 1));
  const oge = (yer: 'yan' | 'bu', j: number) => {
    const a = adimlar[j];
    if (!a) return <li key={`${yer}${String(j)}`} className="tc-ay1-bp-oge" data-yer={yer} data-bos="" aria-hidden="true" />;
    const g = ADIM_STATUSU[a.statu];
    const ekrandaki = a.isEmriId === ekrandaIsEmriId;
    const suruyor = a.statu !== 'bitti' && a.yuzde !== null && a.yuzde > 0 && a.yuzde < 100;
    const ek = ekrandaki ? null : suruyor ? `%${String(Math.round(a.yuzde ?? 0))}` : tezgahta.has(a.isEmriId) && a.statu !== 'bitti' ? 'Bu tezgâhta' : null;
    return (
      <li key={a.isEmriId} className="tc-ay1-bp-oge tc-ay1-bp-adim" data-yer={yer} data-ton={g.ton} data-ekranda={ekrandaki || undefined} aria-current={a.isEmriId === isEmriId ? 'step' : undefined}>
        <button type="button" onClick={ac} title={`Op ${String(a.opNo)} · ${a.ad} · ${g.ad}${ek ? ` · ${ek}` : ''}`}>
          <Simge ad={g.simge} boyut="k" /><b>Op {a.opNo}</b><span>{a.ad}</span>
          {ekrandaki ? <span className="tc-ay1-bp-adim-durum">{durum}</span> : <small>{g.ad}{ek ? ` · ${ek}` : ''}</small>}
        </button>
      </li>
    );
  };
  const alt = x && !x.empty ? <small title={`${x.no} · ${x.part}`}><span className="tc-ay1-mono">{x.no}</span>{x.part ? ` · ${x.part}` : ''}</small> : null;
  return (
    <Satir ad="Rota" simge="route" sayi={hata ? 0 : adimlar.length} sayiEtiketi="adım" sinif="tc-ay1-bp-rota" alt={alt}
      {...(x && !x.empty ? { basAc: ac, basEtiketi: 'Rota · adım tablosunu aç' } : {})}
      gezinme={<Gezinme i={k} n={adimlar.length} ad="adım" git={(y) => iYaz(Math.min(adimlar.length - 1, Math.max(0, k + y)))} />}>
      {hata ? <p className="tc-ay1-soluk tc-ay1-bp-yok" role="status"><Simge ad="alert" boyut="k" />Rota adımları okunamadı</p>
        : v === undefined && x && !x.empty && emirKimligi(x) !== null ? <p className="tc-ay1-soluk tc-ay1-bp-yok">Rota okunuyor</p>
          : adimlar.length === 0 ? <p className="tc-ay1-soluk tc-ay1-bp-yok">Rota yok</p>
            : <ol className="tc-ay1-bp-liste">{oge('yan', k - 1)}{oge('bu', k)}{oge('yan', k + 1)}</ol>}
    </Satir>
  );
}

// 4637: Rota düğmesinin yazısı biten/toplam adım; rota okunmamışsa ya da ekrandaki adım rotada yoksa null.
export function rotaKisaMetni(v: AdimDurumuTerminalCevabi | null, isEmriId: number | null): string | null {
  const a = v?.adimlar ?? [];
  const bu = a.find((x) => x.isEmriId === isEmriId);
  return bu ? `${String(a.filter((x) => x.statu === 'bitti').length)}/${String(a.length)}` : null;
}

// Proje bilgileri terminalin önceki iş şeridiyle aynı alanlardır (IsAlanlari): değer kesilmez, sığmazsa küçülür, dokununca tam açılır.
function Proje({ is, ac, dugmeler = null }: { is: Is; ac: (() => void) | null; dugmeler?: IsAlaniDugmeleri | null }) {
  return (
    <Satir ad="Proje bilgileri" simge="clipboard-check" sinif="tc-ay1-bp-proje" gezinme={<span className="tc-ay1-bp-gez" />}
      {...(ac && !is.empty ? { basAc: ac, basEtiketi: 'Proje bilgileri · aktif işin ayrıntısını aç' } : {})}>
      <IsAlanlari is={is} baslik dugmeler={dugmeler} />
    </Satir>
  );
}

export function BilgiPaneli({ uyarilar, bilgiAc, isleriAc = null, projeAc = null, isler, ekranda, bakilan, siradakiMi, sec, onizleme, rota, durum, is, sade = false }: {
  // 4637: sade panelde Sıradaki işler ve Rota satırı yoktur; ikisi Proje bilgileri şeridindeki düğmelerden İş ayrıntısında açılır.
  sade?: boolean;
  uyarilar: readonly TerminalUyarisi[]; bilgiAc: () => void;
  // 4240 D1: Sıradaki işler başlığı İş ayrıntısı penceresini İşler sekmesinde açar.
  isleriAc?: (() => void) | null;
  // 4240 D2: Proje bilgileri başlığı aynı pencereyi Aktif iş sekmesinde açar.
  projeAc?: (() => void) | null;
  isler: readonly Is[]; ekranda: number; bakilan: number; siradakiMi: (i: number) => boolean; sec: (i: number) => void; onizleme: { don: () => void; gec: () => void } | null;
  // 4240 D3: ac rotası gösterilen işin sırasıyla çağrılır (İş ayrıntısı Rota sekmesi o işle açılır).
  rota: { v: AdimDurumuTerminalCevabi | null; hata: boolean; ac: (i: number) => void };
  // Ekrandaki işin durumu ve geçen süresi (AnlikDurum); büyük durum şeridinin yerine kartta ve rotadaki adımında çizilir.
  durum: ReactNode;
  is: Is;
}) {
  const odak = bakilan >= 0 ? bakilan : ekranda;
  const x = isler[odak] ?? null;
  const ekrandaki = isler[ekranda];
  const rotasi = useEmirRotalari([odak - 1, odak, odak + 1].map((j) => emirKimligi(isler[j])), { emirId: emirKimligi(ekrandaki), v: rota.v });
  const tezgahta = new Set(isler.map(isEmriKimligi).filter((e): e is number => e !== null));
  const seciliEkranda = odak === ekranda || emirKimligi(x ?? undefined) === emirKimligi(ekrandaki);
  return (
    <section className="tc-ay1-bp" aria-label="Aktif iş emri" data-bos={is.empty || undefined}>
      {/* 4637 F: sade panelde Bildirimler satırı yalnız bildirim varken çizilir; hepsi rıhtımdaki Bildirim'den açılır. */}
      {sade && !uyarilar.length ? null : <Bildirimler uyarilar={uyarilar} ac={bilgiAc} />}
      {sade ? null : <>
      <Siradakiler isler={isler} ekranda={ekranda} bakilan={bakilan} siradakiMi={siradakiMi} sec={sec} onizleme={onizleme} durum={durum} rotasi={rotasi} ac={isleriAc} />
      <Rota x={x} v={rotasi(emirKimligi(x ?? undefined)) ?? (emirKimligi(x ?? undefined) === null ? null : undefined)} hata={seciliEkranda && rota.hata}
        isEmriId={isEmriKimligi(x ?? undefined)} ekrandaIsEmriId={isEmriKimligi(ekrandaki)} durum={durum} tezgahta={tezgahta} ac={() => rota.ac(odak)} />
      </>}
      <Proje is={is} ac={projeAc} dugmeler={sade && !is.empty ? {
        sira: isleriAc ? { n: isler.filter((y) => !y.empty && y.state !== 'done').length, ac: isleriAc } : null,
        rota: { metin: rotaKisaMetni(rota.v, isEmriKimligi(ekrandaki)), ac: () => rota.ac(ekranda) },
      } : null} />
    </section>
  );
}
