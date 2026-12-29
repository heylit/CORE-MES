import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../bicim.ts';
import {
  operasyonKodu, adimAdi, adimCarpani, adimDali, bagimlilikYaz, dalBilgileri, dalEtiketi, dalYerlesimi, disKontrolAdi, disKontrolMu, fasonMu, fasonTuruAdi, hazirlikBolumu, islemSuresiBos, istasyonBos, kolaEkle,
  seritteYerlestir, sirali, sonrakiBagimlilik, statuNo, turKisa, yeniAdim, type Adim, type Dugum, type EksikAlani, type Malzeme,
} from './kurallar.ts';
import { SURUKLE_TURU, surukleAdim, surukleCoz } from './surukle.ts';
import { yeniKimlik } from './useRotaDuzeni.ts';
import { bagMetni, fasonAdi, type RotaEkrani } from './ortak.tsx';
import { SablonSecici } from './SablonSecici.tsx';
import { KalemPenceresi, type KalemTuru } from './KalemPenceresi.tsx';
import { TalimatIsareti, useTalimatIsareti } from './AdimTalimati.tsx';
import type { TalimatKaynagi } from '../sartnameler/kurallar.ts';
import { adimTuru, gunBos, gunIpucu, gunMetni, SureSeridi, sureGirdisi, sureMetni, type YmSatiri } from './SureSeridi.tsx';
import { ANA_HAT, disarida, hatYerlesimi, zamanCizelgesi } from './yatayHat.ts';

// 3248: yatay hat. Rota soldan sağa akar; ana hat üst şeritte, her dal kendi şeridindedir. Dal ayrıldığı adımın ardından iner,
// birleştiği adıma çıkar. Her sütunda üstte girenlerin tek düğmesi, ortada adım, altta çıkanlar durur; hat yalnız yana kayar.
// Hücrenin ızgaradaki yeri veriden gelir ve çizimde yazılır (ekran ölçü yazmaz).

// Kimlik seçiciye yazılmaz (kaçışsız kimlik seçiciyi bozar): kartlar taranır.
const hkBul = (ic: HTMLElement, id: string): HTMLElement | null =>
  [...ic.querySelectorAll<HTMLElement>('[data-hk]')].find((el) => el.dataset.hk === id) ?? null;

interface Yol { d: string; tur: Adim['dep'] | 'ym' }

// Bağlantılar kartların gerçek yerinden ölçülür. Aynı şeritte düz ok; dal ayrılırken kaynağın hemen ardındaki, birleşirken hedefin hemen
// önündeki sütun aralığından geçer: çizgi kartların ve düğmelerin üstüne binmez.
function yollariOlc(ic: HTMLElement, l: readonly Adim[], onculler: Map<string, Adim[]>, serit: (a: Adim) => number): Yol[] {
  const k0 = ic.getBoundingClientRect();
  const kutu = (id: string) => {
    const el = hkBul(ic, id);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { l: b.left - k0.left, r: b.right - k0.left, cy: (b.top + b.bottom) / 2 - k0.top };
  };
  const n = (v: number) => String(Math.round(v * 10) / 10);
  // Sütun aralığı: kartı taşıyan hücrenin dışında kalan pay (ekleme düğmesinin sütunu).
  const aralik = Math.max(16, ic.querySelector('.tc-rr1-hat-arti')?.getBoundingClientRect().width ?? 32);
  const yollar: Yol[] = [];
  for (const a of l) {
    const B = kutu(a.id);
    if (!B) continue;
    for (const p of onculler.get(a.id) ?? []) {
      const A = kutu(p.id);
      if (!A) continue;
      const sa = serit(a); const sp = serit(p);
      if (sa === sp) yollar.push({ d: `M${n(A.r)},${n(A.cy)} H${n(B.l - 2)}`, tur: a.dep });
      else if (sa > sp) {
        const x = A.r + aralik / 2;
        yollar.push({ d: `M${n(A.r)},${n(A.cy)} H${n(x - 8)} Q${n(x)},${n(A.cy)} ${n(x)},${n(A.cy + 8)} V${n(B.cy - 8)} Q${n(x)},${n(B.cy)} ${n(x + 8)},${n(B.cy)} H${n(B.l - 2)}`, tur: a.dep });
      } else {
        const x = B.l - aralik / 2;
        yollar.push({ d: `M${n(A.r)},${n(A.cy)} H${n(x - 8)} Q${n(x)},${n(A.cy)} ${n(x)},${n(A.cy - 8)} V${n(B.cy + 8)} Q${n(x)},${n(B.cy)} ${n(x + 8)},${n(B.cy)} H${n(B.l - 2)}`, tur: 'bagimli' });
      }
    }
  }
  // 3248-2: açılan yarı mamul akışının son adımından, tükettiği adımın girenler düğmesine inen ok.
  const hedefler = [...ic.querySelectorAll<HTMLElement>('[data-ymhedef]')];
  for (const k of ic.querySelectorAll<HTMLElement>('[data-ymkaynak]')) {
    const h = hedefler.find((e) => e.dataset.ymhedef === k.dataset.ymkaynak);
    if (!h) continue;
    const A = k.getBoundingClientRect(); const B = h.getBoundingClientRect();
    const ax = (A.left + A.right) / 2 - k0.left; const ay = A.bottom - k0.top; const bx = (B.left + B.right) / 2 - k0.left; const by = B.top - k0.top;
    const orta = (ay + by) / 2;
    yollar.push({ d: `M${n(ax)},${n(ay)} V${n(orta)} H${n(bx)} V${n(by - 2)}`, tur: 'ym' });
  }
  return yollar;
}

