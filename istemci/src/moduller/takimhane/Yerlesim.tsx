import { useMemo, useState } from 'react';
import type { AcikTeslim } from '#paylasilan/sozlesme/takimhane.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet, SayfaBasligi, Sekmeler } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { useTeslimPencereleri } from './Ekranlar.tsx';
import { sureMetni, uzunTeslim } from './envanter.ts';
import { adetMetni } from './gosterim.ts';
import { alanlar, iadeBekler, yerlesimSayilari, yerlesimSuz, type Alan, type YerlesimSuzgeci } from './yerlesim.ts';
import './takimhane.css';

// 4090 Yerleşim: her tezgâh ve kişi bir kart; üzerindeki takım ve aparat, ne zamandır orada, hangi emir. Uzun duran kırmızı, emri kapanmış
// takım "iade bekliyor". Satırdan Teslim al (takımhane çıkış-iade yetkisi); veri açık teslimlerden okunur, yeni yazma yoktur.
export function YerlesimSayfasi() {
  const yetki = useYetki();
  const yetkili = yetki.var('takimhane.cikis-iade');
  const t = useTeslimPencereleri(yetkili);
  const [suzgec, suzgecYaz] = useState<YerlesimSuzgeci>('hepsi');
  const [ara, araYaz] = useAdresAramasi();
  const tum = useMemo(() => alanlar(t.teslimler), [t.teslimler]);
  const gorunen = useMemo(() => yerlesimSuz(tum, suzgec, ara), [tum, suzgec, ara]);
  const simdi = new Date();

  if (t.teslimDurumu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (t.teslimDurumu.isError) return <DurumKutusu durum="hata" hata={t.teslimDurumu.error} mesaj="Yerleşim yüklenemedi." yenile={t.teslimDurumu.yenile} />;
  const sayi = yerlesimSayilari(t.teslimler);
  return (
    <div className="tc-tkm-yigin">
      <SayfaBasligi baslik="Yerleşim" simge="cpu" />
      {/* Sayı yalnız iş bekleyen sekmede (emri kapanmış, iade edilecek takım); ayrı sayı kartları telefonda ilk ekranı doldururdu. */}
      <Sekmeler
        etiket="Göster" secili={suzgec} sec={suzgecYaz}
        sekmeler={[
          { anahtar: 'hepsi', baslik: 'Tümü' },
          { anahtar: 'istasyon', baslik: 'Tezgâhta', simge: 'cpu' },
          { anahtar: 'kisi', baslik: 'Kişide', simge: 'user' },
          { anahtar: 'kapanan', baslik: 'İade bekleyen', simge: 'rotate', sayi: sayi.kapanan },
        ]}
      />
      <div className="tc-tkm-yer-arac">
        <Girdi etiket="Ara" placeholder="Tezgâh, kişi, emir ya da takım" value={ara} onChange={(e) => { araYaz(e.target.value); }} />
      </div>
      {gorunen.length === 0 ? (
        <Kart><p className="tc-tkm-bos">{tum.length === 0 ? 'Tezgâhta ya da kişide duran takım yok.' : 'Bu süzgeçte kayıt yok.'}</p></Kart>
      ) : (
        <div className="tc-tkm-yer-izgara">
          {gorunen.map((a) => <AlanKarti key={a.anahtar} alan={a} simdi={simdi} teslimAl={yetkili ? t.teslimAl : null} />)}
        </div>
      )}
      {t.pencereler}
    </div>
  );
}

function AlanKarti({ alan, simdi, teslimAl }: { alan: Alan; simdi: Date; teslimAl: ((t: AcikTeslim) => void) | null }) {
  const emirler = alan.emirler.length === 0 ? null : (
    <span className="tc-tkm-yer-emirler">
      {alan.emirler.map((e) => <Rozet key={e.id} ton={e.kapandi ? 'uyari' : 'bilgi'}>{e.kapandi ? `${e.no} kapandı` : e.no}</Rozet>)}
    </span>
  );
  return (
    <Kart baslik={alan.ad} simge={alan.tur === 'istasyon' ? 'cpu' : 'user'} baslikEki={emirler}>
      <ul className="tc-tkm-kritik" aria-label={`${alan.ad} üzerindekiler`}>
        {alan.teslimler.map((t) => {
          const sure = sureMetni(t.verildi, simdi);
          const uzun = uzunTeslim(t.verildi, simdi);
          return (
            <li key={`${String(t.konumKimligi)}-${String(t.kartKimlik)}`} className="tc-tkm-kritik-satir tc-tkm-yer-satir">
              <span className="tc-tkm-kritik-ad">
                <span>{t.ad}{t.adet > 1 && <span className="mono"> ×{adetMetni(t.adet)}</span>}</span>
                <span className="tc-tkm-soluk mono">{[t.kod, ...t.emirler.map((e) => e.no)].join(' · ')}</span>
              </span>
              <span className="tc-tkm-kritik-adet">
                {iadeBekler(t) && <Rozet ton="uyari">İade bekliyor</Rozet>}
                {sure !== null && (uzun ? <Rozet ton="hata">{sure}</Rozet> : <span className="tc-tkm-soluk">{sure}</span>)}
                {teslimAl && <Dugme simge="rotate" aria-label={`${t.ad} teslim al`} title="Teslim al" onClick={() => { teslimAl(t); }}>Teslim al</Dugme>}
              </span>
            </li>
          );
        })}
      </ul>
    </Kart>
  );
}
