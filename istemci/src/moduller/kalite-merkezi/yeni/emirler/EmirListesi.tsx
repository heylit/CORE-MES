import { useEffect, useState } from 'react';
import type { KmEmirKaliteSatiri, KmEmirSuzgeci } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { DurumKutusu, Rozet, SayfaBasligi, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useGenisEkran } from '../../../../ortak/arayuz/telefon.ts';
import { useListeDurumu, useSayfaEsitle, type ListeDurumu } from '../../../../ortak/veri/liste-durumu.ts';
import { sayiMetni, trd } from '../bicim.ts';
import { useKmMenusu } from '../KmMenusu.tsx';
import { isYazisi, lotYazisi, oran } from './emir-metinleri.ts';
import { useEmirKaliteListesi } from './emir-veri.ts';

type Suzgecler = { goster: KmEmirSuzgeci; ara: string };
export type EmirListesiDurumu = ListeDurumu<Suzgecler>;
const SUZGECLER: readonly KmEmirSuzgeci[] = ['is', 'plan', 'acik', 'biten'];
const ARAMA_BEKLEME_MS = 300;
// Listenin süzgeci ve sayfası emir açılıp dönülünce de durur; bu yüzden listeyi ve emri seçen ekran tutar.
export const useEmirListesiDurumu = (): EmirListesiDurumu => useListeDurumu<Suzgecler>({ suzgecler: { goster: 'is', ara: '' }, suzgecDegerleri: { goster: SUZGECLER } });

const NO: Sutun<KmEmirKaliteSatiri> = { anahtar: 'no', baslik: 'Üretim emri', kartta: true, kirilmaz: true, csv: (e) => e.emirNo, hucre: (e) => <span className="km-ek-h"><b>{e.emirNo}</b><small>Termin {trd(e.termin)}</small></span> };
const IS: Sutun<KmEmirKaliteSatiri> = { anahtar: 'is', baslik: 'Sıradaki kalite işi', kartRozet: true, sabit: 'sag', hucre: (e) => { const i = isYazisi(e.is); return <Rozet ton={i.ton}>{i.metin}</Rozet>; } };
const ORTA: Sutun<KmEmirKaliteSatiri>[] = [
  { anahtar: 'parca', baslik: 'Parça', kartta: true, csv: (e) => e.parcaNo, hucre: (e) => <span className="km-ek-h km-ek-dar">{e.parcaNo ?? 'Parça kartı yok'}{e.parcaAdi !== null && <small>{e.parcaAdi}</small>}</span> },
  { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (e) => sayiMetni(e.adet) },
  { anahtar: 'su-an', baslik: 'Şu an', hucre: (e) => (e.suAnki === null ? 'Operasyon yok' : <span className="km-ek-h">{`OP ${String(e.suAnki.opNo)} ${e.suAnki.ad}`}{e.suAnki.sayilan !== null && <small>{oran(e.suAnki.sayilan, e.adet)}</small>}</span>) },
  { anahtar: 'kontrol', baslik: 'Kontrol planı', hucre: (e) => (e.olcu === 0 ? <Rozet ton="hata">Yok</Rozet> : `${String(e.olcu)} ölçü`) },
  { anahtar: 'numune', baslik: 'Numune planı', hucre: (e) => (e.olculen === 0 ? '—' : e.planli === e.olculen ? 'Tamam' : <Rozet ton="uyari">{`${String(e.planli)} / ${String(e.olculen)} adım`}</Rozet>) },
  { anahtar: 'olcum', baslik: 'Ölçüm', kartta: true, hizala: 'sag', hucre: (e) => <span className="km-ek-h">{e.olcum.toplam === 0 ? '—' : oran(e.olcum.yapilan, e.olcum.toplam)}{e.olcum.sinirDisi > 0 && <small className="km-ek-hata">{sayiMetni(e.olcum.sinirDisi)} sınır dışı</small>}</span> },
  { anahtar: 'lot', baslik: 'Lot kararı', kartta: true, hucre: (e) => { const l = lotYazisi(e.lot); return l.ton === 'pasif' ? <span className="km-ek-soluk km-ek-dar" data-kisa>{l.metin}</span> : <Rozet ton={l.ton}>{l.metin}</Rozet>; } },
];

export function EmirListesi({ liste, ac, siparisler }: { liste: EmirListesiDurumu; ac: (uretimEmriId: number) => void; siparisler: () => void }) {
  // Sıradaki iş kaydırmadan görünmelidir: geniş ekranda sağa sabittir, dar ekranda sabit sütun kaydığı için emrin yanına gelir.
  const genis = useGenisEkran();
  const menu = useKmMenusu();
  const [arama, aramaYaz] = useState(liste.suzgecler.ara);
  useEffect(() => {
    const t = setTimeout(() => { if (arama.trim() !== liste.suzgecler.ara) liste.suzgecDegistir({ ara: arama.trim() }); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(t); };
  }, [arama]);
  const sorgu = useEmirKaliteListesi(liste.sorgu);
  useSayfaEsitle(liste, sorgu);
  // Süzgeç değişirken sayılar kaybolmasın.
  const [sayilar, sayilarYaz] = useState(sorgu.data?.sayilar);
  useEffect(() => { if (sorgu.data) sayilarYaz(sorgu.data.sayilar); }, [sorgu.data]);
  const say = (ad: string, n: number | undefined) => (n === undefined ? ad : `${ad} (${sayiMetni(n)})`);
  return (
    <div className="km-ek">
      <SayfaBasligi
        baslik="Üretim emirleri" simge="clipboard-check" alt="Emri açın: neyin ölçüleceği, kaç parçada ölçüleceği ve lot kararı operasyon operasyon içindedir."
        eylemler={[{ anahtar: 'siparis', baslik: 'Satın alma ve müşteri siparişleri', simge: 'cart', sec: siparisler }, ...menu]}
      />
      {sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : (
        <Tablo<KmEmirKaliteSatiri>
          etiket="Üretim emirleri" kip="kayit" sikisik sabitSira satirlar={sorgu.data?.satirlar ?? []} satirAnahtari={(e) => e.id} satirSec={(e) => { ac(e.id); }}
          sutunlar={genis ? [NO, ...ORTA, IS] : [NO, IS, ...ORTA]} yukleniyor={sorgu.isPending} mesgul={sorgu.isPlaceholderData}
          bosMesaj={liste.suzgecler.ara !== '' ? 'Aramaya uyan emir yok.' : liste.suzgecler.goster === 'is' ? 'Bekleyen kalite işi olan emir yok.' : liste.suzgecler.goster === 'plan' ? 'Planı eksik emir yok.' : 'Emir yok.'}
          sayfalama={liste.sayfalama(sorgu.data)}
          arac={{
            arama: { deger: arama, degistir: aramaYaz, etiket: 'Emir ara', yerTutucu: 'Emir ya da parça ara' },
            suzgec: { etiket: 'Göster', secili: liste.suzgecler.goster, sec: (s) => { liste.suzgecDegistir({ goster: s as KmEmirSuzgeci }); }, secenekler: [
              { deger: 'is', baslik: say('Kalite işi olan', sayilar?.is) }, { deger: 'plan', baslik: say('Planı eksik', sayilar?.plan) },
              { deger: 'acik', baslik: say('Bütün açık emirler', sayilar?.acik) }, { deger: 'biten', baslik: 'Biten' },
            ] },
          }}
        />
      )}
    </div>
  );
}
