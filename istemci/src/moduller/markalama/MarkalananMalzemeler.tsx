import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import type { MarkalananMalzeme, MarkalananMalzemelerCevabi } from '#paylasilan/sozlesme/markalama.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { AramaKutusu, Dugme, DurumKutusu, Kart, Rozet, Secim, Tablo, useBildirim, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir, type CsvDegeri } from '../../ortak/veri/csv.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { DONEM_ADLARI, MARKALAMA_DONEMLERI, SEVK_DURUM_ADLARI, SEVK_SUZGECLERI, SEVK_DURUM_TONLARI, SEVK_SUZGEC_ADLARI, sevkOzeti } from './adlar.ts';
import { anahtarlar } from './anahtarlar.ts';

const SAYFA_BOYU = 50;
const AKTARMA_SAYFASI = 200;
const yok = (m: string | null | undefined): string => (m == null || m === '' ? '—' : m);
const gunu = (zaman: string): string => tarihMetni(tesisGunu(Date.parse(zaman)));

function toplam(m: MarkalananMalzeme): number {
  return m.sayilar.saglam + m.sayilar.red + m.sayilar.rework + m.sayilar.hurda;
}
const lotAdi = (l: MarkalananMalzeme['lotlar'][number]): string => l.lotNo ?? l.tedarikciPartiNo ?? l.dokumNo ?? 'Lotsuz';
// Boş hücre nedenini söyler: emre çıkış yapılmamış ya da çıkan malzemenin lotu yok.
function lotMetni(m: MarkalananMalzeme): string {
  const ilk = m.lotlar[0];
  if (ilk === undefined) return 'Çıkış yok';
  const ad = lotAdi(ilk);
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
        <span>{[m.revizyon === null ? null : `Rev ${m.revizyon}`, m.uretimLotlari.length === 0 ? null : `Lot ${m.uretimLotlari.join(', ')}`].filter(Boolean).join(' · ')}</span>
        <span>{[`Markalandı ${gunu(m.ilkZaman)}`, ...m.yapanlar].join(' · ')}</span>
      </span>
    ),
  },
  { anahtar: 'sevk', baslik: 'Sevk', hucre: (m) => <SevkHucresi m={m} /> },
  {
    anahtar: 'seri', baslik: 'Seri aralığı', sirala: true, kartTamSatir: true,
    hucre: (m) => (
      <span className="tc-mrk-yigin mono tc-mrk-kirilmaz">
        <span>{m.ilkSeri}</span>
        {m.sonSeri !== m.ilkSeri && <span>{m.sonSeri}</span>}
        {m.kesintili && <span>kesintili</span>}
      </span>
    ),
  },
  {
    anahtar: 'adet', baslik: 'Adet', sirala: true, hizala: 'sag', kirilmaz: true,
    hucre: (m) => {
      const sorun = [m.sayilar.red + m.sayilar.rework > 0 ? `${String(m.sayilar.red + m.sayilar.rework)} red` : null, m.sayilar.hurda > 0 ? `${String(m.sayilar.hurda)} hurda` : null].filter(Boolean);
      return <span className="tc-mrk-yigin"><b>{m.sayilar.saglam} / {toplam(m)}</b>{sorun.length > 0 && <span>{sorun.join(' · ')}</span>}</span>;
    },
  },
  { anahtar: 'lot', baslik: 'Hammadde lotu', mono: true, hucre: lotMetni },
];

