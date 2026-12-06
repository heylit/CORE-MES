import type { ReactNode } from 'react';
import './ozet-seridi.css';

// Sayfa başındaki sayı kartları şeridi; içine SayiKarti konur. Geniş ekranda yan yana, dar ekranda ikişer; telefonda kartlar
// simgesiz ve ince kalır ki asıl içerik ilk ekranda görünsün.
export function OzetSeridi({ etiket = 'Özet', children }: { etiket?: string; children: ReactNode }) {
  return <div className="tc-ozet-seridi" role="group" aria-label={etiket}>{children}</div>;
}
