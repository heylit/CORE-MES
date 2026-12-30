import { useQuery } from '@tanstack/react-query';
import type { KaliteDurumu, KodCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { miktarMetni } from '../giris/ortak.ts';
import { Damga } from '../KayitListesi.tsx';
import type { KmTon } from '../kurallar.ts';
import type { FormKaydi } from '../tipler.ts';
import { durumaGoreTopla, durumAdi, formdakiLot, lotAlaniVar } from './durum-etiketi.ts';
import { lotuCoz } from './lot-okuma.ts';
import './formlar.css';

const DURUM_TONU: Record<KaliteDurumu, KmTon> = { serbest: 'iyi', karar_bekliyor: 'uyari', sartli: 'uyari', red: 'kotu' };

function LotunDurumu({ c, okundu }: { c: KodCozCevabi; okundu: number }) {
  if (c.tur !== 'lot') return <p>Bu numarayla stokta lot bulunamadı</p>;
  const durumlar = durumaGoreTopla(c.bakiyeler);
  return (
    <>
      {durumlar.length === 0 ? <p>Bu lotun stoğu kalmadı</p> : (
        <ul className="tc-km3-stokta-liste">
          {durumlar.map((d) => (
            <li key={d.durum ?? ''}><Damga ton={d.durum === null ? 'uyari' : DURUM_TONU[d.durum]}>{durumAdi(d.durum)}</Damga><b>{[miktarMetni(d.miktar), c.ozet.birim].filter(Boolean).join(' ')}</b></li>
          ))}
        </ul>
      )}
      <p className="tc-km-soluk">Lot {c.parti.lotNo}, malzeme {c.ozet.kod}. Okundu: {tarihSaatMetni(new Date(okundu).toISOString())}</p>
      <p className="tc-km-soluk">Bu lottan ayrılan lotlar burada görünmez</p>
    </>
  );
}

function LotOkumasi({ lot }: { lot: string }) {
  // Pencere her açılışta stoku yeniden okur: önbellekteki cevap "şimdi" değildir.
  const q = useQuery({ queryKey: ['eski-durum-etiketi', 'lot', lot], queryFn: () => lotuCoz(lot), staleTime: 0, gcTime: 0 });
  if (q.isFetching) return <DurumKutusu durum="yukleniyor" mesaj="Okunuyor" />;
  if (q.isError) {
    if (q.error instanceof ApiHatasi && q.error.durum === 403) return <p>Stok durumunu görme yetkiniz yok</p>;
    return <DurumKutusu durum="hata" mesaj="Stok durumu okunamadı" yenile={() => void q.refetch()} />;
  }
  return q.data ? <LotunDurumu c={q.data} okundu={q.dataUpdatedAt} /> : null;
}

// Yalnız ekranda durur: baskıya ve indirilen belgeye giren stok durumu ertesi gün yanlış olur.
export function StoktaSimdi({ r }: { r: FormKaydi }) {
  const lot = formdakiLot(r);
  return (
    <section className="tc-km3-stokta" aria-label="Stokta şimdi">
      <h3>Stokta şimdi</h3>
      {lot !== null ? <LotOkumasi lot={lot} />
        : <p>{lotAlaniVar(r) ? "Kayıtta lot no yazmıyor; parça no ile Stok'ta arayın" : "Lot no okunamadı, kayıttaki numarayı Stok'ta arayın"}</p>}
    </section>
  );
}
