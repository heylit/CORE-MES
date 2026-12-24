import { useState, type ReactNode } from 'react';
import { Dugme } from './Dugme.tsx';
import './kalem-tablosu.css';

// Ortak kalem tablosu (4423): formdaki kalemler hizalı tek satırda yazılır; sütun başlığı bir kez üstte, satırdaki alan etiketi
// ekran okuyucuya kalır. İkincil alanlar (açıklama, takvim, gerekçe) satırın altında açılan ayrıntıdadır: satır alta uzamaz.
// Kap daralınca (yan pencere, telefon) her kalem iki sütunlu karta döner; hücrenin üstünde sütun başlığı tek satır yazılır, yan yana
// kutular aynı hizada başlar. Alanın kendi etiketi ("Kalem 2 miktar") ekran okuyucuya kalır. Ölçü kaptan gelir, ekrandan değil.

// no: sıra sütunu; dar: tek sayı (KDV, gün); kisa: miktar, fiyat, tarih; orta: seçim; genis: kart, tanım.
export type KalemSutunGenisligi = 'dar' | 'kisa' | 'orta' | 'genis';

export interface KalemSutunu {
  anahtar: string;
  baslik: string;
  genislik: KalemSutunGenisligi;
  hizala?: 'sag';
  zorunlu?: boolean;
}

interface Ozellikler<T> {
  etiket: string;
  sutunlar: readonly KalemSutunu[];
  satirlar: readonly T[];
  satirAnahtari: (t: T) => string | number;
  hucre: (t: T, i: number, sutun: string) => ReactNode;
  // Satırın altında her zaman duran kısa not (sığmayan ad gibi); açılıp kapanmaz.
  altNot?: (t: T, i: number) => ReactNode;
  // Satırın ayrıntısı; null ise satırda ayrıntı düğmesi çizilmez.
  ayrinti?: (t: T, i: number) => ReactNode | null;
  // Ayrıntının kapalıyken düğmede okunan özeti ("Açıklama, teslim takvimi"); hatalı ya da dolu ayrıntı ilk çizimde açıktır.
  ayrintiOzeti?: (t: T, i: number) => string | null;
  ayrintiAcik?: (t: T, i: number) => boolean;
  sil?: (i: number) => void;
  silinir?: (t: T, i: number) => boolean;
  ekle?: { metin: string; yap: () => void };
  // Kalem yokken tablonun yerinde yazan cümle.
  bosMesaj?: string;
}

export function KalemTablosu<T>({
  etiket, sutunlar, satirlar, satirAnahtari, hucre, altNot, ayrinti, ayrintiOzeti, ayrintiAcik, sil, silinir, ekle, bosMesaj,
}: Ozellikler<T>) {
  const [acik, acikYaz] = useState<ReadonlySet<string | number>>(() => new Set());
  const ac = (k: string | number) => acikYaz((o) => { const y = new Set(o); if (y.has(k)) y.delete(k); else y.add(k); return y; });
  return (
    <div className="tc-kt" role="group" aria-label={etiket}>
      <div className="tc-kt-satir tc-kt-baslik" aria-hidden="true">
        <span className="tc-kt-hucre tc-kt-no">#</span>
        {sutunlar.map((s) => (
          <span key={s.anahtar} data-sutun={s.anahtar} className={`tc-kt-hucre tc-kt-${s.genislik}${s.hizala === 'sag' ? ' tc-kt-sag' : ''}`}>
            {s.baslik}{s.zorunlu && <span className="tc-alan-zorunlu"> *</span>}
          </span>
        ))}
        <span className="tc-kt-hucre tc-kt-eylem" />
      </div>
      {satirlar.length === 0 && bosMesaj !== undefined && <p className="tc-kt-bos">{bosMesaj}</p>}
      <ol className="tc-kt-liste">
        {satirlar.map((t, i) => {
          const k = satirAnahtari(t);
          const icerik = ayrinti?.(t, i) ?? null;
          const zorla = ayrintiAcik?.(t, i) ?? false;
          const goster = icerik !== null && (zorla || acik.has(k));
          const ozet = ayrintiOzeti?.(t, i) ?? null;
          return (
            <li key={k} className="tc-kt-kalem" aria-label={`${etiket} ${String(i + 1)}`} data-acik={goster ? '' : undefined}>
              <div className="tc-kt-satir">
                <span className="tc-kt-hucre tc-kt-no">{i + 1}</span>
                {sutunlar.map((s) => (
                  <div key={s.anahtar} data-sutun={s.anahtar} className={`tc-kt-hucre tc-kt-${s.genislik}${s.hizala === 'sag' ? ' tc-kt-sag' : ''}`} data-baslik={`${s.baslik}${s.zorunlu ? ' *' : ''}`}>
                    {hucre(t, i, s.anahtar)}
                  </div>
                ))}
                <span className="tc-kt-hucre tc-kt-eylem">
                  {icerik !== null && (
                    <Dugme
                      simge={goster ? 'up' : 'down'} aria-expanded={goster} disabled={zorla}
                      aria-label={`${etiket} ${String(i + 1)} ayrıntı${ozet === null ? '' : `: ${ozet}`}`}
                      title={ozet ?? 'Ayrıntı'} onClick={() => { ac(k); }}
                    />
                  )}
                  {sil && (silinir?.(t, i) ?? true) && (
                    <Dugme simge="trash" aria-label={`${etiket} ${String(i + 1)} sil`} onClick={() => { sil(i); }} />
                  )}
                </span>
              </div>
              {altNot?.(t, i)}
              {goster && <div className="tc-kt-ayrinti">{icerik}</div>}
            </li>
          );
        })}
      </ol>
      {ekle && <div className="tc-kt-ekle"><Dugme simge="plus" onClick={ekle.yap}>{ekle.metin}</Dugme></div>}
    </div>
  );
}
