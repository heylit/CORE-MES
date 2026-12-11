import { useState } from 'react';
import { CokSatir, Dugme, Girdi, Pencere } from '../../../../ortak/arayuz/index.ts';
import type { RefakatKarti } from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { terminalOkutmasi } from './el-okuyucu.ts';
import { YetkiliCagir } from './YetkiliCagir.tsx';

// 3337-2 a: iş adımı refakat kartı okutularak ya da kart numarası girilerek başlar. 4404 D5: bu istasyona gelmiş malzeme etiketi (TS) de
// okutulabilir; `teslimden` etiketi sunucuda bu emrin kartına çevirir (etiket alınmış, bu istasyonun ve bu ya da yakın emrin olmalı). Kart yoksa yalnız yetkili kişi
// (`uretim-emirleri.kartsiz-baslat`) gerekçeyle başlatır. Son söz sunucunundur: kartın bu emrin açık kartı olduğunu orada denetler.
export const KARTSIZ_BASLATMA_ISLEMI = 'uretim-emirleri.kartsiz-baslat';
export const GEREKCE_AZAMI = 500;
export const ETIKET_BAGLANTISIZ = 'Bağlantı yok; malzeme etiketi çözülemiyor, refakat kartını okutun.';
export const ETIKET_BU_ISTE_YOK = 'Malzeme etiketi bu işte kullanılamıyor; refakat kartını okutun.';
type Kart = Pick<RefakatKarti, 'id' | 'etiket'>;

// Okutulan karekod (RP:<id>), ekrandaki etiket (UE-000120-P1) ya da çıplak kart numarası; çözülemezse null.
export function kartGirdisiCoz(ham: string, kartlar: readonly Kart[]): number | null {
  const metin = ham.trim();
  if (metin === '') return null;
  const okutma = terminalOkutmasi(metin);
  if (okutma.tur === 'kart') return okutma.kartId;
  // 3758 b: kart adı elle yazılırken boşluk, tire ve harf büyüklüğü fark etmez ("ue 004512 p1").
  const sade = (m: string) => m.toUpperCase().replace(/[\s-]+/g, '');
  const etiketle = kartlar.find((k) => sade(k.etiket) === sade(metin));
  if (etiketle) return etiketle.id;
  return /^\d{1,9}$/.test(metin) ? Number(metin) : null;
}

// 3337 Arayüz bakışı: bu işin kartları yalnız bilgi olarak görünür; dokunarak başlatmak kartın elde olmasını aramazdı.
// 3771 a: yetkisi olmayan operatör yetkiliyi çağırır (cagri: işin CORE emri ve adımı); izin gelince `izinle` işi izinle başlatır.
export function KartlaBaslat({ is, kartlar, yetkili, kartla, kartsiz, kamera, kapat, cagri = null, izinle, teslimden }: {
  is: string; kartlar: readonly Kart[]; yetkili: boolean;
  kartla: (kartId: number) => void; kartsiz: (gerekce: string) => void; kamera: () => void; kapat: () => void;
  cagri?: { emirId: number; isEmriId: number | null } | null; izinle?: (izinId: number) => void;
  // Hata iletisini sunucudan taşıyan Error ile reddeder; verilmezse (CORE dışı iş, stok yetkisi yok) etiket kullanılamaz.
  teslimden?: (kod: string) => Promise<number>;
}) {
  const [girdi, girdiYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  const [cozuluyor, cozuluyorYaz] = useState(false);
  const gonder = () => {
    const okutma = terminalOkutmasi(girdi.trim());
    if (okutma.tur === 'teslim') {
      if (teslimden === undefined) { hataYaz(ETIKET_BU_ISTE_YOK); return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { hataYaz(ETIKET_BAGLANTISIZ); return; }
      cozuluyorYaz(true);
      teslimden(okutma.kod).then((id) => { cozuluyorYaz(false); kartla(id); }, (h: unknown) => {
        cozuluyorYaz(false);
        hataYaz(h instanceof Error && h.message !== '' ? h.message : ETIKET_BAGLANTISIZ);
      });
      return;
    }
    const id = kartGirdisiCoz(girdi, kartlar);
    if (id === null) { hataYaz('Kart okunamadı; karekodu okutun ya da kart numarasını yazın.'); return; }
    kartla(id);
  };
  return (
    <Pencere acik kapat={kapat} baslik="Refakat kartını okut" alt={<Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>}>
      <p role="alert"><strong>Kart okutulmadan iş başlamaz.</strong></p>
      <p>{is}: kartı ya da bu istasyona gelen malzeme etiketini el okuyucuyla okutun ya da kartın üstündeki numarayı yazın.</p>
      <form onSubmit={(e) => { e.preventDefault(); gonder(); }}>
        <Girdi etiket="Kart" autoFocus autoComplete="off" placeholder="RP 120, UE-000120-P1 ya da TS-000124" value={girdi} hata={hata ?? undefined}
          onChange={(e) => { girdiYaz(e.target.value); hataYaz(null); }} />
        <Dugme type="submit" simge="play" disabled={girdi.trim() === '' || cozuluyor}>Kartla başlat</Dugme>
        <Dugme type="button" tur="ikincil" simge="camera" onClick={kamera}>Kamerayla okut</Dugme>
      </form>
      {kartlar.length > 0 ? (
        <p className="tc-ay1-soluk">Bu işin kartları: {kartlar.map((k) => k.etiket).join(', ')}. Kart elde olmalı; listeden seçilmez.</p>
      ) : null}
      {yetkili ? (
        <form onSubmit={(e) => { e.preventDefault(); if (gerekce.trim() !== '') kartsiz(gerekce.trim()); }}>
          <CokSatir etiket="Kartsız başlatma gerekçesi" maxLength={GEREKCE_AZAMI} value={gerekce} onChange={(e) => gerekceYaz(e.target.value)}
            ipucu="Gerekçe kayda geçer, kart listesinde Gerekçeli görünür." />
          <Dugme type="submit" tur="ikincil" simge="alert" disabled={gerekce.trim() === ''}>Kartsız başlat</Dugme>
        </form>
      ) : cagri !== null && izinle !== undefined
        ? <YetkiliCagir emirId={cagri.emirId} isEmriId={cagri.isEmriId} izinle={izinle} />
        : <p className="tc-ay1-soluk">Kart yoksa yetkili kişi gerekçeyle başlatır.</p>}
    </Pencere>
  );
}
