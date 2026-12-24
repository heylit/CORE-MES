import type { ReactNode } from 'react';
import { Dugme, DurumKutusu, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';

// 4240 D5: İş ayrıntısı penceresinin Bildirimler sekmesi; bugünkü "Bilgiler" penceresinin yerini alır. Üstte işin bildirimleri tabloda
// (tür, bildirim, eylem); bildirimin kendi açtığı yer varsa "Aç" pencereyi kapatıp onu açar (bugünkü dokunma eylemi). Altında
// Bilgiler'in öteki parçaları (planlı duruş ve vardiya notu bantları, refakat kartı, etiketler, malzeme ve sepet çipleri) olduğu gibi.
export interface BildirimSekmesiBilgisi {
  satirlar: readonly TerminalUyarisi[];
  // Bilgiler'in tablo dışı parçaları; boşsa çizilmez.
  ek: ReactNode;
  // Tablo dışı parçaların sayısı (bant, kart, etiket): hiçbiri yoksa ve tablo boşsa "uyarı ya da not yok" yazılır. Sekmenin sayısı
  // yalnız tablo satırlarıdır; bantlar (planlı duruş, vardiya notu) sayılmaz.
  ekSayisi: number;
}

type Ton = TerminalUyarisi['ton'];
// Tür adı, rengi ve simgesi birlikte tondan gelir (Arayüz ön bakışı 4240-D5): bildirimin kendi simgesi metnin yanında değil, türde aynıdır.
const TUR: Readonly<Record<Ton, { ad: string; ton: 'hata' | 'uyari' | undefined; simge: SimgeAdi }>> = {
  durdu: { ad: 'Engel', ton: 'hata', simge: 'x' },
  durakli: { ad: 'Bekleme', ton: 'uyari', simge: 'pause' },
  ayar: { ad: 'Uyarı', ton: 'uyari', simge: 'alert' },
  sirada: { ad: 'Bilgi', ton: undefined, simge: 'bell' },
  calisiyor: { ad: 'İşlem', ton: undefined, simge: 'check' },
};

export function BildirimSekmesi({ bilgi, kapat }: { bilgi: BildirimSekmesiBilgisi; kapat: () => void }) {
  const { satirlar, ek, ekSayisi } = bilgi;
  const sutunlar: Sutun<TerminalUyarisi>[] = [
    {
      anahtar: 'tur', baslik: 'Tür', kirilmaz: true, hucre: (u) => (
        <span className="tc-ay1-hz-cip" data-ton={TUR[u.ton].ton} data-sakin=""><Simge ad={TUR[u.ton].simge} boyut="k" /><span>{TUR[u.ton].ad}</span></span>
      ),
    },
    { anahtar: 'bildirim', baslik: 'Bildirim', kartTamSatir: true, hucre: (u) => <span className="tc-ay1-bs-metin">{u.metin}</span> },
    {
      anahtar: 'eylem', baslik: 'Eylem', hizala: 'sag', kirilmaz: true, hucre: (u) => (u.eylem
        ? <Dugme tur="ikincil" {...(u.eylem.etiket === 'Geri al' ? { simge: 'back' as const } : {})} onClick={() => { u.kapat?.(); u.eylem!.yap(); }}>{u.eylem.etiket}</Dugme>
        : u.ac
        ? <Dugme tur="ikincil" simge="chev-right" aria-label={`${u.aria ?? u.metin} · aç`} onClick={() => { kapat(); u.ac!(); }}>Aç</Dugme>
        : <span className="tc-ay1-ia-yok" aria-label="Eylem yok">—</span>),
    },
  ];
  return (
    <div className="tc-ay1-bs">
      {satirlar.length === 0 && ekSayisi === 0
        ? <div className="tc-ay1-bs-bos"><DurumKutusu durum="bos" mesaj="Bu iş için uyarı ya da not yok" /></div>
        : satirlar.length ? <Tablo<TerminalUyarisi> etiket="İşin bildirimleri" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(u) => u.anahtar} bosMesaj="Bildirim yok" /> : null}
      {ek ? <div className="tc-ay1-bs-ek tc-ay1-bilgiler">{ek}</div> : null}
    </div>
  );
}
