import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { AlanTuru } from '#paylasilan/sozlesme/atolye.ts';
import { HARITA_ALAN_TURLERI } from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';
import type { KareKonumuGovdesi, KonumCevabi, KonumAyrintiCevabi, ZeminCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Kart, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { ALAN_TURU_ADI, ZeminSimgesi } from '../atolye/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { HaritaLinki } from './HaritaBagi.tsx';
import { KONUM_ETIKETI, miktarMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useIslem } from './ortak.tsx';
import './stok.css';

type Bolum = ZeminCevabi['bolumler'][number];
type Nesne = Bolum['nesneler'][number];
type Secili = { tur: 'kare'; hucre: string } | { tur: 'nesne'; anahtar: string };
const NESNE_ADI = { raf: 'Raf', istasyon: 'İstasyon', makine: 'Makine', alan: 'Alan' } as const;
const anahtar = (n: Nesne) => `${n.tur}:${n.id}`;
const turAdi = (n: Nesne) => (n.tur === 'alan' && n.altTur in ALAN_TURU_ADI ? ALAN_TURU_ADI[n.altTur as AlanTuru] : NESNE_ADI[n.tur]);
const karede = (n: Nesne, sutun: number, satir: number) => sutun >= n.kapsam.sutun0 && sutun <= n.kapsam.sutun1 && satir >= n.kapsam.satir0 && satir <= n.kapsam.satir1;
// Alan altta, raf ve makine üstte çizilir: alanın içindeki raf alanın üstünde görünür.
const KAT: Record<Nesne['tur'], number> = { alan: 0, istasyon: 1, raf: 2, makine: 3 };

// 4604: fabrika zemini salt okunur. Kareler Fabrika Haritası'nın bölüm ızgarasıdır; raf, makine, istasyon ve alan kapladığı bütün
// karelerde tek çerçeve olarak çizilir. Burada atama ve konum açma yoktur: yer Fabrika Haritası'nda çizilir, konum oradan gelir.
// Seçilen raf "Raflar ve gözler" görünümünde açılır (`rafAc`).
export function ZeminIzgarasi({ rafAc }: { rafAc?: (salonId: number, rafId: number) => void } = {}) {
  const haritaYazar = useIslem('atolye.salon-yaz');
  const [salonId, setSalonId] = useState<number | null>(null);
  const [secili, setSecili] = useState<Secili | null>(null);
  const z = useQuery({ queryKey: [...anahtarlar.hepsi, 'zemin'], queryFn: () => api.get<ZeminCevabi>('/stok/zemin') });
  if (z.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (z.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(z.error)} yenile={() => void z.refetch()} />;
  const bolum = z.data.bolumler.find((b) => b.salonId === salonId) ?? z.data.bolumler[0];
  if (!bolum) return <DurumKutusu durum="bos" mesaj="Fabrika Haritası'nda bölüm yok; kareler bölüm çizilince gelir." />;
  const sec = (id: number) => { setSalonId(id); setSecili(null); };
  return (
    <div className="tc-stok-harita-sayfa">
      <div className="tc-stok-harita-ust">
        {z.data.bolumler.length > 1 && (
          <Secim etiket="Bölüm" value={String(bolum.salonId)} onChange={(e) => sec(Number(e.target.value))}
            secenekler={z.data.bolumler.map((b) => ({ deger: String(b.salonId), baslik: `${b.kod} · ${b.ad}` }))} />
        )}
        {haritaYazar && <HaritaLinki metin="Fabrika Haritası'nda düzenle" />}
      </div>
      <div className="tc-stok-harita-duzen">
        <Kart baslik={`${bolum.kod} · ${bolum.ad}`} sag={<span className="tc-stok-not">{bolum.sutunlar.length} × {bolum.satirlar.length} kare</span>}>
          <HaritaIzgarasi bolum={bolum} secili={secili} sec={setSecili} />
          <p className="tc-stok-not">Raf, makine, istasyon ve alan Fabrika Haritası'nda çizildiği karelerde görünür. Kareye ya da öğeye dokun.</p>
        </Kart>
        <Kart baslik={secili === null ? 'Seçim' : secili.tur === 'kare' ? `Kare ${bolum.kod} ${secili.hucre}` : (() => { const n = bolum.nesneler.find((x) => anahtar(x) === secili.anahtar); return n ? `${turAdi(n)} ${n.kod ?? n.ad}` : 'Seçim'; })()}>
          {secili === null
            ? <p className="tc-stok-not">Bir kareye ya da öğeye dokun: içindeki konumları ve stoğu gör.</p>
            : <SeciliPaneli key={`${bolum.salonId}-${secili.tur === 'kare' ? secili.hucre : secili.anahtar}`} bolum={bolum} secili={secili}
              rafAc={rafAc && ((rafId) => rafAc(bolum.salonId, rafId))} />}
        </Kart>
      </div>
    </div>
  );
}

function HaritaIzgarasi({ bolum, secili, sec }: { bolum: Bolum; secili: Secili | null; sec: (s: Secili) => void }) {
  const kap = useRef<HTMLDivElement>(null);
  // Izgara yerleşimi veriden gelir; satır içi stil yasak olduğu için konum data niteliğinden çizimden sonra yazılır.
  useLayoutEffect(() => {
    const el = kap.current;
    if (!el) return;
    el.style.setProperty('--tc-stok-harita-sutun', String(bolum.sutunlar.length));
    el.querySelectorAll<HTMLElement>('[data-k]').forEach((c) => { c.style.gridColumn = c.dataset.k ?? 'auto'; c.style.gridRow = c.dataset.s ?? 'auto'; });
  });
  const dolu = new Map<string, number>();
  for (const k of bolum.konumlar) dolu.set(k.hucre, (dolu.get(k.hucre) ?? 0) + k.satirSayisi);
  const nesneler = [...bolum.nesneler].sort((a, b) => KAT[a.tur] - KAT[b.tur]);
  return (
    <div className="tc-stok-kaydir tc-stok-harita-kaydir">
      <div ref={kap} className="tc-stok-harita" role="group" aria-label={`${bolum.kod} depo haritası`}>
        {bolum.sutunlar.map((s, i) => <span key={`s${s}`} className="tc-stok-harita-baslik" data-k={`${i + 2}`} data-s="1">{s}</span>)}
        {bolum.satirlar.map((r, i) => <span key={`r${r}`} className="tc-stok-harita-baslik" data-k="1" data-s={`${i + 2}`}>{r}</span>)}
        {bolum.satirlar.flatMap((r, i) => bolum.sutunlar.map((s, j) => {
          const hucre = `${s}${r}`;
          const d = dolu.get(hucre) ?? 0;
          return (
            <button key={hucre} type="button" className={`tc-stok-harita-kare ${d > 0 ? 'tc-stok-kare-dolu' : ''}`} data-k={`${j + 2}`} data-s={`${i + 2}`}
              aria-pressed={secili?.tur === 'kare' && secili.hucre === hucre} aria-label={`Kare ${hucre}${d ? `, ${d} stok satırı` : ''}`} onClick={() => sec({ tur: 'kare', hucre })}>
              <span className="tc-stok-mono">{hucre}</span>
            </button>
          );
        }))}
        {nesneler.map((n) => (
          <button key={anahtar(n)} type="button" className={`tc-stok-harita-oge tc-stok-harita-oge-${n.tur}`}
            data-k={`${n.kapsam.sutun0 + 2} / ${n.kapsam.sutun1 + 3}`} data-s={`${n.kapsam.satir0 + 2} / ${n.kapsam.satir1 + 3}`}
            aria-pressed={secili?.tur === 'nesne' && secili.anahtar === anahtar(n)} aria-label={`${turAdi(n)} ${n.kod ?? ''} ${n.ad}`} onClick={() => sec({ tur: 'nesne', anahtar: anahtar(n) })}>
            <ZeminSimgesi tur={n.tur} altTur={n.altTur} ad={n.ad} />
            <span>{n.kod ?? n.ad}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SeciliPaneli({ bolum, secili, rafAc }: { bolum: Bolum; secili: Secili; rafAc?: ((rafId: number) => void) | undefined }) {
  const sutunNo = (h: string) => bolum.sutunlar.indexOf(h.replace(/[0-9]+$/, ''));
  const satirNo = (h: string) => bolum.satirlar.indexOf(h.replace(/^[A-Z]+/, ''));
  const nesne = secili.tur === 'nesne' ? bolum.nesneler.find((n) => anahtar(n) === secili.anahtar) ?? null : null;
  const kareler = (n: Nesne) => {
    const ilk = `${bolum.sutunlar[n.kapsam.sutun0]}${bolum.satirlar[n.kapsam.satir0]}`, son = `${bolum.sutunlar[n.kapsam.sutun1]}${bolum.satirlar[n.kapsam.satir1]}`;
    return ilk === son ? ilk : `${ilk}–${son}`;
  };
  const icinde = (h: string) => (nesne ? karede(nesne, sutunNo(h), satirNo(h)) : h === (secili.tur === 'kare' ? secili.hucre : ''));
  const ogeler = nesne ? [nesne] : bolum.nesneler.filter((n) => secili.tur === 'kare' && karede(n, sutunNo(secili.hucre), satirNo(secili.hucre)));
  const hepsi = bolum.konumlar.filter((k) => icinde(k.hucre) && (nesne?.tur !== 'raf' || k.tur === 'raf_gozu'));
  // Rafın gözleri Raflar ve gözler görünümünde açılır; panel yalnız stoklu ilk birkaçını ve sayıyı gösterir.
  const rafMi = nesne?.tur === 'raf';
  // 4604 D3: rafa ya da stok alanına ait olmayan kare ilk kullanımda konum olur; konumu yoksa etiketi buradan basılır.
  const kareAcilir = secili.tur === 'kare' && !ogeler.some((n) => n.tur === 'raf' || (n.tur === 'alan' && (HARITA_ALAN_TURLERI as readonly string[]).includes(n.altTur)));
  const konumlar = rafMi ? hepsi.filter((k) => k.satirSayisi > 0).slice(0, KAREDE_EN_COK) : hepsi;
  // 4604: 1440 altında panel ızgaranın altındadır; seçim yapılınca görünür alana gelir (görünüyorsa sayfa kıpırdamaz).
  const kok = useRef<HTMLDivElement>(null);
  useEffect(() => { kok.current?.closest('.tc-kart')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }, []);
  return (
    <div className="tc-stok-form" ref={kok}>
      {ogeler.length === 0 ? <p className="tc-stok-not">Bu karede haritada öğe yok; boş zemin.</p> : (
        <ul className="tc-stok-zemin-liste" aria-label="Öğeler">
          {ogeler.map((n) => (
            <li key={anahtar(n)}><ZeminSimgesi tur={n.tur} altTur={n.altTur} ad={n.ad} />
              <span>{n.kod ? <strong className="tc-stok-mono">{n.kod}</strong> : null} {n.ad}</span>
              <small>{turAdi(n)} · {kareler(n)}</small></li>
          ))}
        </ul>
      )}
      {rafMi && nesne && (
        <div className="tc-stok-eylem tc-stok-eylem-sar">
          <span className="tc-stok-not">{hepsi.length} göz · {hepsi.filter((k) => k.satirSayisi > 0).length} gözde stok</span>
          {rafAc && <Dugme simge="cube" onClick={() => rafAc(nesne.id)}>Raflar ve gözler'de aç</Dugme>}
        </div>
      )}
      {konumlar.length === 0 ? (rafMi ? null : kareAcilir ? <KareKonumuAc bolum={bolum} hucre={secili.tur === 'kare' ? secili.hucre : ''} sutun={sutunNo(secili.tur === 'kare' ? secili.hucre : '')} satir={satirNo(secili.tur === 'kare' ? secili.hucre : '')} />
        : <p className="tc-stok-not">Burada stok konumu yok.</p>) : (
        <ul className="tc-stok-zemin-liste" aria-label="Stok konumları">
          {konumlar.map((k) => <KareKonumu key={k.id} konum={k} />)}
        </ul>
      )}
    </div>
  );
}

// 4604 D3 (kart S2 a): kare konumu ayrıca açılmaz; etiketi ilk basılınca konum olur (kod `<bölüm deposu>-<kare>`), sonra stok oraya
// konur ya da etiket okutulur. Basma yetkisi olmayan (stok yazmayan) yalnız notu görür.
function KareKonumuAc({ bolum, hucre, sutun, satir }: { bolum: Bolum; hucre: string; sutun: number; satir: number }) {
  const istemci = useQueryClient();
  const tanim = useIslem('stok.konum-yaz'), giris = useIslem('stok.giris'), transfer = useIslem('stok.transfer'), sayim = useIslem('stok.sayim');
  const ac = async () => {
    const c = await korumaliPost<KonumCevabi>('/stok/zemin-kareleri/konum', { salonId: bolum.salonId, sutun, satir } satisfies KareKonumuGovdesi);
    void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    return [c.konum.id];
  };
  return (
    <div className="tc-stok-eylem tc-stok-eylem-sar">
      <span className="tc-stok-not">Bu kare henüz stok konumu değil; etiketi ilk basılınca {bolum.depoKod === null ? 'stok konumu olur' : `${bolum.depoKod}-${hucre} konumu olur`}.</span>
      {(tanim || giris || transfer || sayim) && <EtiketMerkeziDugmesi tur="konum" simge="scan" ad={`${hucre} karesinin etiketi`} idler={ac}>Kare etiketini bas</EtiketMerkeziDugmesi>}
    </div>
  );
}

// Karedeki konumun stoğu ve etiketi panelde görünür: depocu ayrıntıya gitmeden gözde ne olduğunu görür, etiketi buradan basar.
const KAREDE_EN_COK = 5;
function KareKonumu({ konum }: { konum: Bolum['konumlar'][number] }) {
  const a = useQuery({
    queryKey: anahtarlar.ayrinti('konum', konum.id), queryFn: () => api.get<KonumAyrintiCevabi>(`/stok/konumlar/${konum.id}`), enabled: konum.satirSayisi > 0,
  });
  const bakiyeler = a.data?.bakiyeler ?? [];
  return (
    <li>
      <Link to={`/stok/konumlar/${konum.id}`} className="tc-stok-mono">{konum.kod}</Link>
      <small>{KONUM_ETIKETI[konum.tur]} · {konum.satirSayisi ? `${konum.satirSayisi} stok satırı` : 'boş'}</small>
      <EtiketMerkeziDugmesi tur="konum" simge="scan" idler={[konum.id]}>Etiket</EtiketMerkeziDugmesi>
      {konum.satirSayisi > 0 && (a.isError ? <small>{hataMetni(a.error)}</small> : a.isPending ? <small>Stok okunuyor</small> : (
        <ul className="tc-stok-zemin-stok" aria-label={`${konum.kod} stoğu`}>
          {bakiyeler.slice(0, KAREDE_EN_COK).map((b) => <li key={b.id}><span>{b.malzemeAd ?? `Kart ${b.malzemeId}`}</span><strong>{miktarMetni(b.miktar)}</strong></li>)}
          {bakiyeler.length > KAREDE_EN_COK && <li><Link to={`/stok/konumlar/${konum.id}`}>+{bakiyeler.length - KAREDE_EN_COK} satır daha</Link></li>}
        </ul>
      ))}
    </li>
  );
}
