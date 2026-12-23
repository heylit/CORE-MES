import { useState, type ReactNode } from 'react';
import { Simge } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { farki, type TaslakToplam } from './taslak.ts';

const EN_COK_HANE = 7;
const eskisi = (t: TaslakToplam): string => (t.eski === null ? 'girilmemişti' : t.ilk !== t.eski ? `bu arada ${sayiYaz(t.eski)} oldu` : `${sayiYaz(t.eski)} idi`);
const isaretli = (n: number): string => (n > 0 ? `+${sayiYaz(n)}` : sayiYaz(n));

// Doğru toplam yazılan hücre. Boş bırakmak sıfır değildir: hücreden çıkınca eski sayı geri gelir. Satır da tıklanabilir olduğundan hücrenin
// tıklaması ve tuşları satıra geçmez. İlk değişiklikte alttaki çubuk çıkar; hücre onun altında kalmasın diye görünür yere kayar.
export function AdetHucresi({ etiket, deger, taslak, yaz }: { etiket: string; deger: number | null; taslak: TaslakToplam | undefined; yaz: (yeni: number | null) => void }) {
  const [bos, bosYaz] = useState(false);
  return (
    <span className="ug-adet" data-degisti={taslak === undefined ? undefined : ''}>
      <input aria-label={etiket} inputMode="numeric" autoComplete="off" maxLength={EN_COK_HANE} placeholder="—" value={bos ? '' : String(taslak?.yeni ?? deger ?? '')}
        onClick={(o) => { o.stopPropagation(); }} onFocus={(o) => { o.target.select(); }} onBlur={() => { bosYaz(false); }}
        onChange={(o) => { o.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); const r = o.target.value.replace(/\D/g, ''); bosYaz(r === ''); yaz(r === '' ? null : Number(r)); }}
        onKeyDown={(o) => { o.stopPropagation(); if (o.key === 'Escape') { bosYaz(false); yaz(null); } }} />
      {taslak !== undefined && (
        <small>{eskisi(taslak)}, {isaretli(farki(taslak))}</small>
      )}
    </span>
  );
}

// Neden, satıra basınca açılan pencerede de yazar: dokunmatikte ipucu okunmaz.
export function KilitliAdet({ neden, children }: { neden: string; children: ReactNode }) {
  return <span className="ug-kilit" title={neden}><Simge ad="lock" boyut="k" />{children}</span>;
}
