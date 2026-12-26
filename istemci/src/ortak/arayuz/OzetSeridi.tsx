import type { ReactNode } from 'react';
import './ozet-seridi.css';

// Sayfa başındaki sayı kartları şeridi; içine SayiKarti konur. Geniş ekranda yan yana, dar ekranda ikişer; telefonda kartlar
// simgesiz ve ince kalır ki asıl içerik ilk ekranda görünsün. `ince`: telefonda çip boyunda tek sıradır, sığmayan yana kayar; kartın alt
// yazısı orada yazmaz (5238).
export function OzetSeridi({ etiket = 'Özet', ince = false, children }: { etiket?: string; ince?: boolean; children: ReactNode }) {
  return <div className="tc-ozet-seridi" role="group" aria-label={etiket} data-ince={ince ? '' : undefined}>{children}</div>;
}
