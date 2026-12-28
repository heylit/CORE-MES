import { useMemo, useState, type ReactNode } from 'react';
import type { YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import { Dugme, DurumKutusu, KodDegisimPenceresi, Secim, type KoduDegisenYer } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { DepoYazimiBaglami } from './depo-yazimi.ts';
import type { DepoYazimi } from './depo-yazimi.ts';
import { DepoGorunumu } from './DepoGorunumu.tsx';
import { useDepoSecimi, type DepoSecimi } from './depo-secimi.ts';
import { RafAyrintisi } from './RafAyrintisi.tsx';
import { TopluRaflar } from './TopluRaflar.tsx';
import { useFabrika, useGozKalemleri } from './veri.ts';
import { YerlesimDuzenleyici } from './YerlesimDuzenleyici.tsx';
import './atolye.css';

// Haritanın depo görünümü başka sayfada (Stok Merkezi > Depo, kart #1304): önce bütün depo bölümlerinin
// rafları (5454), seçilince o rafın bölmesi ve gözü aynı veriden, aynı bileşenle çizilir; raf ekleme ve düzenleme haritanın yerleşim düzenleyicisiyle yapılır. Böylece iki sayfada ayrı raf kaydı olmaz.
interface Ozellikler {
  // Gösterilecek bölümler (stok deposu olanlar); null bütün bölümler.
  salonIdler: readonly number[] | null;
  // Harita yetkisi olmayan kişinin raf ve göz kalemi yazımı (sayfanın kendi uçları); null ise yalnız harita yetkisiyle yazılır.
  depoYazimi: DepoYazimi | null;
}

export function DepoPaneli({ salonIdler, depoYazimi }: Ozellikler) {
  const islemler = useOturum().data?.islemler;
  // Haritanın kendi uçları raf için yerleşim (salon-yaz), göz için kalem (kalem-yaz) ister; ikisi birden yoksa sayfanın uçları kullanılır.
  const haritaYazar = islemler?.includes('atolye.salon-yaz') === true && islemler.includes('atolye.kalem-yaz');
  const yazim = haritaYazar ? null : depoYazimi;
  const yazabilir = haritaYazar || yazim !== null;
  const fabrika = useFabrika();
  const bolumler = useMemo(
    () => (fabrika.data?.bolumler ?? []).filter((b) => salonIdler === null || salonIdler.includes(b.salon.id)),
    [fabrika.data, salonIdler],
  );
  const raflar = useMemo(() => bolumler.flatMap((b) => b.raflar), [bolumler]);
  const { secim, sec, donulen } = useDepoSecimi(raflar);
  // Düzenleyicisi açık bölüm.
  const [duzenlenen, duzenlenenYaz] = useState<number | null>(null);
  // 3135 a: Stok Merkezi'nden gelen raf kaydı pencereyi kendisi açar (liste burada boş gelir); haritadan kayıtta burada açılır.
  const [koduDegisenler, koduDegisenlerYaz] = useState<KoduDegisenYer[]>([]);

  if (fabrika.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(fabrika.error, 'Fabrika Haritası alınamadı')} yenile={() => void fabrika.refetch()} />;
  if (fabrika.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (bolumler.length === 0) return <DurumKutusu durum="bos" mesaj="Haritada depo bölümü yok." />;
  const bolum = secim === null ? undefined : bolumler.find((b) => b.raflar.some((r) => r.id === secim.rafId));
  const duzenleDugmesi = (salonId: number) => yazabilir && <Dugme simge="plus" onClick={() => duzenlenenYaz(salonId)}>Raf ekle ve düzenle</Dugme>;

  return (
    <DepoYazimiBaglami.Provider value={yazim}>
      {secim === null || !bolum
        ? <TopluRaflar bolumler={bolumler} bosBolumler donulen={donulen} bolumEylemi={duzenleDugmesi} ac={(_, rafId, yer) => sec({ rafId, bolme: yer?.bolme ?? 1, kat: yer?.kat ?? null, goz: yer?.goz ?? null })} />
        : <SeciliRaf bolum={bolum} bolumler={bolumler} secim={secim} sec={sec} yazabilir={yazabilir} eylem={duzenleDugmesi(bolum.salon.id)} />}
      {duzenlenen !== null && (
        <YerlesimDuzenleyici
          salonId={duzenlenen}
          bolumler={fabrika.data.bolumler}
          kapat={() => duzenlenenYaz(null)}
          kaydedildi={(d) => { duzenlenenYaz(null); koduDegisenlerYaz(d); }}
        />
      )}
      {koduDegisenler.length > 0 && (
        <KodDegisimPenceresi degisenler={koduDegisenler} kapat={() => koduDegisenlerYaz([])}
          etiketMerkezi={islemler?.includes('sayfa.etiket-merkezi') === true} />
      )}
    </DepoYazimiBaglami.Provider>
  );
}

function SeciliRaf({ bolum, bolumler, secim, sec, yazabilir, eylem }: {
  bolum: YerlesimCevabi; bolumler: readonly YerlesimCevabi[]; secim: DepoSecimi; sec: (s: DepoSecimi | null) => void; yazabilir: boolean; eylem: ReactNode;
}) {
  const gozKalemleri = useGozKalemleri(bolum.salon.id);
  const raflilar = bolumler.filter((b) => b.raflar.length > 0);
  // Bölüm değişince o bölümün ilk rafı açılır (listedeki sırayla).
  const bolumSec = (salonId: number) => {
    const ilk = [...(raflilar.find((b) => b.salon.id === salonId)?.raflar ?? [])].sort((a, b) => a.kod.localeCompare(b.kod, 'tr'))[0];
    if (ilk) sec({ rafId: ilk.id, bolme: 1, kat: null, goz: null });
  };
  return (
    <RafAyrintisi geri={() => sec(null)} sag={eylem} sol={raflilar.length > 1 && (
      <Secim
        etiket="Bölüm"
        secenekler={raflilar.map((b) => ({ deger: String(b.salon.id), baslik: `${b.salon.kod} · ${b.salon.ad}` }))}
        value={String(bolum.salon.id)}
        onChange={(o) => bolumSec(Number(o.target.value))}
      />
    )}>
      <DepoGorunumu
        raflar={bolum.raflar}
        gozKalemleri={gozKalemleri.data?.kalemler}
        hata={gozKalemleri.isError ? hataIletisi(gozKalemleri.error, 'Göz kalemleri alınamadı') : null}
        yenile={() => { void gozKalemleri.refetch(); }}
        yazabilir={yazabilir}
        secim={secim}
        secimYaz={sec}
        ucBoyut={null}
      />
    </RafAyrintisi>
  );
}
