// Taleplerim kalem kalemdir: satır talep değil kalemdir, talep no kalem adının altındadır. Fiyat, teklif ve tedarikçi bu ekranda yoktur
// (sözleşme zaten göndermez). Dar ekranda (1023 ve altı) tablo yatay kayar; kalem kartı olur.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Dugme, FiltreCipleri, Girdi, Rozet, Simge, Tablo, type FiltreCipi, type Sutun } from '../../../ortak/arayuz/index.ts';
import { GRUP_ADI, GRUP_SIRASI, NEREDE_ADIMLARI, kalemSatirlari, kalemSuzgeceUyar, miktarMetni, type KalemSatiri, type KalemSuzgeci, type NeredeGrubu } from './nerede.ts';
import { gunYaz } from './ortak.ts';

// Kalem tablosu 7 sütunludur; 1023 px ve altında (kabuğun dar ekran sınırı) sığmaz, kart olur. Ortak useTelefon 767'de kalır.
const KART_SORGUSU = '(max-width: 1023px)';
function useKartKipi(): boolean {
  const olc = () => typeof window.matchMedia === 'function' && window.matchMedia(KART_SORGUSU).matches;
  const [kart, kartYaz] = useState(olc);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const sorgu = window.matchMedia(KART_SORGUSU);
    const degisti = () => { kartYaz(sorgu.matches); };
    degisti();
    const dinler = typeof (sorgu as Partial<MediaQueryList>).addEventListener === 'function';
    if (dinler) sorgu.addEventListener('change', degisti);
    return () => { if (dinler) sorgu.removeEventListener('change', degisti); };
  }, []);
  return kart;
}

const GRUP_SIMGESI: Record<NeredeGrubu, 'alert' | 'cart' | 'truck' | 'check' | 'x'> = { sizde: 'alert', satin: 'cart', yolda: 'truck', geldi: 'check', iptal: 'x' };

function Noktalar({ n }: { n: KalemSatiri['n'] }) {
  if (n.sira === null) return <Rozet ton="pasif">İptal</Rozet>;
  const sira = n.sira;
  return (
    <span className="sa-nerede">
      <span className="sa-nerede-noktalar" role="img" aria-label={`${n.metin}: ${String(Math.min(sira + 1, NEREDE_ADIMLARI.length))} / ${String(NEREDE_ADIMLARI.length)}`}>
        {NEREDE_ADIMLARI.map((a, i) => <span key={a} title={a} data-durum={i < sira ? 'bitti' : i === sira ? 'simdi' : undefined} />)}
      </span>
      <b>{n.metin}</b>
    </span>
  );
}

function Beklenen({ n }: { n: KalemSatiri['n'] }) {
  if (n.beklenen === null) return <span className="sa-talep-not">—</span>;
  return (
    <span className="sa-talep-kalem-hucre">
      <span>{gunYaz(n.beklenen)}</span>
      {n.gecGun !== null && <span className="sa-talep-gecikti">+{n.gecGun} gün</span>}
      {n.pay > 1 && <span className="sa-talep-not" title="En geç payın günü">{n.pay} firmada</span>}
    </span>
  );
}

const bekleyenIzin = (k: KalemSatiri['k']) => (k.sartliAlternatifler ?? []).filter((a) => a.izin === null).length;
const istenenGun = (s: KalemSatiri) => s.k.ihtiyacTarihi ?? s.t.ihtiyacTarihi;
const miktarYaz = (k: KalemSatiri['k']) => (k.miktar === null ? '—' : `${miktarMetni(k.miktar)} ${k.birim}`);

function KalemAdi({ s }: { s: KalemSatiri }) {
  const izin = bekleyenIzin(s.k);
  const alt = [s.t.no, s.k.uygulananAd ? `işlenen ${s.k.uygulananAd}` : null, s.k.fasonAdim].filter(Boolean).join(' · ');
  return (
    <span className="sa-talep-baslik">
      <b>{s.k.ad}</b>
      <small>{alt}</small>
      {izin > 0 && <small className="sa-talep-uyari"><Simge ad="alert" boyut="k" /> {izin > 1 ? `${String(izin)} alternatif` : 'Alternatif'} onayınızda</small>}
    </span>
  );
}

function KalemKarti({ s, ayrinti }: { s: KalemSatiri; ayrinti: (t: Talebim) => ReactNode }) {
  const [acik, acikYaz] = useState(false);
  return (
    <li className="sa-kalem-kart">
      <KalemAdi s={s} />
      <span className="sa-kalem-miktar mono">{miktarYaz(s.k)}</span>
      <Noktalar n={s.n} />
      <span className="sa-kalem-alt">
        <span>istenen {gunYaz(istenenGun(s)) ?? '—'}</span>
        <span>beklenen <Beklenen n={s.n} /></span>
        {(s.k.uretimEmriNo ?? s.t.uretimEmriNo) && <span className="mono">emir {s.k.uretimEmriNo ?? s.t.uretimEmriNo}</span>}
      </span>
      <span className="sa-kalem-ayrinti-dugme">
        <Dugme simge={acik ? 'up' : 'down'} aria-expanded={acik} onClick={() => acikYaz((a) => !a)}>{acik ? 'Ayrıntıyı kapat' : 'Ayrıntı'}</Dugme>
      </span>
      {acik && <div className="sa-kalem-ayrinti">{ayrinti(s.t)}</div>}
    </li>
  );
}

