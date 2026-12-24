// Aynı adlı firma kartı: sunucu onaysız ikinci kartı yazmaz ve var olanları döner. Kanca onları gösterir; kişi "Yine de ekle" derse
// aynı komut görülen kayıtlarla yinelenir, var olanı seçerse hiçbir şey yazılmaz. Firmayı birden çok modül açtığı için ortaktır.
import { useState, type ReactNode } from 'react';
import type { BenzerFirma } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { ApiHatasi } from '../veri/api.ts';
import { Dugme } from './Dugme.tsx';
import { OnayPenceresi } from './OnayPenceresi.tsx';
import { Rozet } from './Rozet.tsx';
import './benzer-firma.css';

const TUR_ADI = { musteri: 'Müşteri', tedarikci: 'Tedarikçi', ikisi: 'Müşteri ve tedarikçi' } satisfies Record<BenzerFirma['tur'], string>;

export function benzerFirmaOku(hata: unknown): BenzerFirma[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const firmalar = (hata.govde.ayrinti as { benzerFirmalar?: BenzerFirma[] } | null | undefined)?.benzerFirmalar;
  return Array.isArray(firmalar) && firmalar.length > 0 ? firmalar : null;
}

export type BenzerFirmaSonucu<T> = { yazilan: T } | { secilen: BenzerFirma };
// uygun verilmezse her satır seçilebilir; uygun olmayan satır düğmesiz görünür.
export interface VarOlanSecimi { etiket: string; uygun?: (f: BenzerFirma) => boolean }
type Karar = 'ekle' | 'vazgec' | BenzerFirma;
interface Soru { firmalar: BenzerFirma[]; cevapla: (karar: Karar) => void }

// Vazgeçilirse sunucunun reddi olduğu gibi yükselir: form açık kalır ve iletisi var olan firmayı söyler.
export function useBenzerFirmaOnayi(varOlan?: VarOlanSecimi): {
  sor: <T>(gonder: (benzerOnayi?: number[]) => Promise<T>) => Promise<BenzerFirmaSonucu<T>>; pencere: ReactNode;
} {
  const [soru, setSoru] = useState<Soru | null>(null);
  const kararAl = (firmalar: BenzerFirma[]) => new Promise<Karar>((coz) => {
    setSoru({ firmalar, cevapla: (karar) => { setSoru(null); coz(karar); } });
  });
  const sor = async <T,>(gonder: (benzerOnayi?: number[]) => Promise<T>): Promise<BenzerFirmaSonucu<T>> => {
    let onay: number[] | undefined;
    for (;;) {
      try {
        return { yazilan: await gonder(onay) };
      } catch (h) {
        const firmalar = benzerFirmaOku(h);
        if (firmalar === null) throw h;
        const karar = await kararAl(firmalar);
        if (karar === 'vazgec') throw h;
        if (karar !== 'ekle') return { secilen: karar };
        onay = firmalar.map((f) => f.id);
      }
    }
  };
  const pencere = soru === null ? null : (
    <OnayPenceresi acik baslik="Bu adla kayıtlı firma var" onayMetni="Yine de ekle" ikincil onayla={() => soru.cevapla('ekle')} vazgec={() => soru.cevapla('vazgec')}>
      <div className="tc-benzer">
        <p>Aynı firmanın iki kartı olursa siparişleri, faturaları ve sevkleri ikiye bölünür. Yalnız ayrı bir firmaysa ekleyin.</p>
        <ul aria-label="Kayıtlı firmalar">
          {soru.firmalar.map((f) => (
            <li key={f.id}>
              <span className="tc-benzer-ad">
                <strong>{f.ad}</strong>{!f.aktif && <Rozet ton="uyari">Pasif</Rozet>}
                <small>{[f.kod, TUR_ADI[f.tur], f.il, f.vergiNo === null ? null : `Vergi no ${f.vergiNo}`].filter(Boolean).join(' · ')}</small>
              </span>
              {varOlan && (varOlan.uygun?.(f) ?? true) && <Dugme aria-label={`${f.ad}: ${varOlan.etiket}`} onClick={() => soru.cevapla(f)}>{varOlan.etiket}</Dugme>}
            </li>
          ))}
        </ul>
      </div>
    </OnayPenceresi>
  );
  return { sor, pencere };
}