function HatKarti({ r, d, a, secili, suruk, talimat }: {
  r: RotaEkrani; d: Dugum; a: Adim; secili: boolean; suruk: { basla: (id: string) => void; bitir: () => void } | null; talimat: TalimatKaynagi | null;
}) {
  const { h } = r.duzen;
  const op = h.op.get(a.opId);
  const ist = a.stationId ? h.istasyon.get(a.stationId) : undefined;
  const fason = fasonMu(a);
  const miktar = d.adimlar.find((x) => x.a.id === a.id)?.miktar ?? d.miktar;
  const dk = sureGirdisi(r, d)(a).dk;
  const yer = fason ? (a.fasonId ? fasonAdi(r.duzen.durum.fasonFirms, a.fasonId) : 'Firma sonra seçilir') : disKontrolMu(a) ? disKontrolAdi(a) : ist ? ist.name : 'İstasyon seçilmedi';
  const yerIpucu = ist && !disarida(a) ? `${ist.code} ${ist.name}` : yer;
  // Karttaki eksik yazısına dokunmak imleci doğrudan o alana götürür; klavyeden aynı yol "Eksikler" listesidir.
  const yerEksigi: EksikAlani | undefined = istasyonBos(a) ? 'istasyon' : undefined;
  const firmaBos = fason && !a.fasonId;
  // Tablodaki "Hazırlık dk" ile aynı sayı: ayar içindedir.
  const { ayarDk } = hazirlikBolumu(a);
  const yazilmayan = Object.keys(r.duzen.bekleyen(d.id).hucreler).some((x) => x.startsWith(`${a.id}|`));
  const sureEksigi: EksikAlani | undefined = islemSuresiBos(a) ? 'sure' : istasyonBos(a) ? 'istasyon' : undefined;
  return (
    <button
      type="button" data-hk={a.id}
      className={`tc-rr1-hk${secili ? ' tc-rr1-secili' : ''}`} data-tur={adimTuru(a)} {...(yazilmayan ? { 'data-yazilmayan': '' } : {})}
      onClick={(e) => {
        const y = (e.target as HTMLElement).closest<HTMLElement>('[data-eksik], [data-alan]')?.dataset;
        const alan = (y?.eksik ?? y?.alan) as EksikAlani | undefined;
        if (alan) r.eksigeGit(d.id, a.id, alan);
        else r.sec({ tur: 'adim', urunId: d.id, adimId: a.id, seq: a.seq, miktar });
      }}
      aria-label={`${adimAdi(a)} ${op?.name ?? 'Operasyon seç'}${yazilmayan ? ', tabloda yazılmayan hücre var' : ''}`} aria-pressed={secili} title={yazilmayan ? 'Tabloda yazılmayan hücre var; Eksikler listesinden git' : undefined}
      draggable={suruk !== null}
      onDragStart={suruk ? (e) => { e.dataTransfer.setData(SURUKLE_TURU, surukleAdim(r.duzen, d.id, a.id)); e.dataTransfer.effectAllowed = 'move'; r.surukleBasla(); suruk.basla(r.duzen.satirKimligi(d.id, a.id)); } : undefined}
      onDragEnd={suruk ? () => { r.surukleBitti(); suruk.bitir(); } : undefined}
    >
      <span className="tc-rr1-hk-bar">
        <span className="tc-rr1-abbr">{operasyonKodu(r.duzen.adimlar(d.id), a, op) ?? '???'}</span>
        <span className="tc-rr1-oseq" title={a.opNo === null ? 'Yeni adım; numarayı sistem kayıtta verir' : undefined}>{a.opNo === null ? 'yeni' : `OP ${String(a.opNo)}`}</span>
      </span>
      <b className="tc-rr1-hk-ad">{op?.name ?? 'Operasyon seç'}</b>
      <small className="tc-rr1-hk-ist" title={yerEksigi ? `${yerIpucu}: girmek için dokun` : firmaBos ? 'Rota firmasız onaylanır; firma fasona gönderilmeden önce seçilir. Şimdi seçmek için dokun' : yerIpucu} data-eksik={yerEksigi} data-alan={firmaBos ? 'firma' : undefined}>{yer}</small>
      {!disarida(a) && (
        <small className="tc-rr1-hk-sureler">
          <span data-alan="hazirlik" title={`Parti başına hazırlık${ayarDk === null ? '' : `, ${sayi(ayarDk)} dk ayar içinde`}; değiştirmek için dokun`}>Hazırlık {a.setup === null ? 'boş' : `${sayi(a.setup)} dk`}</span>
          <span data-alan="sure" title="Parça başına işlem; değiştirmek için dokun">İşlem {islemSuresiBos(a) || a.proc === null ? 'boş' : `${sayi(a.proc)} dk`}</span>
        </small>
      )}
      <span className="tc-rr1-hk-alt">
        <strong className="tc-rr1-hk-sure" data-eksik={sureEksigi} data-alan={gunBos(a) ? 'termin' : undefined} title={gunBos(a) ? `${gunIpucu(r.fasonGunu)}. Yazmak için dokun` : sureEksigi ? (islemSuresiBos(a) ? 'Girmek için dokun' : 'İstasyon seçilince hesaplanır') : a.rejectPct > 0 ? `Fire payı %${sayi(a.rejectPct)}` : undefined}>
          {disarida(a) ? gunMetni(a, r.fasonGunu) : islemSuresiBos(a) ? 'Süre yok' : dk !== null ? sureMetni(dk) : 'Süre bekliyor'}
        </strong>
        {fason && <span className="tc-rr1-hk-fason">{fasonTuruAdi(a, op)}</span>}
        <TalimatIsareti k={talimat} />
      </span>
    </button>
  );
}

