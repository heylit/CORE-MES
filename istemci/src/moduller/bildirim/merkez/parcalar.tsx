import type { ReactNode } from 'react';
import { Simge } from '../../../ortak/arayuz/index.ts';

export function Kalan({ n, ac }: { n: number; ac: () => void }) {
  return n <= 0 ? null : <button type="button" className="bm-kalan" onClick={ac}>{`${String(n)} tane daha göster`}</button>;
}

export function Bos({ metin, children }: { metin: string; children?: ReactNode }) {
  return <div className="bm-bos"><Simge ad="check" /><p>{metin}</p>{children}</div>;
}
