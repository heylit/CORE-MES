import { useState } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import { CAKISMA_KIMLIGI, useDenetim } from './baglam.tsx';
import { turIptaliMi, yazilabilirMi, type Cakisma, type CakismaTuru } from './kurallar/birlestir.ts';
import { cakismaMetni } from './kurallar/cakisma-adi.ts';

// Başkası önce yazdığı için kayda girmeyen cevaplar: kişi kendi değerini ve kayıttakini görür, seçer.
const ILK_SATIR = 3;

const ACIKLAMA: Record<CakismaTuru, string | null> = {
  alan: null,
  silinmedi: 'Silinmedi: siz silerken başkası bu kaydı değiştirdi.',
  kaldi: 'Başkası bu kaydı sildi; değişikliğiniz olduğu için kayıt duruyor.',
  kapandi: 'Yazılamadı: bu arada kayıt bitirildi, iptal edildi ya da silindi. Gerekiyorsa değerinizi not alın.',
};
const TUR_IPTALI = 'İptal edilmedi: siz iptal ederken başkası bu tura cevap yazdı.';
const TUR_KAPANDI = 'Bu tur zaten kapanmış; iptal edecek bir şey kalmadı.';
const KAPAT: Record<CakismaTuru, string> = { alan: 'Kayıttaki kalsın', silinmedi: 'Kayıt kalsın', kaldi: 'Tamam', kapandi: 'Tamam' };

function aciklama(c: Cakisma, yazilir: boolean): string | null {
  if (turIptaliMi(c)) return yazilir ? TUR_IPTALI : TUR_KAPANDI;
  return ACIKLAMA[c.tur] ?? (yazilir ? null : ACIKLAMA.kapandi);
}
const yazDugmesi = (c: Cakisma): string => (turIptaliMi(c) ? 'Yine de iptal et' : c.tur === 'silinmedi' ? 'Yine de sil' : 'Benimkini yaz');
const kapatDugmesi = (c: Cakisma, yazilir: boolean): string => (turIptaliMi(c) && yazilir ? 'Tur kalsın' : yazilir || c.tur === 'kaldi' ? KAPAT[c.tur] : 'Tamam');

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
          const not = aciklama(c, yazilir);
          return (
            <li key={c.anahtar}>
              <b className="tc-dhy-cakisma-yer">{m.yer}</b>
              {not && <p>{not}</p>}
              {c.tur !== 'silinmedi' && c.tur !== 'kaldi' && (
                <dl>
                  <div><dt>Sizin yazdığınız</dt><dd>{m.benim}</dd></div>
                  {c.tur === 'alan' && <div><dt>Kayıttaki</dt><dd>{m.kayittaki}</dd></div>}
                </dl>
              )}
              <div className="tc-dhy-cakisma-dugmeler">
                {yazilir && <Dugme simge="check" onClick={() => { d.cakismaCoz(c.anahtar, 'benim'); }}>{yazDugmesi(c)}</Dugme>}
                <Dugme onClick={() => { d.cakismaCoz(c.anahtar, 'kayit'); }}>{kapatDugmesi(c, yazilir)}</Dugme>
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
