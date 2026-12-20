import { useQuery } from '@tanstack/react-query';
import { Navigate, useSearchParams } from 'react-router-dom';
import type { AdimDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Kart, Rozet } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { adimDurumuUcu } from './adim-durumu.ts';
import { gecikti } from './adim-tablosu.ts';
import { AdimTablosu } from './AdimTablosu.tsx';
import { AdimMatrisi } from './AdimMatrisi.tsx';
import { EmreOzelSablon } from './EmreOzelSablon.tsx';
import { gorunumOku } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { DURUM_ETIKETI } from './gorunum.ts';
import './uretim-emirleri.css';
import './adim-durumu.css';

function Cubuk({ yuzde, etiket }: { yuzde: number; etiket: string }) {
  return (
    <span className="tc-emir-ilerleme-cubuk">
      <progress max={100} value={yuzde} aria-label={`${etiket} yüzde ${String(yuzde)}`} />
      <b>%{yuzde}</b>
    </span>
  );
}

// Adım Durumu (2893, tasarım 2955, 3581, 3738): bütün açık emirler tek matriste (satır emir, sütun OP; Durum ve Hazırlık mercekleri, hücre paneli).
// Tek emrin adım tablosu ve emre özel fark `?emir=` adresiyle açılır (matristeki panelin "Emri aç"ı); statüyü sunucu türetir, elle işlemler
// ayrıntıda ve yetkilidir. 4626: ayrı sayfa değil, Üretim Emirleri'nin "Adım durumu" sekmesidir; eski /adim-durumu adresi oraya gider.
// 4627: hazırlık şablonu Üretim Emirleri › Hazırlık listesi'nin Şablon sekmesindedir; eski `?gorunum=sablon` adresi oraya gider.
export const SABLON_ADRESI = '/uretim-emirleri/hazirlik-listesi?sekme=sablon';
export function AdimDurumuSekmesi() {
  const [adres, adresYaz] = useSearchParams();
  const emir = Number(adres.get('emir')) || null;
  const geri = () => { adresYaz((a) => { const y = new URLSearchParams(a); y.delete('emir'); return y; }, { replace: true }); };
  return <div className="tc-ad-kok">{emir === null ? <AdimMatrisi /> : <EmrinAdimDurumu id={emir} geri={geri} />}</div>;
}

export function AdimDurumu() {
  const [adres] = useSearchParams();
  if (gorunumOku(adres.get('gorunum')) === 'sablon') return <Navigate replace to={SABLON_ADRESI} />;
  const y = new URLSearchParams(adres);
  y.set('gorunum', 'adim-durumu');
  return <Navigate replace to={`/uretim-emirleri?${y.toString()}`} />;
}

function EmrinAdimDurumu({ id, geri }: { id: number; geri: () => void }) {
  const d = useQuery({ queryKey: anahtarlar.adimDurumu(id), queryFn: () => api.get<AdimDurumuCevabi>(adimDurumuUcu(id)) });
  const geriDugmesi = <Dugme simge="chev-left" className="tc-ad-geri" onClick={geri}>Matris</Dugme>;
  if (d.isPending) return <Kart>{geriDugmesi}<DurumKutusu durum="yukleniyor" /></Kart>;
  if (d.isError) return <Kart>{geriDugmesi}<DurumKutusu durum="hata" mesaj={hataIletisi(d.error, 'Adım durumu alınamadı.')} yenile={() => { void d.refetch(); }} /></Kart>;
  const v = d.data;
  return (
    <Kart baslik={v.emirNo} baslikEki={<Rozet ton="bilgi">{DURUM_ETIKETI[v.durum]}</Rozet>}>
      {geriDugmesi}
      <p className="tc-ad-ozet">
        <b>{v.urun.ad}</b> <span className="tc-emir-kod">{v.urun.kod}</span>
        <span>{v.adet} adet</span>
        {v.teslim !== null && <span className={gecikti(v.teslim) ? 'tc-ad-gec' : undefined}>teslim {tarihMetni(v.teslim)}{gecikti(v.teslim) ? ' · gecikti' : ''}</span>}
      </p>
      {v.rotaYuzde !== null && <Cubuk yuzde={v.rotaYuzde} etiket="Rota" />}
      <AdimTablosu emirId={id} />
      <EmreOzelSablon emirId={id} />
    </Kart>
  );
}
