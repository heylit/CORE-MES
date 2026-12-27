import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Dugme, Orb, OrbGrubu, Pencere, Simge, type MakineDurumu } from '../../../../ortak/arayuz/index.ts';
import { hataliGorunumu, hataliGruplari, type HataliGrubu } from './hatali-gorunumu.ts';
import { NedenSayfasi } from './NedenSayfasi.tsx';
import { adimTuru } from '../../../../../../arkon/web/src/data/adim-turu.ts';
import { bitenleriAyir } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { eksiBakiye, eksiBakiyeMetni } from '../../../../../../arkon/web/src/data/eksi-bakiye.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { numuneSeridi, type SeritDurumu, type SeritGirdisi, type SeritIlerlemesi } from '../../../../../../arkon/web/src/data/numune-seridi.ts';
import { parcaEtiketi } from '../../../../../../arkon/web/src/data/parca.ts';
import { dagilimMetni, istasyondakiKartlar, kartDoldu, sinirMetni, type RefakatKarti } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { sayacGosterimi } from '../../../../../../arkon/web/src/data/sayac-halkasi.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { topluGirisHatasi, topluGirisSayilari } from '../../../../../../arkon/web/src/data/toplu-giris.ts';
import { iki, sayi, sure } from '../cekirdek/bicim.ts';
import { IS_DURUMLARI, type IsDurumu } from '../cekirdek/sabitler.ts';
import type { ScrapReason } from '../cekirdek/tipler.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { DurusGerceklesmesi } from '../cekirdek/vardiya.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { useSimdi } from '../veri/baglam.ts';
import { CAGRI_ASAMALARI, cagriTonu, hazirlikMetni, hedefiSifirMi, sabitDugmeler, tonDurumu, yuzde, type DurumDugmesi } from './kurallar.ts';
import type { Cagri, Gorev, GorevEylemi, Is } from './tipler.ts';
import { gorevKimligi } from './simdi.ts';
import { eksikleGonderildi } from '../hazirlik/kurallar.ts';
import { BITEN_GRUBU, grupBasligi, isleriGrupla, makineyeGoreMi, type MakineGorunumu } from './is-gruplari.ts';
import type { KartDugmesi } from './listeden-baslat.ts';
import { MakineSuzgeci } from './MakineSuzgeci.tsx';
import './sira-karti.css';

// Operatör ekranının parçaları (bilesenler.ts Queue, EtkinKart, Dial, Orbs; operator-parcalar.ts TaskCard, PlanBanner, TopluPanel,
// CallChip). Renk durum adıyla (data-durum) seçilir; her durum metniyle de yazılır.

const durumAdi = (s: string): string => IS_DURUMLARI[s as IsDurumu]?.etiket ?? s;
const durumRengi = (s: string) => IS_DURUMLARI[s as IsDurumu]?.durum ?? 'sirada';

function IsEtiketleri({ is }: { is: Is }) {
  const pe = parcaEtiketi(is.pkg);
  const at = adimTuru(is.pkg);
  return (
    <>
      {pe ? <div className="tc-ay1-adimtur"><span className="tc-ay1-etiket">{pe}</span></div> : null}
      {at ? <div className="tc-ay1-adimtur"><span className="tc-ay1-etiket">{at.etiket}</span>{at.aciklama ? <span className="tc-ay1-soluk">{at.aciklama}</span> : null}</div> : null}
    </>
  );
}
export { IsEtiketleri };
export const etiketSayisi = (is: Is): number => (parcaEtiketi(is.pkg) ? 1 : 0) + (adimTuru(is.pkg) ? 1 : 0);

// 685: telefonda iş alanları tek satır özettir (emir · op · malzeme kodu · rev; 3126); dokununca bütün alanlar açılır, sayaç ilk ekranda kalır.
export function IsOzeti({ is, acik, degistir }: { is: Is; acik: boolean; degistir: () => void }) {
  const ust = <span className="tc-ay1-ust-yazi">Aktif iş {is.urgent ? '· ACİL' : ''}</span>;
  if (is.empty) return <div className="tc-ay1-is-ozet"><span>{ust}<IsAlanlari is={is} /></span></div>;
  return (
    <button type="button" className="tc-ay1-is-ozet" aria-expanded={acik} onClick={degistir}>
      <span>{ust}{acik ? <IsAlanlari is={is} /> : <b className="tc-ay1-is-ozet-satir">{[is.no, is.op, is.pkg?.partNo, is.pkg?.rev ? `Rev ${is.pkg.rev}` : null].filter(Boolean).join(' · ')}</b>}</span>
      <Simge ad={acik ? 'up' : 'down'} boyut="k" />
    </button>
  );
}

// Tek sıralık iş şeridinde sığmayan yazı kendiliğinden küçülür. Kod (proje, emir no, malzeme kodu, Rev, Hedef) bölünmez ve
// daralmaz; etiket kesilmez. Ad (op, malzeme adı) basamak basamak: 1 bir yazı basamağı küçük, 2 iki satır, 3 bir basamak daha
// küçük, 4 üç satır. Yine sığmazsa kodların yazısı da küçülür (sikisik), en son şerit ikinci sıraya geçer (tasar). Hiçbir değer
// kesilmez; genişlik değişince yeniden ölçülür.
const AD_BASAMAGI = 4;
function useYaziSigdir(kok: RefObject<HTMLElement | null>, anahtar: string): void {
  useLayoutEffect(() => {
    const el = kok.current;
    if (el === null) return undefined;
    const sigdir = () => {
      const adlar = [...el.querySelectorAll<HTMLElement>(':scope > .tc-ay1-is-alan-ad > b')];
      const sigiyor = () => el.scrollWidth <= el.clientWidth + 1 && adlar.every((d) => d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 2);
      delete el.dataset['sikisik'];
      delete el.dataset['tasar'];
      for (let adim = 0; adim <= AD_BASAMAGI; adim++) {
        el.dataset['kucuk'] = String(adim);
        if (sigiyor()) return;
      }
      el.dataset['sikisik'] = '';
      if (!sigiyor()) el.dataset['tasar'] = '';
    };
    sigdir();
    void document.fonts?.ready.then(sigdir);
    if (typeof ResizeObserver === 'undefined') return undefined;
    let genislik = el.clientWidth;
    const gozcu = new ResizeObserver(() => { if (el.clientWidth !== genislik) { genislik = el.clientWidth; sigdir(); } });
    gozcu.observe(el);
    return () => gozcu.disconnect();
  }, [kok, anahtar]);
}

