import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { TeslimPerformansiCevabi } from '#paylasilan/sozlesme/teslim-performansi.ts';
import { FiltreCipleri } from '../../ortak/arayuz/FiltreCipleri.tsx';
import { Girdi } from '../../ortak/arayuz/Alan.tsx';
import { SayfaBasligi } from '../../ortak/arayuz/SayfaBasligi.tsx';
import { DONEM_SECENEKLERI, TeslimPerformansiGorunumu, donemAraligi, type Donem } from '../../ortak/arayuz/TeslimPerformansi.tsx';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import './siparisler.css';

// 4324 D1: satış siparişi satırlarında OTD, In-Full, OTIF. Süzgeç adreste durur: firma detayı (D3) "Ayrıntı" ile firmaId vererek açar.
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const donemOku = (x: string | null): Donem => DONEM_SECENEKLERI.find((d) => d.deger === x)?.deger ?? 'bu-ay';

export function TeslimPerformansi() {
  const [p, setP] = useSearchParams();
  const git = useNavigate();
  const bugun = tesisGunu(Date.now());
  const donem = donemOku(p.get('donem'));
  const elle = { baslangic: p.get('baslangic') ?? '', bitis: p.get('bitis') ?? '' };
  const aralik = donem === 'aralik'
    ? (GUN.test(elle.baslangic) && GUN.test(elle.bitis) && elle.baslangic <= elle.bitis ? elle : null)
    : donemAraligi(donem, bugun);
  const firmaId = Number(p.get('firmaId'));
  const sorgu = aralik === null ? null : { ...aralik, ...(Number.isInteger(firmaId) && firmaId > 0 ? { firmaId } : {}) };
  const cevap = useQuery({
    queryKey: anahtarlar.teslimPerformansi(sorgu ?? {}),
    queryFn: () => api.get<TeslimPerformansiCevabi>(`/siparisler/teslim-performansi${sorguMetni(sorgu ?? {})}`),
    enabled: sorgu !== null,
  });
  const yaz = (degisen: Record<string, string>) => {
    const y = new URLSearchParams(p);
    for (const [k, v] of Object.entries(degisen)) { if (v === '') y.delete(k); else y.set(k, v); }
    setP(y, { replace: true });
  };
  const donemSec = (d: Donem) => {
    // Aralığa geçerken o anki dönem başlangıç olarak kalır; kullanıcı yalnız değiştirdiği ucu yazar.
    const once = donem === 'aralik' ? elle : donemAraligi(donem, bugun);
    yaz(d === 'aralik' ? { donem: d, ...once } : { donem: d === 'bu-ay' ? '' : d, baslangic: '', bitis: '' });
  };
  return (
    <section className="tc-sayfa">
      <SayfaBasligi baslik="Teslim performansı" simge="chart" />
      <div className="tc-sp-tp-suzgec">
        <FiltreCipleri etiket="Dönem" secenekler={DONEM_SECENEKLERI} secili={donem} sec={donemSec} />
        {donem === 'aralik' && (
          <>
            <Girdi etiket="Başlangıç" type="date" value={elle.baslangic} onChange={(e) => { yaz({ baslangic: e.target.value }); }} />
            <Girdi etiket="Bitiş" type="date" value={elle.bitis} onChange={(e) => { yaz({ bitis: e.target.value }); }}
              hata={aralik === null && elle.baslangic !== '' && elle.bitis !== '' ? 'Bitiş başlangıçtan önce olamaz.' : undefined} />
          </>
        )}
      </div>
      <TeslimPerformansiGorunumu
        cevap={sorgu === null ? undefined : cevap.data} yukleniyor={sorgu !== null && cevap.isPending} hata={cevap.error}
        firmaBasligi="Müşteri" satirSec={(s) => { void git(`/siparisler/${String(s.belgeId)}`); }}
        arac={{ csv: { ad: 'teslim-performansi' } }}
      />
    </section>
  );
}
