import type { IkIzinOnayi } from '#paylasilan/sozlesme/ik.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { tarih } from '../bicim.ts';
import type { Izin } from '../tipler.ts';

// İzin talebinin üç onayı (4879-2): basamak adları ve durum metinleri bütün ekranlarda buradan yazılır.
export const BASAMAK_ADI: Readonly<Record<number, string>> = { 1: 'Birim sorumlusu', 2: 'Genel Müdür Yardımcısı', 3: 'İnsan Kaynakları' };
export const basamakAdi = (no: number): string => BASAMAK_ADI[no] ?? '';

type Basamak = IkIzinOnayi['basamaklar'][number];
const SIMGE: Record<Basamak['durum'], SimgeAdi> = { onay: 'check', gecildi: 'minus', ret: 'alert', sirada: 'clock', bekliyor: 'minus', beklemiyor: 'minus' };

const bekleyen = (o: IkIzinOnayi): string => (o.onaycilar.length ? o.onaycilar.join(' ya da ') : 'tanımlı onaycı yok');

export function basamakMetni(b: Basamak, o: IkIzinOnayi): string {
  const veren = [b.kisi, b.adina === null ? null : `${b.adina} adına vekâleten`, b.zaman === null ? null : tarih(tesisGunu(Date.parse(b.zaman)))].filter(Boolean).join(', ');
  switch (b.durum) {
    case 'onay': return veren;
    case 'ret': return `Reddetti: ${veren}`;
    case 'gecildi': return 'Bu talepte aranmadı';
    case 'sirada': return `Bekliyor: ${bekleyen(o)}`;
    case 'bekliyor': return 'Sırası gelmedi';
    case 'beklemiyor': return 'Onay verilmedi';
  }
}

// Üç basamak alt alta; durum simgeyle birlikte her zaman yazıyla da söylenir.
export function IzinBasamaklari({ onay }: { onay: IkIzinOnayi }) {
  return (
    <ol className="tc-ik-basamaklar" aria-label="Onaylar">
      {onay.basamaklar.map((b) => (
        <li key={b.no} data-durum={b.durum}>
          <Simge ad={SIMGE[b.durum]} boyut="k" />
          <span><b>{basamakAdi(b.no)}</b> <span className="tc-ik-basamak-metni">{basamakMetni(b, onay)}</span></span>
        </li>
      ))}
    </ol>
  );
}

const RAPOR = 'Hastalık / rapor';

// Listede tek satırlık karşılığı. Onay satırı olmayan sonuçlanmış izin eski düzendedir; geçmişe onay uydurulmaz.
export function onayOzeti(l: Izin, onay: IkIzinOnayi | undefined): string {
  if (onay === undefined) return l.durum !== 'Onaylandı' ? '' : l.tur === RAPOR ? '' : 'Tek onay (eski düzen)';
  if (onay.sirada !== null) return `${basamakAdi(onay.sirada)} onayı bekleniyor: ${bekleyen(onay)}`;
  const ret = onay.basamaklar.find((b) => b.durum === 'ret');
  if (ret) return `${basamakAdi(ret.no)} reddetti`;
  const verilen = onay.basamaklar.filter((b) => b.durum === 'onay').length;
  if (l.durum === 'Onaylandı' && onay.basamaklar.some((b) => b.durum === 'beklemiyor')) return `${String(verilen)} onay, sonra tek kararla kapandı`;
  return `${String(verilen)} onay`;
}

// Kararı verene söylenen sonuç: talep onaylandıysa biter, sürüyorsa sıradaki basamak yazar.
export const kararIletisi = (ad: string, s: { durum: string; sirada: number | null }): string => {
  if (s.durum === 'Reddedildi') return 'İzin talebi reddedildi.';
  if (s.durum === 'Onaylandı') return `${ad} için izin onaylandı.`;
  return s.sirada === null ? 'Onayınız kaydedildi.' : `Onayınız kaydedildi; sıradaki onay: ${basamakAdi(s.sirada)}.`;
};
