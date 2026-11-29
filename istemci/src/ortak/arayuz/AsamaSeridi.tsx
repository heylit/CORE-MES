import './asama-seridi.css';

interface Ozellikler {
  etiket: string;
  asamalar: readonly string[];
  // Sıradaki aşamanın yeri; aşama sayısına eşit ya da büyükse hepsi bitmiştir.
  sira: number;
  // Aşamanın altındaki satır (kim, ne zaman); boşsa sıradaki aşamada "Sırada" yazar.
  bilgi?: readonly (string | null)[];
  atlanan?: readonly number[];
  // Sürecin durduğu aşama (ör. CCB reddi): başarı gibi değil durdu olarak çizilir, sonrakiler yapılmaz.
  durdu?: number | null;
}

// Süreç aşamaları şeridi: biten, sıradaki, duran ve gerekmeyen aşamalar tek satırda; birden çok modül kullanır.
export function AsamaSeridi({ etiket, asamalar, sira, bilgi = [], atlanan = [], durdu = null }: Ozellikler) {
  return (
    <ol className="tc-asamalar" aria-label={etiket}>
      {asamalar.map((ad, i) => {
        const sonra = durdu !== null && i > durdu;
        const atlandi = atlanan.includes(i) || sonra;
        const hal = i === durdu ? 'durdu' : i < sira ? 'bitti' : i === sira && durdu === null ? 'sirada' : 'bekliyor';
        const alt = bilgi[i] ?? (sonra ? 'Yapılmadı' : atlandi ? 'Gerekmedi' : hal === 'sirada' ? 'Sırada' : null);
        // Dar hücrede ad ya da bilgi kesilebilir; tamamı ipucunda okunur.
        return (
          <li key={ad} className={`tc-asama tc-asama-${hal}${atlandi ? ' tc-asama-atlandi' : ''}`}
            aria-current={hal === 'sirada' || hal === 'durdu' ? 'step' : undefined} title={alt === null ? ad : `${ad}: ${alt}`}>
            <span className="tc-asama-ad">{ad}</span>
            {/* Boş bilgi satırı yatay şeritte hücreleri hizalar; alt alta dizilişte yer kaplamasın diye işaretlenir. */}
            <span className={`tc-asama-bilgi${alt === null ? ' tc-asama-bilgi-bos' : ''}`}>{alt ?? ' '}</span>
          </li>
        );
      })}
    </ol>
  );
}
