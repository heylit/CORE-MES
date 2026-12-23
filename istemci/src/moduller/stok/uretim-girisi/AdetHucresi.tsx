import { useState, type ReactNode } from 'react';
import { Simge } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { farki, type TaslakToplam } from './taslak.ts';

const EN_COK_HANE = 7;
const eskisi = (t: TaslakToplam): string => (t.eski === null ? 'girilmemişti' : t.ilk !== t.eski ? `bu arada ${sayiYaz(t.eski)} oldu` : `${sayiYaz(t.eski)} idi`);
const isaretli = (n: number): string => (n > 0 ? `+${sayiYaz(n)}` : sayiYaz(n));

// Doğru toplam yazılan hücre. Boş bırakmak sıfır değildir: hücreden çıkınca eski sayı geri gelir. Satır da tıklanabilir olduğundan hücrenin
// tıklaması ve tuşları satıra geçmez. azalmaz: ekrandaki sayının altı yazılamıyorsa nedeni; yazılan taslağa girmez, hücreden çıkınca silinir. İlk değişiklikte alttaki çubuk çıkar; hücre onun altında kalmasın diye görünür yere kayar.
export function AdetHucresi({ etiket, deger, taslak, azalmaz, yaz }: { etiket: string; deger: number | null; taslak: TaslakToplam | undefined; azalmaz: string | null; yaz: (yeni: number | null) => void }) {
  // Taslağa girmeyen yazı: boş hücre ya da inilemeyen sayı.
  const [ham, hamYaz] = useState<string | null>(null);
  const [indi, indiYaz] = useState(false);
  const yazildi = (r: string): void => {
    const asagi = azalmaz !== null && r !== '' && Number(r) < (deger ?? 0);
    indiYaz(asagi);
    hamYaz(r === '' || asagi ? r : null);
    yaz(r === '' || asagi ? null : Number(r));
  };
  // "30" yerine "45" yazılırken ilk basamakta neden çıkıp kaybolmasın: yazı eski sayının basamağına ulaşınca ya da hücreden çıkınca görünür.
  const nedenGorunur = indi && (ham === null || ham.length >= String(deger ?? 0).length);
  return (
    <span className="ug-adet" data-degisti={taslak === undefined ? undefined : ''}>
      <input aria-label={etiket} inputMode="numeric" autoComplete="off" maxLength={EN_COK_HANE} placeholder="—" value={ham ?? String(taslak?.yeni ?? deger ?? '')} aria-invalid={nedenGorunur && ham !== null ? true : undefined}
        onClick={(o) => { o.stopPropagation(); }} onFocus={(o) => { o.target.select(); }} onBlur={() => { hamYaz(null); }}
        onChange={(o) => { o.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); yazildi(o.target.value.replace(/\D/g, '')); }}
        onKeyDown={(o) => { o.stopPropagation(); if (o.key === 'Escape') { hamYaz(null); indiYaz(false); yaz(null); } }} />
      {nedenGorunur && <small role="status">{azalmaz}</small>}
      {!indi && taslak !== undefined && (
        <small>{eskisi(taslak)}, {isaretli(farki(taslak))}</small>
      )}
    </span>
  );
}

// Neden, satıra basınca açılan pencerede de yazar: dokunmatikte ipucu okunmaz.
export function KilitliAdet({ neden, children }: { neden: string; children: ReactNode }) {
  return <span className="ug-kilit" title={neden}><Simge ad="lock" boyut="k" />{children}</span>;
}