/* ── işin başlığı (664, 673 a): etiketli alanlar, terminalin her boyutunda aynı sıra; geniş düzende emir no başlıktır ── */
// 4637: Proje bilgileri şeridi terminalin tek iş şerididir; emrin altında "Sıradaki işler", Op altında "Rota" işareti (kullanıcı 20.12 06:28Z).
// İşaret çerçevesiz küçük bir etikettir; dokunma alanı görünenden büyüktür (44 px). Düğmeli şerit
// dokununca açılmaz (iç içe düğme olmasın); sığmayan değer küçülür, tamamı ipucundadır.
export interface IsAlaniDugmeleri { sira: { n: number; ac: () => void } | null; rota: { metin: string | null; ac: () => void } | null }
// 4637 F: iş kartındaki işaret düğmesi (Sıradaki işler, Rota): çerçevesiz renkli küçük etiket; kartın kendi tıklamasına geçmez.
export function Isaret({ ad, simge, ac, sayi }: { ad: string; simge: SimgeAdi; ac: () => void; sayi?: number }) {
  return (
    <button type="button" className="tc-ay1-isaret" onClick={(e) => { e.stopPropagation(); ac(); }} onKeyDown={(e) => e.stopPropagation()}>
      <Simge ad={simge} boyut="k" /><span>{ad}</span>{sayi ? <em>{sayi}</em> : null}<Simge ad="chev-right" boyut="k" />
    </button>
  );
}
export function IsAlanlari({ is, baslik = false, dugmeler = null }: { is: Is; baslik?: boolean; dugmeler?: IsAlaniDugmeleri | null }) {
  const pkg = is.pkg;
  const kok = useRef<HTMLSpanElement>(null);
  // Dokunmatikte ipucu görünmez: geniş düzendeki şeride dokununca bütün değerler tam açılır, yeniden dokununca kapanır. Telefon
  // özetinde şerit zaten bir düğmenin içindedir; orada açılmaz.
  const [tam, setTam] = useState(false);
  useYaziSigdir(kok, [pkg?.proje, is.no, is.op, pkg?.partNo, is.part, pkg?.rev, is.target, tam].join('|'));
  // İşsiz istasyonda alan yok: "atanmış iş yok" ve istasyon satırı eskisi gibi düz yazılır.
  if (is.empty) return baslik ? <><h2 className="tc-ay1-is-baslik">{is.no}</h2><p>{is.part} · {is.op}</p></> : <><b>{is.no}</b><small>{is.part} · {is.op}</small></>;
  const alan = (etiket: string, deger: string | null | undefined, sinif?: string, ek?: ReactNode) => (
    <span className={sinif ? `tc-ay1-is-alan ${sinif}` : 'tc-ay1-is-alan'}>
      <span className="tc-ay1-ust-yazi">{etiket}</span>
      <b title={deger || undefined}>{deger || '—'}</b>
      {ek}
    </span>
  );
  const dugme = (ad: string, simge: SimgeAdi, ac: () => void, sayi?: number) => <Isaret ad={ad} simge={simge} ac={ac} {...(sayi ? { sayi } : {})} />;
  return (
    <span className="tc-ay1-is-alanlari" ref={kok} {...(baslik && !dugmeler ? {
      'data-tam': tam ? '' : undefined, role: 'button', tabIndex: 0, 'aria-expanded': tam, title: tam ? 'Kısalt' : 'Tamamını göster',
      onClick: () => setTam((x) => !x),
      onKeyDown: (e: KeyboardEvent<HTMLSpanElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTam((x) => !x); } },
    } : {})}>
      {alan('Proje', pkg?.proje, 'tc-ay1-is-alan-kisa')}
      <span className="tc-ay1-is-alan tc-ay1-is-alan-emir tc-ay1-is-alan-kisa">
        <span className="tc-ay1-ust-yazi">Üretim emri</span>
        {baslik ? <h2 className="tc-ay1-is-baslik" title={is.no}>{is.no}</h2> : <b className="tc-ay1-mono" title={is.no}>{is.no}</b>}
        {dugmeler?.sira ? dugme('Sıradaki işler', 'list', dugmeler.sira.ac, dugmeler.sira.n) : null}
      </span>
      {alan('Op', is.op, 'tc-ay1-is-alan-ad', dugmeler?.rota ? dugme(dugmeler.rota.metin ? `Rota ${dugmeler.rota.metin}` : 'Rota', 'route', dugmeler.rota.ac) : null)}
      {/* 3126: emrin parça kodu ürünün malzeme kodudur (Adım Durumu'nda da ürün kodu); Rev rotanın revizyon harfidir. */}
      {alan('Malzeme', pkg?.partNo, 'tc-ay1-mono tc-ay1-is-alan-kisa')}
      {alan('Malzeme adı', is.part, 'tc-ay1-is-alan-ad')}
      {alan('Rev', pkg?.rev, 'tc-ay1-is-alan-kisa')}
      {alan('Hedef', is.target > 0 || hedefiSifirMi(is) ? `${sayi(is.target)} adet` : null, 'tc-ay1-mono tc-ay1-is-alan-kisa')}

    </span>
  );
}

/* ── "Şimdi" kartı ── */
export function GorevKarti({ gorev, eylem, ertele, izinli, ek, kalan = 0, kalaniAc }: {
  kalan?: number; kalaniAc?: () => void;
  gorev: Gorev | null; eylem: (a: GorevEylemi, g: Gorev) => void; ertele: (g: Gorev) => void; izinli: (a: GorevEylemi) => boolean; ek?: ReactNode;
}) {
  if (!gorev) return null;
  const sinif = ['tc-ay1-gorev', gorev.pulse && 'tc-ay1-gorev-nabiz', gorev.quiet && 'tc-ay1-gorev-sessiz'].filter(Boolean).join(' ');
  return (
    // Görev değişince kart yeniden kurulur: eski düğmede başlayan basış yeni görevin düğmesine düşmez.
    <div key={gorevKimligi(gorev)} className={sinif} data-durum={tonDurumu(gorev.tone)} role="status">
      <span className="tc-ay1-gorev-simge"><Simge ad={gorev.icon} /></span>
      <div className="tc-ay1-gorev-metin"><span className="tc-ay1-ust-yazi">Şimdi</span><b>{gorev.t}</b>{gorev.adimlar ? (
        <span className="tc-ay1-gorev-adimlar" aria-label="Numune yolu">
          {gorev.adimlar.map((a) => <span key={a.ad} data-durum={a.durum} aria-current={a.durum === 'simdi' ? 'step' : undefined}>{a.durum === 'bitti' ? <Simge ad="check" boyut="k" /> : null}{a.ad}</span>)}
        </span>
      ) : null}<small>{gorev.d}</small>{ek}</div>
      {gorev.act2 && gorev.btn2 && izinli(gorev.act2) ? <Dugme tur="ikincil" onClick={() => eylem(gorev.act2!, gorev)}>{gorev.btn2}</Dugme> : null}
      {gorev.btn && gorev.act && izinli(gorev.act) ? <Dugme simge={gorev.act === 'madde' ? 'check' : 'next'} onClick={() => eylem(gorev.act!, gorev)}>{gorev.btn}</Dugme> : null}
      {gorev.dismiss ? (
        <button type="button" className="tc-ay1-gorev-ertele" onClick={() => ertele(gorev)} aria-label="Sonra hatırlat" title="10 dk sonra hatırlat"><Simge ad="x" /></button>
      ) : null}
      {kalan > 0 ? <button type="button" className="tc-ay1-gorev-kalan" onClick={kalaniAc} aria-label={`${String(kalan)} görev daha`}>+{kalan}</button> : null}
    </div>
  );
}

/* ── numune planı şeridi (566): "Şimdi" kartının altında, Hazırlık'ın numune planı kural kural ve ilerlemesi ── */
const SERIT_GORUNUMU: Readonly<Record<SeritDurumu, { durum: MakineDurumu; simge: SimgeAdi }>> = {
  kalitede: { durum: 'bitti', simge: 'target' }, zamani: { durum: 'ayar', simge: 'alert' }, red: { durum: 'durdu', simge: 'x' },
  tamam: { durum: 'calisiyor', simge: 'check' }, siradaki: { durum: 'sirada', simge: 'clock' }, bekliyor: { durum: 'sirada', simge: 'clock' },
};

