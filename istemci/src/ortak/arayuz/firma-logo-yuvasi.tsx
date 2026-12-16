import { useState, type ComponentType, type ReactNode } from 'react';

// 4515 D4 (4508 ile ortak): firma aramalarının "Logo'da" satırları ve Logo'dan alma penceresi müşteri-tedarikçi modülündedir. Aramayı kullanan
// modüllerin bir kısmı onu ithal edemez (kat kuralı, ADR 0006: siparisler aynı kattadır); parçalar açılışta buraya kurulur (main.tsx).
// Kurulmamışsa (testte, başka giriş noktasında) Logo satırı ve pencere yoktur; arama bugünkü gibi yalnız CORE'da kalır.
export type FirmaAramaTuru = 'musteri' | 'tedarikci';
export interface LogoCariSecenegi {
  logoKayitNo: number;
  kod: string;
  ad: string;
  // Parçanın kendi satırı (alma penceresi formu bununla doldurur); kullanan modül içine bakmaz.
  kaynak: unknown;
}
export interface AlinanFirma { id: number; kod: string | null; ad: string }
export interface FirmaLogoAlmaOzellikleri { secenek: LogoCariSecenegi; tur: FirmaAramaTuru; kapat: () => void; alindi: (f: AlinanFirma) => void }
export interface FirmaLogoParcalari {
  // Yalnız CORE'da olmayan ve alınabilen cariler; Logo bağlı değilse ya da kişi firma yazamıyorsa liste boş, ileti dolu.
  useArama: (metin: string) => { secenekler: readonly LogoCariSecenegi[]; ileti: string | null; araniyor: boolean };
  AlmaPenceresi: ComponentType<FirmaLogoAlmaOzellikleri>;
}

const BOS = { secenekler: [] as const, ileti: null, araniyor: false };
const bosArama = () => BOS;
let parcalar: FirmaLogoParcalari | null = null;
export function firmaLogoParcalariniKur(p: FirmaLogoParcalari | null): void {
  parcalar = p;
}

// Arama metniyle Logo carileri; `al` alma penceresini açar, `pencere` aramanın açılır katmanının dışına konur. Kayıtla alindiSonra çağrılır.
export function useFirmaLogoSecimi(metin: string, o: { tur: FirmaAramaTuru; alindiSonra: (f: AlinanFirma) => void }): {
  secenekler: readonly LogoCariSecenegi[];
  ileti: string | null;
  araniyor: boolean;
  al: (s: LogoCariSecenegi) => void;
  pencere: ReactNode;
} {
  // Parçalar açılışta bir kez kurulur; kanca her çizimde aynıdır.
  const arama = (parcalar?.useArama ?? bosArama)(metin);
  const [alinan, alinanYaz] = useState<LogoCariSecenegi | null>(null);
  const Pencere = parcalar?.AlmaPenceresi;
  return {
    ...arama,
    al: alinanYaz,
    pencere: alinan !== null && Pencere !== undefined && (
      <Pencere secenek={alinan} tur={o.tur} kapat={() => { alinanYaz(null); }} alindi={(f) => { alinanYaz(null); o.alindiSonra(f); }} />
    ),
  };
}
