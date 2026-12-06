import { useState } from 'react';
import { Dugme, Pencere, Rozet, Sekmeler, Simge, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { AdimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { IslerimSatiri, IsimOrtami } from '../../../../../../arkon/web/src/data/islerim.ts';
import { siraAnahtari } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { IS_DURUMLARI } from '../cekirdek/sabitler.ts';
import { BenimIslerim, seritGerekir } from './BenimIslerim.tsx';
import { HAZIRLIK_MADDELERI, hazirlikSayisi } from './kurallar.ts';
import type { IsYeriBilgisi } from './Parcalar.tsx';
import type { Is, IsDurumu } from './tipler.ts';
import type { ListeSuzgeci } from './IsListesi.tsx';
import { useEmirRotalari } from './BilgiPaneli.tsx';
import './is-ayrintisi.css';

// 4240 a (kullanıcı kartı 06.12, D1): terminalin satır başlıkları tek "İş ayrıntısı" penceresini açar. D1'de yalnız İşler sekmesi
// vardır: istasyonun işleri tabloda, satıra dokunmak yalnız seçer; ekrandaki iş yalnız "Bu işe geç" ile ve bugünkü geçiş kuralıyla
// (çalışan iş varsa soru) değişir. Pencere başka hiçbir şey yazmaz. Öteki sekmeler (Aktif iş, Rota, Bildirimler) sonraki dilimlerdir.
type RotaCevabi = AdimDurumuTerminalCevabi;

interface Satir { is: Is; i: number; sira: number | null }

const DURUM_TONU: Readonly<Record<IsDurumu, RozetTonu>> = {
  queued: 'pasif', setup: 'uyari', running: 'tamam', paused: 'uyari', stopped: 'hata', done: 'tamam',
};
const durumAdi = (s: string): string => IS_DURUMLARI[s as IsDurumu]?.etiket ?? s;
const durumTonu = (s: string): RozetTonu => DURUM_TONU[s as IsDurumu] ?? 'pasif';
const terminYaz = (t: string | null | undefined): string | null => (t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t.split('-').reverse().join('.') : t || null);
const yok = <span className="tc-ay1-ia-yok" aria-label="Yok">—</span>;

// Rota sütunu: emrin biten adımı / adım sayısı; rotası okunmamış ya da TMI dışı işte boş kalır (sıfır uydurulmaz).
export const rotaOzeti = (r: RotaCevabi | null | undefined): string | null =>
  r && r.adimlar.length ? `${String(r.adimlar.filter((a) => a.statu === 'bitti').length)}/${String(r.adimlar.length)}` : null;

export function IsAyrintisi({ istasyon, isler, ekranda, siradaki, yer, rota, gec, kapat, onizleme, benim }: {
  istasyon: string;
  isler: readonly Is[];
  ekranda: number;
  siradaki: string | undefined;
  yer: (i: number) => IsYeriBilgisi;
  // Ekrandaki emrin rotası terminalde zaten okunmuştur; öteki emirler bilgi panelinin okuduğu uçtan pencere açıkken bir kez okunur.
  rota: { emirId: number | null; v: RotaCevabi | null };
  // Ekrandaki işi i yapar; bugünkü geçiş sorusu Operator'dadır. Pencere önce kapanır.
  gec: (i: number) => void;
  kapat: () => void;
  // Önizlemede (salt okunur terminal) geçiş yoktur.
  onizleme: boolean;
  benim: { liste: readonly IslerimSatiri[]; ortam: IsimOrtami; gec: (s: IslerimSatiri) => void; suzgec: ListeSuzgeci; suzgecYaz: (s: ListeSuzgeci) => void };
}) {
  const [secili, seciliYaz] = useState<string | null>(null);
  const rotasi = useEmirRotalari(isler.map((x) => (x.empty ? null : tmiEmirId(x.pkg))), rota);
  const dolu = isler.map((is, i) => ({ is, i })).filter((x) => !x.is.empty);
  let n = 0;
  const satirlar: Satir[] = [
    ...dolu.filter((x) => x.is.state !== 'done').map((x) => ({ ...x, sira: ++n })),
    ...dolu.filter((x) => x.is.state === 'done').map((x) => ({ ...x, sira: null })),
  ];
  const secilen = satirlar.find((s) => siraAnahtari(s.is) === secili) ?? null;
  const gecilir = !onizleme && secilen !== null && secilen.i !== ekranda;
  const suzgecVar = seritGerekir(benim.liste, benim.ortam);
  const suzgec: ListeSuzgeci = suzgecVar ? benim.suzgec : 'istasyon';
  const acik = satirlar.filter((s) => s.sira !== null).length;

  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'sira', baslik: 'Sıra', mono: true, kartta: false, hucre: (s) => (s.sira === null ? yok : s.sira) },
    {
      anahtar: 'no', baslik: 'İş emri', kartTamSatir: true, hucre: (s) => {
        const k = siraAnahtari(s.is);
        return (
          <span className="tc-ay1-ia-no" data-ia-secili={k === secili || undefined}>
            <b className="tc-ay1-mono">{s.is.no}</b>
            {s.i === ekranda ? <span className="tc-ay1-etiket tc-ay1-tcark-ekranda">Ekranda</span> : k === siradaki ? <span className="tc-ay1-etiket">Sıradaki</span> : null}
            {s.is.urgent ? <span className="tc-ay1-etiket" data-durum="durdu">Acil</span> : null}
            {k === secili ? <span className="tc-gizli-etiket"> · seçili</span> : null}
          </span>
        );
      },
    },
    {
      anahtar: 'parca', baslik: 'Parça', hucre: (s) => (
        <span className="tc-ay1-ia-iki">
          <b>{s.is.part || '—'}</b>
          <small className="tc-ay1-mono">{[s.is.pkg?.partNo, s.is.pkg?.rev ? `Rev ${s.is.pkg.rev}` : null].filter(Boolean).join(' · ') || '—'}</small>
          {s.is.op ? <small className="tc-ay1-ia-op-alt">{s.is.op}</small> : null}
        </span>
      ),
    },
    { anahtar: 'op', baslik: 'Op', hucre: (s) => s.is.op || yok },
    { anahtar: 'proje', baslik: 'Proje', kirilmaz: true, kartta: false, hucre: (s) => s.is.pkg?.proje || yok },
    {
      anahtar: 'adet', baslik: 'Adet', hucre: (s) => (
        <span className="tc-ay1-ia-adet">
          <b className="tc-ay1-mono">{s.is.good} / {s.is.target}</b>
          <progress max={s.is.target > 0 ? s.is.target : 1} value={Math.min(s.is.good, s.is.target > 0 ? s.is.target : 0)} aria-label={`${s.is.no} ilerleme`} />
        </span>
      ),
    },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton={durumTonu(s.is.state)}>{durumAdi(s.is.state)}</Rozet> },
    { anahtar: 'termin', baslik: 'Termin', mono: true, kirilmaz: true, hucre: (s) => terminYaz(s.is.due) ?? yok },
    {
      anahtar: 'makine', baslik: 'Makine', kirilmaz: true, hucre: (s) => {
        const y = yer(s.i);
        return y.makine ? <span className="tc-ay1-mono" title={y.makineAd ?? undefined}>{y.makine}</span> : <span className="tc-ay1-ia-uyari">Seçilmedi</span>;
      },
    },
    {
      anahtar: 'hazirlik', baslik: 'Hazırlık', mono: true, kartta: false,
      hucre: (s) => (s.is.state === 'done' ? yok : `${String(hazirlikSayisi(s.is))}/${String(HAZIRLIK_MADDELERI.length)}`),
    },
    { anahtar: 'rota', baslik: 'Rota', mono: true, kartta: false, hucre: (s) => rotaOzeti(rotasi(tmiEmirId(s.is.pkg))) ?? yok },
  ];

  const alt = suzgec === 'benim' || onizleme ? null : (
    <>
      <span className="tc-ay1-ia-alt-yazi" role="status">
        {secilen ? <><Simge ad="check" boyut="k" /><span>Seçili: <b className="tc-ay1-mono">{secilen.is.no}</b>{secilen.is.op ? ` · ${secilen.is.op}` : ''}{secilen.i === ekranda ? ' · ekranda' : ''}</span></> : <span>Bir iş seç</span>}
      </span>
      <Dugme tur="birincil" simge="next" disabled={!gecilir} onClick={() => { if (secilen && gecilir) { kapat(); gec(secilen.i); } }}>Bu işe geç</Dugme>
    </>
  );

  return (
    <Pencere acik kapat={kapat} baslik={`İş ayrıntısı · ${istasyon}`} tur="yan" alt={alt}>
      <div className="tc-ay1-ia">
        {suzgecVar ? (
          <Sekmeler etiket="İş listesi süzgeci" secili={suzgec} sec={benim.suzgecYaz}
            sekmeler={[{ anahtar: 'istasyon', baslik: 'Bu istasyon', simge: 'list', sayi: acik }, { anahtar: 'benim', baslik: 'Benim işlerim', simge: 'layers', sayi: benim.liste.length }]} />
        ) : null}
        {suzgec === 'benim' ? <BenimIslerim liste={benim.liste} ortam={benim.ortam} gec={(s) => { kapat(); benim.gec(s); }} /> : (
          <>
            {onizleme ? null : <p className="tc-ay1-ia-ipucu"><Simge ad="eye" boyut="k" />Satıra dokun, seç; ekrandaki iş yalnız “Bu işe geç” ile değişir.</p>}
            <Tablo<Satir>
              etiket={`${istasyon} işleri`}
              sutunlar={sutunlar}
              satirlar={satirlar}
              satirAnahtari={(s) => `${siraAnahtari(s.is)}:${String(s.i)}`}
              satirSec={(s) => seciliYaz(siraAnahtari(s.is))}
              bosMesaj="Bu istasyonda iş yok"
              grup={{ yol: (s) => (s.sira === null ? ['biten'] : []), baslik: () => 'Biten işler' }}
            />
          </>
        )}
      </div>
    </Pencere>
  );
}
