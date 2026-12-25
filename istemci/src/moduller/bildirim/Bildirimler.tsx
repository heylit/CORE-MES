import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { DurumKutusu, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { Hazirla } from './Hazirla.tsx';
import { Yayinlar } from './Yayinlar.tsx';
import './bildirim.css';

// Hazırla ve Yayınlar yalnız işlemi olana açılır (2147-2 c); veri yetkisi uçlardadır. Menüyü Bildirim Merkezi'nin ikinci menüsü çizer.
const SEKME_ISLEMLERI: Record<'yayinlar', readonly string[]> = {
  yayinlar: ['bildirim.yayinla', 'bildirim.yayin-oku'],
};

function Cerceve({ children }: { children: React.ReactNode }) {
  return <div className="tc-bildirim-sayfa">{children}</div>;
}

// Bildirim Merkezi her rolün sayfasıdır; bu görünüm yalnız veri işlemi olana açılır.
function YetkiliSekme({ gorunum, children }: { gorunum: 'yayinlar'; children: (kisiId: number | null) => React.ReactNode }) {
  const oturum = useOturum();
  const islemler = oturum.data?.islemler ?? [];
  const acik = SEKME_ISLEMLERI[gorunum].some((i) => (islemler as readonly string[]).includes(i));
  return (
    <Cerceve>
      {oturum.isPending ? <DurumKutusu durum="yukleniyor" />
        : acik ? children(oturum.data?.id ?? null)
        : <DurumKutusu durum="bos" mesaj="Bu sekme için yetkiniz yok. Yöneticiniz rol yönetiminden verebilir." />}
    </Cerceve>
  );
}

// 3456-2 a: duyuru tek sayfadır; "Yeni duyuru" yalnız bildirim.yayinla olana çıkar ve yan pencerede açılır. Eski Hazırla adresi buraya gelir.
export function YayinlarSayfasi() {
  const [ara, araYaz] = useSearchParams();
  const oturum = useOturum();
  const ilk = Number(ara.get('yayin'));
  const [secili, seciliYaz] = useState<number | null>(Number.isInteger(ilk) && ilk > 0 ? ilk : null);
  const yeniAcik = ara.get('yeni') === '1';
  const yazabilir = ((oturum.data?.islemler ?? []) as readonly string[]).includes('bildirim.yayinla');
  const yeniYaz = (acik: boolean) => {
    const y = new URLSearchParams(ara);
    if (acik) y.set('yeni', '1'); else y.delete('yeni');
    araYaz(y, { replace: true });
  };
  const yeni = yazabilir ? <Dugme tur="birincil" simge="plus" onClick={() => yeniYaz(true)}>Yeni duyuru</Dugme> : undefined;
  return (
    <YetkiliSekme gorunum="yayinlar">
      {(kisiId) => (
        <>
          <Yayinlar key={secili ?? 0} kisiId={kisiId} secili={secili} yeni={yeni} />
          {yazabilir && (
            <Pencere acik={yeniAcik} kapat={() => yeniYaz(false)} baslik="Yeni duyuru" tur="yan" genis>
              <Hazirla yayinlandi={(y) => { seciliYaz(y.id); yeniYaz(false); }} />
            </Pencere>
          )}
        </>
      )}
    </YetkiliSekme>
  );
}
