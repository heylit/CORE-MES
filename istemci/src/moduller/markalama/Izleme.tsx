import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BirimAyrintisi, BirimDurumu, BirimlerCevabi, DurumGovdesi, DurumKomutu, MarkalamaBirimi } from '#paylasilan/sozlesme/markalama.ts';
import {
  CokSatir, Dugme, DurumKutusu, Kart, KodOkuyucu, Pencere, Rozet, Secim, Sekmeler, Tablo, useBildirim, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { BIRIM_DURUMLARI, DURUM_ADLARI, DURUM_TONLARI, GECERLI_KOMUTLAR, HURDA_YAZILMAMA_ADLARI, KOMUT_ADLARI, KOMUT_SIMGELERI, OLAY_ADLARI } from './adlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import { HurdaPenceresi } from './HurdaPenceresi.tsx';
import { MarkalananMalzemeler } from './MarkalananMalzemeler.tsx';
import './markalama.css';

type ListeBirimi = BirimlerCevabi['birimler'][number];
const SUTUNLAR: readonly Sutun<ListeBirimi>[] = [
  { anahtar: 'seri', baslik: 'Seri no', mono: true, kirilmaz: true, hucre: (b) => b.seriNo },
  { anahtar: 'durum', baslik: 'Durum', hucre: (b) => <Rozet ton={DURUM_TONLARI[b.durum]}>{DURUM_ADLARI[b.durum]}</Rozet> },
  { anahtar: 'zaman', baslik: 'Markalandı', hucre: (b) => <span className="tc-mrk-yigin"><span>{zamanMetni(b.zaman)}</span><span>{b.markalayan ?? '—'}</span></span> },
  { anahtar: 'lot', baslik: 'Rev ve üretim lotu', hucre: (b) => <span className="tc-mrk-yigin">{b.revizyon !== null && <span>Rev {b.revizyon}</span>}<span className="mono">{b.uretimLotlari.length === 0 ? 'Lotsuz' : b.uretimLotlari.join(', ')}</span></span> },
  { anahtar: 'aciklama', baslik: 'Açıklama', hucre: (b) => b.aciklama ?? '—' },
];

type DigerKomut = Exclude<DurumKomutu, 'hurda'>;

function KomutPenceresi({ birim, komut, kapat }: { birim: BirimAyrintisi; komut: DigerKomut; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [aciklama, aciklamaYaz] = useState('');
  const gonder = useMutation({
    mutationFn: () => api.post<MarkalamaBirimi>(
      `/markalama/birimler/${birim.id}/durum`, { komut, aciklama: aciklama.trim() === '' ? null : aciklama.trim(), surum: birim.surum } satisfies DurumGovdesi),
    onSuccess: async (b) => {
      await istemci.invalidateQueries({ queryKey: anahtarlar.kok });
      bildir('tamam', `${b.seriNo}: ${DURUM_ADLARI[b.durum]}`);
      kapat();
    },
  });
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={`${birim.seriNo} · ${KOMUT_ADLARI[komut]}`}
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge={KOMUT_SIMGELERI[komut]} yukleniyor={gonder.isPending} onClick={() => gonder.mutate()}>{KOMUT_ADLARI[komut]}</Dugme>
        </>
      )}
    >
      <div className="tc-mrk-form">
        <CokSatir etiket="Açıklama" maxLength={300} value={aciklama} onChange={(o) => aciklamaYaz(o.target.value)} />
        {gonder.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(gonder.error, 'Durum değiştirilemedi')}</p>}
      </div>
    </Pencere>
  );
}

// Eski kayıtta hurdanın emirdeki yeri bilinmez.
function hurdaYeri(b: BirimAyrintisi): string {
  if (b.hurda === null) return 'Bilinmiyor (eski kayıt)';
  if (b.hurda.yazilmamaNedeni !== null) return `Emre yazılmadı: ${HURDA_YAZILMAMA_ADLARI[b.hurda.yazilmamaNedeni]}`;
  return [b.hurda.opNo === null ? 'Emre yazıldı' : `OP ${String(b.hurda.opNo)}`, b.hurda.ayniSeriNo && `${b.hurda.ayniSeriNo} ile aynı parça`].filter(Boolean).join(' · ');
}

function BirimKarti({ id, yazabilir }: { id: number; yazabilir: boolean }) {
  const [komut, komutYaz] = useState<DurumKomutu | null>(null);
  const q = useQuery({ queryKey: anahtarlar.birim(id), queryFn: () => api.get<BirimAyrintisi>(`/markalama/birimler/${id}`) });
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Birim okunamadı')} />;
  const b = q.data;
  return (
    <Kart baslik={b.seriNo} simge="tag" sag={<Rozet ton={DURUM_TONLARI[b.durum]}>{DURUM_ADLARI[b.durum]}</Rozet>}>
      <dl className="tc-mrk-bilgi">
        <dt>Üretim emri</dt><dd className="mono">{b.emirNo ?? `#${b.uretimEmriId}`}</dd>
        <dt>Markalandı</dt><dd>{zamanMetni(b.zaman)}</dd>
        <dt>Doğrulama</dt><dd>{b.dogrulamaZamani === null ? 'Okutulmadı' : zamanMetni(b.dogrulamaZamani)}</dd>
        {b.durum === 'hurda' && <><dt>Emrin hurdası</dt><dd>{hurdaYeri(b)}</dd></>}
      </dl>
      <h3 className="tc-mrk-bolum">Geçmiş</h3>
      <ol className="tc-mrk-gecmis">
        {b.olaylar.map((o) => (
          <li key={o.id}>
            <b>{OLAY_ADLARI[o.olay]}</b>
            <span className="tc-mrk-ipucu">{[zamanMetni(o.zaman), o.kisiAd].filter(Boolean).join(' · ')}</span>
            {o.hurdaNedeni && <span>Neden: {o.hurdaNedeni}</span>}
            {o.aciklama && <span>{o.aciklama}</span>}
          </li>
        ))}
      </ol>
      {yazabilir && GECERLI_KOMUTLAR[b.durum].length > 0 && (
        <div className="tc-mrk-eylemler">
          {GECERLI_KOMUTLAR[b.durum].map((k) => (
            <Dugme key={k} tur={k === 'hurda' ? 'tehlike' : k === 'kabul' ? 'birincil' : 'ikincil'} simge={KOMUT_SIMGELERI[k]} onClick={() => komutYaz(k)}>
              {KOMUT_ADLARI[k]}
            </Dugme>
          ))}
        </div>
      )}
      {komut === 'hurda' && <HurdaPenceresi birim={b} kapat={() => komutYaz(null)} />}
      {komut !== null && komut !== 'hurda' && <KomutPenceresi birim={b} komut={komut} kapat={() => komutYaz(null)} />}
    </Kart>
  );
}

