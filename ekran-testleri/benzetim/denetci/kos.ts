import { DENETCI_CIKIS, denetimTablosu } from './tablo.ts';
import { denetciAc, kurallariKesfet } from './denetci.ts';

// node ekran-testleri/benzetim/denetci/kos.ts [her-adim|durulunca] [K1,K2] [--json]
const [an = 'durulunca', secim] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (an !== 'her-adim' && an !== 'durulunca') throw new Error(`an her-adim ya da durulunca olmalı: ${an}`);
const denetci = await denetciAc();
const okurIsteyen = (await kurallariKesfet()).filter((k) => k.sunucu === true).map((k) => k.no);
try {
  const s = await denetci.kos({ an, ...(secim === undefined ? {} : { kurallar: secim.split(',') }) });
  console.log(process.argv.includes('--json') ? JSON.stringify(s, null, 2) : `${denetimTablosu(s)}\nSunucu ister, burada koşulmadı (robot koşar): ${okurIsteyen.join(', ')}`);
  process.exitCode = DENETCI_CIKIS(s);
} finally {
  await denetci.kapat();
}