export function NumuneSeridi({ girdi }: { girdi: SeritGirdisi }) {
  const parcalar = numuneSeridi(girdi);
  if (!parcalar.length) return null;
  return (
    <ul className="tc-ay1-numune-serit" aria-label="Numune planı">
      {parcalar.map((p) => (
        <li key={p.id} className="tc-ay1-numune-serit-parca" data-durum={SERIT_GORUNUMU[p.durum].durum} data-cizgili={p.ilerleme ? '' : undefined}>
          <Simge ad={SERIT_GORUNUMU[p.durum].simge} boyut="k" />
          <span className="tc-ay1-numune-serit-metin">
            <b>{p.etiket}</b>
            <small>{p.olcen} · {p.gecen}/{p.toplam} ölçü</small>
            {p.ilerleme && (p.durum === 'siradaki' || p.durum === 'bekliyor') ? null : <small className="tc-ay1-numune-serit-durum">{p.metin}</small>}
          </span>
          {p.ilerleme ? <NumuneCizgisi i={p.ilerleme} durum={p.durum} /> : null}
        </li>
      ))}
    </ul>
  );
}

// 4152: numune planı kural başına bir bildirimdir ("İlk parça · Sırası gelmedi").
const SERIT_TONU: Readonly<Record<SeritDurumu, TerminalUyarisi['ton']>> = {
  kalitede: 'sirada', zamani: 'ayar', red: 'durdu', tamam: 'sirada', siradaki: 'sirada', bekliyor: 'sirada',
};
export function numuneBildirimleri(girdi: SeritGirdisi): TerminalUyarisi[] {
  return numuneSeridi(girdi).map((p) => {
    const ilerleme = p.ilerleme && (p.durum === 'siradaki' || p.durum === 'bekliyor') ? cizgiMetni(p.ilerleme, p.durum) : p.metin;
    return { anahtar: `numune-plan:${p.id}`, simge: SERIT_GORUNUMU[p.durum].simge, metin: `${p.etiket} · ${ilerleme}`, ton: SERIT_TONU[p.durum] };
  });
}

const cizgiMetni = (i: SeritIlerlemesi, durum: SeritDurumu): string => (durum === 'zamani' || durum === 'kalitede'
  ? (durum === 'kalitede' ? 'Numune kalitede' : 'Numune zamanı')
  : i.hedef !== null ? `Sıradaki numune ${String(i.hedef)}. parça · ${String(i.kalan)} parça kaldı` : `Sıradaki numune ${String(i.kalan)} dk sonra`);

// Numuneye yaklaşma (664): sol uç önceki numune, sağ uç sıradaki; işaret şimdiki parçadır. Son onda birde ve zamanı gelince renk değişir.
// Çizgiler ölçeksiz kalınlıktadır: çizgi genişliğe uzar, kalınlığı değişmez.
function NumuneCizgisi({ i, durum }: { i: SeritIlerlemesi; durum: SeritDurumu }) {
  const x = Math.round(i.oran * 1000) / 10;
  const dolu = durum === 'zamani' || durum === 'kalitede';
  const metin = cizgiMetni(i, durum);
  return (
    <span className="tc-ay1-numune-cizgi" data-yakin={!dolu && i.oran >= 0.9 ? '' : undefined} data-dolu={dolu ? '' : undefined}>
      <svg viewBox="0 0 100 10" preserveAspectRatio="none" role="img" aria-label={metin}>
        <line className="tc-ay1-numune-cizgi-yol" x1="0" y1="5" x2="100" y2="5" vectorEffect="non-scaling-stroke" />
        <line className="tc-ay1-numune-cizgi-dolu" x1="0" y1="5" x2={x} y2="5" vectorEffect="non-scaling-stroke" />
        <line className="tc-ay1-numune-cizgi-uc" x1="100" y1="0" x2="100" y2="10" vectorEffect="non-scaling-stroke" />
        <line className="tc-ay1-numune-cizgi-isaret" x1={x} y1="1" x2={x} y2="9" vectorEffect="non-scaling-stroke" />
      </svg>
      <small aria-hidden="true">{metin}</small>
    </span>
  );
}

/* ── planlı duruş bildirimi: şu an takvimde planlı duruş var ya da 30 dk içinde başlayacak ── */
export function PlanBandi({ simdiki, siradaki, simdi, nedenAdi, durduruldu, gec }: {
  simdiki: DurusGerceklesmesi | null; siradaki: DurusGerceklesmesi | null; simdi: number; nedenAdi: (kod: string) => string | null;
  durduruldu: boolean; gec: ((kod: string) => void) | null;
}) {
  const w = simdiki || siradaki;
  if (!w) return null;
  const sa = (t: number) => `${iki(new Date(t).getHours())}:${iki(new Date(t).getMinutes())}`;
  return (
    <div className="tc-ay1-bant" data-durum={simdiki ? 'bitti' : 'sirada'} role="status">
      <Simge ad="clock" />
      <div>
        <span className="tc-ay1-ust-yazi">{simdiki ? 'Şu an planlı duruş' : `${Math.max(1, Math.round((w.s - simdi) / 60000))} dk sonra planlı duruş`}</span>
        <b>{w.d.title || nedenAdi(w.d.reason) || 'Planlı duruş'} · {sa(w.s)}–{sa(w.e)}</b>
      </div>
      {simdiki && !durduruldu && w.d.reason && gec ? <Dugme tur="ikincil" onClick={() => gec(w.d.reason)}>Duruşa geç</Dugme> : null}
    </div>
  );
}

/* ── refakat kartı: etkin kart ve "sayılan / sınır" (yumuşak kilit: dolunca söylenir, sayım durmaz) ── */
export function EtkinKart({ is, kartlar }: { is: Is; kartlar: readonly RefakatKarti[] }) {
  if (!is.kart) return null;
  const k = kartlar.find((x) => x.id === is.kart);
  // Adetli kartta dağılım satırı yeter; "sayılan / sınır" ayrıca yazılırsa sınır (adetten düşülmüş) sayaçla karışır.
  const dagilim = k ? dagilimMetni(k) : null;
  const sinir = k && dagilim === null ? sinirMetni(k) : null;
  const dolu = !!k && kartDoldu(k);
  return (
    <div className="tc-ay1-etkin-kart" data-durum={dolu ? 'durdu' : undefined} role="status">
      <Simge ad="tag" /><span className="tc-ay1-ust-yazi">Malzeme kartı</span><b>{k ? k.etiket : `#${is.kart}`}</b>
      {k && k.lotNo === null ? <small>Lot bekliyor</small> : null}
      {sinir ? <span className="tc-ay1-sinir">{sinir}</span> : null}
      {dagilim ? <small>{dagilim}</small> : null}
      {dolu ? <small>Kart doldu; sıradaki kartı açın</small> : null}
    </div>
  );
}

