import { useState, type FormEvent } from 'react';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { Dugme, Girdi } from '../../ortak/arayuz/index.ts';
import { KarsilamaOnizleme } from '../../ortak/arayuz/Karsilama.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';

// Kart 2232c: "gg.aa.yyyy ss:dd" tesis saatidir; an milisaniyeye çevrilir. Türkiye'de yaz saati yoktur, gün başına saat eklenir.
export function onizlemeAniCoz(metin: string): { ms: number } | { hata: string } {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2})[:.](\d{2})$/.exec(metin.trim());
  const hata = 'Gün ve saat "gg.aa.yyyy ss:dd" biçiminde olmalı, örneğin 29.10.2026 09:00.';
  if (m === null) return { hata };
  const [gun, ay, yil, saat, dakika] = m.slice(1).map(Number) as [number, number, number, number, number];
  const t = new Date(Date.UTC(yil, ay - 1, gun));
  if (t.getUTCDate() !== gun || t.getUTCMonth() !== ay - 1 || saat > 23 || dakika > 59) return { hata };
  return { ms: tesisGunBasi(t.toISOString().slice(0, 10)) + (saat * 60 + dakika) * 60_000 };
}

const simdikiAnYazisi = (): string => {
  const [tarih = '', saat = ''] = tesisSaati(Date.now()).split(' ');
  const [yil, ay, gun] = tarih.split('-');
  return `${gun ?? ''}.${ay ?? ''}.${yil ?? ''} ${saat}`;
};

// Karşılama ayarlarının altında: seçilen gün ve saatte karşılamanın nasıl görüneceğini yalnız açana gösterir; hiçbir şey yazılmaz.
export function KarsilamaOnizleSatiri() {
  const ad = useOturum().data?.ad ?? '';
  const [metin, setMetin] = useState(simdikiAnYazisi);
  const [acik, setAcik] = useState<number | null>(null);
  const sonuc = onizlemeAniCoz(metin);
  const gonder = (olay: FormEvent) => {
    olay.preventDefault();
    if ('ms' in sonuc) setAcik(sonuc.ms);
  };
  return (
    <li className="tc-ayd-satir" data-tur="metin">
      <div className="tc-ayd-metin">
        <p className="tc-ayd-ad">Karşılamayı önizle</p>
        <p className="tc-ayd-aciklama">Seçilen gün ve saatte karşılamanın nasıl görüneceğini yalnız size açar; kimseye gösterilmez, hiçbir şey kaydedilmez. Kaydedilmiş ayarlarla çizilir.</p>
      </div>
      <form className="tc-ayd-kontrol" onSubmit={gonder}>
        <Girdi
          etiket="Gün ve saat"
          value={metin}
          maxLength={20}
          onChange={(olay) => setMetin(olay.target.value)}
          ipucu="gg.aa.yyyy ss:dd, tesis saati."
          hata={'hata' in sonuc ? sonuc.hata : undefined}
        />
        <Dugme type="submit" tur="ikincil" simge="eye" disabled={'hata' in sonuc}>Önizle</Dugme>
      </form>
      {acik !== null && <KarsilamaOnizleme key={acik} ms={acik} ad={ad} kapat={() => setAcik(null)} />}
    </li>
  );
}
