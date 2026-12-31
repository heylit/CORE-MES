import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { KmKategoriDurumu, KmKategoriOnaylariCevabi, KmOnayTuru, KmTedarikciOnayi, KmTedarikciOnaylariCevabi } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/Tablo.tsx';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { trd, YOK } from '../bicim.ts';
import { Damga } from '../KayitListesi.tsx';
import { bugun } from '../kurallar.ts';
import type { KmTon } from '../kurallar.ts';
import { DURUM_ADI, KategoriOnaylari, kategoriOnayiAnahtari } from './KategoriOnaylari.tsx';
import { OnayFormu, tedarikciOnayiAnahtari, type OnayBelgesi } from './OnayFormu.tsx';

// 3279-2 a: tedarikçinin onayları tek adımda. Şirket onayı bugünkü kategori kararlarıdır (kalite_merkezi_kategori_onayi); müşteri onayı ve
// adıyla diğer onaylar ayrı kayıttır. Onay silinmez: onaysız yapılır ya da süresi biter. Satın Alma hepsini salt okur.
export const ONAY_TURU_ADI: Record<KmOnayTuru | 'sirket', string> = { sirket: 'Şirket onayı', musteri: 'Müşteri onayı', diger: 'Diğer' };
const DURUM_TONU: Record<KmKategoriDurumu, KmTon> = { onayli: 'iyi', sartli: 'uyari', onaysiz: 'kotu' };
const SURE_ESIGI_GUN = 30;

/** Geçerlilik: bitişi bugünden önce olan onay onaysız okunur; 30 gün içinde biten yakın. Bitiş boşsa süresiz. */
export function gecerlilik(bitis: string | null, gun: string): { metin: string; ton: KmTon | null; gecti: boolean } {
  if (bitis === null) return { metin: 'süresiz', ton: null, gecti: false };
  const fark = Math.round((Date.parse(`${bitis}T00:00:00Z`) - Date.parse(`${gun}T00:00:00Z`)) / 86_400_000);
  if (fark < 0) return { metin: `${trd(bitis)} · süresi geçti`, ton: 'kotu', gecti: true };
  if (fark <= SURE_ESIGI_GUN) return { metin: `${trd(bitis)} · ${fark} gün`, ton: 'uyari', gecti: false };
  return { metin: trd(bitis), ton: null, gecti: false };
}

type Duzenlenen = { onay: KmTedarikciOnayi | null };