// Adımın girenleri (üstte) ya da yan ürünleri (altta) tek düğmedir: bir kalemde kodu, çokta sayısı ve tür dağılımı okunur.
function KalemDugmesi({ tur, a, malzemeler, capa, acik, ac, ymler }: {
  tur: KalemTuru; a: Adim; malzemeler: Malzeme[]; capa: string; acik: boolean; ac: () => void; ymler: string[];
}) {
  const n = tur === 'giren' ? a.ins.length : a.outs.length;
  const ad = tur === 'giren' ? 'giren' : 'yan ürün';
  const tek = n === 1 ? malzemeler[0] : undefined;
  const turler = [...new Set(malzemeler.map((m) => m.type))].map((t) => `${String(malzemeler.filter((m) => m.type === t).length)} ${turKisa(t)}`).join(', ');
  return (
    <button type="button" className="tc-rr1-hat-kalem" data-kalem-capa={capa} data-tur={tur} {...(n > 1 ? { 'data-cok': '' } : {})} aria-haspopup="dialog" aria-expanded={acik}
      aria-label={n === 0 ? `${ad === 'giren' ? 'Giren' : 'Yan ürün'} ekle: ${adimAdi(a)}` : `${String(n)} ${ad}, ${adimAdi(a)}${tek ? `: ${tek.code}` : ''}`}
      title={malzemeler.map((m) => `${m.code} ${m.name}`).join('\n') || undefined} onClick={ac}>
      {n === 0 ? <><Simge ad="plus" boyut="k" /><span>{tur === 'giren' ? 'Giren' : 'Yan ürün'}</span></>
        : tek ? <>{tur === 'yan' && <em>yan ürün</em>}<i className={`tc-rr1-slot tc-rr1-slot-k tc-rr1-slot-${tek.type}`}>{turKisa(tek.type)}</i><span>{tek.code}</span></>
          : <><b>{String(n)} {ad}</b><span>{turler}</span><Simge ad="chev-down" boyut="k" /></>}
      {ymler.map((nid) => <i key={nid} className="tc-rr1-hat-ymuc" data-ymhedef={nid} />)}
    </button>
  );
}

