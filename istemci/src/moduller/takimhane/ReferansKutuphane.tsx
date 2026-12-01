import { useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DurumKutusu, Dugme, Girdi, Kart, Pencere, Rozet, SayfaBasligi, Secim, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import type { TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { KutuphaneKalemGorunumu, referansKatalogu, type ReferansTakimi } from '../cnc-kurulum/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KompaktListe } from './KompaktListe.tsx';
import { KartAcPenceresi } from './Kutuphane.tsx';
import type { KutuphaneSatiri } from './kutuphane.ts';
import { BOS_SUZGEC, ISO_GRUPLARI, kartHaritasi, kutuphaneSatiriOlarak, referansSuz, sayiMetni, secenekler, type ReferansSuzgeci } from './referans.ts';
import './takimhane.css';

const SAYFA_BOYU = 50;

// Masaüstünde ayrıntı sağda sabit durur; daha darda yan pencerede açılır.
const GENIS = '(min-width: 1024px)';
function useGenis(): boolean {
  return useSyncExternalStore(
    (d) => { const m = typeof window.matchMedia === 'function' ? window.matchMedia(GENIS) : null; m?.addEventListener('change', d); return () => { m?.removeEventListener('change', d); }; },
    () => typeof window.matchMedia === 'function' && window.matchMedia(GENIS).matches,
    () => false,
  );
}

export function IsoCipleri({ gruplar }: { gruplar: string }) {
  return (
    <span className="tc-tkm-iso" aria-label={`İş malzemesi: ${ISO_GRUPLARI.filter((g) => gruplar.includes(g.k)).map((g) => g.ad).join(', ') || 'belirtilmemiş'}`}>
      {ISO_GRUPLARI.map((g) => <span key={g.k} data-g={g.k} data-var={gruplar.includes(g.k) ? '' : undefined} title={g.ad} aria-hidden="true">{g.k}</span>)}
    </span>
  );
}

function DurumRozeti({ takim }: { takim: TakimSatiri | null }) {
  return takim
    ? <span title={`Stok kartı ${takim.kod}`}><Rozet ton="tamam">Stokta kartı var</Rozet></span>
    : <span title="Referans kayıt: atölyenin stoğu değildir"><Rozet ton="pasif">Referans</Rozet></span>;
}

const olcu = (x: number | null, birim = '') => (x === null ? null : `${sayiMetni(x) ?? ''}${birim}`);

function Ayrinti({ r, takim, kartAc }: { r: ReferansTakimi; takim: TakimSatiri | null; kartAc: (() => void) | null }) {
  return (
    <div className="tc-tkm-ayrinti" data-ref-ayrinti="">
      <div className="tc-tkm-ayrinti-ust">
        <DurumRozeti takim={takim} />
        <span className="tc-tkm-soluk mono">{takim?.kod ?? r.kod}</span>
      </div>
      <KutuphaneKalemGorunumu kimlik={r.kimlik} ozelKalemler={[]} />
      <dl className="tc-tkm-ozellik">
        <div><dt>Cins / tür</dt><dd>{r.cins} · {r.tur}</dd></div>
        <div><dt>Takım malzemesi</dt><dd>{r.takimMalzemesi}</dd></div>
        <div><dt>Kaplama</dt><dd>{r.kaplama}</dd></div>
        <div><dt>İş malzemesi</dt><dd><IsoCipleri gruplar={r.isoGruplari} /></dd></div>
        <div><dt>Ø</dt><dd className="mono">{olcu(r.cap, ' mm') ?? '—'}</dd></div>
        <div><dt>Sap Ø</dt><dd className="mono">{olcu(r.sapCap, ' mm') ?? '—'}</dd></div>
        <div><dt>Kesme boyu</dt><dd className="mono">{olcu(r.kesmeBoyu, ' mm') ?? '—'}</dd></div>
        <div><dt>Toplam boy</dt><dd className="mono">{olcu(r.toplamBoy, ' mm') ?? '—'}</dd></div>
        <div><dt>Ağız</dt><dd className="mono">{olcu(r.agiz) ?? '—'}</dd></div>
        <div><dt>Köşe yarıçapı</dt><dd className="mono">{olcu(r.koseYaricapi, ' mm') ?? '—'}</dd></div>
        <div><dt>Açı</dt><dd>{r.aci ?? '—'}</dd></div>
        <div><dt>Norm</dt><dd className="mono">{r.norm}</dd></div>
        <div><dt>Kullanım</dt><dd>{r.kullanim || '—'}</dd></div>
      </dl>
      {takim === null && <p className="tc-tkm-soluk">Referans kayıt: atölyenin stoğu değildir. Ölçüler normun nominal değeridir; satın almada üretici kataloğu esastır.</p>}
      {kartAc && <div className="tc-tkm-eylemler"><Dugme simge="plus" onClick={kartAc}>Stok kartı aç</Dugme></div>}
    </div>
  );
}

// Takım referans kütüphanesi (4073): CNC Kurulum kataloğu ve normlara göre ölçü serileri; tabloda bütün özellikler, sağda 2B/3D.
export function ReferansKutuphane() {
  const yetki = useYetki();
  const genis = useGenis();
  const katalog = referansKatalogu();
  const takimlar = useQuery({ queryKey: anahtarlar.takimlar, queryFn: () => api.get<{ takimlar: TakimSatiri[] }>('/takimhane/takimlar') });
  const [f, fYaz] = useState<ReferansSuzgeci>(BOS_SUZGEC);
  const [sayfa, sayfaYaz] = useState(1);
  const [seciliKimlik, seciliYaz] = useState<string | null>(null);
  const [kartAcilacak, kartAcilacakYaz] = useState<KutuphaneSatiri | null>(null);
  const kartlar = useMemo(() => kartHaritasi(takimlar.data?.takimlar ?? []), [takimlar.data]);
  const liste = useMemo(() => referansSuz(katalog, f), [katalog, f]);
  const gorunen = liste.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU);
  // Süzgeç seçili takımı dışarıda bırakırsa ayrıntı eski takımda kalmaz.
  const secili = liste.find((r) => r.kimlik === seciliKimlik) ?? (genis ? gorunen[0] ?? null : null);
  const degis = (y: Partial<ReferansSuzgeci>) => { fYaz({ ...f, ...y }); sayfaYaz(1); };
  const sayi = (m: string) => { const t = m.trim().replace(',', '.'); return t === '' || !Number.isFinite(Number(t)) ? null : Number(t); };

  if (takimlar.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (takimlar.isError) return <DurumKutusu durum="hata" hata={takimlar.error} mesaj="Stok kartları yüklenemedi." yenile={() => { void takimlar.refetch(); }} />;

  const kartAcFn = (r: ReferansTakimi) => (!kartlar.has(r.kimlik) && yetki.var('malzemeler.yaz')
    ? () => { kartAcilacakYaz(kutuphaneSatiriOlarak(r, null)); } : null);
  const sutunlar: readonly Sutun<ReferansTakimi>[] = [
    { anahtar: 'ad', baslik: 'Takım', sabit: 'sol', hucre: (r) => <span className="tc-tkm-ad"><span>{r.ad}</span><span className="tc-tkm-soluk mono">{r.kod}</span></span> },
    { anahtar: 'cins', baslik: 'Cins', hucre: (r) => r.cins },
    { anahtar: 'tm', baslik: 'Takım malz.', hucre: (r) => r.takimMalzemesi },
    { anahtar: 'kaplama', baslik: 'Kaplama', hucre: (r) => r.kaplama },
    { anahtar: 'iso', baslik: 'İş malzemesi', csv: false, hucre: (r) => <IsoCipleri gruplar={r.isoGruplari} /> },
    { anahtar: 'cap', baslik: 'Ø', hizala: 'sag', mono: true, hucre: (r) => olcu(r.cap) },
    { anahtar: 'sap', baslik: 'Sap Ø', hizala: 'sag', mono: true, hucre: (r) => olcu(r.sapCap) },
    { anahtar: 'kesme', baslik: 'Kesme', hizala: 'sag', mono: true, hucre: (r) => olcu(r.kesmeBoyu) },
    { anahtar: 'boy', baslik: 'Boy', hizala: 'sag', mono: true, hucre: (r) => olcu(r.toplamBoy) },
    { anahtar: 'z', baslik: 'Z', hizala: 'sag', mono: true, hucre: (r) => olcu(r.agiz) },
    { anahtar: 'norm', baslik: 'Norm', kirilmaz: true, hucre: (r) => r.norm },
    { anahtar: 'durum', baslik: 'Durum', kartTamSatir: true, hucre: (r) => <DurumRozeti takim={kartlar.get(r.kimlik) ?? null} /> },
  ];
  const cinsler = secenekler(katalog, 'cins');
  const suzgecler = (
    <div className="tc-tkm-ref-suz">
      <Girdi etiket="Ara" placeholder="Ad, Ø, norm, CNMG…" value={f.ara} onChange={(e) => { degis({ ara: e.target.value }); }} />
      <Secim etiket="Cins" value={f.cins} bosSecenek="Hepsi" secenekler={cinsler.map((d) => ({ deger: d, baslik: d }))} onChange={(e) => { degis({ cins: e.target.value, tur: '' }); }} />
      <Secim etiket="Tür" value={f.tur} bosSecenek="Hepsi" secenekler={secenekler(katalog, 'tur', f).map((d) => ({ deger: d, baslik: d }))} onChange={(e) => { degis({ tur: e.target.value }); }} />
      <Secim etiket="Takım malzemesi" value={f.takimMalzemesi} bosSecenek="Hepsi" secenekler={secenekler(katalog, 'takimMalzemesi').map((d) => ({ deger: d, baslik: d }))} onChange={(e) => { degis({ takimMalzemesi: e.target.value }); }} />
      <Secim etiket="Kaplama" value={f.kaplama} bosSecenek="Hepsi" secenekler={secenekler(katalog, 'kaplama').map((d) => ({ deger: d, baslik: d }))} onChange={(e) => { degis({ kaplama: e.target.value }); }} />
      <Girdi etiket="Ø en az" inputMode="decimal" value={f.capEnAz === null ? '' : String(f.capEnAz)} onChange={(e) => { degis({ capEnAz: sayi(e.target.value) }); }} />
      <Girdi etiket="Ø en çok" inputMode="decimal" value={f.capEnCok === null ? '' : String(f.capEnCok)} onChange={(e) => { degis({ capEnCok: sayi(e.target.value) }); }} />
      <div className="tc-tkm-ref-iso" role="group" aria-label="İş malzemesi">
        {ISO_GRUPLARI.map((g) => (
          <button key={g.k} type="button" data-g={g.k} aria-pressed={f.iso.includes(g.k)} title={g.ad}
            onClick={() => { degis({ iso: f.iso.includes(g.k) ? f.iso.filter((x) => x !== g.k) : [...f.iso, g.k] }); }}>{g.k} <span className="tc-tkm-ref-iso-ad">{g.ad}</span></button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="tc-tkm-yigin">
      <SayfaBasligi baslik="Takım kütüphanesi" simge="takim" />
      <p className="tc-tkm-soluk">
        Referans katalog: {katalog.length} takım. CNC Kurulum kütüphanesi ve normlara göre ölçü serileri; stok kartı olanlar ayrıca işaretli.
      </p>
      <Kart baslik="Süzgeçler" simge="search" baslikEki={<span className="tc-tkm-soluk">{liste.length} takım</span>}>{suzgecler}</Kart>
      <div className="tc-tkm-ref-izgara">
        <div className="tc-tkm-ref-liste">
          {genis
            ? (
              <Tablo
                etiket="Takım kütüphanesi" kip="kaydir" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(r) => r.kimlik}
                satirSec={(r) => { seciliYaz(r.kimlik); }} bosMesaj="Bu süzgeçte takım yok."
                sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: liste.length, degistir: sayfaYaz }}
              />
            )
            : gorunen.length === 0 ? <p className="tc-tkm-bos">Bu süzgeçte takım yok.</p> : (
              <KompaktListe
                etiket="Takım kütüphanesi" satirlar={gorunen} satirAnahtari={(r) => r.kimlik}
                baslik={(r) => <button type="button" className="tc-tkm-kompakt-dugme" onClick={() => { seciliYaz(r.kimlik); }}>{r.ad}</button>}
                sag={(r) => olcu(r.cap) ?? ''}
                alt={(r) => [r.takimMalzemesi, r.kaplama, r.norm].join(' · ')}
                ek={(r) => <><IsoCipleri gruplar={r.isoGruplari} /><DurumRozeti takim={kartlar.get(r.kimlik) ?? null} /></>}
              />
            )}
          {!genis && liste.length > SAYFA_BOYU && (
            <div className="tc-tkm-eylemler">
              <Dugme simge="chev-left" disabled={sayfa === 1} onClick={() => { sayfaYaz(sayfa - 1); }}>Önceki</Dugme>
              <Dugme simge="chev-right" disabled={sayfa * SAYFA_BOYU >= liste.length} onClick={() => { sayfaYaz(sayfa + 1); }}>Sonraki</Dugme>
            </div>
          )}
        </div>
        {genis && secili && (
          <aside className="tc-tkm-ref-yan" aria-label="Takım ayrıntısı">
            <Kart baslik={secili.ad}><Ayrinti r={secili} takim={kartlar.get(secili.kimlik) ?? null} kartAc={kartAcFn(secili)} /></Kart>
          </aside>
        )}
      </div>
      {!genis && (
        <Pencere acik={secili !== null} kapat={() => { seciliYaz(null); }} baslik={secili?.ad ?? 'Takım'} tur="yan">
          {secili && <Ayrinti r={secili} takim={kartlar.get(secili.kimlik) ?? null} kartAc={kartAcFn(secili)} />}
        </Pencere>
      )}
      <KartAcPenceresi key={kartAcilacak?.anahtar ?? 'k'} satir={kartAcilacak} kapat={() => { kartAcilacakYaz(null); }} />
    </div>
  );
}
