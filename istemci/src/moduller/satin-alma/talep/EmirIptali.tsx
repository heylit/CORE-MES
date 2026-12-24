import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Bant } from '../../../ortak/arayuz/index.ts';

// 4898: emri iptal edilen talep. İşaret bilgidir; talebin adımlarını engellemez.
export const emirIptaliMetni = (x: Talebim['emirIptali']): string | null =>
  (x === undefined ? null : x.iptal === x.emirli ? 'Emri iptal edildi' : `Emri iptal: ${String(x.iptal)}/${String(x.emirli)} kalem`);

export function EmirIptaliBandi({ emirler, siparisVerildi }: { emirler: readonly string[]; siparisVerildi: boolean }) {
  const nolar = [...new Set(emirler)];
  if (nolar.length === 0) return null;
  return (
    <Bant ton="uyari" baslik={nolar.length === 1 ? 'Talebin üretim emri iptal edildi' : 'Talebin üretim emirleri iptal edildi'}>
      <span className="mono">{nolar.join(', ')}</span>{'. '}
      {siparisVerildi ? 'Sipariş verildi; malzeme gerekmiyorsa tedarikçiyle görüşün.' : 'Malzeme gerekmiyorsa talebi kapatın.'}
    </Bant>
  );
}
