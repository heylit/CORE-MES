// Durağın palet sayısı: kalem başına değil, araç o noktaya yanaşınca inecek ya da alınacak toplam olarak bir kez girilir.
import { useState } from 'react';
import { durakPaletleri } from '#paylasilan/sevk-yuku.ts';
import type { Is } from '#paylasilan/sozlesme/sevkiyat.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useDurakPaleti } from './veri.ts';

const EN_COK = 100;
// Alan boşsa ya da yazı sayı değilse kaydedilecek değer: null siler, undefined geçersizdir.
export function paletOku(metin: string): number | null | undefined {
  const m = metin.trim();
  if (m === '') return null;
  return /^\d{1,3}$/.test(m) && Number(m) <= EN_COK ? Number(m) : undefined;
}

// Bilinen toplam ve sayısı girilmemiş kalemler; sonradan gelen kalem girilmiş sayının içinde sayılmaz.
export function durakPaletOzeti(isler: readonly Is[]): { toplam: number | null; sayilmayan: number } {
  const p = durakPaletleri(isler.map((i) => ({ palet: i.paletSayisi, durakPaleti: i.durakPaleti })));
  const bilinen = p.filter((x) => x !== null);
  return { toplam: bilinen.length ? bilinen.reduce((t, x) => t + x, 0) : null, sayilmayan: p.length - bilinen.length };
}

// isler: durağın al-bırak dışındaki işleri; al-bırak kendi sayısını taşır.
export function DurakPaletiAlani({ ad, isler }: { ad: string; isler: readonly Is[] }) {
  const { toplam, sayilmayan } = durakPaletOzeti(isler);
  const kayitli = toplam === null || sayilmayan > 0 ? '' : String(toplam);
  const [taslak, setTaslak] = useState<string | null>(null);
  const komut = useDurakPaleti();
  const { bildir } = useBildirim();
  const metin = taslak ?? kayitli, okunan = paletOku(metin);
  const yaz = () => {
    if (taslak === null || komut.isPending) return;
    if (taslak.trim() === kayitli) { setTaslak(null); return; }
    if (okunan === undefined) return;
    komut.mutate({ isler: isler.map((i) => ({ id: i.id, surum: i.surum })), palet: okunan }, {
      onSuccess: () => setTaslak(null),
      onError: (h) => { setTaslak(null); bildir('hata', hataIletisi(h, 'Palet sayısı yazılamadı')); },
    });
  };
  return (
    <span className="tc-sevkiyat-durak-paleti">
      <label>
        Palet
        <input className="tc-sevkiyat-kutu" inputMode="numeric" value={metin} placeholder="?" aria-label={`${ad} durağının palet sayısı`} aria-invalid={okunan === undefined || undefined} disabled={komut.isPending}
          title="Durakta inecek ya da alınacak toplam palet; kalemlerin hepsi için bir kez yazılır"
          onChange={(e) => setTaslak(e.target.value)} onBlur={yaz}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') setTaslak(null); }} />
      </label>
      {okunan === undefined ? <strong className="tc-sevkiyat-uyari">0 ile {EN_COK} arası tam sayı yazın.</strong>
        : toplam !== null && sayilmayan > 0 ? <strong className="tc-sevkiyat-uyari">{toplam} palet girildi, {sayilmayan} kalem eksik; toplamı yazın</strong>
          : toplam === null && taslak === null ? <em>bilinmiyor</em> : null}
    </span>
  );
}
