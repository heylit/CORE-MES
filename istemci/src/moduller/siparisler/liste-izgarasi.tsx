import { useContext, useMemo, useState, type ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import {
  csvHucresi, GorunumSekmeleri, sutunSuzgeciUygula, type Sutun, type TabloAraci, type TabloIzgarasi,
} from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { duzenCoz, sutunGizle, sutunGizliMi, useGizliSutunlar, useKayitliGorunumler, useTabloDuzeni } from '../../ortak/veri/tablo-tercihi.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';

// 3903-2: satış listeleri (siparişler, teklifler, RFQ) malzeme kataloğu gibi veri ızgarasıdır: sütun genişliği, sırası,
// sabitleme, gizleme, sütun süzgeci (başlık menüsünde), kayıtlı görünüm ve CSV. Liste sunucuda sayfalanır; sütun süzgeci yüklü sayfada
// süzer (sunucu yalnız arama, durum ve firma ile süzer), sayfa boyu 200'e kadar büyütülür.
export const SAYFA_BOYLARI = [50, 100, 200] as const;

type SutunSuzgeci = Readonly<Record<string, string>>;
const BOS_SUZGEC: SutunSuzgeci = {};

// Kayıtlı görünümün ekrana ait kısmı (arama, durum, firma); ızgaraya ait kısım (sıralama, süzgeç, gizli sütun, düzen) burada.
export interface ListeGorunumu<E> {
  simdiki: () => E;
  uygula: (deger: Partial<E>) => void;
  varsayilan: E;
}

interface Secenekler<S, E> {
  anahtar: string;
  etiket: string;
  sutunlar: readonly Sutun<S>[];
  satirlar: readonly S[];
  siralama: Siralama | null;
  siralamaDegistir: (s: Siralama | null) => void;
  sayfaBoyu: number | null;
  sayfaBoyuDegistir: (b: number) => void;
  gorunum: ListeGorunumu<E>;
}

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);
const metinKaydi = (d: unknown): d is Record<string, string> => nesneMi(d) && Object.values(d).every((v) => typeof v === 'string');
const siralamaMi = (d: unknown): d is Siralama => nesneMi(d) && typeof d.alan === 'string' && (d.yon === 'artan' || d.yon === 'azalan');

export interface ListeIzgarasi<S> {
  satirlar: S[];
  izgara: TabloIzgarasi;
  arac: TabloAraci<S>;
  gorunumler: ReactNode;
  suzgecNotu: ReactNode;
  suzgecTemizle: () => void;
  suzgecli: boolean;
  sayfaBoyuSecimi: { secenekler: readonly number[]; degistir: (boy: number) => void };
}

