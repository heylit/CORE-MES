// 4952: sunucu değişiklik emri olmayan revizyonu ayara göre yazmadan reddeder. Uyarır: kanca sorar, kişi sürdürürse aynı komut onay
// işaretiyle yeniden gider. Durdurur: ne yapılacağı yazar, sürdürme yolu yoktur. Ayar soru açıkken değiştiyse yeni cevap yeniden gösterilir.
import { useState, type ReactNode } from 'react';
import { YURURLUK_UYARI_NEDENI, yururlukTuruMetni } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { YururlukUyarisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { Dugme, GitBaglantisi, OnayPenceresi, Pencere } from '../arayuz/index.ts';
import './yururluk.css';

const DEGISIKLIKLER = '/degisiklik-yonetimi/degisiklikler';
const malzemeMetni = (m: { malzemeId: number; kod: string | null }): string => m.kod ?? `#${m.malzemeId}`;

interface Soru { uyari: YururlukUyarisi; onaylandi: boolean; cevapla: (surdur: boolean) => void }

function uyariOku(govde: { kod: string; ayrinti?: unknown } | null): YururlukUyarisi | null {
  const ayrinti = govde?.ayrinti as Partial<YururlukUyarisi> | null | undefined;
  return ayrinti?.neden === YURURLUK_UYARI_NEDENI ? ayrinti as YururlukUyarisi : null;
}

// Rota onayının cevabı: onay yazıldı ama Durdurur revizyonu yürürlüğe almadıysa engeli taşır.
export const yururlukEngeli = (cevap: unknown): YururlukUyarisi | null => (cevap as { yururlukEngeli?: YururlukUyarisi } | null | undefined)?.yururlukEngeli ?? null;

export interface YururlukOnayi {
  sor: <T>(gonder: (emirsizOnay: boolean) => Promise<T>) => Promise<T | null>;
  // Komut kısmen uygulandı: revizyon onaylandı ama ayar Durdurur olduğu için yürürlüğe girmedi.
  onaylandiAmaDurdu: (uyari: YururlukUyarisi) => void;
  pencere: ReactNode;
}

// govdeOku: çağıran modülün hatasından sunucu cevabını çıkarır. Vazgeçilirse ya da durursa null döner; hiçbir şey yazılmamıştır.
export function useYururlukOnayi(govdeOku: (hata: unknown) => { kod: string; ayrinti?: unknown } | null): YururlukOnayi {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const goster = (uyari: YururlukUyarisi, onaylandi = false) => new Promise<boolean>((coz) => {
    soruYaz({ uyari, onaylandi, cevapla: (c) => { soruYaz(null); coz(c); } });
  });
  const sor = async <T,>(gonder: (emirsizOnay: boolean) => Promise<T>): Promise<T | null> => {
    for (let onay = false; ;) {
      try {
        return await gonder(onay);
      } catch (h) {
        const uyari = uyariOku(govdeOku(h));
        if (uyari === null) throw h;
        if (!await goster(uyari)) return null;
        onay = true;
      }
    }
  };
  return { sor, onaylandiAmaDurdu: (uyari) => { void goster(uyari, true); }, pencere: soru === null ? null : <SoruPenceresi soru={soru} /> };
}

function SoruPenceresi({ soru: { uyari, onaylandi, cevapla } }: { soru: Soru }) {
  const kapat = () => { cevapla(false); };
  const konu = <p><span className="tc-yururluk-kod">{uyari.malzemeler.map(malzemeMetni).join(', ')}</span>{`: ${yururlukTuruMetni(uyari.tur)}`}</p>;
  if (uyari.kip === 'durdur') {
    return (
      <Pencere acik kapat={kapat} baslik="Yürürlüğe girmedi: değişiklik emri gerekiyor" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
        <div className="tc-yururluk-form">
          {konu}
          <p>{onaylandi ? 'Onayınız kaydedildi; revizyon onaylı bekliyor.' : 'Revizyon olduğu gibi duruyor, bir şey değişmedi.'} Bu revizyon yayına alınmış bir değişiklik emrine girince yürürlüğe alınabilir.</p>
          <GitBaglantisi to={DEGISIKLIKLER}>Değişiklik Yönetimi'ni aç</GitBaglantisi>
        </div>
      </Pencere>
    );
  }
  return (
    <OnayPenceresi acik baslik="Bu revizyon değişiklik emrinde yok" onayMetni="Yürürlüğe al" onayla={() => { cevapla(true); }} vazgec={kapat}>
      <div className="tc-yururluk-form">
        {konu}
        <p>Şimdi yürürlüğe girer; Kalite, Planlama, Üretim ve Tasarım onayı arkadan toplanır. Üretim bu onayı beklemez.</p>
        {uyari.musteriOnayi.length > 0 && <p className="tc-yururluk-uyari">{`Müşteri onayı bekliyor: ${uyari.musteriOnayi.map((t) => t.no).join(', ')}`}</p>}
      </div>
    </OnayPenceresi>
  );
}
