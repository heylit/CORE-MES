import { Simge } from '../../ortak/arayuz/index.ts';

// Kutucuk dokunma alanı içinde durur (360'ta da en az --dokunma); kısmi durum yalnız DOM özelliğiyle verilir.
export function SecimKutusu({ etiket, durum, degistir, disabled }: {
  etiket: string; durum: 'hepsi' | 'kismen' | 'yok'; degistir: (secili: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className="tc-bildirim-sec-alan">
      <input type="checkbox" className="tc-bildirim-sec" checked={durum === 'hepsi'} disabled={disabled} aria-label={etiket}
        ref={(o) => { if (o) o.indeterminate = durum === 'kismen'; }} onChange={(o) => degistir(o.target.checked)} />
    </label>
  );
}

export function BosListe({ metin }: { metin: string }) {
  return (
    <div className="tc-bildirim-bos">
      <Simge ad="check" />
      <p>{metin}</p>
    </div>
  );
}
