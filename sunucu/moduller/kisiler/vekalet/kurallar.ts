import type { VekaletDurumu } from '#paylasilan/sozlesme/kisiler.ts';

// KIS-V5: tarih tesis günüdür, iki uç dahil. İptal edilmiş vekalet tarihinden bağımsız iptaldir.
export function vekaletDurumu(v: { baslangic: string; bitis: string; iptal: boolean }, bugun: string): VekaletDurumu {
  if (v.iptal) return 'iptal';
  if (bugun < v.baslangic) return 'planli';
  return bugun > v.bitis ? 'bitti' : 'etkin';
}
