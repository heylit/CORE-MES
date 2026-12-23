import { Suspense, useState, type ComponentType, type ReactNode } from 'react';

// 4463: malzeme seçicilerinin "Logo'da" bölümü ve Logo'dan alma penceresi malzemeler modülündedir. Seçiciyi kullanan modüllerin
// çoğu malzemeleri ithal edemez (kat kuralı, ADR 0006); parçalar açılışta buraya kurulur (main.tsx), seçici bu kancayla çizer.
// Kurulmamışsa (testte, başka giriş noktasında) bölüm de pencere de yoktur; seçici bugünkü gibi kalır.
export interface LogoKartOzeti {
  logoKayitNo: number;
  kod: string;
  ad: string | null;
  kartTuru: string | null;
  birimSeti: string | null;
  koduUyar: boolean;
}
export interface MalzemeLogoParcalari {
  Bolum: ComponentType<{ metin: string; alIste: (k: LogoKartOzeti) => void; kartIsteYolu?: string }>;
  AlmaPenceresi: ComponentType<{ satir: LogoKartOzeti; kapat: () => void; alindiSonra?: () => void }>;
  // 4540: Logo'dan gelen belgede CORE'da kartı olmayan kalemin eylemleri (CORE'a al, Eşleştir); yazamayan kişide çizilmez.
  KalemEylemleri?: ComponentType<{ kod: string; bitti?: () => void }>;
  // 4763: seçili belgelerin CORE'da olmayan malzemelerini önizleyip birlikte açan pencere; yalnız malzemeler.yaz olana açılır.
  TopluKalemler?: ComponentType<{ kodlar: readonly string[]; kapat: () => void; bitti?: () => void }>;
}

let parcalar: MalzemeLogoParcalari | null = null;
export function malzemeLogoParcalariniKur(p: MalzemeLogoParcalari | null): void {
  parcalar = p;
}

// `bolum` seçicinin listesinin altına, `pencere` seçicinin açılır katmanının dışına konur: pencere açılınca liste kapanabilir.
// `alindiSonra` kart taslak açıldıktan sonra çağrılır (talep kalemi Logo adıyla "kart bekler" yazılır).
export function useMalzemeLogoSecimi(o: { kartIsteYolu?: string; alindiSonra?: (k: LogoKartOzeti) => void } = {}): {
  bolum: (metin: string) => ReactNode;
  pencere: ReactNode;
} {
  const [alinan, alinanYaz] = useState<LogoKartOzeti | null>(null);
  const p = parcalar;
  if (p === null) return { bolum: () => null, pencere: null };
  const { Bolum, AlmaPenceresi } = p;
  return {
    bolum: (metin) => <Suspense fallback={null}><Bolum metin={metin} alIste={alinanYaz} kartIsteYolu={o.kartIsteYolu} /></Suspense>,
    pencere: alinan && (
      <Suspense fallback={null}>
        <AlmaPenceresi satir={alinan} kapat={() => { alinanYaz(null); }} alindiSonra={() => { o.alindiSonra?.(alinan); }} />
      </Suspense>
    ),
  };
}

// 4540: Logo kalem satırındaki eylemler; parçalar kurulmamışsa (testte, başka giriş noktasında) hiçbir şey çizilmez.
export function MalzemeLogoKalemEylemleri(o: { kod: string; bitti?: () => void }): ReactNode {
  const E = parcalar?.KalemEylemleri;
  if (E === undefined) return null;
  return <Suspense fallback={null}><E {...o} /></Suspense>;
}
export function MalzemeLogoTopluEkleme(o: { kodlar: readonly string[]; kapat: () => void; bitti?: () => void }): ReactNode {
  const T = parcalar?.TopluKalemler;
  if (T === undefined) return null;
  return <Suspense fallback={null}><T {...o} /></Suspense>;
}