// Dışa aktarma şirketin takip listesinin alanlarını taşır; bilinmeyen alan "—" yazılır, boş bırakılmaz.
const AKTARMA: readonly [string, (m: MarkalananMalzeme) => CsvDegeri][] = [
  ['Emir no', (m) => m.emirNo ?? `#${String(m.uretimEmriId)}`],
  ['Firma', (m) => yok([...new Set(m.sevkler.flatMap((x) => (x.firmaAdi === null ? [] : [x.firmaAdi])))].join(', '))],
  ['Parça tanımı', (m) => yok(m.malzemeAd)],
  ['Parça no', (m) => yok(m.malzemeKod)],
  ['Revizyon', (m) => yok(m.revizyon)],
  ['Kafile (üretim lotu)', (m) => yok(m.uretimLotlari.join(', '))],
  ['İlk seri no', (m) => m.ilkSeri],
  ['Son seri no', (m) => m.sonSeri],
  ['Adet', toplam],
  ['Sağlam', (m) => m.sayilar.saglam],
  ['Red ve rework', (m) => m.sayilar.red + m.sayilar.rework],
  ['Hurda', (m) => m.sayilar.hurda],
  ['Sonraki numara', (m) => yok(m.sonrakiSeri)],
  ['Başlama', (m) => gunu(m.ilkZaman)],
  ['Bitiş', (m) => gunu(m.sonZaman)],
  ['Yapan', (m) => yok(m.yapanlar.join(', '))],
  ['Hammadde lotu', (m) => (m.lotlar.length === 0 ? 'Çıkış yok' : m.lotlar.map(lotAdi).join(', '))],
  ['Açıklama', (m) => yok([m.kesintili ? 'Aralık kesintili' : null, ...m.aciklamalar].filter((x) => x !== null).join(' | '))],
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
                <b className="mono">{l.lotNo ?? 'Lotsuz'}</b>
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
                <span>{[s.firmaAdi ?? '—', tarihMetni(s.tarih), s.adet === null ? null : `${s.adet} adet`, s.isId === null ? (s.bizimArac === true ? 'Bizim araç' : 'Firma aldı') : `Sevk #${String(s.isId)}`].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        )}
        {m.sevkler.length > 1 && <p className="tc-mrk-ipucu">Parçalar birden çok sevkiyata bölündü; hangi seri hangi sevkiyatta, tutulmaz.</p>}
      </section>
      <section aria-label="Takip bilgileri">
        <h3 className="tc-mrk-alt-baslik">Takip bilgileri</h3>
        <dl className="tc-mrk-bilgi">
          <dt>Sonraki numara</dt><dd className="mono">{yok(m.sonrakiSeri)}</dd>
          <dt>Başlama</dt><dd>{zamanMetni(m.ilkZaman)}</dd>
          <dt>Bitiş</dt><dd>{zamanMetni(m.sonZaman)}</dd>
          <dt>Yapan</dt><dd>{yok(m.yapanlar.join(', '))}</dd>
          <dt>Açıklama</dt><dd>{yok(m.aciklamalar.join(' · '))}</dd>
        </dl>
      </section>
      <div className="tc-mrk-eylemler">
        <Dugme simge="list" onClick={() => serileriGoster(m.uretimEmriId)}>Serileri göster</Dugme>
      </div>
    </div>
  );
}

export function MarkalananMalzemeler({ serileriGoster }: { serileriGoster: (emirId: number) => void }) {
  const [metin, metinYaz] = useAdresAramasi();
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
  const { bildir } = useBildirim();
  // Süzülen satırların hepsi aktarılır, yalnız ekrandaki sayfa değil.
  const aktar = useMutation({
    mutationFn: async () => {
      const hepsi: MarkalananMalzeme[] = [];
      for (let s = 1; ; s += 1) {
        const p = new URLSearchParams(q);
        p.set('sayfa', String(s));
        p.set('sayfaBoyu', String(AKTARMA_SAYFASI));
        const c = await api.get<MarkalananMalzemelerCevabi>(`/markalama/markalanan-malzemeler?${p.toString()}`);
        hepsi.push(...c.satirlar);
        if (c.satirlar.length < AKTARMA_SAYFASI || hepsi.length >= (c.toplam ?? 0)) return { hepsi, sinirli: c.toplamSinirli === true };
      }
    },
    onSuccess: ({ hepsi, sinirli }) => {
      csvIndir('markalama-takip-listesi', AKTARMA.map(([ad]) => ad), hepsi.map((m) => AKTARMA.map(([, deger]) => deger(m))));
      if (sinirli) bildir('uyari', `En yeni ${String(hepsi.length)} satır aktarıldı; eskileri için dönemi daraltın.`);
    },
    onError: (h) => bildir('hata', hataIletisi(h, 'Liste aktarılamadı')),
  });
  return (
    <Kart
      baslik="Markalanan malzemeler" simge="tag"
      sag={<Dugme simge="download" yukleniyor={aktar.isPending} disabled={(liste.data?.toplam ?? 0) === 0} onClick={() => aktar.mutate()}>Listeyi aktar</Dugme>}
    >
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
