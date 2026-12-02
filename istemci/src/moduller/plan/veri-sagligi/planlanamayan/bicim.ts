// Bölümün sayı ve tarih biçimleri. Veri yoksa "—" yazılır; sıfır uydurulmaz.
const YOK = '—';
const sayiBicimi = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 });
const tarihBicimi = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const zamanBicimi = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const sayi = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? YOK : sayiBicimi.format(v));

// ISO tarih ("2026-10-23") yerel gün olarak okunur.
export function tarih(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return YOK;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime()) ? YOK : tarihBicimi.format(d);
}

export function zaman(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return YOK;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? YOK : zamanBicimi.format(d);
}
