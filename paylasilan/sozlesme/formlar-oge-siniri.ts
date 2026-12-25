import type { Oge } from './formlar.ts';
import { MADDE_EN_COK, OGE_YAZI_SINIRI as SINIR, SECENEK_EN_COK, SUTUN_EN_COK } from './formlar-sabitleri.ts';

const uzun = (ad: string, azami: number) => `${ad} en çok ${String(azami)} karakter olabilir.`;
function listeSorunu(ad: string, liste: readonly string[], uzunluk: number, enCok: number): string | null {
  if (liste.length === 0) return `En az bir ${ad} yazın.`;
  if (liste.length > enCok) return `En çok ${String(enCok)} ${ad} olabilir; ${String(liste.length)} yazıldı.`;
  if (liste.some((x) => x.trim() === '')) return `Adı boş ${ad} var.`;
  const uzunu = liste.find((x) => x.length > uzunluk);
  return uzunu === undefined ? null : `${uzun(`"${uzunu.slice(0, 30)}…"`, uzunluk)}`;
}

// Öğeyi kaydettirmeyen ya da yayımlatmayan neden; yoksa null. Form kurulurken hemen yazılır; sunucu sözleşmeyle kendisi de denetler.
export function ogeSorunu(o: Oge): string | null {
  if (o.baslik.trim() === '') return 'Alanın adını yazın.';
  if (o.baslik.length > SINIR.baslik) return uzun('Ad', SINIR.baslik);
  if ((o.ipucu ?? '').length > SINIR.ipucu) return uzun('İpucu', SINIR.ipucu);
  switch (o.tur) {
    case 'alan':
      if ((o.birim ?? '').length > SINIR.birim) return uzun('Birim', SINIR.birim);
      return o.tip === 'secim' || o.tip === 'coklu' ? listeSorunu('seçenek', o.secenekler, SINIR.secenek, SECENEK_EN_COK) : null;
    case 'kontrol-maddeleri': return listeSorunu('madde', o.maddeler, SINIR.madde, MADDE_EN_COK);
    case 'puan-tablosu': return listeSorunu('ölçüt', o.olcutler.map((x) => x.ad), SINIR.olcut, SINIR.olcutSayisi);
    case 'imza-kutulari': return listeSorunu('imza', o.roller, SINIR.rol, SINIR.rolSayisi);
    case 'sabit-metin': return o.metin.trim() === '' ? 'Yazıyı girin.' : o.metin.length > SINIR.metin ? uzun('Yazı', SINIR.metin) : null;
    case 'tablo': {
      const sutun = listeSorunu('sütun', o.sutunlar.map((s) => s.ad), SINIR.sutun, SUTUN_EN_COK);
      if (sutun !== null) return sutun;
      if ((o.sabitSatirlar ?? []).length > SINIR.basiliSatir) return `En çok ${String(SINIR.basiliSatir)} basılı satır olabilir.`;
      if ((o.sabitSatirlar ?? []).some((s) => s.some((h) => h.length > SINIR.hucre))) return uzun('Tablo hücresi', SINIR.hucre);
      const turler = o.sutunlar.map((s) => s.tur);
      const olcum = turler.includes('olculen') || turler.includes('nominal');
      return olcum && !(turler.includes('olculen') && turler.includes('nominal') && (turler.includes('alt-tolerans') || turler.includes('ust-tolerans')))
        ? 'Ölçüm tablosunda nominal, ölçülen ve en az bir tolerans sütunu olmalı.' : null;
    }
    case 'bagli-alan': case 'bolum-basligi': case 'ek': case 'faaliyet-tablosu': case 'izgara': return null;
  }
}
