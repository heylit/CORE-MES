import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Bant } from '../../../ortak/arayuz/index.ts';
import { todayStr } from '../merkez/util.ts';
import { bekleniyorMetni, bekleyenleriTopla, type BekleyenAlim } from './bekleyen-alim.ts';

// 4898: emri iptal edilen talep. İşaret bilgidir; talebin adımlarını engellemez.
export const emirIptaliMetni = (x: Talebim['emirIptali']): string | null =>
  (x === undefined ? null : x.iptal === x.emirli ? 'Emri iptal edildi' : `Emri iptal: ${String(x.iptal)}/${String(x.emirli)} kalem`);

const talepMetni = (siparisVerildi: boolean, bekleyenler: readonly BekleyenAlim[] | undefined): string => {
  if (!siparisVerildi) return 'Malzeme gerekmiyorsa talebi kapatın.';
  if (bekleyenler === undefined) return 'Sipariş verildi; malzeme gerekmiyorsa tedarikçiyle görüşün.';
  if (bekleyenler.length === 0) return 'Sipariş verildi; bu emir için beklenen mal kalmadı.';
  const bugun = todayStr();
  const l = bekleyenleriTopla(bekleyenler);
  const siparisler = l.length === 1 ? `${l[0]!.no === null ? '' : ` (${l[0]!.no})`}, ${bekleniyorMetni(l[0]!, bugun)}`
    : `: ${l.map((a) => [a.no, bekleniyorMetni(a, bugun)].filter(Boolean).join(' ')).join('; ')}`;
  return `Sipariş verildi${siparisler}. Malzeme gerekmiyorsa satın alma siparişten düşsün.`;
};

// `bekleyenler`: iptal emrin siparişte gelmemiş malı; verilmezse miktar yazılmaz. `siparis`: bant tek siparişin sayfasındadır, sonunda kişinin
// orada yapabileceği iş yazar.
export function EmirIptaliBandi({ emirler, siparisVerildi, bekleyenler, siparis }: {
  emirler: readonly string[]; siparisVerildi: boolean; bekleyenler?: readonly BekleyenAlim[]; siparis?: { oneri: string };
}) {
  const nolar = [...new Set(emirler)];
  if (nolar.length === 0) return null;
  return (
    <Bant ton="uyari" baslik={`${siparis ? 'Siparişin' : 'Talebin'} ${nolar.length === 1 ? 'üretim emri' : 'üretim emirleri'} iptal edildi`}>
      <span className="mono">{nolar.join(', ')}</span>
      {siparis ? ` için ${bekleyenleriTopla(bekleyenler ?? []).map((a) => bekleniyorMetni(a, todayStr())).join('; ')}. ${siparis.oneri}` : `. ${talepMetni(siparisVerildi, bekleyenler)}`}
    </Bant>
  );
}
