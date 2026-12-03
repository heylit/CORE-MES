import { useState } from 'react';
import { Dugme, EntegrasyonYonetimi } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { LogoOzeti } from './LogoOzeti.tsx';
import { SecimListeleri } from './SecimListeleri.tsx';
import { TekKayitOku } from './TekKayitOku.tsx';
import './logo.css';

// 3445: Logo ile bütün okuma ve yazmalar tek yerde (bağlantı, akış ayarları, akış günlüğü). Görmek yalnız yönetici (sayfa.logo).
// 3737 a: başta özet şeridi; her kutu ilgili menü maddesine gider.
// 4091 a: tek kayıt okuma akış tablosunun araç çubuğundaki düğmeyle açılır; ayar yazamayana düğme çıkmaz (bölüm de çizilmez).
export function LogoYonetimi() {
  const yazabilir = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  const [tekKayit, tekKayitYaz] = useState(false);
  return (
    <div className="tc-logo-bolum">
      <LogoOzeti />
      <EntegrasyonYonetimi
        ad="Logo"
        kok="/logo"
        araclar={yazabilir && (
          <Dugme simge="search" aria-pressed={tekKayit} onClick={() => tekKayitYaz((x) => !x)}>Tek kayıt oku</Dugme>
        )}
      />
      {tekKayit && <TekKayitOku />}
      <SecimListeleri />
    </div>
  );
}
