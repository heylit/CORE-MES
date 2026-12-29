// 5464: ilk operasyonu fason olan işte parça değil malzeme gider; neyin nereden alınacağı gönderilmeden yazar.
import { tamMiktar } from '../sevkiyat/disari.ts';
import type { GidecekMalzeme } from './gonderim.ts';

// Uzun liste, altındaki "Kim götürüyor?" seçimini telefonda ekranın altına iter; kalan yerler basınca açılır.
const GORUNEN_YER = 3;
const yerleri = (m: GidecekMalzeme, yerler: GidecekMalzeme['yerler']): string =>
  yerler.map((y) => `${y.yer === null ? 'işe verilmiş' : y.parti === null ? y.yer : `${y.yer} (${y.parti})`} ${tamMiktar(y.miktar, m.birim)}`).join(', ');
const eksigi = (m: GidecekMalzeme): string =>
  ([[m.kirmizi, 'kırmızı'], [m.bekleyen, 'kararını bekliyor'], [m.yok, 'boşta yok']] as const).filter(([n]) => n > 0).map(([n, neden]) => `${tamMiktar(n, m.birim)} ${neden}`).join(', ');
// enCok: sunucunun yazacağı en çok adet; null: yazılan adet gider.
export function MalzemeNotu({ malzemeler, enCok }: { malzemeler: readonly GidecekMalzeme[]; enCok: number | null }) {
  if (malzemeler.length === 0) return null;
  const eksik = malzemeler.some((m) => eksigi(m) !== '');
  return (
    <div className={eksik ? 'tc-stok-bilgi tc-stok-teslim tc-stok-bilgi-uyari' : 'tc-stok-bilgi tc-stok-teslim'} role="status">
      <p>Malzeme de firmaya geçer:</p>
      <ul>
        {malzemeler.map((m) => (
          <li key={m.malzemeId}>
            <strong>{`${m.ad ?? ''} ${tamMiktar(m.miktar, m.birim)}`.trim()}</strong>{m.yerler.length > 0 && `: ${yerleri(m, m.yerler.slice(0, GORUNEN_YER))}`}
            {m.yerler.length > GORUNEN_YER && <details className="tc-stok-kart-ayrinti"><summary>{`${String(m.yerler.length - GORUNEN_YER)} yer daha göster`}</summary>{yerleri(m, m.yerler.slice(GORUNEN_YER))}</details>}
            {eksigi(m) !== '' && <div><strong>{eksigi(m)}</strong></div>}
          </li>
        ))}
      </ul>
      {enCok !== null ? <p>{enCok > 0 ? `Kırmızı ya da kararını bekleyen malzeme gitmez. En çok ${String(enCok)} adet gönderilebilir.` : 'Kırmızı ya da kararını bekleyen malzeme gitmez. Şimdi gönderilebilecek malzeme yok.'}</p>
        : eksik && <p>Eksik malzemeyle de gönderebilirsiniz; eksiği dönüşte sorulur.</p>}
    </div>
  );
}