/* ── iş emirleri listesi: bitmemiş işlerin altında bu istasyonda satırı olan refakat kartları, "Aç" işi o kartla açar ── */
function MiniHalka({ oran }: { oran: number }) {
  const r = 21;
  const C = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, oran));
  return (
    <span className="tc-ay1-halka">
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle className="tc-ay1-halka-yol" cx="26" cy="26" r={r} fill="none" strokeWidth="4" />
        <circle className="tc-ay1-halka-yay" cx="26" cy="26" r={r} fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - v)} transform="rotate(-90 26 26)" />
      </svg>
      <span>{yuzde(v)}</span>
    </span>
  );
}
export { MiniHalka };

// İşin yeri: istasyon kodu ve makine (kod ve ad). Makinesi seçilmemiş işte bu açıkça yazar; operatör işin hangi tezgâhın olduğunu kartta görür.
export interface IsYeriBilgisi { istasyon: string; makine: string | null; makineAd: string | null }
export const isYeriMetni = (y: IsYeriBilgisi): string =>
  [y.istasyon || null, y.makine ? [y.makine, y.makineAd].filter(Boolean).join(' ') : 'Makine seçilmedi'].filter(Boolean).join(' · ');
export function IsYeri({ yer }: { yer: IsYeriBilgisi }) {
  return (
    <span className="tc-ay1-is-yer" title={isYeriMetni(yer)}>
      {yer.istasyon ? <span><Simge ad="layers" boyut="k" />{yer.istasyon}</span> : null}
      <span data-yok={yer.makine ? undefined : ''}><Simge ad={yer.makine ? 'cpu' : 'alert'} boyut="k" />{yer.makine ? <><span className="tc-ay1-is-yer-kod">{yer.makine}</span>{yer.makineAd ? <small> · {yer.makineAd}</small> : null}</> : 'Makine seçilmedi'}</span>
    </span>
  );
}

// Karttaki düğme: Başlat işi tek dokunuşla başlatır, Aç yalnız ekrana getirir.
export interface KartEylemleri {
  dugme: (i: number) => KartDugmesi | null; baslat: (i: number) => void; ac: (i: number) => void;
  // Bilgisi okunan iş; o sürerken öteki kartların Başlat'ı söylenerek reddedilir.
  bakilan: string | null; malzeme: (i: number) => { metin: string; ton: 'uyari' | 'tamam' } | null; bekleyen: (i: number) => string | null;
}

export function IsKuyrugu({ isler, aktif, sec, siradaki, onde, kartlar, kartla, yer, nedenler, makineler, eylemler = null, son = null }: {
  isler: readonly Is[]; aktif: number; sec: (i: number) => void; siradaki: string | undefined; onde: string | null;
  kartlar: readonly RefakatKarti[]; kartla: ((i: number, k: RefakatKarti) => void) | null; yer?: (i: number) => IsYeriBilgisi;
  nedenler?: ReadonlyMap<Is, string>; makineler?: MakineGorunumu | undefined; eylemler?: KartEylemleri | null;
  // Listenin sonunda onunla birlikte kayan parça.
  son?: ReactNode;
}) {
  const { acik, biten } = bitenleriAyir(isler);
  const gruplu = makineyeGoreMi(makineler) ? isleriGrupla(isler, (i) => yer?.(i).makine ?? null, makineler) : null;
  // Bütün işler aynı makinedeyse onu ekranın başlığı söyler; kartlar yinelemez.
  const tekMakine = !!yer && new Set(isler.map((_, i) => yer(i).makine)).size === 1;
  const makineYaz = (o: Is, i: number): boolean => (gruplu ? o.state === 'running' : !!yer && (yer(i).makine === null || !tekMakine));
  const kart = ([o, i]: [Is, number]) => {
    const liste = kartla && o.state !== 'done' ? istasyondakiKartlar(kartlar, tmiEmirId(o.pkg)) : [];
    const at = adimTuru(o.pkg);
    const pe = parcaEtiketi(o.pkg);
    const eksi = o.state !== 'done' ? eksiBakiye(o.pkg) : null;
    const neden = nedenler?.get(o), ilk = siraAnahtari(o) === siradaki;
    const eylem = eylemler?.dugme(i) ?? null, bakiliyor = eylemler?.bakilan === siraAnahtari(o);
    const malzeme = eylem?.tur === 'baslat' ? eylemler?.malzeme(i) ?? null : null, bekledigi = eylem?.tur === 'baslat' ? eylemler?.bekleyen(i) ?? null : null;
    const engel = eylem === null ? null : eylem.tur === 'baslat' ? eylem.engel : eylem.not;
    const isaretler: { metin: string; ton?: 'durdu' | 'uyari' | 'iyi' | 'sira'; simge?: SimgeAdi }[] = [
      ...(o.state === 'queued' || (gruplu && (o.state === 'running' || o.state === 'done')) ? [] : [{ metin: durumAdi(o.state), ton: o.state === 'running' || o.state === 'done' ? 'iyi' as const : o.state === 'stopped' ? 'durdu' as const : 'uyari' as const }]),
      ...(ilk ? [{ metin: hazirlikMetni(o) === null ? 'Sıradaki' : `Sıradaki · hazırlık ${hazirlikMetni(o)!}`, ton: 'sira' as const, simge: 'next' as const }] : []),
      ...(siraAnahtari(o) === onde ? [{ metin: 'Öne alındı', ton: 'sira' as const, simge: 'up' as const }] : []),
      ...(at ? [{ metin: at.etiket }] : []),
      ...(eksi !== null ? [{ metin: eksiBakiyeMetni(eksi), ton: 'durdu' as const, simge: 'alert' as const }] : []),
      ...(malzeme ? [{ metin: malzeme.metin, ton: malzeme.ton === 'tamam' ? 'iyi' as const : 'uyari' as const, simge: 'box' as const }] : []),
      ...(bekledigi ? [{ metin: bekledigi, ton: 'uyari' as const, simge: 'clock' as const }] : []),
      ...(o.state !== 'done' && eksikleGonderildi(o.pkg) ? [{ metin: 'Eksikle gönderildi', ton: 'uyari' as const }] : []),
      ...(engel === null ? [] : [{ metin: engel }]),
    ];
    const dugme = (
      <button key={siraAnahtari(o)} type="button" className="tc-sk" title={[o.pkg?.partNo, o.pkg ? `Rev ${o.pkg.rev}` : null, o.pkg?.proje, o.op, o.due ? `Termin ${tarihMetni(o.due)}` : null, neden].filter(Boolean).join(' · ')} data-durum={durumRengi(o.state)} aria-pressed={i === aktif} onClick={() => sec(i)}>
        <span className="tc-sk-ad"><b>{o.part}</b>{o.urgent ? <em data-ton="durdu"><Simge ad="alert" boyut="k" />Acil</em> : null}{pe ? <em>{pe}</em> : null}{o.fresh ? <em data-ton="sira">Yeni</em> : null}</span>
        <span className="tc-sk-emir">{o.no}</span>
        <span className="tc-sk-olgu">
          {o.op ? <span className="tc-sk-op">{o.op}</span> : null}
          {o.empty ? null : <span><b>{sayi(o.good)} / {sayi(o.target)}</b> adet</span>}
          {o.due ? <span aria-label={`Termin ${tarihMetni(o.due)}`}>{tarihMetni(o.due).slice(0, 5)}</span> : null}
        </span>
        {/* Makine başlığının altındaki kart makineyi yinelemez; çalışan işlerin başlığı söylemez, kart söyler. */}
        {!yer || !makineYaz(o, i) ? null : <span className="tc-sk-makine" data-ton={yer(i).makine ? undefined : 'uyari'}>{yer(i).makine ?? 'Makine seçilmedi'}</span>}
        {/* Yalnız sıradan ayrılan bilgi yazılır: her kartta aynı olan "Sırada" yer kaplamaz. */}
        {isaretler.length > 0 ? <span className="tc-sk-isaretler">{isaretler.map((x) => <em key={x.metin} data-ton={x.ton}>{x.simge ? <Simge ad={x.simge} boyut="k" /> : null}{x.metin}</em>)}</span> : null}
        {o.good > 0 && o.target > 0 ? <progress className="tc-sk-cubuk" value={Math.min(o.good, o.target)} max={o.target} aria-hidden="true" /> : null}
      </button>
    );
    if ((!liste.length || !kartla) && eylem === null) return dugme;
    const eylemDugmesi = eylem === null || !eylemler ? null : (
      <div className="tc-sk-eylem">
        <button type="button" data-tur={eylem.tur} disabled={bakiliyor || (eylem.tur === 'baslat' && eylem.engel !== null)}
          aria-label={`${o.no} · ${eylem.tur === 'baslat' ? 'başlat' : 'aç'}`} onClick={() => { if (eylem.tur === 'baslat') eylemler.baslat(i); else eylemler.ac(i); }}>
          <Simge ad={bakiliyor ? 'clock' : eylem.tur === 'baslat' ? 'play' : 'chev-right'} boyut="k" />{bakiliyor ? 'Bakılıyor' : eylem.tur === 'baslat' ? 'Başlat' : 'Aç'}
        </button>
      </div>
    );
    return (
      <div key={siraAnahtari(o)} className="tc-sk-sarmal">
        {eylemDugmesi === null ? dugme : <div className="tc-sk-satir">{dugme}{eylemDugmesi}</div>}
        {!liste.length || !kartla ? null : <div className="tc-ay1-kartlar" role="list" aria-label={`${o.no} malzeme kartları`}>
          {liste.map((k) => {
            const acikMi = i === aktif && o.kart === k.id;
            const s = sinirMetni(k);
            return (
              <div key={k.id} role="listitem" className="tc-ay1-kart" aria-current={o.kart === k.id ? 'true' : undefined}>
                <Simge ad="tag" boyut="k" />
                <div className="tc-ay1-kart-govde"><b>{k.etiket}</b><small>{k.lotNo ?? 'Lot bekliyor'}{k.malzemeKod ? ` · ${k.malzemeKod}` : ''}</small></div>
                {s ? <span className="tc-ay1-sinir" data-durum={kartDoldu(k) ? 'durdu' : undefined}>{s}</span> : null}
                <button type="button" className="tc-ay1-kart-ac" onClick={() => kartla(i, k)} disabled={acikMi} aria-label={`${k.etiket} kartıyla aç`}>{acikMi ? 'Açık' : 'Aç'}</button>
              </div>
            );
          })}
        </div>}
      </div>
    );
  };
  return (
    <section className="tc-ay1-kuyruk" aria-label="İş emirleri">
      {gruplu ? <MakineSuzgeci gorunum={makineler!} gizli={gruplu.gizli} bos={!gruplu.gruplar.some((g) => g.anahtar !== BITEN_GRUBU)} /> : null}
      <div className="tc-ay1-kuyruk-liste">
        {gruplu ? gruplu.gruplar.map((g) => (
          <section key={g.anahtar} className="tc-ay1-kuyruk-grup" aria-label={grupBasligi(g.anahtar, makineler!.makineler)}>
            <div className="tc-sk-grup"><b>{grupBasligi(g.anahtar, [])}</b><span>{g.siralar.length} iş</span></div>
            {g.siralar.map((i) => kart([isler[i]!, i]))}
          </section>
        )) : (
          <>
            {acik.map(kart)}
            {biten.length ? <div className="tc-ay1-ust-yazi tc-ay1-kuyruk-alt">Biten işler · {biten.length}</div> : null}
            {biten.map(kart)}
          </>
        )}
        {son}
      </div>
    </section>
  );
}