export function YatayHat({ r, kok, adet, adetYaz }: { r: RotaEkrani; kok: Dugum; adet: number; adetYaz: (n: number) => void }) {
  const { h } = r.duzen;
  const kap = useRef<HTMLDivElement>(null);
  const ic = useRef<HTMLDivElement>(null);
  const ok = useId().replace(/:/g, '');
  const hatId = `${ok}-hat`;
  const { bildir } = useBildirim();
  const gorulenRev = r.duzen.gorulen(kok.id);
  const talimatIsareti = useTalimatIsareti(Number(kok.id), gorulenRev ? Number(gorulenRev.id) : null);
  // 3248-2: hattan sürüklenen adım (yalnız kendi şeridine bırakılır) ve üstünde durulan bırakma yeri; açılan yarı mamul akışları (düğüm kimliği).
  const [suruklenen, setSuruklenen] = useState<string | null>(null);
  const [birakYeri, setBirakYeri] = useState<string | null>(null);
  const [acikYm, setAcikYm] = useState<ReadonlySet<string>>(new Set());
  const [kalemPenceresi, setKalemPenceresi] = useState<{ satir: string; tur: KalemTuru } | null>(null);
  const [yollar, setYollar] = useState<Yol[]>([]);
  const [olcu, setOlcu] = useState({ en: 0, boy: 0 });
  const m = h.malzeme.get(kok.id);
  const duzen = r.duzen.duzenlenebilir(kok.id);
  const liste = sirali(r.duzen.adimlar(kok.id));
  const y = hatYerlesimi(liste);
  const z = zamanCizelgesi(liste, sureGirdisi(r, kok));
  const seritNo = (a: Adim) => Math.max(0, y.seritler.indexOf(adimDali(a) ?? ANA_HAT));
  const bilgiler = dalBilgileri(liste);
  const acikUclar = liste.some((a) => adimDali(a) !== null) ? dalYerlesimi(liste).acikUclar : new Set<string>();
  const s = r.secim;
  // Giren ya da yan ürün açıkken de adımı seçili kalır: panelin hangi adıma ait olduğu hatta görünür.
  const seciliAdim = s && 'adimId' in s && s.urunId === kok.id ? s.adimId : null;
  const sonId = liste.at(-1)?.id ?? null;
  const sn = (a: Adim) => kok.adimlar.find((x) => x.a.id === a.id);
  const surukAdimi = suruklenen ? liste.find((x) => r.duzen.satirKimligi(kok.id, x.id) === suruklenen) ?? null : null;
  // Açık yarı mamul akışları hattın üstünde birer satırdır; akış tükettiği adımın sütununda biter.
  const ymBantlari = liste.flatMap((a) => (sn(a)?.girenler ?? []).filter(({ dugum: alt }) => acikYm.has(alt.nid) && alt.adimlar.length > 0 && !alt.dongu)
    .flatMap(({ x, dugum: alt }) => { const gm = h.malzeme.get(x.itemId); return gm ? [{ a, alt, gm, c: y.kolon.get(a.id) ?? 0 }] : []; }));
  const ymSatirlari: YmSatiri[] = ymBantlari.map((b) => ({ kod: b.gm.code, hedef: b.a, dugum: b.alt }));
  const ymDegistir = (nid: string) => { const y2 = new Set(acikYm); if (!y2.delete(nid)) y2.add(nid); setAcikYm(y2); };
  const pencereAc = (satir: string, tur: KalemTuru) => { setKalemPenceresi(kalemPenceresi?.satir === satir && kalemPenceresi.tur === tur ? null : { satir, tur }); };
  const pencereAdimi = kalemPenceresi ? liste.find((x) => r.duzen.satirKimligi(kok.id, x.id) === kalemPenceresi.satir) : undefined;
  const suruk = duzen ? { basla: (id: string) => { setSuruklenen(id); }, bitir: () => { setSuruklenen(null); setBirakYeri(null); } } : null;
  // Bırakma: hattın adımı yalnız kendi şeridinde yer değiştirir; paletteki operasyon bırakılan yerin ardına (o adımın şeridine) eklenir.
  const birak = (sonraId: string | null, v: string) => {
    r.surukleBitti(); setSuruklenen(null); setBirakYeri(null);
    const c = surukleCoz(r.duzen, v);
    const geriAl = { etiket: 'Geri al', yap: () => { r.duzen.geriAl(kok.id, 'geri'); } };
    if (c?.tur === 'adim' && c.urunId === kok.id) {
      const tasinan = liste.find((x) => x.id === c.adimId);
      const sonra = sonraId === null ? null : liste.find((x) => x.id === sonraId);
      if (!tasinan || sonra === undefined || (sonra && adimDali(tasinan) !== adimDali(sonra))) return;
      if (r.duzen.tasi(kok.id, (l) => seritteYerlestir(l, c.adimId, sonraId), 'Adım taşındı')) {
        bildir('tamam', sonra ? `${adimAdi(tasinan)} ${adimAdi(sonra)} ardına taşındı.` : `${adimAdi(tasinan)} şeridin başına taşındı.`, { eylem: geriAl });
      }
    } else if (c?.tur === 'op' && sonraId !== null) {
      const op = h.op.get(c.opId);
      const yeni = yeniAdim(op, yeniKimlik());
      const l2 = kolaEkle(r.duzen.adimlar(kok.id), sonraId, yeni);
      if (r.duzen.degistir(kok.id, () => l2, `${op?.abbr ?? op?.code ?? 'Adım'} adımı eklendi`)) {
        r.sec({ tur: 'adim', urunId: kok.id, adimId: yeni.id, seq: l2.find((x) => x.id === yeni.id)?.seq ?? 0, miktar: kok.miktar });
        bildir('tamam', `${op?.name ?? 'Adım'} eklendi.`, { eylem: geriAl });
      }
    }
  };

  // Adımın üstüne bırakma: öndeki adım arkaya giderse hedefin ardına, arkadaki öne gelirse hedeften önceye (şeridin başı dahil).
  const yerineBirak = (tasinan: Adim, hedef: Adim, v: string) => {
    const serit = liste.filter((x) => adimDali(x) === adimDali(hedef));
    const ileri = serit.indexOf(tasinan) < serit.indexOf(hedef);
    if (ileri) { birak(hedef.id, v); return; }
    const once = serit.filter((x) => x.id !== tasinan.id);
    birak(once[once.indexOf(hedef) - 1]?.id ?? null, v);
  };

  const sonImza = useRef('');
  const olc = useRef<() => void>(() => undefined);
  olc.current = () => {
    const el = ic.current;
    if (!el) return;
    el.querySelectorAll<HTMLElement>('[data-k]').forEach((c) => {
      c.style.gridColumn = c.dataset.k ?? 'auto';
      c.style.gridRow = c.dataset.s ?? 'auto';
    });
    el.style.setProperty('--tc-rr1-hat-kolon', String(Math.max(1, y.kolonSayisi)));
    const yeni = yollariOlc(el, liste, y.onculler, seritNo);
    const o = { en: el.scrollWidth, boy: el.scrollHeight };
    const imza = JSON.stringify([yeni, o]);
    // Ölçü değişmediyse durum yazılmaz: koşulsuz yazmak her çizimde yeniden çizim, sonsuz döngü olur.
    if (imza !== sonImza.current) { sonImza.current = imza; setYollar(yeni); setOlcu(o); }
  };
  useLayoutEffect(() => { olc.current(); });
  const hatVar = liste.length > 0;
  useEffect(() => {
    if (!hatVar || !ic.current || typeof ResizeObserver === 'undefined') return undefined;
    const g = new ResizeObserver(() => { olc.current(); });
    g.observe(ic.current);
    return () => { g.disconnect(); };
  }, [hatVar]);
  // Seçilen adım hattın görünen alanına kayar (süre şeridinden ya da sorun listesinden seçilince).
  useEffect(() => {
    if (seciliAdim === null) return;
    const el = ic.current ? hkBul(ic.current, seciliAdim) : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [seciliAdim]);

  if (!m) return null;
  // Izgara: her adım sütunu iki izdir (kart, ardına ekleme); her şerit üç satırdır (girenler, adım, çıkanlar).
  const sut = (c: number) => String(c * 2 + 1);
  const sat = (a: Adim, k: 0 | 1 | 2) => String(ymBantlari.length + seritNo(a) * 3 + 1 + k);
  return (
    <div className="tc-rr1-hatli-kap">
      {liste.length > 0 && !kok.dongu && <SureSeridi r={r} d={kok} z={z} y={y} adet={adet} adetYaz={adetYaz} hat={kap} ymler={ymSatirlari} />}
      {kok.dongu ? <div className="tc-rr1-noroute">Döngü: {m.code} kendi akışında tekrar geçiyor</div> : liste.length === 0 ? (
        // Kopya taslak açılırken başlangıç kartları görünmez.
        r.duzen.mesgul ? null : <SablonSecici r={r} urunId={kok.id} />
      ) : (
        <div className="tc-rr1-hat" ref={kap} id={hatId} role="group" aria-label="Yatay hat">
          <div className={`tc-rr1-hat-ic${suruklenen !== null || r.surukleniyor ? ' tc-rr1-hat-suruk' : ''}`} ref={ic}>
            {ymBantlari.map((b, k) => {
              const n = b.alt.adimlar.length;
              const bas = Math.max(0, b.c - n + 1);
              return (
                <div key={`ym${b.alt.nid}`} className="tc-rr1-hat-ym" data-k={`${String(bas * 2 + 1)} / ${String(b.c * 2 + 2)}`} data-s={String(k + 1)}
                  role="group" aria-label={`${b.gm.code} yarı mamul akışı`}>
                  <div className="tc-rr1-hat-ymbas">
                    <span className="tc-rr1-hat-dalet tc-rr1-hat-ymet"><Simge ad="layers" boyut="k" /> {b.gm.code} (yarı mamul) · {adimAdi(b.a)} için · salt okunur</span>
                    <button type="button" className="tc-rr1-add" onClick={() => { r.kokSec(b.gm.id); r.sec(null); }}>
                      <Simge ad="chev-right" boyut="k" /> YM rotasını aç
                    </button>
                    <button type="button" className="tc-rr1-ib" aria-label={`${b.gm.code} akışını gizle`} title="Gizle" onClick={() => { ymDegistir(b.alt.nid); }}><Simge ad="x" boyut="k" /></button>
                  </div>
                  <div className="tc-rr1-hat-ymsira">
                    {b.alt.adimlar.map(({ a: x }, j) => {
                      const op = h.op.get(x.opId);
                      const dk = sureGirdisi(r, b.alt)(x).dk;
                      return (
                        <div key={x.id} className="tc-rr1-hk tc-rr1-hk-ym" data-tur={adimTuru(x)} {...(j === n - 1 ? { 'data-ymkaynak': b.alt.nid } : {})}>
                          <span className="tc-rr1-hk-bar"><span className="tc-rr1-abbr">{operasyonKodu(b.alt.adimlar.map((y) => y.a), x, op) ?? '???'}</span><span className="tc-rr1-oseq">OP {statuNo(x)}</span></span>
                          <b className="tc-rr1-hk-ad">{op?.name ?? 'Operasyon'}</b>
                          <small className="tc-rr1-hk-sure">{disarida(x) ? gunMetni(x, r.fasonGunu) : dk !== null ? sureMetni(dk) : 'Süre yok'}</small>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {liste.map((a) => {
              const c = y.kolon.get(a.id) ?? 0;
              const dugum = sn(a);
              const dal = adimDali(a);
              const ilkDal = dal !== null && bilgiler.find((b) => b.dal === dal)?.adimlar[0]?.id === a.id;
              const b = ilkDal ? bilgiler.find((x) => x.dal === dal) : undefined;
              // Dal süresi adım süreleri toplamıdır; bir adımı hesaplanamayan dalın toplamı yazılmaz (sıfır uydurulmaz), fason eklenmez.
              const dalDk = b?.adimlar.reduce<number | null>((t, x) => {
                if (t === null || disarida(x)) return t;
                const v = sureGirdisi(r, kok)(x).dk;
                return v === null ? null : t + v;
              }, 0) ?? null;
              const satir = r.duzen.satirKimligi(kok.id, a.id);
              const penceresi = (tur: KalemTuru) => kalemPenceresi?.satir === satir && kalemPenceresi.tur === tur;
              const oncul = y.onculler.get(a.id) ?? [];
              const ayniSeritte = oncul.some((p) => seritNo(p) === seritNo(a));
              const sonSeritte = liste.filter((x) => seritNo(x) === seritNo(a)).at(-1)?.id === a.id;
              return [
                <div key={`u${a.id}`} className="tc-rr1-hat-ust" data-k={sut(c)} data-s={sat(a, 0)}>
                  {b && (
                    <span className={`tc-rr1-hat-dalet tc-rr1-dalserit-${String(Math.min(seritNo(a), 7))}`}
                      title={`${dalEtiketi(b)}, ${String(adimCarpani(a))} adet / mamul${dalDk !== null ? `, ${sureMetni(dalDk)}` : ''}`}>
                      Dal {b.dal}{b.birlesme ? `, OP ${String(statuNo(b.birlesme))} ile birleşir` : ''}{adimCarpani(a) > 1 ? ` · ×${String(adimCarpani(a))}` : ''}
                    </span>
                  )}
                  {/* Bağımlı (varsayılan) adımda etiket yoktur; çizgi düzdür. Örtülü ve bağımsız adım etiketini ve kesik çizgisini taşır. */}
                  {ayniSeritte && a.dep !== 'bagimli' && (
                    <button
                      type="button" className={`tc-rr1-deppill tc-rr1-dep-${a.dep}`} disabled={!duzen}
                      title="Önceki adımla ilişki: dokununca değişir (bağımlı → örtülü → bağımsız)"
                      onClick={() => { r.duzen.degistir(kok.id, (l) => l.map((x) => (x.id === a.id ? bagimlilikYaz(x, sonrakiBagimlilik(x.dep)) : x)), 'Bağlılık değişti'); }}
                    >{bagMetni(a)}</button>
                  )}
                  {(a.ins.length > 0 || (duzen && seciliAdim === a.id)) && (
                    <KalemDugmesi tur="giren" a={a} malzemeler={a.ins.flatMap((x) => h.malzeme.get(x.itemId) ?? [])} capa={`${satir}|giren`} acik={penceresi('giren')} ac={() => { pencereAc(satir, 'giren'); }}
                      ymler={(dugum?.girenler ?? []).filter((g) => acikYm.has(g.dugum.nid)).map((g) => g.dugum.nid)} />
                  )}
                </div>,
                <div key={`k${r.duzen.satirKimligi(kok.id, a.id)}`} className={`tc-rr1-hat-hucre tc-rr1-dalserit-${String(Math.min(seritNo(a), 7))}${birakYeri === `k${a.id}` ? ' tc-rr1-hat-hucre-ustunde' : ''}`}
                  data-k={sut(c)} data-s={sat(a, 1)}
                  // 3295: şeritteki bir adımın üstüne bırakılan adım onun yerini alır; ilk adımın yerine de böyle taşınır (artı yalnız "ardına" idi).
                  onDragOver={(surukAdimi && surukAdimi.id !== a.id && adimDali(surukAdimi) === dal) || (!surukAdimi && r.surukleniyor && duzen) ? (e) => {
                    e.preventDefault(); if (birakYeri !== `k${a.id}`) setBirakYeri(`k${a.id}`);
                  } : undefined}
                  onDragLeave={() => { if (birakYeri === `k${a.id}`) setBirakYeri(null); }}
                  onDrop={surukAdimi && surukAdimi.id !== a.id && adimDali(surukAdimi) === dal ? (e) => {
                    e.preventDefault(); yerineBirak(surukAdimi, a, e.dataTransfer.getData(SURUKLE_TURU));
                  } : !surukAdimi && r.surukleniyor && duzen ? (e) => { e.preventDefault(); birak(a.id, e.dataTransfer.getData(SURUKLE_TURU)); } : undefined}>
                  <HatKarti r={r} d={kok} a={a} secili={seciliAdim === a.id} suruk={suruk} talimat={talimatIsareti(a, fasonMu(a) || r.duzen.muayeneTipi(a.opId))} />
                </div>,
                <div key={`c${a.id}`} className="tc-rr1-hat-alt" data-k={sut(c)} data-s={sat(a, 2)}>
                  {a.id !== sonId && (() => {
                    // Ara adımın seçilen çıktı kartı (3320 a); statülü ara hâlde ve son adımda (ürünün kendisi) yazmaz.
                    const cm = a.ciktiId != null && r.duzen.malzemeVar(a.ciktiId) ? h.malzeme.get(a.ciktiId) : undefined;
                    return cm ? (
                      <span className="tc-rr1-hat-kalem tc-rr1-hat-cikti" title={`${cm.code} ${cm.name}: adımın çıktısı, sonraki adım tüketir`}>
                        <i className={`tc-rr1-slot tc-rr1-slot-${cm.type}`}>{turKisa(cm.type)}</i><span>{cm.code}</span>
                      </span>
                    ) : null;
                  })()}
                  {(a.outs.length > 0 || (duzen && seciliAdim === a.id)) && (
                    <KalemDugmesi tur="yan" a={a} malzemeler={a.outs.flatMap((x) => h.malzeme.get(x.itemId) ?? [])} capa={`${satir}|yan`} acik={penceresi('yan')} ac={() => { pencereAc(satir, 'yan'); }} ymler={[]} />
                  )}
                  {acikUclar.has(a.id) && <span className="tc-rr1-dalacik" role="note"><Simge ad="alert" boyut="k" />Birleşmiyor</span>}
                </div>,
                duzen && (sonSeritte || liste.some((x) => seritNo(x) === seritNo(a) && (y.kolon.get(x.id) ?? 0) > c)) ? (
                  <div key={`e${a.id}`} data-k={String(c * 2 + 2)} data-s={sat(a, 1)}
                    className={`tc-rr1-hat-arti${surukAdimi && adimDali(surukAdimi) !== dal ? ' tc-rr1-hat-arti-disari' : ''}${birakYeri === a.id ? ' tc-rr1-hat-arti-ustunde' : ''}`}
                    onDragOver={(e) => {
                      if (surukAdimi && (surukAdimi.id === a.id || adimDali(surukAdimi) !== dal)) return;
                      e.preventDefault(); if (birakYeri !== a.id) setBirakYeri(a.id);
                    }}
                    onDragLeave={() => { if (birakYeri === a.id) setBirakYeri(null); }}
                    onDrop={(e) => { e.preventDefault(); birak(a.id, e.dataTransfer.getData(SURUKLE_TURU)); }}>
                    <button type="button" className="tc-rr1-hat-ekle" data-ekle-capa={a.id} aria-label={`${adimAdi(a)} ardına adım ekle`} title={`${adimAdi(a)} ardına adım ekle`}
                      onClick={() => { r.sec({ tur: 'adimEkle', urunId: kok.id, sonraId: a.id }); r.paletAc(); }}>
                      <Simge ad="plus" boyut="k" />
                    </button>
                  </div>
                ) : null,
              ];
            })}
            <svg className="tc-rr1-hat-svg" width={olcu.en} height={olcu.boy} aria-hidden="true">
              <defs>
                <marker id={`${ok}-uc`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                  <path className="tc-rr1-hat-ucu" d="M0,0 L10,5 L0,10 z" />
                </marker>
              </defs>
              {yollar.map((p, i) => <path key={String(i)} className={`tc-rr1-hat-yol tc-rr1-hat-yol-${p.tur}`} d={p.d} markerEnd={`url(#${ok}-uc)`} />)}
            </svg>
          </div>
        </div>
      )}
      {kalemPenceresi && pencereAdimi && (
        <KalemPenceresi key={`${kalemPenceresi.satir}|${kalemPenceresi.tur}`} r={r} kok={kok} a={pencereAdimi} tur={kalemPenceresi.tur} acikYm={acikYm} ymDegistir={ymDegistir}
          capaBul={() => [...(ic.current?.querySelectorAll<HTMLElement>('[data-kalem-capa]') ?? [])].find((e) => e.dataset.kalemCapa === `${kalemPenceresi.satir}|${kalemPenceresi.tur}`) ?? null}
          kapat={() => { setKalemPenceresi(null); }} />
      )}
    </div>
  );
}