export function useListeIzgarasi<S, E extends object>({
  anahtar, etiket, sutunlar, satirlar, siralama, siralamaDegistir, sayfaBoyu, sayfaBoyuDegistir, gorunum,
}: Secenekler<S, E>): ListeIzgarasi<S> {
  const [sutunSuzgeci, sutunSuzgeciYaz] = useState<SutunSuzgeci>(BOS_SUZGEC);
  const [gizli, gizle] = useGizliSutunlar(anahtar);
  const [duzen, duzenYaz] = useTabloDuzeni(anahtar);
  // Kayıtlı görünüm şeridi durum sekmeleriyle üst üste kalabalık olmasın: yalnız kayıtlı görünüm varken ya da istenince çizilir.
  // Kayıtlı görünümler kullanıcıya göredir (3927); oturum bilinmiyorsa kaydetme yoktur.
  const kullaniciNo = useContext(QueryClientContext)?.getQueryData<Kullanici | null>(ortakAnahtarlar.oturum)?.id ?? null;
  const [kayitli] = useKayitliGorunumler(anahtar, kullaniciNo);
  const [gorunumAcik, gorunumAcikYaz] = useState(false);
  const seritte = gorunumAcik || kayitli.length > 0;

  const suzulmus = useMemo(
    () => sutunSuzgeciUygula(sutunlar.filter((s) => !s.suzgecsiz), satirlar, sutunSuzgeci, (s, r) => String(csvHucresi(s, r) ?? '')),
    [sutunlar, satirlar, sutunSuzgeci],
  );
  const suzgecli = Object.values(sutunSuzgeci).some((v) => v.trim() !== '');

  const simdiki = () => ({ ...gorunum.simdiki(), siralama, sayfaBoyu, sutunSuzgeci, gizli: [...gizli], duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    gorunum.uygula({ ...gorunum.varsayilan, ...d } as Partial<E>);
    siralamaDegistir(siralamaMi(d.siralama) ? d.siralama : null);
    const boy = SAYFA_BOYLARI.find((b) => b === d.sayfaBoyu) ?? SAYFA_BOYLARI[0];
    if (boy !== (sayfaBoyu ?? SAYFA_BOYLARI[0])) sayfaBoyuDegistir(boy);
    const suzgec = metinKaydi(d.sutunSuzgeci) ? d.sutunSuzgeci : BOS_SUZGEC;
    sutunSuzgeciYaz(suzgec);
    // Hazır görünüm sütun düzenine ve gizli sütunlara dokunmaz; kayıtlı görünüm kendi düzenini geri kurar.
    if (Array.isArray(d.gizli)) {
      const yeni = new Set(d.gizli.filter((a): a is string => typeof a === 'string'));
      for (const s of sutunlar.slice(1)) if (sutunGizliMi(yeni, s) !== sutunGizliMi(gizli, s)) sutunGizle(gizle, s, sutunGizliMi(yeni, s));
    }
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };

  return {
    satirlar: suzulmus,
    suzgecli,
    suzgecTemizle: () => { sutunSuzgeciYaz(BOS_SUZGEC); },
    izgara: {
      anahtar,
      suzgec: { degerler: sutunSuzgeci, degistir: (a, v) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: v })); } },
    },
    arac: {
      gorunum: { anahtar },
      csv: { ad: anahtar, satirlar: suzulmus },
      // 4424: araç satırında yalnız "Tablo seçenekleri"; görünüm kaydetme onun içinde, sayfa boyu sayfalamada.
      ...(!seritte && kullaniciNo !== null ? { gorunumKaydet: () => { gorunumAcikYaz(true); } } : {}),
    },
    sayfaBoyuSecimi: { secenekler: SAYFA_BOYLARI, degistir: sayfaBoyuDegistir },
    gorunumler: seritte && (
      <GorunumSekmeleri
        etiket={`${etiket}: kayıtlı görünümler`} tablo={anahtar}
        hazir={[{ ad: 'Varsayılan', deger: { ...gorunum.varsayilan, siralama: null, sayfaBoyu: SAYFA_BOYLARI[0], sutunSuzgeci: {} } }]}
        simdiki={simdiki} uygula={uygula}
      />
    ),
    suzgecNotu: suzgecli
      ? <p className="tc-sp-soluk tc-sp-suzgec-notu" role="status">Sütun süzgeci bu sayfadaki {satirlar.length} satırda süzer: {suzulmus.length} satır uyuyor.</p>
      : null,
  };
}

// `ara` verilirse `ara.sutun` sütununun süzgeci sunucu aramasıdır (bütün kayıtlar); araması tablonun üstünde duran liste vermez. `firma` verilirse Firma sütununun süzgeci firma seçicisidir (sunucuda). Öbür sütunlar yüklü sayfada süzer (3903-2).
export function sunucuSuzgecli(izgara: TabloIzgarasi, { ara, firma }: {
  ara?: { sutun: string; deger: string; degistir: (v: string) => void };
  firma?: { deger: SecilenFirma | null; degistir: (f: SecilenFirma | null) => void };
}): TabloIzgarasi {
  const sz = izgara.suzgec;
  if (sz === undefined) return izgara;
  return {
    ...izgara,
    suzgec: {
      ...sz,
      degerler: { ...sz.degerler, ...(ara ? { [ara.sutun]: ara.deger } : {}), ...(firma ? { firma: firma.deger?.ad ?? '' } : {}) },
      degistir: (a, v) => {
        if (ara && a === ara.sutun) ara.degistir(v);
        else if (firma && a === 'firma') { if (v === '') firma.degistir(null); }
        else sz.degistir(a, v);
      },
      ozel: (a) => (firma && a === 'firma'
        ? <MusteriArama etiket="Firma" zorunlu={false} logodanAl={false} deger={firma.deger} degistir={firma.degistir} />
        : sz.ozel?.(a)),
    },
  };
}