export function TaleplerimKalemleri({ talepler, suzgec, suzgecYaz, ayrinti, yukleniyor = false }: {
  talepler: readonly Talebim[]; suzgec: KalemSuzgeci; suzgecYaz: (s: KalemSuzgeci) => void;
  // Satır (ya da telefonda kart) açılınca kalemin talebinin ayrıntısı; düzenleme ve alternatif onayı orada.
  ayrinti: (t: Talebim) => ReactNode; yukleniyor?: boolean;
}) {
  const [ara, araYaz] = useState('');
  const kartKipi = useKartKipi();
  const hepsi = useMemo(() => kalemSatirlari(talepler), [talepler]);
  const metin = ara.trim().toLocaleLowerCase('tr');
  const satirlar = useMemo(() => hepsi
    .filter((s) => kalemSuzgeceUyar(s.n, suzgec) && (metin === '' || [s.t.no, s.t.baslik, s.k.ad, s.k.uretimEmriNo ?? s.t.uretimEmriNo ?? ''].join(' ').toLocaleLowerCase('tr').includes(metin)))
    .sort((a, b) => GRUP_SIRASI.indexOf(a.n.grup) - GRUP_SIRASI.indexOf(b.n.grup) || (istenenGun(a) ?? '9').localeCompare(istenenGun(b) ?? '9')), [hepsi, suzgec, metin]);
  const say = (s: KalemSuzgeci) => hepsi.filter((x) => kalemSuzgeceUyar(x.n, s)).length;
  const secenekler: FiltreCipi<KalemSuzgeci>[] = [
    { deger: 'acik', baslik: `Açık ${String(say('acik'))}` },
    ...GRUP_SIRASI.map((g): FiltreCipi<KalemSuzgeci> => ({ deger: g, baslik: `${GRUP_ADI[g]} ${String(say(g))}` })),
    { deger: 'hepsi', baslik: `Hepsi ${String(say('hepsi'))}` },
  ];

  if (kartKipi) {
    return (
      <div className="sa-kalemler-kart">
        <div className="tc-tablo-arac">
          <div className="tc-tablo-arama"><Girdi etiket="Ara" type="search" placeholder="Kalem, talep no ya da emir no" value={ara} onChange={(e) => araYaz(e.target.value)} /></div>
          <FiltreCipleri etiket="Nerede" secenekler={secenekler} secili={suzgec} sec={suzgecYaz} />
        </div>
        {satirlar.length === 0 && <p className="sa-talep-not">Bu süzgeçle kalem yok.</p>}
        {GRUP_SIRASI.map((g) => {
          const l = satirlar.filter((s) => s.n.grup === g);
          if (l.length === 0) return null;
          return (
            <section key={g} className="sa-kalem-grup" data-grup={g}>
              <h3><Simge ad={GRUP_SIMGESI[g]} boyut="k" />{GRUP_ADI[g]} <span className="mono">{l.length}</span></h3>
              <ul className="sa-kalem-kartlar">{l.map((s) => <KalemKarti key={s.anahtar} s={s} ayrinti={ayrinti} />)}</ul>
            </section>
          );
        })}
      </div>
    );
  }

  const sutunlar: Sutun<KalemSatiri>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', kes: true, sabit: 'sol', csv: (s) => s.k.ad, hucre: (s) => <KalemAdi s={s} /> },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, kirilmaz: true, csv: (s) => (s.k.miktar === null ? null : `${s.k.miktar} ${s.k.birim}`), hucre: (s) => miktarYaz(s.k) },
    { anahtar: 'istenen', baslik: 'İstenen gün', kirilmaz: true, csv: (s) => istenenGun(s), hucre: (s) => gunYaz(istenenGun(s)) ?? '—' },
    { anahtar: 'nerede', baslik: 'Nerede', kirilmaz: true, csv: (s) => s.n.metin, hucre: (s) => <Noktalar n={s.n} /> },
    { anahtar: 'beklenen', baslik: 'Beklenen geliş', kirilmaz: true, csv: (s) => s.n.beklenen, hucre: (s) => <Beklenen n={s.n} /> },
    { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kirilmaz: true, bossaGizle: true, csv: (s) => s.k.uretimEmriNo ?? s.t.uretimEmriNo, hucre: (s) => s.k.uretimEmriNo ?? s.t.uretimEmriNo },
  ];
  return (
    <div className="sa-taleplerim">
      <Tablo
        etiket="Taleplerim kalemleri" kip="kaydir" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.anahtar} yukleniyor={yukleniyor}
        bosMesaj="Bu süzgeçle kalem yok." ayrinti={(s) => ayrinti(s.t)}
        serit={(s) => (s.n.grup === 'sizde' ? 'uyari' : s.n.gecGun !== null ? 'hata' : s.n.grup === 'iptal' ? 'pasif' : null)}
        grup={{ yol: (s) => [s.n.grup], baslik: (y) => GRUP_ADI[y[0] as NeredeGrubu], sayi: (y) => satirlar.filter((s) => s.n.grup === y[0]).length }}
        arac={{
          arama: { deger: ara, degistir: araYaz, yerTutucu: 'Kalem, talep no ya da emir no' },
          suzgec: { etiket: 'Nerede', secili: suzgec, sec: (d) => suzgecYaz(d as KalemSuzgeci), secenekler },
          csv: { ad: 'taleplerim-kalemler' },
        }}
      />
    </div>
  );
}