/* ── sayaç: iyi ve hurda payı, kalan adet işlenen parçaya göre (hurda da ham parçayı tüketir) ── */
export interface CevrimOlcer { gecen(): number; son(): number; sayac(): number; sureler(): readonly number[] }
const CIZGILER = Array.from({ length: 120 }, (_, i) => {
  const a = (i / 120) * Math.PI * 2 - Math.PI / 2;
  const buyuk = i % 10 === 0;
  const r1 = buyuk ? 196 : 202;
  return { i, buyuk, x1: 220 + r1 * Math.cos(a), y1: 220 + r1 * Math.sin(a), x2: 220 + 214 * Math.cos(a), y2: 220 + 214 * Math.sin(a) };
});

// Dönen çevrim ışığı (bilesenler.ts CycAnim, CycRing): bir tur bir parçanın planlı çevrim süresidir; parça sayılınca baştan,
// duraklayınca durur, süre aşılınca gecikme rengine döner. Süre ve başlangıç CSS değişkeniyle verilir (animasyon kaymasın diye
// başlangıç yalnız ilk çizimde okunur).
function CevrimIsigi({ is, gecen, gec }: { is: Is; gecen: number; gec: boolean }) {
  const [baslangic] = useState(() => -(gecen / 1000));
  const R = 158;
  const C = 2 * Math.PI * R;
  const ayarla = (el: HTMLElement | SVGElement | null) => {
    el?.style.setProperty('--tc-ay1-cevrim-sure', `${is.cycle}s`);
    el?.style.setProperty('--tc-ay1-cevrim-baslangic', `${baslangic}s`);
    el?.style.setProperty('--tc-ay1-cevrim-adim', String(Math.max(1, Math.round(is.cycle * 2))));
    el?.style.setProperty('--tc-ay1-cevrim-cevre', String(C));
  };
  return (
    <>
      <div ref={ayarla} className="tc-ay1-tarama" data-gec={gec || undefined} aria-hidden="true" />
      <svg className="tc-ay1-cevrim" viewBox="0 0 440 440" aria-hidden="true">
        <circle className="tc-ay1-cevrim-yol" cx="220" cy="220" r={R} fill="none" strokeWidth="3" />
        <circle ref={ayarla} className="tc-ay1-cevrim-yay" data-gec={gec || undefined} cx="220" cy="220" r={R} fill="none" strokeWidth="3" strokeDasharray={C} transform="rotate(-90 220 220)" />
        <g ref={ayarla} className="tc-ay1-cevrim-nokta" data-gec={gec || undefined}><circle cx="220" cy="62" r="7" /></g>
      </svg>
    </>
  );
}
function CevrimHalkasi({ is, cevrim }: { is: Is; cevrim: CevrimOlcer }) {
  useSimdi(500);
  if (!(is.cycle > 0)) return null;
  const e = cevrim.gecen();
  const gec = is.state === 'running' && e > is.cycle * 1000 * 1.08;
  return <CevrimIsigi key={`${is.no}:${cevrim.sayac()}`} is={is} gecen={e} gec={gec} />;
}