export function Izleme() {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('markalama.durum-yaz') === true;
  // Genel aramadan gelen seri adresle açılır (`?seri=`); sayfa açıkken yeni arama da aynı yoldan gelir.
  const [adres] = useSearchParams();
  const adrestekiSeri = adres.get('seri');
  const [seri, seriYaz] = useState<string | null>(adrestekiSeri);
  const [durum, durumYaz] = useState<BirimDurumu | ''>('');
  const [emirId, emirIdYaz] = useState<number | null>(null);
  // Genel aramadan seriyle gelen sayfa Seriler'de açılır; öteki açılış markalanan malzemelerdir.
  const [gorunum, gorunumYaz] = useState<'malzemeler' | 'seriler'>(adrestekiSeri === null ? 'malzemeler' : 'seriler');
  const [secili, seciliYaz] = useState<number | null>(null);
  useEffect(() => {
    if (adrestekiSeri === null) return;
    seriYaz(adrestekiSeri);
    seciliYaz(null);
    gorunumYaz('seriler');
  }, [adrestekiSeri]);
  const sorgu = new URLSearchParams();
  if (seri !== null) sorgu.set('seriNo', seri);
  if (durum !== '') sorgu.set('durum', durum);
  if (emirId !== null) sorgu.set('emirId', String(emirId));
  const liste = useQuery({
    queryKey: anahtarlar.birimler(sorgu.toString()),
    queryFn: () => api.get<BirimlerCevabi>(`/markalama/birimler${sorgu.toString() === '' ? '' : `?${sorgu.toString()}`}`),
    // Seri listesi yalnız Seriler sekmesinde okunur; açılış sekmesi bu isteği atmaz.
    enabled: gorunum === 'seriler',
  });
  // Okutulan tam numara listede önde gelir; tek sonuç ya da tam eşleşme doğrudan açılır.
  const ilk = liste.data?.birimler[0];
  const tek = seri !== null && ilk !== undefined && (liste.data?.birimler.length === 1 || ilk.seriNo.toUpperCase() === seri.toUpperCase()) ? ilk.id : null;
  const gosterilen = secili ?? tek;
  return (
    <div className="tc-mrk-sayfa">
      <Sekmeler
        etiket="Seri izleme görünümü" secili={gorunum} sec={gorunumYaz}
        sekmeler={[{ anahtar: 'malzemeler', baslik: 'Malzemeler', simge: 'tag' }, { anahtar: 'seriler', baslik: 'Seriler', simge: 'scan' }]}
      />
      {gorunum === 'malzemeler' && <MarkalananMalzemeler serileriGoster={(id) => { emirIdYaz(id); seriYaz(null); seciliYaz(null); gorunumYaz('seriler'); }} />}
      {gorunum === 'seriler' && (<>
      <Kart baslik="Seri izleme" simge="scan">
        <div className="tc-mrk-form">
          <KodOkuyucu sik okundu={(kod) => { seriYaz(kod); seciliYaz(null); }} ipucu="Parçadaki seri no ya da kodu okutun; numaranın bir parçası da yazılabilir" dokunmatikteOdakYok />
          <div className="tc-mrk-satir">
            <Secim
              etiket="Durum"
              secenekler={BIRIM_DURUMLARI.map((d) => ({ deger: d, baslik: DURUM_ADLARI[d] }))}
              bosSecenek="Hepsi"
              value={durum}
              onChange={(o) => { durumYaz(o.target.value as BirimDurumu | ''); seciliYaz(null); }}
            />
            {seri !== null && <Dugme simge="x" onClick={() => { seriYaz(null); seciliYaz(null); }}>Aramayı temizle ({seri})</Dugme>}
            {emirId !== null && <Dugme simge="x" onClick={() => { emirIdYaz(null); seciliYaz(null); }}>Emir süzgecini kaldır</Dugme>}
          </div>
        </div>
        {liste.isPending && <DurumKutusu durum="yukleniyor" />}
        {liste.isError && <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />}
        {liste.data && (
          <Tablo
            etiket="Markalı birimler"
            sutunlar={SUTUNLAR}
            satirlar={liste.data.birimler}
            satirAnahtari={(b) => b.id}
            satirSec={(b) => seciliYaz(b.id)}
            bosMesaj={seri !== null ? 'Bu numarayı içeren markalı birim yok' : 'Markalı birim yok'}
          />
        )}
      </Kart>
      {gosterilen !== null && <BirimKarti key={gosterilen} id={gosterilen} yazabilir={yazabilir} />}
      </>)}
    </div>
  );
}
