import type { ReactNode } from 'react';
import { Dugme, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';

// 4240 D5: İş ayrıntısı penceresinin Bildirimler sekmesi; bugünkü "Bilgiler" penceresinin yerini alır. Üstte işin bildirimleri satırda
// (türün simgesi, metin, eylem); bildirimin kendi açtığı yer varsa "Aç" pencereyi kapatıp onu açar (bugünkü dokunma eylemi). Altında
// Bilgiler'in öteki parçaları (planlı duruş ve vardiya notu bantları, refakat kartı, etiketler, malzeme ve sepet çipleri) olduğu gibi.
export interface BildirimSekmesiBilgisi {
  satirlar: readonly TerminalUyarisi[];
  // Bilgiler'in liste dışı parçaları; boşsa çizilmez.
  ek: ReactNode;
  // Liste dışı parçaların sayısı (bant, kart, etiket): hiçbiri yoksa ve liste boşsa "uyarı ya da not yok" yazılır. Sekmenin sayısı
  // yalnız liste satırlarıdır; bantlar (planlı duruş, vardiya notu) sayılmaz.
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
  return (
    <div className="tc-ay1-bs">
      {satirlar.length === 0 && ekSayisi === 0
        ? <div className="tc-ay1-bs-bos"><DurumKutusu durum="bos" mesaj="Bu iş için uyarı ya da not yok" /></div>
        : satirlar.length ? (
          <ul className="tc-ay1-bs-liste" aria-label="İşin bildirimleri">
            {satirlar.map((u) => (
              <li key={u.anahtar} data-ton={TUR[u.ton].ton}>
                <span className="tc-ay1-bs-simge" role="img" aria-label={TUR[u.ton].ad} title={TUR[u.ton].ad}><Simge ad={TUR[u.ton].simge} /></span>
                <span className="tc-ay1-bs-metin">{u.metin}</span>
                {u.eylem ? <Dugme tur="ikincil" {...(u.eylem.etiket === 'Geri al' ? { simge: 'back' as const } : {})} onClick={() => { u.kapat?.(); u.eylem!.yap(); }}>{u.eylem.etiket}</Dugme>
                  : u.ac ? <Dugme tur="ikincil" simge="chev-right" aria-label={`${u.aria ?? u.metin} · aç`} onClick={() => { kapat(); u.ac!(); }}>Aç</Dugme> : null}
              </li>
            ))}
          </ul>
        ) : null}
      {ek ? <div className="tc-ay1-bs-ek tc-ay1-bilgiler">{ek}</div> : null}
    </div>
  );
}
