import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import './ortak/tasarim/tokens.css';
import './ortak/tasarim/fonts.css';
import './ortak/tasarim/temel.css';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { App } from './App.tsx';
import { HataSiniri } from './ortak/arayuz/HataSiniri.tsx';
import { kabukCevabi, type OrnekKur } from './ortak/gosterim/ornek.ts';
import { tumGosterimler } from './ortak/gosterim/tanim.ts';
import type { Yalitim } from './ortak/gosterim/yalitim.ts';
import { karsilamaGoruldu } from './ortak/veri/karsilama.ts';
import { tanitimGoruldu } from './ortak/veri/tanitim.ts';
import { cihazTercihiYaz } from './ortak/veri/cihaz-tercihi.ts';
import { parcalariKur } from './parcalar.ts';

const ornekDosyalari = import.meta.glob<{ ornekler: Readonly<Record<string, OrnekKur>> }>('./moduller/*/izle-ornek.ts');

export async function baslat(yalitim: Yalitim, { ad, bolum, profil }: { ad: string; bolum: number; profil: string }): Promise<void> {
  const tanim = tumGosterimler.find((g) => g.ad === ad);
  if (tanim === undefined) throw new Error(`Gösterim yok: ${ad}`);
  const dosyalar = await Promise.all(Object.values(ornekDosyalari).map((d) => d()));
  const kur = dosyalar.find((d) => d.ornekler[ad] !== undefined)?.ornekler[ad];
  if (kur === undefined) throw new Error(`Gösterimin örnek verisi yok: ${ad}`);
  const ornek = kur(bolum);
  const kisi = { ...ornek.kisi, cihazProfili: profil };
  yalitim.cevaplayaniKur((i) => ornek.cevapla(i) ?? kabukCevabi(i, kisi), ornek.depo);
  tanitimGoruldu(kisi.id);
  karsilamaGoruldu(kisi.id, tesisGunu(Date.now()));
  // Menü dar açılır: anlatılan ekrana yer kalsın.
  cihazTercihiYaz('ana-menu-dar', true);
  parcalariKur();
  const kok = document.getElementById('kok');
  if (kok === null) throw new Error('#kok bulunamadı');
  const Yonlendirici = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[tanim.yol]}>{children}</MemoryRouter>;
  createRoot(kok).render(<HataSiniri mesaj="Gösterim açılamadı"><App yonlendirici={Yonlendirici} /></HataSiniri>);
}
