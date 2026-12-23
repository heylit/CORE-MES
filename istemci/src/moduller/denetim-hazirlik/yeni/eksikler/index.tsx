import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { DenetimBelgesi, EksikDurumu, EksiklerCevabi, EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { AcilirBolum, DurumKutusu, FiltreCipleri, Kart, Rozet, Simge, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useDenetim } from '../baglam.tsx';
import './eksikler.css';

// Eksikler (4881): "denetçi bugün gelse ne eksik". Satırlar sunucuda kayıtlardan kurulur; burada işaretleme yoktur, satır kaydın
// sayfasını açar.

const BELGE_ADLARI: Readonly<Record<DenetimBelgesi, string>> = { iso9001: 'ISO 9001', as9100: 'AS9100', iso27001: 'ISO 27001', eydep: 'EYDEP' };
const DURUM: Readonly<Record<EksikDurumu, { ton: RozetTonu; ad: string }>> = {
  eksik: { ton: 'hata', ad: 'Eksik' },
  okunamadi: { ton: 'hata', ad: 'Okunamadı' },
  yaklasan: { ton: 'uyari', ad: 'Yaklaşıyor' },
  gorulemiyor: { ton: 'pasif', ad: 'Elle bakın' },
  tamam: { ton: 'tamam', ad: 'Tamam' },
};
const SUZGEC = [{ deger: 'hepsi' as const, baslik: 'Hepsi' }, ...(Object.keys(BELGE_ADLARI) as DenetimBelgesi[]).map((b) => ({ deger: b, baslik: BELGE_ADLARI[b] }))];

const gunMetni = (iso: string): string => iso.split('-').reverse().join('.');

function Satir({ s }: { s: EksikSatiri }) {
  return (
    <li className="tc-dhe-satir">
      <div className="tc-dhe-metin">
        <b>{s.metin}</b>
        {s.kayitlar.length > 0 && (
          <ul className="tc-dhe-kayitlar" aria-label="Kayıtlar">
            {s.kayitlar.map((k, i) => (
              <li key={`${String(i)}-${k.ad}`}>{k.yol === null ? <span>{k.ad}</span> : <Link to={k.yol}>{k.ad}</Link>}<small>{k.aciklama}</small></li>
            ))}
            {s.fazla > 0 && <li><small>{`ve ${String(s.fazla)} kayıt daha`}</small></li>}
          </ul>
        )}
        {s.aciklama !== null && <small>{s.aciklama}</small>}
        {s.sorumlu !== null && <small>{`Sorumlu: ${s.sorumlu}`}</small>}
        <ul className="tc-dhe-maddeler" aria-label="Belge maddeleri">
          {s.maddeler.map((m) => <li key={m.belge}><b>{BELGE_ADLARI[m.belge]}</b>{m.madde !== null && ` ${m.madde}`}</li>)}
        </ul>
      </div>
      <Rozet ton={DURUM[s.durum].ton}>{DURUM[s.durum].ad}</Rozet>
      {s.sayfa !== null && (
        <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={s.sayfa.yol} aria-label={`${s.sayfa.ad} sayfasını aç: ${s.metin}`}>
          {s.sayfa.ad}<Simge ad="chev-right" boyut="k" />
        </Link>
      )}
    </li>
  );
}

const Liste = ({ satirlar, etiket }: { satirlar: readonly EksikSatiri[]; etiket: string }) => (
  <ul className="tc-dhe-liste" aria-label={etiket}>{satirlar.map((s) => <Satir key={s.anahtar} s={s} />)}</ul>
);

function BelgeDenetimleri({ belgeler }: { belgeler: EksiklerCevabi['belgeler'] }) {
  const tarihsiz = belgeler.filter((b) => b.denetim === null).map((b) => BELGE_ADLARI[b.belge]);
  return (
    <ul className="tc-dhe-belgeler" aria-label="Belge denetimleri">
      {belgeler.map((b) => b.denetim !== null && (
        <li key={b.belge}>
          <span><b>{BELGE_ADLARI[b.belge]}</b>{` ${b.denetim.tur}: ${gunMetni(b.denetim.tarih)}`}</span>
          <Rozet ton={b.denetim.kalanGun <= 30 ? 'uyari' : 'bilgi'}>{b.denetim.kalanGun === 0 ? 'Bugün' : `${String(b.denetim.kalanGun)} gün kaldı`}</Rozet>
        </li>
      ))}
      {tarihsiz.length > 0 && <li>{`Denetim tarihi girilmedi: ${tarihsiz.join(', ')}`}</li>}
      <li>Belge bitiş tarihleri: bilinmiyor</li>
    </ul>
  );
}

export function Eksikler() {
  const { kayit } = useDenetim();
  const [belge, belgeYaz] = useState<'hepsi' | DenetimBelgesi>('hepsi');
  const sorgu = useQuery({ queryKey: ['denetim-hazirlik', 'eksikler'], queryFn: () => api.get<EksiklerCevabi>('/denetim-hazirlik/eksikler'), staleTime: 0 });
  const { refetch } = sorgu;
  // Denetim tarihi ve iç denetim planı bu sayfanın öteki bölümlerinde yazılır; kaydedilince liste yeniden okunur.
  useEffect(() => { if (kayit === 'kayitli') void refetch(); }, [kayit, refetch]);

  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Eksikler listesi alınamadı.')} yenile={() => { void refetch(); }} />;
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  const gorunen = sorgu.data.satirlar.filter((s) => belge === 'hepsi' || s.maddeler.some((m) => m.belge === belge));
  const grup = (...d: EksikDurumu[]) => gorunen.filter((s) => d.includes(s.durum));
  const [eksik, okunamadi, yaklasan, gorulemiyor, tamam] = [grup('eksik'), grup('okunamadi'), grup('yaklasan'), grup('gorulemiyor'), grup('tamam')];

  return (
    <div className="tc-dhe">
      <Kart
        baslik="Denetçi bugün gelse"
        baslikEki={(
          <>
            <Rozet ton={eksik.length > 0 ? 'hata' : 'tamam'}>{`${String(eksik.length)} eksik`}</Rozet>
            {okunamadi.length > 0 && <Rozet ton="hata">{`${String(okunamadi.length)} okunamadı`}</Rozet>}
            <Rozet ton={yaklasan.length > 0 ? 'uyari' : 'pasif'}>{`${String(yaklasan.length)} yaklaşan`}</Rozet>
          </>
        )}
      >
        <div className="tc-dhe-icerik">
          <FiltreCipleri etiket="Belge" secenekler={SUZGEC} secili={belge} sec={belgeYaz} />
          <BelgeDenetimleri belgeler={sorgu.data.belgeler.filter((b) => belge === 'hepsi' || b.belge === belge)} />
          <p className="tc-dhe-not">Kayıtlardan okunur, elle işaretlenmez. Kayıt düzelince satır kalkar.</p>
          <p className="tc-dhe-not">Madde numaraları standart metninden henüz kontrol edilmedi; Kalite kontrol edene kadar kesin saymayın.</p>
          {eksik.length + okunamadi.length > 0
            ? <Liste etiket="Eksikler" satirlar={[...eksik, ...okunamadi]} />
            : <p>Okunan kayıtlarda eksik yok. Programın göremediği konulara elle bakın.</p>}
          {yaklasan.length > 0 && <><h3>Yaklaşan</h3><Liste etiket="Yaklaşan" satirlar={yaklasan} /></>}
          {gorulemiyor.length > 0 && <AcilirBolum baslik="Programdan görülemeyenler" sayi={gorulemiyor.length}><Liste etiket="Programdan görülemeyenler" satirlar={gorulemiyor} /></AcilirBolum>}
          {tamam.length > 0 && <AcilirBolum baslik="Tamam olanlar" sayi={tamam.length}><Liste etiket="Tamam olanlar" satirlar={tamam} /></AcilirBolum>}
        </div>
      </Kart>
    </div>
  );
}