export function Onaylar({ firmaId, belgeler }: { firmaId: number | null; belgeler: readonly OnayBelgesi[] }) {
  const [duzenlenen, duzenlenenYaz] = useState<Duzenlenen | null>(null);
  const kararlar = useQuery({
    queryKey: kategoriOnayiAnahtari(firmaId ?? 0),
    queryFn: () => api.get<KmKategoriOnaylariCevabi>(`/kalite-merkezi/kategori-onaylari?firmaId=${String(firmaId)}`),
    enabled: firmaId !== null,
  });
  const digerleri = useQuery({
    queryKey: tedarikciOnayiAnahtari(firmaId ?? 0),
    queryFn: () => api.get<KmTedarikciOnaylariCevabi>(`/kalite-merkezi/tedarikci-onaylari?firmaId=${String(firmaId)}`),
    enabled: firmaId !== null,
  });
  if (firmaId === null) return <p className="tc-km-soluk">Onay için önce bağlı firmayı seçip kaydedin.</p>;
  const agac = kararlar.data?.agac ?? [];
  const gun = bugun();
  const kapsamMetni = (o: KmTedarikciOnayi) => (o.kapsamTumu ? 'Bütün kategoriler'
    : o.kapsam.map((k) => agac.find((d) => d.tur === k.kategoriTuru && d.kod === k.kategoriKodu)?.ad ?? k.kategoriKodu).join(', '));
  const belgeAdi = (k: string | null) => (k === null ? null : belgeler.find((b) => b.kimlik === k)?.ad ?? 'Belge');
  const sutunlar: Sutun<KmTedarikciOnayi>[] = [
    { anahtar: 'tur', baslik: 'Tür', hucre: (o) => ONAY_TURU_ADI[o.tur], csv: (o) => ONAY_TURU_ADI[o.tur] },
    { anahtar: 'kim', baslik: 'Kimin onayı', hucre: (o) => (o.tur === 'musteri' ? o.musteriAd ?? YOK : o.ad ?? YOK), csv: (o) => (o.tur === 'musteri' ? o.musteriAd : o.ad) },
    { anahtar: 'kapsam', baslik: 'Kapsam', hucre: kapsamMetni, csv: kapsamMetni },
    {
      anahtar: 'durum', baslik: 'Durum',
      hucre: (o) => {
        const g = gecerlilik(o.bitis, gun);
        return <>{g.gecti ? <Damga ton="kotu">Onaysız</Damga> : <Damga ton={DURUM_TONU[o.durum]}>{DURUM_ADI[o.durum]}</Damga>}{o.aciklama && <span className="tc-km-iki">{o.aciklama}</span>}</>;
      },
      csv: (o) => (gecerlilik(o.bitis, gun).gecti ? 'Onaysız' : DURUM_ADI[o.durum]),
    },
    {
      anahtar: 'gecerlilik', baslik: 'Geçerlilik', kirilmaz: true,
      hucre: (o) => { const g = gecerlilik(o.bitis, gun); return g.ton === null ? g.metin : <Damga ton={g.ton}>{g.metin}</Damga>; },
      csv: (o) => o.bitis ?? 'süresiz',
    },
    { anahtar: 'belge', baslik: 'Belge', hucre: (o) => belgeAdi(o.belgeKimligi) ?? YOK, csv: (o) => belgeAdi(o.belgeKimligi) },
    { anahtar: 'yazan', baslik: 'Yazan, tarih', kirilmaz: true, hucre: (o) => <>{o.kisiAd ?? YOK}<span className="tc-km-iki">{trd(o.tarih)}</span></>, csv: false },
    {
      anahtar: 'eylem', baslik: '', csv: false,
      hucre: (o) => <Dugme tur="ikincil" simge="edit" onClick={(e) => { e.stopPropagation(); duzenlenenYaz({ onay: o }); }}>Değiştir</Dugme>,
    },
  ];
  const hazir = kararlar.data !== undefined && digerleri.data !== undefined;
  return (
    <>
      <div className="tc-km4-eylemler">
        <Dugme tur="birincil" simge="plus" disabled={!hazir} onClick={() => { duzenlenenYaz({ onay: null }); }}>Onay ekle</Dugme>
      </div>
      <h3 className="tc-km-onay-baslik">Şirket onayı (kategori kararları)</h3>
      <KategoriOnaylari firmaId={firmaId} ekleGizli />
      <h3 className="tc-km-onay-baslik">Müşteri ve diğer onaylar</h3>
      {digerleri.isError
        ? <p className="tc-km-soluk">{hataIletisi(digerleri.error, 'Onaylar okunamadı.')}</p>
        : (
          <Tablo<KmTedarikciOnayi>
            etiket="Müşteri ve diğer onaylar" sutunlar={sutunlar} satirlar={digerleri.data?.onaylar ?? []} satirAnahtari={(o) => o.id}
            yukleniyor={digerleri.isPending} bosMesaj="Bu tedarikçide müşteri ya da diğer onay yok."
          />
        )}
      {duzenlenen && hazir && (
        <OnayFormu
          firmaId={firmaId} agac={agac} kararlar={kararlar.data.onaylar} belgeler={belgeler} musteriler={digerleri.data.musteriler}
          onay={duzenlenen.onay === null ? null : digerleri.data.onaylar.find((o) => o.id === duzenlenen.onay?.id) ?? duzenlenen.onay} kapat={() => { duzenlenenYaz(null); }}
        />
      )}
    </>
  );
}
