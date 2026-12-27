import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';

export const Sayi = ({ n }: { n: number }) => (n > 0 ? <b className="tc-pyq-rozet" aria-hidden="true">{n}</b> : null);

// Menü düğmenin sağ kenarına yaslı açılır; düğme şeridin solundaysa menü sola taşıp kesilir. O zaman düğmenin sol kenarına yaslanır.
// Menü ekranın altından da taşmaz: üstüyle pencere altı arasındaki boşluğa sığar, fazlası içinde kaydırılır (şeridin üstüne bilgi satırı gelince düğme aşağı iner).
const ALT_PAY = 8, EN_AZ_BOY = 160;
const solaYasla = (el: HTMLDivElement | null): void => {
  if (!el) return;
  const k = el.getBoundingClientRect();
  if (typeof window !== 'undefined' && window.innerHeight > 0) el.style.setProperty('--acilir-boy', `${String(Math.max(EN_AZ_BOY, Math.floor(window.innerHeight - k.top - ALT_PAY)))}px`);
  if (el.hasAttribute('data-hiza')) return;
  const sinir = Math.max(0, el.closest('.tc-pyq')?.getBoundingClientRect().left ?? 0);
  if (k.left < sinir) el.setAttribute('data-hiza', 'sol');
};

// Üst şeritte açılır menü (3297): az kullanılan araçlar ve planın yönü tek düğmenin altında durur. Dışarı tıklamak, Esc ve seçim kapatır.
export function Acilir({ ad, etiket, simge, sinif, etkin, disabled, ek, children }: {
  ad: ReactNode; etiket: string; simge: SimgeAdi; sinif?: string; etkin?: boolean; disabled?: boolean; ek?: ReactNode; children: (kapat: () => void) => ReactNode;
}) {
  const [acik, setAcik] = useState(false);
  const kok = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!acik) return undefined;
    const dis = (ev: PointerEvent): void => { if (!kok.current?.contains(ev.target as Node)) setAcik(false); };
    const tus = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') { ev.stopPropagation(); setAcik(false); kok.current?.querySelector('button')?.focus(); return; }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      // Menüde ok tuşları açık seçenekler arasında dolaşır.
      const l = [...(kok.current?.querySelectorAll<HTMLButtonElement>('[role="menu"] button:not(:disabled)') ?? [])].filter((b) => !b.closest('[data-kapali]'));
      if (!l.length) return;
      ev.preventDefault(); ev.stopPropagation();
      const i = l.indexOf(document.activeElement as HTMLButtonElement);
      l[(i + (ev.key === 'ArrowDown' ? 1 : l.length - 1) + (i < 0 && ev.key === 'ArrowUp' ? 1 : 0)) % l.length]?.focus();
    };
    document.addEventListener('pointerdown', dis); document.addEventListener('keydown', tus, true);
    return () => { document.removeEventListener('pointerdown', dis); document.removeEventListener('keydown', tus, true); };
  }, [acik]);
  return (
    <span className={`tc-pyq-acilir${sinif ? ` ${sinif}` : ''}`} ref={kok}>
      <button type="button" className="tc-pyq-ok" aria-haspopup="menu" aria-expanded={acik} data-etkin={etkin ? '' : undefined} disabled={disabled} title={etiket} onClick={() => { setAcik(!acik); }}>
        <Simge ad={simge} boyut="k" /><span>{ad}</span>{ek}<Simge ad="down" boyut="k" />
      </button>
      {acik && <div className="tc-pyq-acilir-menu" role="menu" aria-label={etiket} ref={solaYasla}>{children(() => { setAcik(false); })}</div>}
    </span>
  );
}
