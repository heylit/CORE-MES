import { useMemo, useState, type ReactNode } from 'react';
import type { KisaTarif } from '../../../ortak/arayuz/KisaKayit.tsx';
import { Dugme } from '../../../ortak/arayuz/Dugme.tsx';
import { Tablo, type Sutun, type TabloSuzgeci } from '../../../ortak/arayuz/Tablo.tsx';
import { Rozet } from '../../../ortak/arayuz/Rozet.tsx';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import { rozetTonu } from './bicim.ts';
import type { KmTon } from './kurallar.ts';
import type { KmKayit } from './tipler.ts';

interface Ozellikler<T extends KmKayit> {
  etiket: string;
  satirlar: readonly T[];
  sutunlar: readonly Sutun<T>[];
  // Aranan metin: verilmezse arama kutusu çizilmez.
  ara?: (satir: T) => string;
  aramaYeri?: string;
  suzgec?: { etiket: string; secenekler: readonly TabloSuzgeci[]; ilk: string; uyar: (satir: T, deger: string) => boolean };
  // Arşivlik kayıt yalnız son süzgeç olan Arşiv'de görünür; hiç yoksa süzgeç çizilmez.
  arsivlik?: (satir: T) => boolean;
  csv?: string;
  ac?: (satir: T) => void;
  bos: string;
  sag?: ReactNode;
  // Telefonda kısa kayıt (5238); verilmezse kart bütün sütunlarıyla durur.
  kisa?: KisaTarif<T>;
}

const ARSIV = 'arsiv';

// Uygulamanın liste kalıbı: arama ve süzgeç (UI.f), Arşiv süzgeci, CSV indir, satıra tıklayınca kayıt açılır.
export function KayitListesi<T extends KmKayit>({ etiket, satirlar, sutunlar, ara, aramaYeri, suzgec, arsivlik, csv, ac, bos, sag, kisa }: Ozellikler<T>) {
  const [aranan, arananYaz] = useAdresAramasi();
  const [secili, seciliYaz] = useState(suzgec?.ilk ?? '');
  const { gorunen, arsivde, arsivVar } = useMemo(() => {
    const eski = arsivlik ? satirlar.filter(arsivlik) : [];
    const q = aranan.trim().toLocaleLowerCase('tr');
    const uyan = (L: readonly T[]) => (ara && q ? L.filter((r) => ara(r).toLocaleLowerCase('tr').includes(q)) : [...L]);
    const arsivdekiler = uyan(eski), ayri = new Set(eski), isler = satirlar.filter((r) => !ayri.has(r));
    return {
      gorunen: secili === ARSIV ? arsivdekiler : uyan(suzgec && secili ? isler.filter((r) => suzgec.uyar(r, secili)) : isler),
      arsivde: q ? arsivdekiler.length : 0, arsivVar: eski.length > 0,
    };
  }, [satirlar, arsivlik, suzgec, secili, ara, aranan]);
  const arsivSecenegi = arsivVar || secili === ARSIV ? [{ deger: ARSIV, baslik: 'Arşiv' }] : [];
  const secenekler = [...(suzgec?.secenekler ?? (arsivSecenegi.length > 0 ? [{ deger: '', baslik: 'Kayıtlar' }] : [])), ...arsivSecenegi];

  return (
    <Tablo<T>
      etiket={etiket}
      sutunlar={sutunlar}
      satirlar={gorunen}
      satirAnahtari={(r) => r._id}
      satirSec={ac}
      kisa={kisa}
      bosMesaj={satirlar.length ? 'Aramaya uyan kayıt yok.' : bos}
      arac={{
        ...(ara ? { arama: { deger: aranan, degistir: arananYaz, yerTutucu: aramaYeri ?? 'Ara' } } : {}),
        ...(secenekler.length > 0 ? { suzgec: { etiket: suzgec?.etiket ?? 'Kayıtlar', secenekler, secili, sec: seciliYaz } } : {}),
        ...(csv ? { csv: { ad: csv } } : {}),
        sag: (
          <>
            <span className="tc-km-soluk">{gorunen.length} kayıt</span>
            {gorunen.length === 0 && arsivde > 0 && secili !== ARSIV && <Dugme simge="box" onClick={() => seciliYaz(ARSIV)}>{`Arşiv içinde ${String(arsivde)} kayıt`}</Dugme>}
            {sag}
          </>
        ),
      }}
    />
  );
}

// Durum damgası: renk tek başına anlam taşımaz, metin her zaman yazılır.
export function Damga({ ton, children }: { ton: KmTon; children: ReactNode }) {
  return <Rozet ton={rozetTonu(ton)}>{children}</Rozet>;
}
