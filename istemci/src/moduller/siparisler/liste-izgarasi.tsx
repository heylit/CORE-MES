import { useContext, useMemo, useState, type ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import {
  csvHucresi, Dugme, GorunumSekmeleri, Secim, sutunSuzgeciUygula, type Sutun, type TabloAraci, type TabloIzgarasi,
} from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import type { Siralama } from '../../ortak/veri/liste-durumu.ts';
import { duzenCoz, useGizliSutunlar, useKayitliGorunumler, useTabloDuzeni } from '../../ortak/veri/tablo-tercihi.ts';
import { FirmaSecici, type SecilenFirma } from './FirmaSecici.tsx';

// 3903-2: satış listeleri (siparişler, teklifler, RFQ) malzeme kataloğu gibi veri ızgarasıdır: sütun genişliği, sırası,
// sabitleme, gizleme, sütun süzgeç satırı, kayıtlı görünüm ve CSV. Liste sunucuda sayfalanır; süzgeç satırı yüklü sayfada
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
}

export function useListeIzgarasi<S, E extends object>({
  anahtar, etiket, sutunlar, satirlar, siralama, siralamaDegistir, sayfaBoyu, sayfaBoyuDegistir, gorunum,
}: Secenekler<S, E>): ListeIzgarasi<S> {
  const [suzgecAcik, suzgecAcikYaz] = useState(false);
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
  const suzgecSatiri = (acik: boolean) => { suzgecAcikYaz(acik); if (!acik) sutunSuzgeciYaz(BOS_SUZGEC); };

  const simdiki = () => ({ ...gorunum.simdiki(), siralama, sayfaBoyu, sutunSuzgeci, gizli: [...gizli], duzen });
  const uygula = (d: unknown) => {
    if (!nesneMi(d)) return;
    gorunum.uygula({ ...gorunum.varsayilan, ...d } as Partial<E>);
    siralamaDegistir(siralamaMi(d.siralama) ? d.siralama : null);
    const boy = SAYFA_BOYLARI.find((b) => b === d.sayfaBoyu) ?? SAYFA_BOYLARI[0];
    if (boy !== (sayfaBoyu ?? SAYFA_BOYLARI[0])) sayfaBoyuDegistir(boy);
    const suzgec = metinKaydi(d.sutunSuzgeci) ? d.sutunSuzgeci : BOS_SUZGEC;
    sutunSuzgeciYaz(suzgec);
    suzgecAcikYaz(Object.values(suzgec).some((v) => v.trim() !== ''));
    // Hazır görünüm sütun düzenine ve gizli sütunlara dokunmaz; kayıtlı görünüm kendi düzenini geri kurar.
    if (Array.isArray(d.gizli)) {
      const yeni = new Set(d.gizli.filter((a): a is string => typeof a === 'string'));
      for (const s of sutunlar.slice(1)) if (yeni.has(s.anahtar) !== gizli.has(s.anahtar)) gizle(s.anahtar, yeni.has(s.anahtar));
    }
    if (nesneMi(d.duzen)) duzenYaz(duzenCoz(JSON.stringify(d.duzen)));
  };

  return {
    satirlar: suzulmus,
    suzgecli,
    suzgecTemizle: () => { sutunSuzgeciYaz(BOS_SUZGEC); },
    izgara: {
      anahtar,
      suzgec: suzgecAcik ? { degerler: sutunSuzgeci, degistir: (a, v) => { sutunSuzgeciYaz((o) => ({ ...o, [a]: v })); } } : undefined,
    },
    arac: {
      gorunum: { anahtar },
      csv: { ad: anahtar, satirlar: suzulmus },
      sag: (
        <span className="tc-sp-izgara-arac">
          {!seritte && kullaniciNo !== null && (
            <Dugme simge="plus" title="Görünümü kaydet" onClick={() => { gorunumAcikYaz(true); }}>
              <span className="tc-sp-dar-gizli">Görünümü kaydet</span>
            </Dugme>
          )}
          <Dugme simge="search" title="Süzgeç satırı" aria-pressed={suzgecAcik} onClick={() => { suzgecSatiri(!suzgecAcik); }}>
            <span className="tc-sp-dar-gizli">Süzgeç satırı</span>
          </Dugme>
          <Secim
            etiket="Sayfa boyu" value={String(sayfaBoyu ?? SAYFA_BOYLARI[0])} onChange={(o) => { sayfaBoyuDegistir(Number(o.target.value)); }}
            secenekler={SAYFA_BOYLARI.map((b) => ({ deger: String(b), baslik: `${String(b)} satır` }))}
          />
        </span>
      ),
    },
    gorunumler: seritte && (
      <GorunumSekmeleri
        etiket={`${etiket}: kayıtlı görünümler`} tablo={anahtar}
        hazir={[{ ad: 'Varsayılan', deger: { ...gorunum.varsayilan, siralama: null, sayfaBoyu: SAYFA_BOYLARI[0], sutunSuzgeci: {} } }]}
        simdiki={simdiki} uygula={uygula}
      />
    ),
    suzgecNotu: suzgecli
      ? <p className="tc-sp-soluk tc-sp-suzgec-notu" role="status">Süzgeç satırı bu sayfadaki {satirlar.length} satırda süzer: {suzulmus.length} satır uyuyor.</p>
      : null,
  };
}

// Liste araç satırında firma süzgeci. 768 ve altında arama ile aynı satırda tek düğmedir, basınca açılır (ilk kayıt ilk
// ekranda kalsın); geniş ekranda alanlar hep açıktır.
export function FirmaSuzgeci({ deger, degistir }: { deger: SecilenFirma | null; degistir: (f: SecilenFirma | null) => void }) {
  const [acik, acikYaz] = useState(false);
  return (
    <>
      <Dugme className="tc-sp-firma-ac" simge="building" aria-expanded={acik} onClick={() => { acikYaz(!acik); }}>
        {deger === null ? 'Firma' : deger.ad}
      </Dugme>
      <div className="tc-sp-firma-suzgec" data-acik={acik ? '' : undefined}>
        <FirmaSecici etiket="Firma" bosSecenek="Tüm firmalar" deger={deger} degistir={degistir} />
      </div>
    </>
  );
}
