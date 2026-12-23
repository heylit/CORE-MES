import { useState } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { CAKISMA_KIMLIGI, useDenetim } from './baglam.tsx';
import { yazilabilirMi, type CakismaTuru } from './kurallar/birlestir.ts';
import { cakismaMetni } from './kurallar/cakisma-adi.ts';

// Başkası önce yazdığı için kayda girmeyen cevaplar: kişi kendi değerini ve kayıttakini görür, seçer.
const ILK_SATIR = 3;

const ACIKLAMA: Record<CakismaTuru, string | null> = {
  alan: null,
  silinmedi: 'Silinmedi: siz silerken başkası bu kaydı değiştirdi.',
  kaldi: 'Başkası bu kaydı sildi; değişikliğiniz olduğu için kayıt duruyor.',
  kapandi: 'Yazılamadı: bu arada kayıt bitirildi, iptal edildi ya da silindi. Gerekiyorsa değerinizi not alın.',
};
const KAPAT: Record<CakismaTuru, string> = { alan: 'Kayıttaki kalsın', silinmedi: 'Kayıt kalsın', kaldi: 'Tamam', kapandi: 'Tamam' };

export function Cakismalar() {
  const d = useDenetim();
  const [hepsi, hepsiYaz] = useState(false);
  if (d.cakismalar.length === 0) return null;
  const depo = d.kayittaki();
  const gorunen = hepsi ? d.cakismalar : d.cakismalar.slice(0, ILK_SATIR);
  return (
    <section id={CAKISMA_KIMLIGI} className="tc-dhy-cakisma" aria-label="Yazılamayan cevaplar">
      <p role="status"><b>Aynı kayda başka biri de yazdı.</b> Aşağıdakiler dışında bütün değişiklikler birleştirildi.</p>
      <ul>
        {gorunen.map((c) => {
          const m = cakismaMetni(depo, c);
          const yazilir = yazilabilirMi(depo, c);
          return (
            <li key={c.anahtar}>
              <b className="tc-dhy-cakisma-yer">{m.yer}</b>
              {(ACIKLAMA[c.tur] ?? (yazilir ? null : ACIKLAMA.kapandi)) && <p>{ACIKLAMA[c.tur] ?? ACIKLAMA.kapandi}</p>}
              {c.tur !== 'silinmedi' && c.tur !== 'kaldi' && (
                <dl>
                  <div><dt>Sizin yazdığınız</dt><dd>{m.benim}</dd></div>
                  {c.tur === 'alan' && <div><dt>Kayıttaki</dt><dd>{m.kayittaki}</dd></div>}
                </dl>
              )}
              <div className="tc-dhy-cakisma-dugmeler">
                {yazilir && <Dugme simge="check" onClick={() => { d.cakismaCoz(c.anahtar, 'benim'); }}>{c.tur === 'silinmedi' ? 'Yine de sil' : 'Benimkini yaz'}</Dugme>}
                <Dugme onClick={() => { d.cakismaCoz(c.anahtar, 'kayit'); }}>{yazilir || c.tur === 'kaldi' ? KAPAT[c.tur] : 'Tamam'}</Dugme>
              </div>
            </li>
          );
        })}
      </ul>
      {d.cakismalar.length > ILK_SATIR && (
        <Dugme onClick={() => { hepsiYaz((x) => !x); }}>{hepsi ? 'Daha az göster' : `${String(d.cakismalar.length - ILK_SATIR)} satır daha`}</Dugme>
      )}
    </section>
  );
}