// İş bitince düşen konfeti (operator-parcalar.ts DoneOv); yeri, süresi ve dönüşü her parça için bir kez seçilir.
const KONFETI_RENKLERI = ['hazard', 'run', 'done', 'hold'] as const;
export function Konfeti() {
  const parcalar = useMemo(() => Array.from({ length: 70 }, (_, i) => ({
    sol: Math.random() * 100, gecikme: Math.random() * 0.8, sure: 2.2 + Math.random() * 1.8, aci: Math.random() * 360, renk: KONFETI_RENKLERI[i % 4],
  })), []);
  return createPortal(
    <div className="tc-ay1-konfeti" aria-hidden="true">
      {parcalar.map((b, i) => (
        <i
          key={i}
          data-renk={b.renk}
          ref={(el) => {
            el?.style.setProperty('--x', `${b.sol}%`);
            el?.style.setProperty('--gecikme', `${b.gecikme}s`);
            el?.style.setProperty('--sure', `${b.sure}s`);
            el?.style.setProperty('--aci', `${b.aci}deg`);
          }}
        />
      ))}
    </div>,
    document.body,
  );
}

// 1188: TMI işinde yan sayı "Hatalı"dır (sunucunun adım toplamı; bilinmiyorsa null, "—"); hatalı parça üretimdir, iyi sayısına girmez.
// Depo işinde yan sayı "Eksik"tir (yanEtiket); null ise yan sayı yoktur (mal kabul). Verilmezse üretimdeki gibi Hurda ya da Hatalı.
export function SayacKadrani({ is, etiket, birim, duzelt, cevrim, hatali, yanEtiket }: {
  is: Is; etiket: string; birim: string; duzelt: (() => void) | null; cevrim: CevrimOlcer; hatali?: number | null; yanEtiket?: string | null;
}) {
  const yan = hatali === undefined ? { etiket: yanEtiket ?? 'Hurda', adet: is.scrap as number | null } : { etiket: yanEtiket ?? 'Hatalı', adet: hatali };
  const { iyi, hurda, hedef, kalan } = sayacGosterimi({ ...is, scrap: yan.adet ?? 0 });
  const yanan = Math.round(120 * iyi);
  const R = 180;
  const C = 2 * Math.PI * R;
  const [sira, siraYaz] = useState(0);
  const onceki = useRef(is.good);
  useEffect(() => { if (onceki.current !== is.good) { onceki.current = is.good; siraYaz((x) => x + 1); } }, [is.good]);
  const ic = (
    <>
      <span className="tc-ay1-ust-yazi">{etiket}</span>
      <span key={sira} className={sira ? 'tc-ay1-kadran-sayi tc-ay1-zipla' : 'tc-ay1-kadran-sayi'}>{sayi(is.good)}</span>
      <span className="tc-ay1-kadran-hedef">/ {hedef === null ? '—' : sayi(hedef)} {birim}</span>
      <span className="tc-ay1-kadran-yuzde">{kalan === null ? '—' : `%${Math.floor(iyi * 100)} · ${sayi(kalan)} kaldı`}</span>
    </>
  );
  return (
    <div className="tc-ay1-kadran" data-calisiyor={is.state === 'running' || undefined}>
      <svg viewBox="0 0 440 440" aria-hidden="true">
        {CIZGILER.map((t) => <line key={t.i} className={`tc-ay1-cizgi${t.i < yanan ? ' tc-ay1-cizgi-yanik' : ''}${t.buyuk ? ' tc-ay1-cizgi-buyuk' : ''}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} />)}
        <circle className="tc-ay1-kadran-yol" cx="220" cy="220" r={R} fill="none" strokeWidth="12" />
        <circle className="tc-ay1-kadran-yay" cx="220" cy="220" r={R} fill="none" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${C * iyi} ${C}`} transform="rotate(-90 220 220)" />
        {yan.adet ? <circle className="tc-ay1-kadran-hurda" cx="220" cy="220" r={R} fill="none" strokeWidth="12" strokeDasharray={`0 ${C * iyi + 6} ${Math.max(4, C * hurda)} ${C}`} transform="rotate(-90 220 220)" /> : null}
      </svg>
      <CevrimHalkasi is={is} cevrim={cevrim} />
      {duzelt
        ? <button type="button" className="tc-ay1-kadran-cekirdek" onClick={duzelt} title="Dokun: sayıyı düzelt" aria-label={`${etiket} ${sayi(is.good)}, sayıyı düzelt`}>{ic}</button>
        : <div className="tc-ay1-kadran-cekirdek">{ic}</div>}
      {yanEtiket === null ? null : (
        <div className="tc-ay1-kadran-yan tc-ay1-kadran-sol">
          <span className="tc-ay1-kadran-etiket" data-durum="durdu">{yan.etiket}<b>{yan.adet === null ? '—' : yan.adet}</b></span>
        </div>
      )}
    </div>
  );
}

// alt: tuşun altındaki kısa satır (Hatalı −1'de silinecek kaydın nedeni ya da "Kaliteden düzeltilir").
export interface SayimTusu { etiket: string; simge: 'plus' | 'minus' | 'trash' | 'layers'; ton: 'iyi' | 'hurda' | 'duz'; kapali: boolean; aria?: string; alt?: string; bas: () => void }
function SayimTusuDugmesi({ tus: t }: { tus: SayimTusu }) {
  return (
    <button type="button" className="tc-ay1-tus" data-tur={t.ton} data-duzeltme={t.simge === 'minus' || undefined} disabled={t.kapali} onClick={t.bas} aria-label={t.aria}>
      <Simge ad={t.simge} />{t.etiket}
      {t.alt ? <span className="tc-ay1-tus-alt" title={t.alt}>{t.alt}</span> : null}
    </button>
  );
}
// 4637 F2: genişte tuşlar iki grupta; "Düzelt" grubunun başlığı görünür (−1 tuşları +1'lerden ayrı durur).
export function SayimTuslari({ tuslar, etiket }: { tuslar: readonly SayimTusu[]; etiket?: string }) {
  if (!tuslar.length) return null;
  return (
    <div className="tc-ay1-tuslar" role="group" aria-label={etiket ?? 'Sayaç'} data-grup={etiket ? 'duzelt' : undefined}>
      {etiket ? <span className="tc-ay1-ust-yazi tc-ay1-tuslar-baslik">{etiket}</span> : null}
      {tuslar.map((t) => <SayimTusuDugmesi key={t.etiket} tus={t} />)}
    </div>
  );
}

// 4637 F2 a: son sayımın Geri al'ı tuş sütununda, Düzelt başlığının yerinde (bildirimdekiyle aynı eylem).
export function GeriAlIletisi({ metin, yap }: { metin: string; yap: () => void }) {
  return (
    <p className="tc-ay1-geri-al" role="status">
      <span>{metin}</span>
      <button type="button" onClick={yap}><Simge ad="rotate" boyut="k" />Geri al</button>
    </p>
  );
}

const TOPLU_EN_COK_HANE = 6;
/* ── toplu giriş: sağlam ve hurda adedi bir seferde; hurda varsa nedeni seçilir; ekranda hep açıktır ── */
// 1044 a: TMI işinde ikinci alan "Hatalı"dır (parça kaliteye ayrılır, hurdayı kalite yazar); öteki işte "Hurda".
export function TopluGiris({ kalan, kapali, kaydet, nedenler, hurdaEtiketi = 'Hurda', uyari, oneri = null, taslak }: {
  // Yarım giriş terminalde durur: ekran dönünce pencere yeniden kurulur.
  taslak?: { oku: () => { sg: string; hr: string; neden: string | null } | null; yaz: (t: { sg: string; hr: string; neden: string | null } | null) => void };
  kalan: number | null; kapali: boolean; kaydet: (g: { saglam: number; hurda: number; neden: string | null }) => boolean; nedenler: readonly ScrapReason[];
  hurdaEtiketi?: 'Hurda' | 'Hatalı';
  // Metin dönerse ilk Kaydet yalnız uyarıyı gösterir; aynı sayılarla ikinci Kaydet yazar (sayaç düzeltme penceresi gibi).
  uyari?: (g: { saglam: number; hurda: number }) => string | null;
  // 4695: hedefe kalan adet; sağlam bunu aşınca tek dokunuşla kalan yazılır. null ya da 0: öneri yok.
  oneri?: number | null;
}) {
  const [ilk] = useState(() => taslak?.oku() ?? null);
  const [sg, sgYaz] = useState(ilk?.sg ?? '');
  const [hr, hrYaz] = useState(ilk?.hr ?? '');
  // 4637 F2 a: hurda (hatalı) adedi girilince neden kaydetmeden önce seçilir; son neden önseçilmez, yalnız işaretlidir (Hatalı penceresi gibi).
  const [neden, nedenYaz] = useState<string | null>(ilk?.neden ?? null);
  useEffect(() => { taslak?.yaz(sg || hr ? { sg, hr, neden } : null); }, [sg, hr, neden]);
  const son = yerel.oku<string>('lastScrap');
  // 4637 F2 a: tuş takımı son dokunulan alana yazar (başta Sağlam); klavyeyle yazmak da sürer.
  const [aktif, aktifYaz] = useState<'iyi' | 'hurda'>('iyi');
  const n = topluGirisSayilari(sg, hr);
  const g = { saglam: n.saglam, hurda: n.hurda, neden: n.hurda > 0 ? neden : null };
  // kalan null: hedef aşımı Durdurur değil (4213-3), üst sınır yok.
  const hata = topluGirisHatasi(g, kalan ?? Number.MAX_SAFE_INTEGER);
  const bos = sg.trim() === '' && hr.trim() === '';
  const hurdali = n.hurda > 0;
  // Neden, "Neden durdu?" ile aynı sayfada seçilir; seçmek sayfayı kapatır, adetler yerinde kalır.
  const [nedenSayfasi, nedenSayfasiYaz] = useState(false);
  const [grup, grupYaz] = useState<HataliGrubu | null>(null);
  const girilen = `${String(n.saglam)}/${String(n.hurda)}`;
  const [sorulan, sorulanYaz] = useState<string | null>(null);
  const soru = sorulan === girilen && !hata ? uyari?.(n) ?? null : null;
  const kaydi = () => {
    if (hata || kapali) return;
    if (sorulan !== girilen && (uyari?.(n) ?? null) !== null) { sorulanYaz(girilen); return; }
    if (!kaydet(g)) return;
    // Kaydetmek pencereyi kapatır, taslağı silecek etki koşmaz: silinmezse pencere kaydedilmiş adetle açılır ve sayım iki kez yazılır.
    taslak?.yaz(null);
    if (g.neden) yerel.yaz('lastScrap', g.neden);
    sgYaz(''); hrYaz(''); sorulanYaz(null);
  };
  const alan = (l: string, v: string, yaz: (s: string) => void, tur: 'iyi' | 'hurda', not: string | null = null) => (
    <label className="tc-ay1-toplu-alan" data-tur={tur}>
      <span className="tc-ay1-ust-yazi">{l}{not === null ? null : <small> · {not}</small>}</span>
      <input className="tc-ay1-mono" inputMode="numeric" pattern="[0-9]*" value={v} placeholder="0" disabled={kapali} data-aktif={aktif === tur || undefined}
        aria-label={`Toplu ${l.toLocaleLowerCase('tr-TR')}`} onFocus={() => aktifYaz(tur)} onChange={(e) => yaz(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') kaydi(); }} />
    </label>
  );
  const L = nedenler.filter((r) => r.active !== false);
  const secilen = L.find((r) => r.code === neden) ?? null;
  const gruplar = hataliGruplari(L), acikGrup = gruplar.find((x) => x.id === grup) ?? null;
  const karo = (r: ScrapReason) => ({ kod: r.code, ad: r.l, ...hataliGorunumu(r.code), ek: r.code === son ? 'son seçilen' : null });
  const nedenIster = hurdali && secilen === null && L.length > 0;
  // Neden beklenirken de sınır yazar: kişi önce nedeni seçip sonra sağlamın sığmadığını öğrenmesin. Eksik nedeni düğmenin kendisi söyler.
  const gorunenHata = nedenIster ? topluGirisHatasi({ ...g, neden: '-' }, kalan ?? Number.MAX_SAFE_INTEGER) : hata;
  const nedenKapat = () => { grupYaz(null); nedenSayfasiYaz(false); };
  const tusla = (t: string) => {
    const [v, yaz] = aktif === 'iyi' ? [sg, sgYaz] : [hr, hrYaz];
    if (t === 'sil') yaz(v.slice(0, -1));
    else if (v.length < TOPLU_EN_COK_HANE) yaz(v === '0' ? t : v + t);
  };
  return (
    <div className="tc-ay1-toplu" role="group" aria-label="Toplu giriş">
      <div className="tc-ay1-toplu-satir">
        {alan('Sağlam', sg, sgYaz, 'iyi', kalan === null ? null : `en çok ${sayi(Math.max(0, kalan))}`)}{alan(hurdaEtiketi, hr, hrYaz, 'hurda')}
      </div>
      <div className="tc-ay1-toplu-tuslar" role="group" aria-label="Tuş takımı">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((t) => (
          <button key={t} type="button" className="tc-ay1-mono" disabled={kapali} onClick={() => tusla(t)}>{t}</button>
        ))}
        <button type="button" disabled={kapali} onClick={() => tusla('sil')} aria-label="Sil"><Simge ad="backspace" boyut="k" /></button>
      </div>
      {hurdali && secilen ? (
        <button type="button" className="tc-ay1-toplu-neden" disabled={kapali} onClick={() => nedenSayfasiYaz(true)}>
          <Simge ad={hataliGorunumu(secilen.code).simge} /><span><small>{hurdaEtiketi} nedeni</small><b>{secilen.l}</b></span><em>Değiştir</em>
        </button>
      ) : null}
      {gorunenHata && !bos ? <small className="tc-ay1-hata">{gorunenHata}</small> : null}
      {soru === null ? null : <p role="alert" className="tc-ay1-plan-farki"><Simge ad="alert" />{soru}</p>}
      {oneri !== null && oneri > 0 && n.saglam > oneri ? (
        <Dugme tur="ikincil" simge="check" disabled={kapali} onClick={() => sgYaz(String(oneri))}>{`Kalan ${sayi(oneri)} adedi yaz`}</Dugme>
      ) : null}
      {/* 4637 D5 Arayüz: Kaydet tuş takımının (ve nedenin) altında tam genişlik; başparmak sırayla iner. */}
      <div className="tc-ay1-toplu-kaydet">
        {nedenIster ? <Dugme tur="birincil" simge="alert" disabled={kapali} onClick={() => nedenSayfasiYaz(true)}>{hurdaEtiketi} nedenini seç</Dugme>
          : <Dugme tur="birincil" simge="check" disabled={kapali || bos || !!hata} onClick={kaydi}>{soru === null ? 'Kaydet' : 'Doğru, kaydet'}</Dugme>}
      </div>
      {nedenSayfasi ? (
        <Pencere acik kapat={nedenKapat} tur="tam" baslik={acikGrup ? `${hurdaEtiketi} nedeni · ${acikGrup.ad}` : `${hurdaEtiketi} nedeni`}
          alt={acikGrup ? <Dugme tur="ikincil" simge="back" onClick={() => grupYaz(null)}>Gruplar</Dugme> : <Dugme tur="ikincil" onClick={nedenKapat}>Vazgeç</Dugme>}>
          <NedenSayfasi ad={`${hurdaEtiketi} nedeni`} gruplar={gruplar.map((x) => ({ ...x, nedenler: x.nedenler.map(karo) }))} ust={L.filter((r) => r.code === son).map(karo)} grup={grup} grupSec={grupYaz} secili={neden}
            sec={(kod) => { nedenYaz(kod); nedenKapat(); }} />
        </Pencere>
      ) : null}
    </div>
  );
}

/* ── durum düğmeleri: Bitir ve (4637 F2 a) Durdur 1,2 sn basılı tutulur; Durdur sonra neden sorar (2000 b) ── */
// 3583 Y4: üç sabit yuva; durumun düğmesi olmayan yuva pasif ve yerinde kalır. Darda üçü de alttaki eylem çubuğundadır (4160).
export function DurumDugmeleri({ durum, eylem, erken, pasif = false, beklemede = false }: {
  durum: string; eylem: (d: DurumDugmesi) => void; erken: (etiket: string) => void; pasif?: boolean; beklemede?: boolean;
}) {
  return (
    <OrbGrubu etiket="İş durumu">
      {/* 4637 F2 a: genişte Durdur da basılı tutulur (sonra neden sorar); telefonun çubuğunda dokunuşladır. */}
      {sabitDugmeler(durum, beklemede).map((d) => (
        <Orb key={d.key} simge={d.simge} etiket={d.etiket} ton={tonDurumu(d.ton)} ana={!!d.ana} disabled={pasif || !!d.kapali} {...(d.tut || d.eylem === 'stop' ? { basiliTutMs: 1200 } : {})}
          tetikle={() => eylem(d)} erkenBirakinca={() => erken(d.etiket)} />
      ))}
    </OrbGrubu>
  );
}

/* ── çağrı takibi çipi (üst şeritte) ── */
// Üst şeritte çağrının tek yeri: açık çağrı yokken Çağır, varken en yeni çağrının birimi, aşaması ve süresi; birden çoksa sayısı.
export function CagriDugmesi({ cagrilar, cagir, ac }: { cagrilar: readonly Cagri[]; cagir: (() => void) | null; ac: (c: Cagri) => void }) {
  const cagri = cagrilar[0];
  if (cagri) return <CagriCipi cagri={cagri} fazla={cagrilar.length - 1} ac={() => (cagrilar.length > 1 && cagir ? cagir() : ac(cagri))} />;
  return cagir === null ? null : (
    <button type="button" className="tc-ay1-cagri-dugme" onClick={cagir} title="Çağrı: bakım, kalite, amir" aria-label="Çağır"><Simge ad="help" /><span>Çağır</span></button>
  );
}

function CagriCipi({ cagri, fazla, ac }: { cagri: Cagri; fazla: number; ac: () => void }) {
  const simdi = useSimdi(1000);
  return (
    <button type="button" className="tc-ay1-cagri-cip" data-durum={tonDurumu(cagriTonu(cagri.k))} onClick={ac}>
      <i aria-hidden="true" /><b>{cagri.l}{fazla > 0 ? ` +${String(fazla)}` : ''}</b><span>{CAGRI_ASAMALARI[cagri.stage] ?? ''}</span><span className="tc-ay1-mono">{sure((simdi - cagri.t0) / 1000).slice(3)}</span>
    </button>
  );
}

export function Satir({ simge, baslik, alt, tikla }: { simge: 'chart' | 'user' | 'expand' | 'ruler' | 'cpu'; baslik: string; alt: string; tikla: () => void }): ReactNode {
  return <button type="button" className="tc-ay1-menu-satir" onClick={tikla}><Simge ad={simge} /><span><b>{baslik}</b><small>{alt}</small></span></button>;
}

export { durumAdi, durumRengi };

/* ── 3126 Ek 2: tek görünüş parçaları ── */
// İşin kimliği tek satırda: emir, op, malzeme kodu, Rev, proje, iyi/hedef adet. Tam metin (malzeme adı dahil) ipucundadır.
export function kimlikMetni(is: Is): string {
  const pkg = is.pkg;
  return [is.no, is.op, pkg?.partNo, is.part, pkg?.rev ? `Rev ${pkg.rev}` : null, pkg?.proje, is.target > 0 ? `${sayi(is.good)} / ${sayi(is.target)} adet` : null]
    .filter(Boolean).join(' · ');
}
export function KimlikSatiri({ is }: { is: Is }) {
  if (is.empty) return null;
  const pkg = is.pkg;
  return (
    <p className="tc-ay1-kimlik-satiri" title={kimlikMetni(is)}>
      <b className="tc-ay1-mono">{is.no}</b>
      {is.op ? <span>{is.op}</span> : null}
      {pkg?.partNo ? <b className="tc-ay1-mono" title={is.part ? `Malzeme ${pkg.partNo} · ${is.part}` : `Malzeme ${pkg.partNo}`}>{pkg.partNo}</b> : null}
      {pkg?.rev ? <span><small>Rev</small> <b>{pkg.rev}</b></span> : null}
      {pkg?.proje ? <span>{pkg.proje}</span> : null}
      {is.target > 0 ? <span className="tc-ay1-mono">{sayi(is.good)} / {sayi(is.target)} adet</span> : null}
    </p>
  );
}

export interface TerminalUyarisi {
  anahtar: string; simge: SimgeAdi; metin: string; ton: 'durdu' | 'durakli' | 'ayar' | 'sirada' | 'calisiyor';
  // Uyarının kendi açtığı yer (ör. hazırlık listesi); yoksa Bilgiler penceresi açılır.
  ac?: () => void; aria?: string;
  // 4485: işlem iletisi kendi düğmesini (Geri al) ve kapatmasını taşır.
  eylem?: { etiket: string; yap: () => void }; kapat?: () => void;
  // 4696: tonu bilgi olsa da yüzen pencerede açılır (tuşların neden kapalı olduğunu söyleyen ileti gibi).
  acilir?: boolean;
  // Telefon genişliğinde yüzen kartta bunun yerine yazar; kart o zaman çubuğun tamamını kaplar.
  telefonMetni?: string | undefined;
  // Şimdi satırı aynı şeyi yazıyor: listede durur, yüzmez.
  satirda?: boolean;
}
