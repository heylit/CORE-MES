import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DevreyeGeriAlGovdesi, DevreyeGeriAlmaOnizlemesi, DevreyeKaydi, DevreyeKayitlariCevabi } from '#paylasilan/sozlesme/smartes-devreye-alma.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, IsaretKutusu, Pencere, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { geriAlmaMetni, kayitKisileri, kayitSatirlari } from './devreye-alma.ts';
import { YOK, zamanMetni } from './gosterim.ts';
import './smartes.css';

const GEREKCE_AZAMI = 200;
const satirlari = (k: DevreyeKaydi): string[] => [...(k.geriAlma === null ? [] : [geriAlmaMetni(k.geriAlma)]), ...kayitSatirlari(k)];
const SUTUNLAR: readonly Sutun<DevreyeKaydi>[] = [
  { anahtar: 'zaman', baslik: 'Devreye alındı', sabit: 'sol', kirilmaz: true, hucre: (k) => zamanMetni(k.zaman) },
  {
    anahtar: 'kisi', baslik: 'Kim', kartTamSatir: true, csv: (k) => kayitKisileri(k).join(' '),
    hucre: (k) => (k.onayli ? <span className="tc-gd-islem">{kayitKisileri(k).map((m) => <span key={m}>{m}</span>)}</span> : k.kisiAd ?? YOK),
  },
  { anahtar: 'gerekce', baslik: 'Gerekçe', kartTamSatir: true, hucre: (k) => k.gerekce },
  {
    anahtar: 'yazilan', baslik: 'Ne yazıldı', kartTamSatir: true, csv: (k) => satirlari(k).join(' '),
    hucre: (k) => (
      <span className="tc-gd-islem">
        {k.geriAlma !== null && <strong>{geriAlmaMetni(k.geriAlma)}</strong>}
        {kayitSatirlari(k).map((m) => <span key={m} className="tc-sm-not tc-sg-onarim-not">{m}</span>)}
      </span>
    ),
  },
];

// Geri alma penceresi: durduran neden basmadan önce yazar; engel varken geri al düğmesi çıkmaz.
function GeriAlPenceresi({ emirId, kapat }: { emirId: number; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [gerekce, gerekceYaz] = useState('');
  const [sayimOnayi, sayimOnayiYaz] = useState(false);
  const [hata, hataYaz] = useState<string | undefined>(undefined);
  const veri = useQuery({ queryKey: anahtarlar.devreyeGeriAlma(emirId), gcTime: 0, queryFn: () => api.get<DevreyeGeriAlmaOnizlemesi>(`/smartes/devreye-alma/${String(emirId)}/geri-alma`) });
  const d = veri.data;
  const geriAl = useKorumaliKomut<DevreyeGeriAlGovdesi, { id: number }>({
    gonder: (g, x) => api.post<{ id: number }>(`/smartes/devreye-alma/${String(emirId)}/geri-al`, g, x),
    // Adet ve stok başka ekranlarda da görünür.
    onSuccess: () => { bildir('tamam', 'Devreye alma geri alındı.'); kapat(); void istemci.invalidateQueries(); },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Geri alınamadı')); void veri.refetch(); },
  });
  const engelli = d === undefined || veri.isError || d.engeller.length > 0;
  const onayla = () => {
    if (d === undefined) return;
    if (gerekce.trim() === '') { hataYaz('Gerekçe yazın.'); return; }
    geriAl.mutate({ devreyeAlmaId: d.devreyeAlmaId, gerekce: gerekce.trim(), sayimOnayi });
  };
  return (
    <Pencere acik kapat={kapat} baslik="Devreye alma geri alınsın mı?" alt={(
      <>
        <Dugme onClick={kapat} disabled={geriAl.isPending} data-ilk-odak>{engelli ? 'Kapat' : 'Vazgeç'}</Dugme>
        {!engelli && <Dugme tur="tehlike" onClick={onayla} yukleniyor={geriAl.isPending} disabled={veri.isFetching || (d.sayilanlar.length > 0 && !sayimOnayi)}>Geri al</Dugme>}
      </>
    )}>
      <div className="tc-smartes">
        {veri.isPending && <DurumKutusu durum="yukleniyor" />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Geri alma bilgisi okunamadı')} yenile={() => { void veri.refetch(); }} />}
        {d !== undefined && !veri.isError && (d.engeller.length > 0 ? (
          <Bant ton="hata" rol="alert"><span className="tc-gd-islem"><strong>Şu an geri alınamaz.</strong>{d.engeller.map((m) => <span key={m}>{m}</span>)}</span></Bant>
        ) : (
          <>
            <p>{`${d.emirNo} emrinin son devreye almasında yazılan adet, hammadde, ara parça ve bitmiş parça hareketlerinin tümü geri alınır. Emir yeniden devreye alınabilir.`}</p>
            {d.uyarilar.map((m) => <Bant key={m} ton="uyari" rol="note">{m}</Bant>)}
            {d.sayilanlar.length > 0 && (
              <>
                <Bant ton="uyari" rol="note">
                  <span className="tc-gd-islem"><span>Dönecek malzeme devreye almadan sonra sayılmış; geri alınca stok sayımdan fazla görünebilir.</span>{d.sayilanlar.map((s) => <span key={s.malzeme}>{`${s.malzeme}: ${zamanMetni(s.sonSayim)}`}</span>)}</span>
                </Bant>
                <IsaretKutusu etiket="Malzemenin rafta olduğunu biliyorum" checked={sayimOnayi} onChange={(o) => { sayimOnayiYaz(o.target.checked); }} />
              </>
            )}
            <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={hata} onChange={(o) => { gerekceYaz(o.target.value); hataYaz(undefined); }} />
          </>
        ))}
      </div>
    </Pencere>
  );
}

// 4760: emrin geçmişindeki devreye almalar. Hiç yapılmamışsa bölüm çıkmaz. Yalnız geri alınmamış son devreye alma geri alınır.
export function DevreyeKayitlari({ emirId }: { emirId: number }) {
  const [acik, acikYaz] = useState(false);
  const yazabilir = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  const kayitlar = useQuery({ queryKey: anahtarlar.devreyeKayitlari(emirId), queryFn: () => api.get<DevreyeKayitlariCevabi>(`/smartes/devreye-alma/${String(emirId)}/kayitlar`) });
  if (kayitlar.isError) return <Bant ton="uyari">{hataIletisi(kayitlar.error, 'Devreye alma kayıtları okunamadı')}</Bant>;
  if (kayitlar.data === undefined || kayitlar.data.kayitlar.length === 0) return null;
  const satirlar = kayitlar.data.kayitlar;
  const son = yazabilir ? satirlar.find((k) => k.geriAlma === null)?.id : undefined;
  const sutunlar: readonly Sutun<DevreyeKaydi>[] = son === undefined ? SUTUNLAR : [...SUTUNLAR, {
    anahtar: 'islem', baslik: 'İşlem', kartTamSatir: true, csv: () => '', hucre: (k) => (k.id === son ? <Dugme simge="rotate" onClick={() => { acikYaz(true); }}>Geri al</Dugme> : YOK),
  }];
  return (
    <>
      <Tablo etiket="Devreye almalar" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(k) => k.id} />
      {acik && <GeriAlPenceresi emirId={emirId} kapat={() => { acikYaz(false); }} />}
    </>
  );
}
