import { DENETCI_CIKIS, denetimTablosu } from './tablo.ts';
import { denetciAc } from './denetci.ts';

// node ekran-testleri/benzetim/denetci/kos.ts [her-adim|durulunca] [K1,K2] [--json]
const [an = 'durulunca', secim] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (an !== 'her-adim' && an !== 'durulunca') throw new Error(`an her-adim ya da durulunca olmalı: ${an}`);
const denetci = await denetciAc();
try {
  const s = await denetci.kos({ an, ...(secim === undefined ? {} : { kurallar: secim.split(',') }) });
  console.log(process.argv.includes('--json') ? JSON.stringify(s, null, 2) : denetimTablosu(s));
  process.exitCode = DENETCI_CIKIS(s);
} finally {
  await denetci.kapat();
}
