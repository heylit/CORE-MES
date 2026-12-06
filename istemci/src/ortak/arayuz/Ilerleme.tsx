import './ilerleme.css';

export type IlerlemeTonu = 'calisiyor' | 'tamam' | 'uyari' | 'hata' | 'soluk';

interface Ozellikler {
  // null: henüz ölçülmedi; boş çubuk çizilir, ekran okuyucu sıfır değil "Ölçülmedi" duyar.
  deger: number | null;
  en: number;
  etiket: string;
  ton?: IlerlemeTonu;
  // Hedef çizgisi değerle aynı birimdedir; etiketi erişilebilir ada ve fare ipucuna eklenir.
  hedef?: { deger: number; etiket: string };
  ince?: boolean;
  className?: string;
}

// Yerli <progress> anlamı korunur; görünüm tarayıcıdan bağımsız tek çizimdir. Satır içi stil olmadığından hedef
// konumu SVG özniteliğiyle verilir.
export function Ilerleme({ deger, en, etiket, ton = 'calisiyor', hedef, ince = false, className }: Ozellikler) {
  const ust = en > 0 ? en : 1;
  // Ölçülmemiş değerde hedef çizgisi anlamsızdır (karşılaştırılacak dolgu yok).
  const hedefYeri = hedef && deger !== null ? `${String(Math.min(100, Math.max(0, (hedef.deger / ust) * 100)))}%` : null;
  return (
    <span className={['tc-ilerleme', className].filter(Boolean).join(' ')} data-ton={ton} data-boy={ince ? 'ince' : undefined} title={hedefYeri === null ? undefined : hedef?.etiket}>
      <progress
        max={ust}
        value={deger ?? 0}
        aria-label={hedef ? `${etiket}, ${hedef.etiket}` : etiket}
        aria-valuetext={deger === null ? 'Ölçülmedi' : undefined}
      />
      {hedefYeri !== null && (
        <svg className="tc-ilerleme-hedef" aria-hidden="true" focusable="false">
          <line x1={hedefYeri} x2={hedefYeri} y1="0" y2="100%" />
        </svg>
      )}
    </span>
  );
}
