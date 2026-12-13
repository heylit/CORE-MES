import { createPortal } from 'react-dom';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { onAfterRender, tekBolumAcik } from '../merkez/views.ts';
import { TeklifToplamaGovdesi } from './TeklifToplama.tsx';

// Merkez her çizimde #main'i yeniden yazar; gövde doğrudan yer tutucuya bağlansa her çizimde baştan kurulur ve açık giriş tablosu
// ya da yazılan gerekçe kaybolur. Gövde bu kalıcı düğümde yaşar; her çizimden sonra düğüm yeni yer tutucuya taşınır.
const kalici = typeof document === 'undefined' ? null : document.createElement('div');
onAfterRender(() => {
  const yer = document.querySelector('#main [data-tek-teklif-kok]');
  if (yer && kalici && kalici.parentNode !== yer) yer.appendChild(kalici);
});

/** 4438 b: talep sayfasının "Tedarikçiler ve teklifler" bölümü açıkken 4442'nin teklif tablosu olduğu gibi orada çizilir. */
export function TekSayfaTeklif({ r }: { r: PurchaseRequest }) {
  if (!kalici || !tekBolumAcik(r, 'teklifler')) return null;
  return createPortal(<TeklifToplamaGovdesi key={r.id} r={r} seritsiz />, kalici);
}
