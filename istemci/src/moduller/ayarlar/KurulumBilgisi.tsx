import type { ReactNode } from 'react';
import { AcilirBolum } from '../../ortak/arayuz/index.ts';

// Ayar ekranının üst metni yöneticinin dilindedir; değişken adı, komut ve belge yolu yalnız bilgi işlemin açtığı bu bölümde durur.
export function KurulumBilgisi({ children }: { children: ReactNode }) {
  return <AcilirBolum baslik="Kurulum bilgisi"><p className="tc-ayar-aciklama">{children}</p></AcilirBolum>;
}
