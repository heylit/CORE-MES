import { useEffect, useRef, useState, type ReactNode } from 'react';
import { kontrolLotu } from '../../../../../../arkon/web/src/data/parca.ts';
import { Orb, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { saat, sayi } from '../cekirdek/bicim.ts';
import { useSimdi } from '../veri/baglam.ts';
import type { DurumOzeti } from './DurumGostergesi.tsx';
import { GecenSure } from './DurumSuresi.tsx';
import { biterAni, parcaSuresi, tempo, uzunSayi, type IsEkraniDuzeni } from './is-ekrani.ts';
import { BOS_ISTASYON, tonDurumu, type DurumDugmesi, type TekTusOgesi } from './kurallar.ts';
import { IsNo } from './IsNo.tsx';
import type { CevrimOlcer, SayimTusu } from './Parcalar.tsx';
import type { Is } from './tipler.ts';
import { DUZELT_KILIDI_MS, TUS_KILIDI_MS, useTusKilidi } from './tus-kilidi.ts';
import './is-ekrani.css';

// Durum bandı: uzaktan okunan renk, kelime ve süre; yanında işin kimliği. Renk tek başına durmaz, kelimeyle birliktedir.
export function DurumBandi({ is, oz, since, adim, makine, ac, rotaAc, children }: { is: Is; oz: DurumOzeti; since: number | null; adim: { sira: number; toplam: number } | null; makine: string | null; ac: () => void; rotaAc: () => void; children?: ReactNode }) {
  if (is.empty) return <section className="tc-ie-bant" data-durum="sirada" aria-label="Aktif iş emri"><p className="tc-ie-is"><b>{BOS_ISTASYON.t}</b><small>{BOS_ISTASYON.d}</small></p>{children}</section>;
  const rev = is.pkg?.rev ? (/^rev\b/i.test(is.pkg.rev.trim()) ? is.pkg.rev.trim() : `Rev ${is.pkg.rev}`) : null;
  const lot = kontrolLotu(is.pkg);
  return (
    <section className="tc-ie-bant" data-durum={oz.durum} aria-label="Aktif iş emri">
      <div className="tc-ie-hal" role="status">
        <Simge ad={oz.simge} />
        <span><b>{oz.kelime}</b>{is.state === 'queued' || (since === null && !oz.neden) ? null : <small>{since === null ? null : <><GecenSure since={since} />{oz.neden ? ' · ' : ''}</>}{oz.neden}</small>}</span>
      </div>
      <div className="tc-ie-is">
        <button type="button" className="tc-ie-ad" onClick={ac} title={is.part || is.no} aria-label={`Aktif iş: ${is.part || is.no} · bilgileri aç`}>
          <b>{is.part || is.no}</b>{is.urgent ? <strong className="tc-ie-acil">Acil</strong> : null}<small>{[is.pkg?.partNo, rev].filter(Boolean).join(' ')}</small>
        </button>
        <div className="tc-ie-kimlik">
          <h2><IsNo is={is} /></h2>
          <button type="button" onClick={rotaAc} aria-label={`Operasyon ${is.op || '—'} · rotayı aç`}>{is.op || '—'}{adim ? <span> · adım {adim.sira}/{adim.toplam}</span> : null}</button>
          {lot ? <strong>Lot {lot.sira} / {lot.toplam}</strong> : null}{makine ? <span>{makine}</span> : null}{is.pkg?.proje ? <span className="tc-ie-proje">Proje {is.pkg.proje}</span> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

// is: işlemin yapıldığı iş; metnin yanında yazar.
export interface GeriAlinan { metin: string; is: string; yap: () => void }
// kalan: henüz işlenmemiş adet; hatalı parça da işlenmiştir. toplam: iyi, hatalı ve kalanın tümü. İkisi de hedefsiz işte null.
export function SayacKarti({ is, hatali, kalan, toplam, yanEtiket, birim, etiket, cevrim, not = null, hataliSatiri = null, duzelt, geriAl }: {
  is: Is; hatali: number | null; kalan: number | null; toplam: number | null; yanEtiket: string; birim: string; etiket: string; cevrim: CevrimOlcer; not?: { metin: string; uyari: boolean } | null; hataliSatiri?: ReactNode; duzelt: (() => void) | null; geriAl: GeriAlinan | null;
}) {
  const simdi = useSimdi(1000);
  const sureler = cevrim.sureler();
  const plan = is.cycle > 0 ? is.cycle : 0, son = sureler.at(-1) ?? null;
  const t = tempo(sureler, plan), biter = biterAni(simdi, kalan, t, is.state === 'running');
  const pay = (n: number): number => (!toplam ? 0 : Math.min(100, (n / toplam) * 100));
  const yuzde = pay(is.good), hataliYuzde = Math.min(100 - yuzde, pay(hatali ?? 0));
  const govde = <><small>{etiket}</small><b>{sayi(is.good)}</b></>;
  // Dar yerde yalnız ne geri alınacağı yazar; ayrıntısı durum bandındadır.
  const geriBas = geriAl?.metin.split(' · ')[0] ?? '', geriAyrinti = geriAl?.metin.slice(geriBas.length) ?? '';
  const adetler: { ad: string; deger: number | null; tur: 'hatali' | 'kalan' | 'toplam' }[] = [
    { ad: yanEtiket, deger: hatali, tur: 'hatali' }, { ad: 'Kalan', deger: kalan, tur: 'kalan' }, { ad: 'Toplam', deger: toplam, tur: 'toplam' },
  ];
  const sureOlculeri: { ad: string; deger: string; not?: string }[] = [
    { ad: 'Son parça', deger: son === null ? '—' : parcaSuresi(son), not: `plan ${plan > 0 ? parcaSuresi(plan) : '—'}` },
    { ad: 'Biter', deger: biter === null ? '—' : saat(biter), ...(biter === null || t === null ? {} : { not: t.parca === null ? 'plana göre' : `${sayi(t.parca)} parça ort.` }) },
  ];
  return (
    <section className="tc-ie-sayac" aria-label="Sayım"><div className="tc-ie-sayac-ic" data-uzun={uzunSayi([is.good, ...adetler.map((x) => x.deger)].map((n) => (n === null ? '' : sayi(n))))}>
      {duzelt ? <button type="button" className="tc-ie-sayi" onClick={duzelt} title="Dokun: sayıyı düzelt" aria-label={`${etiket} ${sayi(is.good)}, sayıyı düzelt`}>{govde}</button> : <div className="tc-ie-sayi">{govde}</div>}
      {geriAl ? <button type="button" className="tc-ie-geri" onClick={geriAl.yap} aria-label={`Geri al: ${geriAl.metin} · ${geriAl.is}`}><b><Simge ad="rotate" boyut="k" />Geri al</b><small>{geriBas}{geriAyrinti === '' ? null : <span>{geriAyrinti}</span>}</small><small data-ayni={geriAl.is === is.no || undefined}>{geriAl.is}</small></button> : null}
      <dl className="tc-ie-adetler" aria-label={`Adetler, ${birim}`}>{adetler.map((x) => <div key={x.tur} data-tur={x.tur} data-var={x.tur === 'hatali' && (x.deger ?? 0) > 0 ? '' : undefined}><dt>{x.ad}</dt><dd>{x.deger === null ? '—' : sayi(x.deger)}</dd></div>)}</dl>
      <div className="tc-ie-notlar">
        {not === null ? null : <p className="tc-ie-not" role="status" data-uyari={not.uyari || undefined}><Simge ad={not.uyari ? 'alert' : 'flag'} boyut="k" /><span>{not.metin}</span></p>}
        {hataliSatiri}
      </div>
      <span className="tc-ie-cubuk" {...(toplam === null ? { 'aria-hidden': true } : { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(yuzde), 'aria-label': `${etiket} ilerlemesi` })}>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width={yuzde} height="10" /><rect data-tur="hatali" x={yuzde} y="0" width={hataliYuzde} height="10" /></svg>
      </span>
      <dl className="tc-ie-olculer">{sureOlculeri.map((x) => <div key={x.ad}><dt>{x.ad}</dt><dd>{x.deger}{x.not ? <small>{x.not}</small> : null}</dd></div>)}</dl>
    </div></section>
  );
}

interface TusGirdisi {
  duzen: IsEkraniDuzeni; isAnahtari: string; iyi: SayimTusu | null; hurda: SayimTusu | null;
  eylem: (d: DurumDugmesi) => void; erken: (etiket: string) => void; cagir: () => void;
}
const ogeAnahtari = (x: TekTusOgesi | null): string => (x === null ? 'yok' : x.tur === 'durum' ? `${x.d.eylem}:${x.d.etiket}` : x.tur);
// Büyük tuş: hep aynı yerde, sıradaki adım neyse o.
export function BuyukTus({ duzen, isAnahtari, iyi, eylem, erken, bilgi, not, altYazi, bakiliyor = false, listeden = false }: Omit<TusGirdisi, 'hurda' | 'cagir'> & {
  bilgi: string | null; not: string | null; altYazi: string | null;
  // bakiliyor: listeden başlatılan işin bilgisi okunuyor. listeden: tuş, listede basılan düğmenin yerine çizildi.
  bakiliyor?: boolean; listeden?: boolean;
}) {
  const x = duzen.buyuk, anahtar = `${isAnahtari}|${ogeAnahtari(x)}`;
  const [basta] = useState(listeden), kilitli = useTusKilidi(anahtar, TUS_KILIDI_MS, basta);
  const tus = (ad: string, simge: SimgeAdi, ton: string, kapali: boolean, bas: () => void, alt: string | null) => (
    <button type="button" className="tc-ie-buyuk" data-ton={ton} data-kilitli={kilitli || undefined} aria-disabled={kilitli || undefined} disabled={kapali} onClick={() => { if (!kilitli) bas(); }}>
      <Simge ad={simge} /><span><b>{ad}</b>{alt === null ? null : <small>{alt}</small>}</span>
    </button>
  );
  const govde = x === null ? null : x.tur === 'bilgi' ? (bilgi === null ? null : <p className="tc-ie-bilgi" role="status"><Simge ad="laptop" />{bilgi}</p>)
    : x.tur === 'iyi' ? iyi && tus(iyi.etiket, iyi.simge, 'iyi', iyi.kapali, iyi.bas, null)
      : x.tur !== 'durum' ? null
        : x.d.tut ? <Orb key={anahtar} simge={x.d.simge} etiket={x.d.etiket} ton={tonDurumu(x.d.ton)} disabled={!!x.d.kapali || kilitli} basiliTutMs={1200} tetikle={() => { eylem(x.d); }} erkenBirakinca={() => { erken(x.d.etiket); }} />
          : bakiliyor && x.d.eylem === 'start' ? tus('Bakılıyor', 'clock', 'basla', true, () => undefined, 'talimat ve hazırlık okunuyor')
            : tus(x.d.etiket, x.d.simge, 'basla', !!x.d.kapali, () => { eylem(x.d); }, x.d.eylem === 'start' || x.d.eylem === 'resume' || x.d.eylem === 'restart' ? altYazi : null);
  if (govde === null && not === null) return null;
  return (
    <div className="tc-ie-ana" role="group" aria-label="Sıradaki adım">
      {not === null ? null : <p className="tc-ay1-bekletme-notu" role="status"><Simge ad="pause" boyut="k" /><span>{not}</span></p>}
      {govde}
    </div>
  );
}

export function SikTuslar({ duzen, iyi, hurda, eylem, cagir, ek = null }: Omit<TusGirdisi, 'erken' | 'isAnahtari'> & { ek?: ReactNode }) {
  const tus = (key: string, ad: string, simge: SimgeAdi, tur: string, kapali: boolean, bas: () => void, aria?: string, ipucu?: string) => (
    <button key={key} type="button" className="tc-ie-tus" data-tur={tur} disabled={kapali} aria-label={aria} title={ipucu} onClick={bas}><Simge ad={simge} />{ad}</button>
  );
  const l = duzen.sik.map((x) => (x.tur === 'cagri' ? tus('cagri', 'Sorun bildir', 'bell', 'duz', false, cagir)
    : x.tur === 'hurda' ? hurda && tus('hurda', hurda.etiket, hurda.simge, 'hurda', hurda.kapali, hurda.bas, hurda.aria, hurda.etiket === 'Hatalı' ? 'Hatalı parça kaydı (emre yazılır)' : undefined)
      : x.tur === 'iyi' ? iyi && tus('iyi', iyi.etiket, iyi.simge, 'duz', iyi.kapali, iyi.bas, iyi.aria)
        : x.tur === 'durum' ? tus(x.d.key, x.d.etiket, x.d.simge, x.d.eylem === 'stop' ? 'dur' : 'duz', !!x.d.kapali, () => { eylem(x.d); }) : null)).filter(Boolean);
  return l.length || ek ? <div className="tc-ie-sik" role="group" aria-label="Sık işler">{ek}{l}</div> : null;
}

// Düzelt, kendi satırının yerine açılır: büyük tuşu örtmez, dışarı basınca, Esc ile ve iş değişince kapanır.
export function SeyrekTuslar({ duzen, isAnahtari, isHali, iyi, toplu, eksiler, eylem, erken, sayiYaz }: Omit<TusGirdisi, 'hurda' | 'cagir'> & { isHali: string; toplu: SayimTusu | null; eksiler: readonly SayimTusu[]; sayiYaz: (() => void) | null }) {
  const [acikIs, acikIsYaz] = useState<string | null>(null);
  const acik = duzen.duzelt && acikIs === isAnahtari;
  // Düzelt'e çift dokunma, onun yerine gelen eksiye düşüp kayıt silmesin.
  const kilit = useTusKilidi(acik ? 'acik' : 'kapali', DUZELT_KILIDI_MS) || undefined;
  const bas = (f: () => void) => ({ 'data-kilitli': kilit, 'aria-disabled': kilit, onClick: () => { if (!kilit) f(); } });
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!acik) return undefined;
    const dis = (e: PointerEvent) => { if (!(e.target instanceof Node && kutu.current?.contains(e.target))) acikIsYaz(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') acikIsYaz(null); };
    document.addEventListener('pointerdown', dis, true); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', dis, true); document.removeEventListener('keydown', esc, true); };
  }, [acik]);
  if (acik) {
    return (
      <div className="tc-ie-seyrek" data-duzelt="" role="group" aria-label="Sayımı düzelt" ref={kutu}>
        {eksiler.map((t) => <button key={t.etiket} type="button" className="tc-ie-tus" aria-label={t.aria} title={t.alt} disabled={t.kapali} {...bas(t.bas)}><span>{t.etiket}{t.alt ? <small>{t.alt}</small> : null}</span></button>)}
        {duzen.fazla && iyi ? <button type="button" className="tc-ie-tus" aria-label={iyi.aria} disabled={iyi.kapali} {...bas(iyi.bas)}>{iyi.etiket}</button> : null}
        {sayiYaz ? <button type="button" className="tc-ie-tus" {...bas(() => { acikIsYaz(null); sayiYaz(); })}>Sayıyı yaz</button> : null}
        <button type="button" className="tc-ie-tus" onClick={() => { acikIsYaz(null); }}>Kapat</button>
      </div>
    );
  }
  const b = duzen.bitir, n = duzen.siradaki;
  const duzeltilir = duzen.duzelt && (eksiler.length > 0 || sayiYaz !== null || duzen.fazla);
  if (!(duzen.toplu && toplu) && !duzeltilir && b === null && n === null) return null;
  return (
    <div className="tc-ie-seyrek" role="group" aria-label="Diğer">
      {duzen.toplu && toplu ? <button type="button" className="tc-ie-tus" disabled={toplu.kapali} onClick={toplu.bas}><Simge ad={toplu.simge} />{toplu.etiket}</button> : null}
      {duzeltilir ? <button type="button" className="tc-ie-tus" onClick={() => { acikIsYaz(isAnahtari); }}><Simge ad="edit" />Düzelt</button> : null}
      {b === null ? null : <Orb key={`${isAnahtari}|${isHali}|${b.eylem}`} simge={b.simge} etiket={b.etiket} ton={tonDurumu(b.ton)} disabled={!!b.kapali} basiliTutMs={1200} tetikle={() => { eylem(b); }} erkenBirakinca={() => { erken(b.etiket); }} />}
      {n === null ? null : <button type="button" className="tc-ie-tus" disabled={!!n.kapali} onClick={() => { eylem(n); }}><Simge ad={n.simge} />{n.etiket}</button>}
    </div>
  );
}
