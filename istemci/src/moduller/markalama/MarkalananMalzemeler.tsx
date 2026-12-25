import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { MarkalananMalzeme, MarkalananMalzemelerCevabi } from '#paylasilan/sozlesme/markalama.ts';
import { AramaKutusu, Dugme, DurumKutusu, Kart, Rozet, Secim, Tablo, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { api } from '../../ortak/veri/api.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { DONEM_ADLARI, MARKALAMA_DONEMLERI, SEVK_DURUM_ADLARI, SEVK_SUZGECLERI, SEVK_DURUM_TONLARI, SEVK_SUZGEC_ADLARI, sevkOzeti } from './adlar.ts';
import { anahtarlar } from './anahtarlar.ts';

const SAYFA_BOYU = 50;

function seriAraligi(m: MarkalananMalzeme): string {
  return m.ilkSeri === m.sonSeri ? m.ilkSeri : `${m.ilkSeri} – ${m.sonSeri}`;
}
function toplam(m: MarkalananMalzeme): number {
  return m.sayilar.saglam + m.sayilar.red + m.sayilar.rework + m.sayilar.hurda;
}
function lotMetni(m: MarkalananMalzeme): string {
  const ilk = m.lotlar[0];
  if (ilk === undefined) return '—';
  const ad = ilk.lotNo ?? ilk.tedarikciPartiNo ?? ilk.dokumNo ?? '—';
  return m.lotlar.length > 1 ? `${ad} +${String(m.lotlar.length - 1)}` : ad;
}

function SevkHucresi({ m }: { m: MarkalananMalzeme }) {
  const o = sevkOzeti(m.sevkler);
  if (o === null) return <span className="tc-mrk-kirilmaz"><Rozet ton="pasif">Sevk edilmedi</Rozet></span>;
  return (
    <span className="tc-mrk-yigin">
      <span className="tc-mrk-kirilmaz"><Rozet ton={SEVK_DURUM_TONLARI[o.durum]}>{o.sayi > 1 ? `${String(o.sayi)} sevk` : SEVK_DURUM_ADLARI[o.durum]}</Rozet></span>
      <span className="tc-mrk-ipucu">{[o.firma, tarihMetni(o.tarih)].filter(Boolean).join(' · ')}</span>
    </span>
  );
}

const SUTUNLAR: readonly Sutun<MarkalananMalzeme>[] = [
  {
    anahtar: 'emir', baslik: 'Emir ve malzeme', sirala: true, kartTamSatir: true,
    hucre: (m) => (
      <span className="tc-mrk-yigin">
        <b className="mono tc-mrk-kirilmaz">{m.emirNo ?? `#${String(m.uretimEmriId)}`}</b>
        <span>{[m.malzemeKod ?? `#${String(m.malzemeId)}`, m.malzemeAd].filter(Boolean).join(' · ')}</span>
        <span>Markalandı {tarihMetni(m.ilkZaman.slice(0, 10))}</span>
      </span>
    ),
    csv: (m) => [m.emirNo ?? String(m.uretimEmriId), m.malzemeKod, m.malzemeAd].filter(Boolean).join(' '),
  },
  { anahtar: 'sevk', baslik: 'Sevk', hucre: (m) => <SevkHucresi m={m} />, csv: (m) => sevkOzeti(m.sevkler)?.firma ?? '' },
  {
    anahtar: 'seri', baslik: 'Seri aralığı', sirala: true, kartTamSatir: true,
    hucre: (m) => (
      <span className="tc-mrk-yigin mono tc-mrk-kirilmaz">
        <span>{m.ilkSeri}</span>
        {m.sonSeri !== m.ilkSeri && <span>{m.sonSeri}</span>}
        {m.kesintili && <span>kesintili</span>}
      </span>
    ),
    csv: seriAraligi,
  },
  {
    anahtar: 'adet', baslik: 'Adet', sirala: true, hizala: 'sag', kirilmaz: true,
    hucre: (m) => {
      const sorun = [m.sayilar.red + m.sayilar.rework > 0 ? `${String(m.sayilar.red + m.sayilar.rework)} red` : null, m.sayilar.hurda > 0 ? `${String(m.sayilar.hurda)} hurda` : null].filter(Boolean);
      return <span className="tc-mrk-yigin"><b>{m.sayilar.saglam} / {toplam(m)}</b>{sorun.length > 0 && <span>{sorun.join(' · ')}</span>}</span>;
    },
    csv: (m) => `${String(m.sayilar.saglam)}/${String(toplam(m))}`,
  },
  { anahtar: 'lot', baslik: 'Hammadde lotu', mono: true, hucre: lotMetni },
];

// Satırın altında: emrin bütün lotları ve sevkleri. Seriler tek tek "Serileri göster" ile alttaki seri listesinde açılır.
function Ayrinti({ m, serileriGoster }: { m: MarkalananMalzeme; serileriGoster: (emirId: number) => void }) {
  return (
    <div className="tc-mrk-ayrinti">
      <section aria-label="Hammadde lotları">
        <h3 className="tc-mrk-alt-baslik">Hammadde lotları</h3>
        {m.lotlar.length === 0 ? <p className="tc-mrk-ipucu">Bu emre hammadde çıkışı yok.</p> : (
          <ul className="tc-mrk-liste">
            {m.lotlar.map((l, i) => (
              <li key={`${l.lotNo ?? ''}-${String(i)}`}>
                <b className="mono">{l.lotNo ?? '—'}</b>
                <span className="tc-mrk-ipucu">{[l.malzemeKod, l.tedarikciPartiNo && `Tedarikçi parti ${l.tedarikciPartiNo}`, l.dokumNo && `Döküm ${l.dokumNo}`, l.miktar].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Sevkler">
        <h3 className="tc-mrk-alt-baslik">Sevkler</h3>
        {m.sevkler.length === 0 ? <p className="tc-mrk-ipucu">Henüz sevk edilmedi.</p> : (
          <ul className="tc-mrk-liste">
            {m.sevkler.map((s) => (
              <li key={s.kalemId}>
                <Rozet ton={SEVK_DURUM_TONLARI[s.durum]}>{SEVK_DURUM_ADLARI[s.durum]}</Rozet>
                <span>{[s.firmaAdi ?? '—', tarihMetni(s.tarih), s.adet === null ? null : `${s.adet} adet`, s.isId === null ? 'Firma aldı' : `Sevk #${String(s.isId)}`].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
        {m.sevkler.length > 1 && <p className="tc-mrk-ipucu">Parçalar birden çok sevkiyata bölündü; hangi seri hangi sevkiyatta, tutulmaz.</p>}
      </section>
      <p className="tc-mrk-ipucu">Markalama {zamanMetni(m.ilkZaman)} – {zamanMetni(m.sonZaman)}</p>
      <div className="tc-mrk-eylemler">
        <Dugme simge="list" onClick={() => serileriGoster(m.uretimEmriId)}>Serileri göster</Dugme>
      </div>
    </div>
  );
}

export function MarkalananMalzemeler({ serileriGoster }: { serileriGoster: (emirId: number) => void }) {
  const [metin, metinYaz] = useState('');
  const [donem, donemYaz] = useState<(typeof MARKALAMA_DONEMLERI)[number]>('30');
  const [sevk, sevkYaz] = useState<(typeof SEVK_SUZGECLERI)[number]>('hepsi');
  const [sayfa, sayfaYaz] = useState(1);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  // Telefonda kayıt kartı; daha genişte sığmayan tablo kart kipine geçer (768'de sütunlar kesilmesin).
  const telefon = useTelefon();
  const q = new URLSearchParams({ donem, sevk, sayfa: String(sayfa), sayfaBoyu: String(SAYFA_BOYU) });
  if (metin.trim() !== '') q.set('metin', metin.trim());
  if (siralama !== null) { q.set('sirala', siralama.alan); q.set('yon', siralama.yon); }
  const liste = useQuery({
    queryKey: anahtarlar.markalananMalzemeler(q.toString()),
    queryFn: () => api.get<MarkalananMalzemelerCevabi>(`/markalama/markalanan-malzemeler?${q.toString()}`),
    placeholderData: keepPreviousData,
  });
  return (
    <Kart baslik="Markalanan malzemeler" simge="tag">
      <div className="tc-mrk-satir">
        <AramaKutusu etiket="Emir ya da seri no" deger={metin} degistir={(d) => { metinYaz(d); sayfaYaz(1); }} />
        <Secim
          etiket="Dönem" value={donem}
          secenekler={MARKALAMA_DONEMLERI.map((d) => ({ deger: d, baslik: DONEM_ADLARI[d] }))}
          onChange={(o) => { donemYaz(o.target.value as typeof donem); sayfaYaz(1); }}
        />
        <Secim
          etiket="Sevk" value={sevk}
          secenekler={SEVK_SUZGECLERI.map((d) => ({ deger: d, baslik: SEVK_SUZGEC_ADLARI[d] }))}
          onChange={(o) => { sevkYaz(o.target.value as typeof sevk); sayfaYaz(1); }}
        />
      </div>
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />}
      {liste.data && (
        <Tablo
          etiket="Markalanan malzemeler" kip={telefon ? 'kayit' : 'uyarlanir'} sutunlar={SUTUNLAR} satirlar={liste.data.satirlar}
          satirAnahtari={(m) => `${String(m.uretimEmriId)}-${String(m.tanimId)}`}
          ayrinti={(m) => <Ayrinti m={m} serileriGoster={serileriGoster} />}
          bosMesaj="Bu süzgeçte markalanan malzeme yok"
          mesgul={liste.isPlaceholderData}
          siralama={siralama} siralamaDegistir={(s) => { siralamaYaz(s); sayfaYaz(1); }}
          sayfalama={{ sayfa: liste.data.sayfa, sayfaBoyu: liste.data.sayfaBoyu, toplam: liste.data.toplam, degistir: sayfaYaz, etiket: 'Markalanan malzeme sayfaları' }}
        />
      )}
    </Kart>
  );
}
