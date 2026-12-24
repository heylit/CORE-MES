// 4952: ayar Uyarır iken sunucu değişiklik emri olmayan revizyonu yazmadan reddeder. Kanca uyarıyı gösterir; kişi sürdürürse aynı komut
// onay işaretiyle yeniden gider. Ayar arada Durdurur olduysa sunucu yine reddeder.
import { useState, type ReactNode } from 'react';
import { YURURLUK_TURU_ADLARI, YURURLUK_UYARI_NEDENI } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { YururlukUyarisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { OnayPenceresi } from '../../../ortak/arayuz/index.ts';
import { malzemeMetni } from '../gosterim.tsx';
import '../degisiklik-yonetimi.css';

interface Soru { uyari: YururlukUyarisi; cevapla: (surdur: boolean) => void }

function uyariOku(govde: { kod: string; ayrinti?: unknown } | null): YururlukUyarisi | null {
  if (govde?.kod !== 'ONAY_GEREKLI') return null;
  const ayrinti = govde.ayrinti as Partial<YururlukUyarisi> | null | undefined;
  return ayrinti?.neden === YURURLUK_UYARI_NEDENI ? ayrinti as YururlukUyarisi : null;
}

// govdeOku: çağıran modülün hatasından sunucu cevabını çıkarır. Vazgeçilirse null döner; hiçbir şey yazılmamıştır.
export function useYururlukOnayi(govdeOku: (hata: unknown) => { kod: string; ayrinti?: unknown } | null): {
  sor: <T>(gonder: (emirsizOnay: boolean) => Promise<T>) => Promise<T | null>; pencere: ReactNode;
} {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const sor = async <T,>(gonder: (emirsizOnay: boolean) => Promise<T>): Promise<T | null> => {
    try {
      return await gonder(false);
    } catch (h) {
      const uyari = uyariOku(govdeOku(h));
      if (uyari === null) throw h;
      const surdur = await new Promise<boolean>((coz) => { soruYaz({ uyari, cevapla: (c) => { soruYaz(null); coz(c); } }); });
      return surdur ? await gonder(true) : null;
    }
  };
  const pencere = soru === null ? null : (
    <OnayPenceresi acik baslik="Bu revizyon değişiklik emrinde yok" onayMetni="Yürürlüğe al" onayla={() => { soru.cevapla(true); }} vazgec={() => { soru.cevapla(false); }}>
      <div className="tc-dy-form">
        <p><span className="tc-dy-mono">{soru.uyari.malzemeler.map(malzemeMetni).join(', ')}</span>{`: ${YURURLUK_TURU_ADLARI[soru.uyari.tur].toLocaleLowerCase('tr')}`}</p>
        <p>Şimdi yürürlüğe girer; Kalite, Planlama, Üretim ve Tasarım onayı arkadan toplanır. Üretim bu onayı beklemez.</p>
        {soru.uyari.musteriOnayi !== null && <p className="tc-dy-not tc-dy-not-uyari">{`Müşteri onayı bekliyor: ${soru.uyari.musteriOnayi.no}`}</p>}
      </div>
    </OnayPenceresi>
  );
  return { sor, pencere };
}
