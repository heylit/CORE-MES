import { formulKoru } from '../../../ortak/veri/csv.ts';
import { denetimAciklamasi, denetimBasligi } from './kurallar/denetim-takvimi.ts';
import { gunEkle } from './tarih.ts';
import type { Denetim, Profil } from './tipler.ts';

// Dışa aktarma (.ics, .csv, indirme, yazdırma) prototipteki gibi kalır (envanter 7 son satır). Dosya tarayıcıda üretilir; dış servis yok.

const icsKacis = (v: string): string => v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// RFC 5545: satır 75 sekizliği geçmez; devam satırı boşlukla başlar (UTF-8 karakter bölünmez).
export function icsKatla(satir: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let n = 0;
  let sinir = 75;
  for (const ch of satir) {
    const b = enc.encode(ch).length;
    if (n + b > sinir) { out.push(cur); cur = ch; n = b; sinir = 74; } else { cur += ch; n += b; }
  }
  out.push(cur);
  return out.join('\r\n ');
}

export interface TakvimOlayi { kimlik: string; baslik: string; aciklama: string; baslangic: string; bitis: string; sonGun: boolean }

export function icsEtkinligi(o: TakvimOlayi, simdi: Date = new Date()): string[] {
  const damga = simdi.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const baslik = icsKacis(o.baslik);
  const L = [
    'BEGIN:VEVENT', `UID:${o.kimlik}@denetim-hazirlik`, `DTSTAMP:${damga}`, `DTSTART;VALUE=DATE:${o.baslangic.replace(/-/g, '')}`,
    `DTEND;VALUE=DATE:${gunEkle(o.bitis, 1).replace(/-/g, '')}`, `SUMMARY:${baslik}`, `DESCRIPTION:${icsKacis(o.aciklama)}`,
    `TRANSP:${o.sonGun ? 'TRANSPARENT' : 'OPAQUE'}`,
  ];
  for (const tr of o.sonGun ? ['-P3D', '-P1D'] : ['-P14D', '-P1D']) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${tr}`, `DESCRIPTION:${baslik}`, 'END:VALARM');
  L.push('END:VEVENT');
  return L;
}

export function icsTakvimi(olaylar: readonly TakvimOlayi[], simdi: Date = new Date()): string {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Denetim Hazirlik//TR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...olaylar.flatMap((o) => icsEtkinligi(o, simdi)), 'END:VCALENDAR'];
  return `${L.map(icsKatla).join('\r\n')}\r\n`;
}

const eskiOlay = (a: Denetim, profil: Profil): TakvimOlayi => ({
  kimlik: a.id, baslik: denetimBasligi(a, profil), aciklama: denetimAciklamasi(a), baslangic: a.date, bitis: a.end || a.date, sonGun: a.kind === 'deadline',
});
export const icsOlayi = (a: Denetim, profil: Profil, simdi: Date = new Date()): string[] => icsEtkinligi(eskiOlay(a, profil), simdi);
export const icsDosyasi = (liste: readonly { a: Denetim; profil: Profil }[], simdi: Date = new Date()): string => icsTakvimi(liste.map((o) => eskiOlay(o.a, o.profil)), simdi);

export const guvenliAd = (v: string): string => v.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-');

// Excel'in Türkçe ayarı: noktalı virgül ayraç, BOM ile UTF-8.
export function csvMetni(satirlar: readonly (readonly (string | number | null | undefined)[])[]): string {
  const hucre = (c: string | number | null | undefined): string => {
    // Formül gibi başlayan metin ' ile başlar (Excel onu komut olarak çalıştırmasın).
    const s = c == null ? '' : typeof c === 'string' ? formulKoru(c, { sayiSerbest: true }) : String(c);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\ufeff${satirlar.map((r) => r.map(hucre).join(';')).join('\r\n')}`;
}

export function indir(ad: string, icerik: string | Blob, tur: string): void {
  const url = URL.createObjectURL(typeof icerik === 'string' ? new Blob([icerik], { type: tur }) : icerik);
  const a = document.createElement('a');
  a.href = url;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { URL.revokeObjectURL(url); }, 4000);
}

export const htmlKacis = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

export const YAZDIRMA_SINIFI = 'tc-dhy-yazdiriliyor';

// Yazdırma alanı (prototip #printArea): sayfanın geri kalanı baskıda gizlenir. `html` çağıranın kurduğu, kullanıcı metni `htmlKacis` ile
// kaçırılmış işarettir; betik içermez.
export function yazdir(html: string, baslik: string): void {
  const alan = document.createElement('div');
  alan.className = 'tc-dhy-yazdirma-alani';
  alan.setAttribute('aria-hidden', 'true');
  alan.innerHTML = html;
  const eskiBaslik = document.title;
  document.title = baslik;
  document.body.appendChild(alan);
  document.body.classList.add(YAZDIRMA_SINIFI);
  const bitir = () => {
    window.removeEventListener('afterprint', bitir);
    alan.remove();
    document.body.classList.remove(YAZDIRMA_SINIFI);
    document.title = eskiBaslik;
  };
  window.addEventListener('afterprint', bitir);
  setTimeout(() => { window.print(); }, 60);
}
